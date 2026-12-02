// node --test frontend/test/wire.test.mjs
// Wire rule: every request body a session of the real client can produce is accepted by the real server and recorded as it was sent.
// The client side is dumped by `node frontend/properties.mjs --wire <dir> --walks 150` (sets.json + bodies.jsonl).
// WIRE_DUMP=<dir> uses an existing dump instead of running the command (for developing this test).
import { test } from 'node:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDrill } from '../../drill/index.mjs';

const studyRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const setOf = (card) => card.slice(0, card.lastIndexOf('.'));
const nOf = (card) => Number(card.slice(card.lastIndexOf('.') + 1));
const shape = (a) => ({ ok: a.ok, judge: a.judge, auto: a.auto, ms: a.ms, shownMs: a.shownMs, over: a.over, changed: !!a.changed });

const loadDump = (dir) => {
	const setsFile = join(dir, 'sets.json'), bodiesFile = join(dir, 'bodies.jsonl');
	if (!existsSync(setsFile) || !existsSync(bodiesFile)) throw new Error(`the wire dump in ${dir} lacks sets.json or bodies.jsonl`);
	const sets = JSON.parse(readFileSync(setsFile, 'utf8'));
	const bodies = readFileSync(bodiesFile, 'utf8').split('\n').filter((l) => l.trim()).map((l, i) => {
		try { return JSON.parse(l); } catch { throw new Error(`bodies.jsonl line ${i + 1} is not JSON`); }
	});
	if (!sets.length || !bodies.length) throw new Error('the wire dump is empty (no sets or no bodies)');
	return { sets, bodies };
};

test('wire: every body the client sends is accepted and recorded as sent', async () => {
	const work = mkdtempSync(join(tmpdir(), 'drill-wire-'));
	let server;
	try {
		let dumpDir = process.env.WIRE_DUMP;
		if (!dumpDir) {
			dumpDir = join(work, 'dump');
			const r = spawnSync(process.execPath, ['frontend/properties.mjs', '--wire', dumpDir, '--walks', '150'], { cwd: studyRoot, encoding: 'utf8' });
			if (r.status !== 0) throw new Error(`frontend/properties.mjs --wire exited with ${r.status}${r.error ? ` (${r.error.message})` : ''}\n${(r.stdout ?? '') + (r.stderr ?? '')}`.slice(0, 4000));
		}
		const { sets, bodies } = loadDump(dumpDir);
		const known = new Set(sets.flatMap((s) => s.cards.map((c) => `${s.id}.${c.n}`)));

		const logPath = join(work, 'log.jsonl'), answersDir = join(work, 'answers');
		server = await startDrill({ sets, logPath, answersDir, port: 0, grader: { cmd: '/nonexistent/grader' } });

		const sessions = new Map(); // id -> { last, final, posts }
		for (const [i, { session, kind, body }] of bodies.entries()) {
			const where = `body ${i + 1} (${kind}, session ${session})`;
			if (kind !== 'progress' && kind !== 'final') throw new Error(`${where}: unknown kind`);
			const st = sessions.get(session) ?? { last: null, final: false, posts: 0 };
			if (st.final) throw new Error(`${where}: dump has a body after the final one`);
			for (const a of body.attempts ?? []) if (!known.has(a.card)) throw new Error(`${where}: card ${a.card} is not in sets.json`);
			const res = await fetch(`${server.url}${kind === 'progress' ? '/api/session/progress' : '/api/session'}`, { method: 'POST', body: JSON.stringify(body) });
			let json = null; try { json = await res.json(); } catch { /* not json */ }
			if (res.status !== 200 || json?.ok !== true) throw new Error(`${where} answered ${res.status} ${JSON.stringify(json)}; body ${JSON.stringify(body).slice(0, 600)}`);
			if (kind === 'progress' && (json.stale || json.closed)) throw new Error(`${where} answered ${JSON.stringify(json)} (a rising seq must be accepted)`);
			sessions.set(session, { last: body, final: kind === 'final', posts: st.posts + 1 });
		}

		// sessions without a final save are closed by a sweep
		const sweep = await fetch(`${server.url}/api/sets`);
		await sweep.text();
		if (sweep.status !== 200) throw new Error(`GET /api/sets answered ${sweep.status}`);

		const lines = (existsSync(logPath) ? readFileSync(logPath, 'utf8') : '').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
		const answers = existsSync(answersDir) ? readdirSync(answersDir).filter((f) => f.endsWith('.drill.md')).map((f) => readFileSync(join(answersDir, f), 'utf8')).join('\n') : '';

		for (const [id, { last, final }] of sessions) {
			const attempts = last.attempts ?? [];
			const mine = lines.filter((l) => l.sessionId === id);
			const setIds = [...new Set(attempts.map((a) => setOf(a.card)))];
			if (mine.length !== setIds.length) throw new Error(`session ${id} (${final ? 'final' : 'swept'}): ${mine.length} log lines, expected ${setIds.length} (one per set)`);
			for (const set of setIds) {
				const ln = mine.filter((l) => l.set === set);
				if (ln.length !== 1) throw new Error(`session ${id}: ${ln.length} log lines for set ${set}`);
				const line = ln[0];
				const sent = attempts.filter((a) => setOf(a.card) === set);
				const expA = sent.map((a) => ({ n: nOf(a.card), ...shape(a) }));
				const gotA = (line.attempts ?? []).map((a) => ({ n: a.n, ...shape(a) }));
				if (!same(expA, gotA)) throw new Error(`session ${id} set ${set}: log attempts differ from the last body\n  sent ${JSON.stringify(expA)}\n  log  ${JSON.stringify(gotA)}`);
				const expR = {};
				for (const a of sent) (expR[nOf(a.card)] ??= []).push(a.ok);
				if (!same(expR, line.results)) throw new Error(`session ${id} set ${set}: results ${JSON.stringify(line.results)} are not consistent with the attempts ${JSON.stringify(expR)}`);
				if (final && line.unfinished) throw new Error(`session ${id}: a finished session's line is marked unfinished`);
				if (!final && line.unfinished !== true) throw new Error(`session ${id}: a swept session's line lacks unfinished: true`);
			}
			for (const a of attempts) {
				const t = (a.answer ?? '').trim();
				if (t && !answers.includes(t)) throw new Error(`session ${id}: answer of ${a.card} was not kept in the answers file: ${JSON.stringify(t.slice(0, 80))}`);
			}
		}
	} finally {
		if (server) await server.close().catch(() => {});
		rmSync(work, { recursive: true, force: true });
	}
});
