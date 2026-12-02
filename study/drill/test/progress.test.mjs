// node --test drill/test/progress.test.mjs  (startDrill on a free port with temp dirs; the grader is never called)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startDrill } from '../index.mjs';
import { progressDecision } from '../core/progress.mjs';

const SET = { id: 'alpha/base', cards: [1, 2, 3].map((n) => ({ n, title: `t${n}`, prompt: '', code: `c${n}` })) };
const A = '0d6e1c2a-9c5f-4c0e-8d57-0f1c1b9a2e11', B = 'b1c5f7aa-2a3b-4d8e-9f10-5a6b7c8d9e0f';
const NOW = () => new Date(2026, 11, 1, 12, 0, 0);
const at = (m) => new Date(2026, 11, 1, 11, m).toISOString();
const att = (n, ok, extra = {}) => ({ card: `alpha/base.${n}`, ok, judge: 'agent', auto: false, answer: `a${n}`, reason: 'r', ms: 1000, ...extra });
const snap = (sessionId, seq, attempts) => ({ sessionId, seq, startedAt: at(0), at: at(seq + 1), secPerLine: 8, attempts });
const fx = () => { const dir = mkdtempSync(join(tmpdir(), 'drill-progress-')); return { dir, logPath: join(dir, 'log.jsonl'), answersDir: join(dir, 'answers') }; };
const boot = (f, opts = {}) => startDrill({ sets: [SET], logPath: f.logPath, answersDir: f.answersDir, port: 0, now: NOW, grader: { cmd: '/nonexistent/grader' }, ...opts });
const send = (srv, path, body) => fetch(srv.url + path, { method: 'POST', body: JSON.stringify(body) }).then(async (r) => [r.status, await r.json()]);
const progress = (srv, s) => send(srv, '/api/session/progress', s);
const final = (srv, id, attempts) => send(srv, '/api/session', { sessionId: id, startedAt: at(0), endedAt: at(30), secPerLine: 8, attempts });
const log = (f) => (existsSync(f.logPath) ? readFileSync(f.logPath, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const answers = (f) => readdirSync(f.answersDir).filter((n) => n.endsWith('.drill.md')).map((n) => readFileSync(join(f.answersDir, n), 'utf8')).join('');

test('progressDecision: closed beats stale beats store', () => {
	const rows = [[true, null, 0, 'closed'], [true, 3, 9, 'closed'], [false, null, 0, 'store'], [false, 2, 3, 'store'], [false, 2, 2, 'stale'], [false, 2, 1, 'stale']];
	for (const [closed, storedSeq, seq, want] of rows) assert.equal(progressDecision({ closed, storedSeq, seq }), want, JSON.stringify([closed, storedSeq, seq]));
});

test('invariant 1: a restart writes every attempt of an unfinished session exactly once, however many snapshots came', async () => {
	const f = fx();
	let srv = await boot(f);
	assert.deepEqual((await progress(srv, snap(A, 0, [att(1, 1)])))[1], { ok: true });
	await progress(srv, snap(A, 1, [att(1, 1), att(2, 0, { changed: true })]));
	await progress(srv, snap(A, 2, [att(1, 1), att(2, 1, { changed: true }), att(3, 1)]));
	await srv.close();
	assert.equal(log(f).length, 0);
	for (let i = 0; i < 2; i++) { srv = await boot(f); await srv.close(); } // a second restart adds nothing
	const lines = log(f);
	assert.equal(lines.length, 1);
	assert.equal(lines[0].unfinished, true);
	assert.equal(lines[0].asked, 3);
	assert.deepEqual(lines[0].attempts.map((a) => a.changed), [undefined, true, undefined]);
	assert.equal(answers(f).match(/### alpha\/base\./g).length, 3);
	assert.match(answers(f), /· agent · 수정/);
});

test('invariant 2: progress followed by the final save writes what the final save alone writes', async () => {
	const withProgress = fx(), alone = fx(), attempts = [att(1, 1), att(2, 0)];
	for (const [f, snaps] of [[withProgress, true], [alone, false]]) {
		const srv = await boot(f);
		if (snaps) { await progress(srv, snap(A, 0, [att(1, 1)])); await progress(srv, snap(A, 1, attempts)); }
		assert.equal((await final(srv, A, attempts))[0], 200);
		await srv.close();
		const again = await boot(f); await again.close(); // nothing left to sweep
	}
	assert.deepEqual(log(withProgress), log(alone));
	assert.equal(answers(withProgress), answers(alone));
	assert.equal(log(withProgress).length, 1);
	assert.equal(log(withProgress)[0].unfinished, undefined);
	assert.deepEqual(readdirSync(join(withProgress.answersDir, '.sessions')).filter((n) => n.includes('journal')), []);
});

test('invariant 3: a lower or equal seq never replaces a newer snapshot; a closed session ignores posts', async () => {
	const f = fx(), srv = await boot(f);
	await progress(srv, snap(A, 5, [att(1, 1), att(2, 1)]));
	assert.deepEqual((await progress(srv, snap(A, 5, [att(1, 0)])))[1], { ok: true, stale: true });
	assert.deepEqual((await progress(srv, snap(A, 4, [att(1, 0)])))[1], { ok: true, stale: true });
	await progress(srv, snap(B, 0, [att(3, 1)]));
	assert.equal((await progress(srv, { ...snap(A, 6, []), attempts: [{ card: 'bad' }] }))[0], 400);
	await srv.close();
	const again = await boot(f);
	assert.deepEqual(log(f).map((l) => l.asked).sort(), [1, 2]); // A kept its seq-5 snapshot of two attempts; B written too
	assert.deepEqual((await progress(again, snap(A, 9, [att(1, 0)])))[1], { ok: true, closed: true });
	assert.equal(log(f).length, 2);
	await again.close();
});

test('an unfinished session swept while another tab lists the cards: its later final save is refused, once-only onSessionEnd', async () => {
	const f = fx();
	let ended = 0;
	const srv = await boot(f, { onSessionEnd: async () => { ended++; } });
	await progress(srv, snap(A, 0, [att(1, 1)]));
	await progress(srv, snap(B, 0, [att(2, 1)]));
	assert.equal((await fetch(srv.url + '/api/sets')).status, 200);
	assert.equal(ended, 1);
	assert.equal(log(f).length, 2);
	assert.equal((await final(srv, A, [att(1, 1), att(3, 1)]))[0], 409);
	await srv.close();
});

test('parsed sets and eventOf: an in-memory set is served, and every written line passes through eventOf', async () => {
	const f = fx();
	const srv = await boot(f, { sets: [{ id: 'notes/2026-11-30', needs: [], lang: 'scala', format: 'code', cards: [{ n: 1, title: 'x', prompt: 'p', code: 'val x = 1' }] }, SET], eventOf: (l) => ({ ...l, tagged: l.set }) });
	const s = await (await fetch(srv.url + '/api/session')).json();
	assert.deepEqual(s.cards.map((c) => [c.id, c.lang, c.code]).slice(0, 1), [['notes/2026-11-30.1', 'scala', 'val x = 1']]);
	await final(srv, A, [{ ...att(1, 1) }, { ...att(1, 1), card: 'notes/2026-11-30.1' }]);
	assert.deepEqual(log(f).map((l) => [l.set, l.tagged]), [['alpha/base', 'alpha/base'], ['notes/2026-11-30', 'notes/2026-11-30']]);
	await progress(srv, snap(B, 0, [att(2, 1)]));
	await srv.close();
	await (await boot(f, { eventOf: (l) => ({ ...l, tagged: 'sweep' }) })).close();
	assert.equal(log(f).at(-1).tagged, 'sweep');
});
