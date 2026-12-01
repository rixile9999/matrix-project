import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { isModelId, isEffort } from './providers.mjs';

// Which models and reasoning efforts each coach CLI offers, found at run time. Only the fields named here are read from the CLIs'
// own files (they also hold credentials and endpoints); nothing else is returned, logged or stored. Whether a request may use a
// choice is decided by the `acceptsAgent` rule (rules.mjs) in the HTTP boundary, from facts read out of this catalogue.
export const PROVIDER_IDS = Object.freeze(['codex', 'claude', 'qwen', 'agy']);
export const AGENT_NAMES = Object.freeze({ codex: 'Codex', claude: 'Claude Code', qwen: 'Qwen Code', agy: 'agy' });
export const MAX_MODELS = 60;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

const cleanName = (value, fallback) => {
  const text = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) : '';
  return text || fallback;
};
// Ids that fail the pattern and repeats are dropped, at most MAX_MODELS are kept; `rec` carries a recommended effort until `agent` uses it.
const keep = items => {
  const seen = new Set(), kept = [];
  for (const item of items) {
    if (kept.length >= MAX_MODELS) break;
    if (!isModelId(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    kept.push({ id: item.id, name: cleanName(item.name, item.id), efforts: [...new Set(item.efforts)].filter(isEffort), rec: item.rec });
  }
  return kept;
};
// A recommended value that is not in the kept list becomes ''. `fallback` is display only: what the CLI default resolves to, when known.
export function agent(id, kept, model = '', effort = '', fallback = {}) {
  const entry = kept.find(m => m.id === model);
  return {
    id, name: AGENT_NAMES[id],
    models: kept.map(({ id: key, name, efforts }) => ({ id: key, name, efforts })),
    recommended: { model: entry ? model : '', effort: entry && entry.efforts.includes(effort) ? effort : '' },
    fallback: { model: isModelId(fallback.model) ? fallback.model : '', effort: isEffort(fallback.effort) ? fallback.effort : '' }
  };
}
export const emptyAgent = id => agent(id, []);
export const emptyCatalogue = () => PROVIDER_IDS.map(emptyAgent);

const json = text => { try { return JSON.parse(text); } catch { return null; } };

/** ~/.codex/models_cache.json: `models[]` with `visibility` 'list', ordered by `priority`; reads slug, display_name, priority,
  * default_reasoning_level and supported_reasoning_levels[].effort. */
export function parseCodexModels(text) {
  const data = json(text), list = Array.isArray(data?.models) ? data.models : [];
  const ordered = list.map((m, index) => ({ m, index })).filter(({ m }) => m && typeof m === 'object' && m.visibility === 'list')
    .sort((a, b) => (Number.isFinite(a.m.priority) ? a.m.priority : Infinity) - (Number.isFinite(b.m.priority) ? b.m.priority : Infinity) || a.index - b.index);
  const kept = keep(ordered.map(({ m }) => ({
    id: m.slug, name: m.display_name,
    efforts: (Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels : []).map(level => level?.effort),
    rec: m.default_reasoning_level
  })));
  return agent('codex', kept, kept[0]?.id ?? '', kept[0]?.rec ?? '');
}

/** ~/.qwen/settings.json. `qwen -m <id>` takes the FIRST `modelProviders` entry with that id, and the same id is often listed under
  * several endpoints with different keys (observed: an id whose first entry sits on another endpoint fails with 401 while the default
  * run works). So an id is offered only when its first entry uses the endpoint of the configured default (`model.baseUrl`); the
  * endpoint is compared and never returned. The CLI default is the recommended choice, and `model.name` / `model.reasoningEffort`
  * say what it resolves to. No other field is read. Qwen-family ids older than QWEN_FLOOR are not offered (owner's choice). */
const QWEN_FLOOR = [3, 8];
const qwenTooOld = id => {
  const version = /^qwen(\d+)(?:\.(\d+))?/i.exec(id);
  if (!version) return false;
  const major = Number(version[1]), minor = Number(version[2] ?? 0);
  return major < QWEN_FLOOR[0] || (major === QWEN_FLOOR[0] && minor < QWEN_FLOOR[1]);
};
export function parseQwenSettings(text) {
  const data = json(text), providers = data?.modelProviders;
  const endpoint = value => (typeof value === 'string' ? value : '');
  const home = endpoint(data?.model?.baseUrl), first = new Map();
  if (providers && typeof providers === 'object' && !Array.isArray(providers)) {
    for (const group of Object.values(providers)) if (Array.isArray(group)) for (const item of group) {
      if (item && typeof item === 'object' && typeof item.id === 'string' && !first.has(item.id)) first.set(item.id, endpoint(item.baseUrl));
    }
  }
  const items = [...first].filter(([id, where]) => where === home && !qwenTooOld(id)).map(([id]) => ({ id, name: id, efforts: [] }));
  return agent('qwen', keep(items), '', '', { model: data?.model?.name, effort: data?.model?.reasoningEffort });
}

/** `agy models` output: lines `id<TAB>name`; the status line and anything else is ignored. Effort is part of the id. */
export function parseAgyModels(text) {
  const items = [];
  for (const line of String(text).split(/\r?\n/)) {
    const at = line.indexOf('\t');
    if (at > 0) items.push({ id: line.slice(0, at).trim(), name: line.slice(at + 1).split('\t')[0], efforts: [] });
  }
  return agent('agy', keep(items));
}

// Claude Code's own aliases; the CLI resolves them to its current models.
export const claudeAgent = () => agent('claude', keep(['sonnet', 'opus', 'haiku', 'fable'].map(id => ({
  id, name: id[0].toUpperCase() + id.slice(1), efforts: ['low', 'medium', 'high', 'xhigh', 'max'], rec: ''
}))), 'sonnet', 'medium');

const readSmall = async path => {
  const text = await readFile(path, 'utf8');
  if (text.length > MAX_FILE_BYTES) throw new Error('File too large');
  return text;
};

/** Runs `agy models` with fixed argv, no shell, no input and a time limit; resolves with stdout or rejects. */
export function runAgyModels({ executable = 'agy', timeoutMs = 5000, maxBytes = 1_048_576 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['models'], { cwd: tmpdir(), shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '', settled = false;
    const stop = () => { try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch {} };
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value); };
    const timer = setTimeout(() => { stop(); finish(new Error('agy models timed out')); }, timeoutMs);
    child.on('error', error => finish(error));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { out += chunk; if (out.length > maxBytes) { stop(); finish(new Error('agy models output too large')); } });
    child.on('close', code => finish(code === 0 ? null : new Error(`agy models exit status ${code}`), out));
  });
}

