// node --test drill/test/cli.test.mjs  (spawns drill/cli.mjs on port 4612)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = join(dirname(fileURLToPath(import.meta.url)), '..', 'cli.mjs');
const PORT = 4612, BASE = `http://127.0.0.1:${PORT}`;
const card = (n, title, code) => `### ${n} ${title}\n\`\`\`\n${code}\n\`\`\`\n\n`;
const fixture = () => {
	const dir = mkdtempSync(join(tmpdir(), 'drill-cli-'));
	mkdirSync(join(dir, 'sets'));
	writeFileSync(join(dir, 'sets', 'a.md'), `---\nid: alpha\n---\n${card(1, 'a1', 'A')}`);
	writeFileSync(join(dir, 'sets', 'b.md'), `---\nchunk: bravo\n---\n${card(1, 'b1', 'B')}`);
	writeFileSync(join(dir, 'sets', 'plain.md'), card(1, 'p1', 'P'));
	writeFileSync(join(dir, 'sets', 'ignored.txt'), 'x');
	writeFileSync(join(dir, 'single.md'), `---\nid: single\n---\n${card(2, 's2', 'S')}`);
	return dir;
};
const run = async (args, fn) => {
	const p = spawn(process.execPath, [cli, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
	const url = await new Promise((ok, no) => { p.stdout.on('data', (d) => /http:\/\//.test(String(d)) && ok(String(d).trim())); p.on('exit', (c) => no(new Error(`cli exited ${c}`))); });
	try { return await fn(url); } finally { p.kill(); await new Promise((r) => p.once('exit', r)); }
};
const ids = async () => (await (await fetch(`${BASE}/api/session`)).json()).cards.map((c) => c.id);

test('no --log: usage on stderr and exit code 2', () => {
	const r = spawnSync(process.execPath, [cli, 'something.md'], { encoding: 'utf8' });
	assert.equal(r.status, 2);
	assert.match(r.stderr, /usage: node drill\/cli\.mjs/);
	assert.equal(spawnSync(process.execPath, [cli], { encoding: 'utf8' }).status, 2);
	assert.equal(spawnSync(process.execPath, [cli, '--log', 'x.jsonl'], { encoding: 'utf8' }).status, 2); // no sets
	assert.equal(spawnSync(process.execPath, [cli, 'a.md', '--log', 'x.jsonl', '--bogus', '1'], { encoding: 'utf8' }).status, 2);
});

test('folder argument: every .md, sorted, ids from the header, then chunk, then file name', async () => {
	const dir = fixture();
	await run([join(dir, 'sets'), '--log', join(dir, 'log.jsonl'), '--port', String(PORT), '--now', '2026-12-01'], async (url) => {
		assert.equal(url, BASE);
		assert.deepEqual(await ids(), ['alpha.1', 'bravo.1', 'plain.1']);
		assert.equal((await (await fetch(`${BASE}/api/session`)).json()).today, '2026-12-01');
	});
});

test('file and id=path arguments, in the order given; --answers defaults to the log folder', async () => {
	const dir = fixture();
	await run(['custom/id=' + join(dir, 'single.md'), join(dir, 'sets', 'a.md'), '--log', join(dir, 'log.jsonl'), '--port', String(PORT), '--now', '2026-12-01'], async () => {
		assert.deepEqual(await ids(), ['custom/id.2', 'alpha.1']);
		const r = await fetch(`${BASE}/api/session`, { method: 'POST', body: JSON.stringify({ startedAt: '2026-12-01T12:00:00+09:00', endedAt: '2026-12-01T12:01:00+09:00', attempts: [{ card: 'alpha.1', ok: 1, ms: 1000, answer: 'A' }] }) });
		assert.equal(r.status, 200);
		assert.ok(existsSync(join(dir, '2026-12-01.drill.md')));
		assert.equal(JSON.parse(readFileSync(join(dir, 'log.jsonl'), 'utf8').trim()).set, 'alpha');
	});
});

test('--answers folder and --grader are honoured', async () => {
	const dir = fixture(), out = join(dir, 'ans');
	const stub = join(dir, 'stub.mjs');
	writeFileSync(stub, `#!${process.execPath}\nconsole.log(JSON.stringify({ structured_output: { ok: true, reason: 'stub' } }));\n`);
	spawnSync('chmod', ['755', stub]);
	await run([join(dir, 'single.md'), '--log', join(dir, 'log.jsonl'), '--answers', out, '--grader', stub, '--grade-timeout', '15000', '--port', String(PORT), '--now', '2026-12-01'], async () => {
		const g = await fetch(`${BASE}/api/grade`, { method: 'POST', body: JSON.stringify({ card: 'single.2', answer: 'zzz' }) });
		assert.deepEqual(await g.json(), { ok: true, reason: 'stub' });
		await fetch(`${BASE}/api/session`, { method: 'POST', body: JSON.stringify({ startedAt: '2026-12-01T12:00:00+09:00', endedAt: '2026-12-01T12:01:00+09:00', attempts: [{ card: 'single.2', ok: 1, ms: 1, answer: 'S' }] }) });
		assert.ok(existsSync(join(out, '2026-12-01.drill.md')));
	});
});
