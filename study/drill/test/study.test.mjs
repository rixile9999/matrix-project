// node --test drill/test/study.test.mjs  (spawns study/drill.mjs against a temp study dir on port 4613)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultPolicy } from '../core/policy.mjs';
import { nextNoteReview, studyCardStates } from '../../memorization.mjs';

const launcher = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'drill.mjs');
const PORT = 4613, BASE = `http://127.0.0.1:${PORT}`;
const jl = (xs) => xs.map((x) => JSON.stringify(x)).join('\n') + '\n';
const act = (field, chunk) => ({ at: '2026-11-01T09:00:00+09:00', field, id: null, parent: null, depth: null, event: 'activated', chunk });
const card = (n, title, code) => `### ${n} ${title}\n\`\`\`scala\n${code}\n\`\`\`\n\n`;
const write = (dir, rel, text) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };

const makeDir = () => {
	const dir = mkdtempSync(join(tmpdir(), 'drill-study-'));
	write(dir, 'alpha/core/adv.md', `---\nchunk: adv\nneeds: [base]\n---\n${card(1, 'a1', 'adv1')}`);
	write(dir, 'alpha/core/base.md', `---\nchunk: base\nneeds: []\n---\n${card(1, 'b1', 'base1')}${card(2, 'b2', 'base2')}`);
	write(dir, 'beta/core/x.md', `---\nchunk: x\nneeds: []\n---\n${card(1, 'x1', 'x1()')}`);
	// ghost has no file; adv is activated twice; "other" is not an activation
	write(dir, 'log.jsonl', jl([act('alpha', 'adv'), act('beta', 'x'), act('alpha', 'ghost'), act('alpha', 'base'), act('alpha', 'adv'), { at: '2026-11-02T09:00:00+09:00', field: 'alpha', id: 'p001', parent: null, depth: 0, event: 'posed' }]));
	return dir;
};
const withLauncher = async (dir, fn, today = '2026-12-01') => {
	const p = spawn(process.execPath, [launcher, '--dir', dir, '--port', String(PORT), '--now', today], { stdio: ['ignore', 'pipe', 'inherit'] });
	await new Promise((ok, no) => { p.stdout.on('data', (d) => /http:\/\//.test(String(d)) && ok()); p.on('exit', () => no(new Error('launcher exited'))); });
	try { return await fn(); } finally { p.kill(); await new Promise((r) => p.once('exit', r)); }
};

test('launcher: activated events become sets (activation order, needs first), stamp, recall file, STATS.md refreshed', () => {
	const dir = makeDir();
	return withLauncher(dir, async () => {
		const s = await (await fetch(`${BASE}/api/session`)).json();
		assert.deepEqual(s.cards.map((c) => c.id), ['beta/x.1', 'alpha/base.1', 'alpha/base.2', 'alpha/adv.1']);
		assert.deepEqual([s.cards[1].set, s.cards[1].format, s.cards[1].lang], ['alpha/base', 'code', '']);

		const r = await fetch(`${BASE}/api/session`, { method: 'POST', body: JSON.stringify({
			startedAt: '2026-12-01T11:55:00', endedAt: '2026-12-01T12:05:00', secPerLine: 7,
			attempts: [{ card: 'alpha/base.1', ok: 1, ms: 4000, auto: true, answer: 'base1' }, { card: 'beta/x.1', ok: 0, ms: 8000, auto: false, answer: 'nope' }]
		}) });
		assert.equal(r.status, 200);

		const added = readFileSync(join(dir, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.event === 'drilled');
		assert.equal(added.length, 2);
		assert.deepEqual(added.map((e) => [e.field, e.id, e.parent, e.depth, e.set]), [['alpha', null, null, null, 'alpha/base'], ['beta', null, null, null, 'beta/x']]);
		assert.deepEqual(added[0].results, { 1: [1] });
		assert.deepEqual(added[0].attempts, [{ n: 1, ok: 1, ms: 4000, shownMs: null, over: false, auto: true, judge: 'auto' }]);
		assert.ok(!readFileSync(join(dir, 'log.jsonl'), 'utf8').includes('nope'));

		assert.match(readFileSync(join(dir, 'recall', '2026-12-01.drill.md'), 'utf8'), /### beta\/x\.1 · 틀림 · self\n```\nnope\n```/);
		const stats = readFileSync(join(dir, 'STATS.md'), 'utf8');
		assert.match(stats, /## 암기 추이[\s\S]*\| 2026-12-01 \| 2 \| 50% \| 6\.0 \| 0 \|/);
		assert.match(stats, /\| alpha\/base \| 2 \| 2 \| 0 \| 0 \| 0 \|/);
		assert.match(stats, /\| alpha\/ghost \| 파일 없음 /);
		assert.ok(!existsSync(join(dir, 'recall', '2026-12-01.md')));
	});
});

test('launcher: a chunk activated while running shows up without a restart', () => {
	const dir = makeDir();
	return withLauncher(dir, async () => {
		write(dir, 'beta/core/y.md', `---\nchunk: y\n---\n${card(1, 'y1', 'y()')}`);
		writeFileSync(join(dir, 'log.jsonl'), readFileSync(join(dir, 'log.jsonl'), 'utf8') + jl([act('beta', 'y')]));
		assert.ok((await (await fetch(`${BASE}/api/session`)).json()).cards.some((c) => c.id === 'beta/y.1'));
	});
});

test('FSRS uses the first recall of the day and grades a partially recalled note as Hard', () => {
	const learn = { at: '2026-01-01T00:30:00+09:00', event: 'drilled', set: 'alpha/base', results: { 1: [1, 1, 1], 2: [1] } };
	const review = { ...learn, at: '2026-01-02T00:30:00+09:00', results: { 1: [0, 1] } };
	const retry = { ...review, at: '2026-01-02T12:00:00+09:00', results: { 1: [1] } };
	const states = studyCardStates([learn, review, retry], defaultPolicy);
	assert.deepEqual(states.get('alpha/base.1'), { stage: 0, due: '2026-01-03' });
	assert.deepEqual(states.get('alpha/base.2'), { stage: -1, due: null });
	assert.equal(nextNoteReview('2026-01-01', []), '2026-01-02');
	const recall = { at: review.at, asked: 2 };
	assert.deepEqual([2, 1, 0].map((missed) => nextNoteReview('2026-01-01', [{ ...recall, missed }])), ['2026-01-03', '2026-01-04', '2026-01-05']);
});

test('launcher: an old carved card returns on its FSRS date; stats replay old note grades', () => {
	const dir = makeDir();
	const dates = ['2026-01-01', '2026-01-02', '2026-01-05', '2026-01-12', '2026-01-28', '2026-03-04'];
	const drills = dates.map((date, i) => ({ at: `${date}T00:30:00+09:00`, event: 'drilled', set: 'alpha/base', results: { 1: i ? [1] : [1, 1, 1] } }));
	const note = { event: 'recalled', note: '2026-06-06', asked: 2, missed: 1, next: null };
	const retry = { ...note, at: '2026-06-07T12:00:00+09:00', missed: 0 };
	const logPath = join(dir, 'log.jsonl');
	const activation = { ...act('alpha', 'base'), at: '2025-12-31T09:00:00+09:00' };
	writeFileSync(logPath, jl([activation, ...drills, { ...note, at: '2026-06-07T00:30:00+09:00' }, retry]));
	return withLauncher(dir, async () => {
		const session = await (await fetch(`${BASE}/api/session`)).json();
		assert.equal(session.carved, 1);
        const catalogue = await (await fetch(`${BASE}/api/sets`)).json();
        assert.equal(catalogue.schedule, 'FSRS');
        assert.equal(catalogue.summary.carved, 1);
        assert.equal(catalogue.summary.due, 1);
        assert.equal(catalogue.sets[0].cards[0].due, studyCardStates(drills, defaultPolicy).get('alpha/base.1').due);

		assert.deepEqual(session.cards.map((c) => [c.id, c.kind]), [['alpha/base.1', 'review'], ['alpha/base.2', 'new']]);

		const endedAt = '2026-06-08T12:00:00';
		const save = (tries) => fetch(`${BASE}/api/session`, { method: 'POST', body: JSON.stringify({
			startedAt: endedAt, endedAt, attempts: tries.map((ok) => ({ card: 'alpha/base.1', ok, ms: 1000 }))
		}) });
		assert.equal((await save([0, 1])).status, 200);
		assert.equal((await save([1])).status, 200);
		const after = await (await fetch(`${BASE}/api/session`)).json();
		assert.equal(after.carved, 1);
		assert.ok(!after.cards.some((c) => c.id === 'alpha/base.1'));
		assert.match(readFileSync(join(dir, 'STATS.md'), 'utf8'), /\| 2026-06-06 \| 2 \| 0\/2 \| 2026-06-09 \| 대기 \|/);
		const reviews = readFileSync(logPath, 'utf8').trim().split('\n').map(JSON.parse);
		assert.deepEqual(reviews.slice(1, 1 + dates.length), drills);
		assert.deepEqual(reviews.slice(-2).map((e) => e.results), [{ 1: [0, 1] }, { 1: [1] }]);
	}, '2026-06-08');
});
