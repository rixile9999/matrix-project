// node --test drill/test/save-properties.test.mjs
// Black-box property test of the drill save path (rules S1-S7) on seeded random operation sequences.
// SEEDS=<count> SEED0=<first seed> override the default 60 sequences; a failing sequence is shrunk and printed with its seed.
import { test } from 'node:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startDrill } from '../index.mjs';

const SEQUENCES = Number(process.env.SEEDS ?? 60);
const SEED0 = Number(process.env.SEED0 ?? 1);
const MAX_OPS = 25;
const SETS = [
	{ id: 'f/a', cards: [1, 2, 3].map((n) => ({ n, title: `A${n}`, prompt: '', code: `val a = ${n}` })) },
	{ id: 'f/b', cards: [1, 2, 3].map((n) => ({ n, title: `B${n}`, prompt: '', code: `val b = ${n}` })) }
];

// ---------- seeded generator ----------
const mulberry32 = (a) => () => {
	a |= 0; a = (a + 0x6d2b79f5) | 0;
	let t = Math.imul(a ^ (a >>> 15), 1 | a);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const uuid4 = (rnd) => {
	const h = (n) => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join('');
	return `${h(8)}-${h(4)}-4${h(3)}-${'89ab'[Math.floor(rnd() * 4)]}${h(3)}-${h(12)}`;
};

// ---------- operation generation (pure data, state independent so a sequence can be shrunk) ----------
const genOps = (rnd) => {
	const ri = (n) => Math.floor(rnd() * n);
	const len = 8 + ri(MAX_OPS - 7);
	return Array.from({ length: len }, () => {
		const x = rnd();
		const s = ri(3);
		if (x < 0.42) return { t: 'progress', s, kind: ['rise', 'rise', 'repeat', 'lower'][ri(4)], grow: ['add', 'add', 'change', 'keep'][ri(4)], k: 1 + ri(2), day: 1 + ri(2) };
		if (x < 0.62) return { t: 'final', s, kind: ['accept', 'retry', 'conflict'][ri(3)], k: 1 + ri(2), day: 1 + ri(2) };
		if (x < 0.74) return { t: 'sweepSets' };
		if (x < 0.86) return { t: 'sweepSession' };
		return { t: 'restart' };
	});
};
const showOp = (o) => Object.entries(o).map(([k, v]) => (k === 't' ? v : `${k}=${v}`)).join(' ');

// ---------- helpers ----------
const iso = (day, minute) => new Date(2026, 10, day, 12, minute).toISOString();
const dateLabel = (isoText) => {
	const d = new Date(isoText);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const readLog = (logPath) => (existsSync(logPath) ? readFileSync(logPath, 'utf8') : '');
const readAnswers = (dir) => {
	const out = {};
	if (!existsSync(dir)) return out;
	for (const f of readdirSync(dir)) if (f.endsWith('.drill.md')) out[f] = readFileSync(join(dir, f), 'utf8');
	return out;
};
const setOf = (card) => card.slice(0, card.lastIndexOf('.'));
const nOf = (card) => Number(card.slice(card.lastIndexOf('.') + 1));
const token = (a) => a.answer;
const fail = (msg) => { throw new Error(msg); };
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

// ---------- one run of an operation list ----------
const runOps = async (seed, ops) => {
	const rnd = mulberry32(seed * 7919 + 13);
	const dir = mkdtempSync(join(tmpdir(), 'drill-save-'));
	const logPath = join(dir, 'log.jsonl');
	const answersDir = join(dir, 'answers');
	const start = () => startDrill({ sets: SETS, logPath, answersDir, port: 0, grader: { cmd: '/nonexistent/grader' } });
	let server = await start();
	// model of what must be in the files
	const sess = [0, 1, 2].map((i) => ({ i, id: uuid4(rnd), status: 'open', how: null, seq: -1, snap: null, snapAt: null, counter: 0, finalText: null, closing: null, closingAt: null }));
	const ghosts = new Set();
	let prevLog = '';
	const attempt = (s) => {
		const c = ++s.counter;
		const ok = rnd() < 0.5 ? 1 : 0;
		const judge = ['auto', 'agent', 'self'][Math.floor(rnd() * 3)];
		const set = SETS[Math.floor(rnd() * 2)].id;
		return { card: `${set}.${1 + Math.floor(rnd() * 3)}`, ok, judge, auto: judge === 'auto', answer: `ans[${s.i}.${c}]`, reason: ok ? '' : `why ${s.i}.${c}`, ms: 1000 + c, shownMs: 2000, over: false };
	};
	const flipOne = (list, idx) => list.map((a, j) => (j === idx % list.length ? { ...a, ok: a.ok ? 0 : 1, changed: true } : a));
	const post = async (path, body) => {
		const r = await fetch(`${server.url}${path}`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
		let json = null; try { json = await r.json(); } catch { /* not json */ }
		return { status: r.status, json };
	};
	const progressBody = (s, seq, attempts, day) => ({ sessionId: s.id, seq, startedAt: iso(day, 0), at: iso(day, 10 + seq), secPerLine: 8, attempts });
	const finalBody = (s, attempts, day) => ({ sessionId: s.id, startedAt: iso(day, 0), endedAt: iso(day, 50), secPerLine: 8, attempts });
	const files = () => ({ log: readLog(logPath), answers: readAnswers(answersDir) });
	const unchanged = (before, what) => {
		const after = files();
		if (before.log !== after.log) fail(`S3/S4: ${what} changed log.jsonl`);
		if (!same(before.answers, after.answers)) fail(`S3/S4: ${what} changed the answers file`);
	};
	const sweepAll = () => {
		for (const s of sess) if (s.status === 'open' && s.snap) { s.status = 'closed'; s.how = 'sweep'; s.closing = s.snap; s.closingAt = s.snapAt; }
	};

	const exec = async (op) => {
		const s = sess[op.s ?? 0];
		if (op.t === 'progress') {
			const before = files();
			if (s.status === 'closed') {
				const a = attempt(s); ghosts.add(token(a));
				const r = await post('/api/session/progress', progressBody(s, s.seq + 1 + (op.k ?? 1), [...(s.closing ?? []), a], op.day));
				if (r.status !== 200 || r.json?.ok !== true || r.json?.closed !== true) fail(`S3: post after close answered ${r.status} ${JSON.stringify(r.json)}`);
				unchanged(before, 'a progress post after close');
				return;
			}
			let seq; let stale = false;
			if (s.seq < 0 || op.kind === 'rise') seq = s.seq + 1 + (op.k - 1);
			else if (op.kind === 'repeat') { seq = s.seq; stale = true; } else { seq = Math.max(0, s.seq - op.k); stale = true; }
			if (seq <= s.seq) stale = true;
			let attempts;
			if (stale) {
				const a = attempt(s); ghosts.add(token(a));
				attempts = [...(s.snap ?? []), a];
			} else if (!s.snap || op.grow === 'add') attempts = [...(s.snap ?? []), ...Array.from({ length: op.k }, () => attempt(s))];
			else if (op.grow === 'change') attempts = flipOne(s.snap, op.k);
			else attempts = s.snap;
			const r = await post('/api/session/progress', progressBody(s, seq, attempts, op.day));
			if (stale) {
				if (r.status !== 200 || r.json?.ok !== true || r.json?.stale !== true) fail(`S3: stale post (seq ${seq}, stored ${s.seq}) answered ${r.status} ${JSON.stringify(r.json)}`);
				unchanged(before, 'a stale progress post');
			} else {
				if (r.status !== 200 || r.json?.ok !== true || r.json?.stale || r.json?.closed) fail(`progress seq ${seq} answered ${r.status} ${JSON.stringify(r.json)}`);
				s.seq = seq; s.snap = attempts; s.snapAt = iso(op.day, 10 + seq);
			}
			return;
		}
		if (op.t === 'final') {
			const before = files();
			const closedNow = s.status === 'closed';
			if (op.kind === 'retry') {
				if (!(closedNow && s.how === 'final')) return;
				const r = await post('/api/session', s.finalText);
				if (r.status !== 200) fail(`S4: repeated final answered ${r.status}`);
				unchanged(before, 'a repeated final save');
				return;
			}
			if (closedNow || op.kind === 'conflict') {
				if (!closedNow) return;
				const a = attempt(s); ghosts.add(token(a));
				const r = await post('/api/session', finalBody(s, [...s.closing, a], op.day));
				if (r.status !== 409) fail(`S4: conflicting final answered ${r.status}`);
				unchanged(before, 'a conflicting final save');
				return;
			}
			const base = s.snap ?? [];
			const attempts = [...(base.length && op.k === 2 ? flipOne(base, op.k) : base), ...Array.from({ length: op.k }, () => attempt(s))];
			const text = JSON.stringify(finalBody(s, attempts, op.day));
			const r = await post('/api/session', text);
			if (r.status !== 200) fail(`final save answered ${r.status} ${JSON.stringify(r.json)}`);
			s.status = 'closed'; s.how = 'final'; s.closing = attempts; s.closingAt = iso(op.day, 50); s.finalText = text;
			return;
		}
		if (op.t === 'sweepSets' || op.t === 'sweepSession') {
			const r = await fetch(`${server.url}${op.t === 'sweepSets' ? '/api/sets' : '/api/session'}`);
			await r.text();
			if (r.status !== 200) fail(`${op.t} answered ${r.status}`);
			sweepAll();
			return;
		}
		if (op.t === 'restart') {
			await server.close();
			server = await start();
			sweepAll();
		}
	};

	const check = () => {
		const { log, answers } = files();
		if (!log.startsWith(prevLog)) fail('S2: the previous log.jsonl content is not a prefix of the current one');
		prevLog = log;
		const lines = log.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return fail(`log.jsonl holds a line that is not JSON: ${l.slice(0, 80)}`); } });
		const allAnswers = Object.values(answers).join('\n');
		for (const g of ghosts) {
			if (log.includes(g)) fail(`S3: text of a stale/late/refused post (${g}) reached log.jsonl`);
			if (allAnswers.includes(g)) fail(`S3/S4: text of a stale/late/refused post (${g}) reached the answers file`);
		}
		for (const s of sess) {
			const mine = lines.filter((l) => l.sessionId === s.id);
			if (s.status !== 'closed') continue;
			// S5
			if (existsSync(join(answersDir, '.sessions', `${s.id}.journal.json`))) fail(`S5: journal of closed session ${s.i} survives`);
			// S1 / S6
			const sets = [...new Set(s.closing.map((a) => setOf(a.card)))];
			if (mine.length !== sets.length) fail(`S1: closed session ${s.i} (${s.how}) has ${mine.length} log lines, expected ${sets.length} (one per set)`);
			for (const set of sets) {
				const ln = mine.filter((l) => l.set === set);
				if (ln.length !== 1) fail(`S1: closed session ${s.i} has ${ln.length} lines for set ${set}`);
				const line = ln[0];
				const exp = s.closing.filter((a) => setOf(a.card) === set);
				const expAttempts = exp.map((a) => ({ n: nOf(a.card), ok: a.ok, ms: a.ms, shownMs: a.shownMs, over: a.over, auto: a.auto, judge: a.judge, changed: !!a.changed }));
				const gotAttempts = (line.attempts ?? []).map((a) => ({ n: a.n, ok: a.ok, ms: a.ms, shownMs: a.shownMs, over: a.over, auto: a.auto, judge: a.judge, changed: !!a.changed }));
				if (!same(expAttempts, gotAttempts)) fail(`S1: session ${s.i} (${s.how}) set ${set}: attempts in the log ${JSON.stringify(gotAttempts)} differ from the closing snapshot ${JSON.stringify(expAttempts)}`);
				const expResults = {};
				for (const a of exp) (expResults[nOf(a.card)] ??= []).push(a.ok);
				if (!same(expResults, line.results)) fail(`S1: session ${s.i} set ${set}: results ${JSON.stringify(line.results)} differ from ${JSON.stringify(expResults)}`);
				if (s.how === 'sweep' && line.unfinished !== true) fail(`S6: session ${s.i} closed by a sweep, line lacks unfinished: true`);
				if (s.how === 'final' && line.unfinished) fail(`S6: session ${s.i} closed by a final save, line has unfinished`);
			}
			// S7
			const day = `${dateLabel(s.closingAt)}.drill.md`;
			for (const a of s.closing) {
				const t = token(a);
				const where = Object.entries(answers).map(([f, text]) => [f, text.split(t).length - 1]).filter(([, c]) => c > 0);
				const total = where.reduce((n, [, c]) => n + c, 0);
				if (total !== 1 || where[0][0] !== day) fail(`S7: answer ${t} of session ${s.i} (${s.how}) appears ${JSON.stringify(where)} times, expected once in ${day}`);
				const text = answers[day];
				const head = `### ${a.card} · ${a.ok ? '맞음' : '틀림'} · ${a.judge}${a.changed ? ' · 수정' : ''}`;
				const at = text.indexOf(t);
				const blockStart = text.lastIndexOf('### ', at);
				const block = text.slice(blockStart, at);
				if (!block.startsWith(head)) fail(`S7: block of ${t} starts with ${JSON.stringify(block.split('\n')[0])}, expected ${JSON.stringify(head)}`);
			}
		}
	};

	try {
		for (let i = 0; i < ops.length; i++) {
			try { await exec(ops[i]); check(); } catch (e) { e.message = `after op ${i + 1} (${showOp(ops[i])}): ${e.message}`; throw e; }
		}
	} finally {
		await server.close().catch(() => {});
		rmSync(dir, { recursive: true, force: true });
	}
};

const tryRun = async (seed, ops) => { try { await runOps(seed, ops); return null; } catch (e) { return e; } };

const shrink = async (seed, ops, err) => {
	let cur = ops, e = err, changed = true;
	while (changed) {
		changed = false;
		for (let i = 0; i < cur.length; i++) {
			const cand = cur.slice(0, i).concat(cur.slice(i + 1));
			const e2 = await tryRun(seed, cand);
			if (e2) { cur = cand; e = e2; changed = true; i--; }
		}
	}
	return { ops: cur, err: e };
};

test(`save path: S1-S7 on ${SEQUENCES} generated sequences`, async () => {
	const findings = [];
	for (let k = 0; k < SEQUENCES; k++) {
		const seed = SEED0 + k;
		const ops = genOps(mulberry32(seed));
		const err = await tryRun(seed, ops);
		if (err) {
			const small = await shrink(seed, ops, err);
			findings.push(`seed ${seed}: ${small.err.message}\n    ops: ${small.ops.map(showOp).join(' | ')}`);
			if (findings.length >= 3) break;
		}
	}
	if (findings.length) throw new Error(`${findings.length} failing sequence(s)\n  ${findings.join('\n  ')}`);
});