/** One discovery pass. Every provider degrades to an empty model list on any failure; this never rejects. */
export async function discover({ home = homedir(), agy = 'agy', agyTimeoutMs = 5000 } = {}) {
  const attempt = async (id, read, parse) => { try { return parse(await read()); } catch { return emptyAgent(id); } };
  const [codex, qwen, agyAgent] = await Promise.all([
    attempt('codex', () => readSmall(join(home, '.codex', 'models_cache.json')), parseCodexModels),
    attempt('qwen', () => readSmall(join(home, '.qwen', 'settings.json')), parseQwenSettings),
    attempt('agy', () => runAgyModels({ executable: agy, timeoutMs: agyTimeoutMs }), parseAgyModels)
  ]);
  return [codex, claudeAgent(), qwen, agyAgent];
}

/** The catalogue, cached in memory. The first call waits for discovery (bounded by the agy limit); later calls answer from the
  * cache and, once `ttlMs` has passed, start a refresh in the background instead of waiting for it. */
export function createCatalogue({ home = homedir(), agy = 'agy', agyTimeoutMs = 5000, ttlMs = 600_000, now = Date.now, discovery = discover } = {}) {
  let value = null, at = 0, pending = null;
  const refresh = () => pending ??= discovery({ home, agy, agyTimeoutMs }).then(found => { value = found; at = now(); }).catch(() => {}).finally(() => { pending = null; });
  return async () => {
    if (value === null) await refresh();
    else if (now() - at >= ttlMs) refresh();
    return value ?? emptyCatalogue();
  };
}
