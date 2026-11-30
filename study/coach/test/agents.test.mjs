import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCodexModels, parseQwenSettings, parseAgyModels, runAgyModels, discover, createCatalogue, claudeAgent, emptyCatalogue } from '../agents.mjs';

// Discovery reads a few named fields from files that also hold credentials. Tests use fixture files and fake executables only,
// never the real home directory.
const home = async t => { const dir = await mkdtemp(join(tmpdir(), 'coach-agents-')); t.after(() => rm(dir, { recursive: true, force: true })); return dir; };
const executable = async (t, source) => {
  const dir = await mkdtemp(join(tmpdir(), 'coach-agy-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'agy'); await writeFile(path, '#!' + process.execPath + '\n' + source, { mode: 0o700 }); return path;
};
const model = (slug, priority, extra = {}) => ({ slug, display_name: slug.toUpperCase(), visibility: 'list', priority, default_reasoning_level: 'medium', supported_reasoning_levels: [{ effort: 'low', description: 'PRIVATE-DESC' }, { effort: 'medium' }, { effort: 'bogus' }, { effort: 'low' }], ...extra });

test('codex discovery: listed models by priority, filtered ids and efforts, recommended pair, nothing else from the file', () => {
  const text = JSON.stringify({ account: { token: 'SECRET-CODEX-TOKEN' }, models: [
    model('second', 2), model('hidden-first', 1, { visibility: 'hide' }), model('first', 1.5), model('-bad id', 0), model('first', 3), model('no-priority', undefined),
    { slug: 'x', visibility: 'list' }, null, 7, ...Array.from({ length: 70 }, (_, n) => model('m' + n, 10 + n)), model('listed-late', 5, { base_instructions: 'PRIVATE-INSTRUCTIONS' })
  ] });
  const found = parseCodexModels(text);
  assert.deepEqual(found.models.slice(0, 3).map(m => m.id), ['first', 'second', 'listed-late']);
  assert.equal(found.models.length, 60);
  assert.deepEqual(found.models[0], { id: 'first', name: 'FIRST', efforts: ['low', 'medium'] });
  assert.deepEqual(found.recommended, { model: 'first', effort: 'medium' });
  assert.deepEqual(parseCodexModels(JSON.stringify({ models: [model('only', 1, { default_reasoning_level: 'ultra-mega' })] })).recommended, { model: 'only', effort: '' });
  assert.deepEqual(parseCodexModels(JSON.stringify({ models: [model('gone', 1, { visibility: 'hide' })] })), { id: 'codex', name: 'Codex', models: [], recommended: { model: '', effort: '' }, fallback: { model: '', effort: '' } });
  for (const broken of ['', '{', 'null', '{"models":{}}', '[]']) assert.deepEqual(parseCodexModels(broken).models, []);
  const dump = JSON.stringify(found);
  for (const secret of ['SECRET-CODEX-TOKEN', 'PRIVATE-DESC', 'PRIVATE-INSTRUCTIONS', 'bogus', 'visibility', 'priority']) assert.ok(!dump.includes(secret), secret);
});

test('qwen discovery: only ids whose first entry is on the default endpoint, CLI default recommended and named, no credentials or endpoints', () => {
  const home = 'https://private.example/v1', away = 'https://other.example/v1';
  const text = JSON.stringify({
    security: { auth: { apiKey: 'SECRET-QWEN-KEY' } }, model: { name: 'beta', baseUrl: home, reasoningEffort: 'high', other: 'PRIVATE-FIELD' },
    modelProviders: { openai: [{ id: 'alpha', name: 'PRIVATE-NAME', baseUrl: away, envKey: 'SECRET-ENV' }, { id: 'beta', baseUrl: home, apiKey: 'SECRET-QWEN-2' }],
      other: [{ id: 'alpha', baseUrl: home }, { id: 'has space', baseUrl: home }, { id: 'gamma', baseUrl: home }, { id: 'delta' }, { id: 'beta', baseUrl: away }, {}, null], broken: 'x' }
  });
  const found = parseQwenSettings(text);
  // alpha is first listed on another endpoint, so `-m alpha` would use that endpoint's key; delta names no endpoint.
  assert.deepEqual(found.models, [{ id: 'beta', name: 'beta', efforts: [] }, { id: 'gamma', name: 'gamma', efforts: [] }]);
  assert.deepEqual(found.recommended, { model: '', effort: '' });
  assert.deepEqual(found.fallback, { model: 'beta', effort: 'high' });
  assert.deepEqual(parseQwenSettings(text.replace('"name":"beta"', '"name":"has space"').replace('"high"', '"extreme"')).fallback, { model: '', effort: '' });
  assert.deepEqual(parseQwenSettings(JSON.stringify({ modelProviders: { openai: [{ id: 'solo' }, { id: 'far', baseUrl: away }] } })).models, [{ id: 'solo', name: 'solo', efforts: [] }]);
  // Qwen-family ids below 3.8 are not offered; other families and unversioned ids are untouched.
  const family = ['qwen3.6-flash', 'qwen3.7-max', 'qwen3.8-flash', 'qwen3.8-max-0902', 'qwen3.10-plus', 'qwen4-max', 'qwen2', 'Qwen3.7-plus', 'glm-5.1', 'deepseek-v3.2', 'qwen-latest'];
  assert.deepEqual(parseQwenSettings(JSON.stringify({ modelProviders: { openai: family.map(id => ({ id })) } })).models.map(m => m.id), ['qwen3.8-flash', 'qwen3.8-max-0902', 'qwen3.10-plus', 'qwen4-max', 'glm-5.1', 'deepseek-v3.2', 'qwen-latest']);
  for (const broken of ['', '{', 'null', '{"modelProviders":[]}']) assert.deepEqual(parseQwenSettings(broken).models, []);
  const dump = JSON.stringify(found);
  for (const secret of ['SECRET-QWEN-KEY', 'PRIVATE-FIELD', 'PRIVATE-NAME', 'private.example', 'other.example', 'SECRET-ENV', 'SECRET-QWEN-2']) assert.ok(!dump.includes(secret), secret);
});

test('agy discovery: id<TAB>name lines only, through a fake executable; a missing, slow or failing agy degrades to an empty list', async t => {
  assert.deepEqual(parseAgyModels('Fetching available models...\nfast-high\tFast (High)\nbad id\tno\n\nfast-low\tFast (Low)\nplain line\n').models, [{ id: 'fast-high', name: 'Fast (High)', efforts: [] }, { id: 'fast-low', name: 'Fast (Low)', efforts: [] }]);
  assert.deepEqual(parseAgyModels('x').recommended, { model: '', effort: '' });
  const good = await executable(t, "if(process.argv.slice(2).join(' ')!=='models')process.exit(9);console.log('Fetching available models...\\nfast-high\\tFast (High)');");
  assert.match(await runAgyModels({ executable: good }), /^Fetching available models\.\.\.\nfast-high\tFast \(High\)/);
  const slow = await executable(t, 'setInterval(()=>{},1000)'), failing = await executable(t, 'process.exit(3)');
  await assert.rejects(runAgyModels({ executable: slow, timeoutMs: 150 }), /timed out/);
  await assert.rejects(runAgyModels({ executable: failing }), /status 3/);
  await assert.rejects(runAgyModels({ executable: join(tmpdir(), 'no-such-agy') }), /ENOENT/);
  const dir = await home(t);
  await mkdir(join(dir, '.codex')); await writeFile(join(dir, '.codex', 'models_cache.json'), JSON.stringify({ models: [model('only', 1)] }));
  const found = await discover({ home: dir, agy: slow, agyTimeoutMs: 150 });
  assert.deepEqual(found.map(a => a.id), ['codex', 'claude', 'qwen', 'agy']);
  assert.deepEqual(found.map(a => a.models.length), [1, 4, 0, 0]);
  assert.deepEqual(found[1], claudeAgent());
  assert.deepEqual((await discover({ home: join(dir, 'missing'), agy: join(dir, 'missing-agy') })).map(a => a.models.length), [0, 4, 0, 0]);
});

test('the catalogue is cached: the first call waits, later calls answer at once and refresh in the background after the interval', async t => {
  let clock = 0, runs = 0, release;
  const gate = () => new Promise(resolve => { release = resolve; });
  const get = createCatalogue({ now: () => clock, ttlMs: 1000, discovery: async () => { runs++; await gate(); return [{ id: 'codex', models: [{ id: 'run' + runs }] }]; } });
  const first = get(); await new Promise(r => setImmediate(r)); release(); assert.equal((await first)[0].models[0].id, 'run1');
  assert.equal((await get())[0].models[0].id, 'run1'); assert.equal(runs, 1);
  clock = 1500;
  assert.equal((await get())[0].models[0].id, 'run1'); assert.equal(runs, 2);   // answered from the cache while run 2 is pending
  await get(); assert.equal(runs, 2);                                              // no second refresh while one is pending
  release(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  assert.equal((await get())[0].models[0].id, 'run2');
  const broken = createCatalogue({ discovery: async () => { throw new Error('boom'); } });
  assert.deepEqual(await broken(), emptyCatalogue());
});
