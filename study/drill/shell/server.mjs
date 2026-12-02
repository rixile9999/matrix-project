// The HTTP server: gather inputs, call core, perform the returned writes.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultPolicy } from '../core/policy.mjs';
import { cardIndex, selectSets } from '../core/set.mjs';
import { buildCatalogue } from '../core/catalogue.mjs';
import { buildSession } from '../core/plan.mjs';
import { parseProgressBody } from '../core/progress.mjs';
import { history, parseSessionBody, recordSession, todayRow } from '../core/record.mjs';
import { cardStates, carvedCount } from '../core/schedule.mjs';
import { parseGradeBody, shortCircuit } from '../core/grade.mjs';
import { appendAnswers, appendLines, loadSets, readEvents } from './files.mjs';
import { saveOnce } from './save.mjs';
import { removeJournal, storeProgress, sweepJournals } from './journal.mjs';
import { runGrader } from './grader.mjs';
import { localIso, ymd } from './time.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
const text = (res, code, body) => send(res, code, body, 'text/plain; charset=utf-8');
const send = (res, code, body, type = 'application/json; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', connection: 'close' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const bad = (msg) => Object.assign(new Error(msg), { bad: true });
const unwrap = (r) => { if (r.error) throw bad(r.error); return r.value; };

const readBody = (req, max) => new Promise((ok, no) => { // an oversized body is drained, then refused with 413
	const parts = []; let n = 0;
	req.on('data', (c) => { n += c.length; if (n <= max) parts.push(c); });
	req.on('end', () => (n > max ? no(Object.assign(new Error('too large'), { code: 413 })) : ok(Buffer.concat(parts).toString('utf8'))));
	req.on('error', no);
});
const readJson = async (req, max) => { const raw = await readBody(req, max); try { return JSON.parse(raw); } catch { throw bad('JSON이 아닙니다'); } };

// "/" and anything else under web/; "/core/<file>.mjs" under core/. Everything else, and any escape, is 404.
const serveStatic = (res, rawPath, webDir) => {
	let p;
	try { p = decodeURIComponent(rawPath); } catch { return text(res, 404, 'Not found'); }
	const inCore = p.startsWith('/core/'), base = inCore ? join(root, 'core') : webDir;
	const file = resolve(base, `.${inCore ? p.slice('/core'.length) : p === '/' ? '/index.html' : p}`);
	if (p.includes('\0') || !file.startsWith(base + sep) || !existsSync(file) || !statSync(file).isFile() || (inCore && extname(file) !== '.mjs')) return text(res, 404, 'Not found');
	send(res, 200, readFileSync(file), types[extname(file)] ?? 'application/octet-stream');
};

export const startDrill = async ({
	sets, logPath, answersDir, port = 4610, host = '127.0.0.1', policy = defaultPolicy,
	schedule = cardStates, scheduleLabel = "Review schedule",
	grader = {}, now = () => new Date(), stamp = () => ({}), onSessionEnd = async () => {}, eventOf = (line) => line, webDir = join(root, 'web'), extraRoute = async () => false
}) => {
	const g = { cmd: 'claude', timeoutMs: 15000, promptPath: join(root, 'grader.md'), ...grader };
	const prompt = readFileSync(g.promptPath, 'utf8');
	const today = () => ymd(now()), refs = () => (typeof sets === 'function' ? sets() : sets); // sets: array or function, re-evaluated per request
	// Closes every journal still open (a session that was never finished); onSessionEnd runs once if anything was written.
	const sweep = async () => {
		if (!sweepJournals({ logPath, answersDir, policy, stamp, eventOf })) return;
		try { await onSessionEnd(); } catch { /* not fatal */ }
	};
	await sweep();
	const server = createServer(async (req, res) => {
		const path = (req.url ?? '/').split('?')[0];
		try {
            if (await extraRoute(req, res)) return;
			if (path === '/api/sets') {
                if (req.method !== 'GET') return send(res, 405, { error: 'method' });
                await sweep();
                const catalogue = buildCatalogue({ sets: loadSets(refs()), states: schedule(readEvents(logPath), policy), today: today(), policy });
                return send(res, 200, { ...catalogue, schedule: scheduleLabel });
            }
            if (path === '/api/session') {
				if (req.method === 'GET') {
                    await sweep();
                    const query = new URL(req.url, 'http://localhost').searchParams;
                    const selected = query.has('set') ? query.getAll('set') : null;
                    const chosen = unwrap(selectSets(loadSets(refs()), selected));
                    return send(res, 200, buildSession({ sets: chosen, events: readEvents(logPath), today: today(), policy, schedule }));
                }
				if (req.method !== 'POST') return send(res, 405, { error: 'method' });
				const raw = await readJson(req, 1_048_576);
				const body = unwrap(parseSessionBody(raw));
				if (body.attempts.length) {
					const rec = recordSession({ body, events: readEvents(logPath), at: localIso(new Date(body.endedAt)), policy, stamp });
					rec.lines = rec.lines.map(eventOf);
					if (raw.sessionId !== undefined) saveOnce({ sessionId: raw.sessionId, body, rec, logPath, answersDir, date: ymd(new Date(body.endedAt)) });
                    else { appendLines(logPath, rec.lines); appendAnswers(answersDir, today(), rec.answers); }
					try { await onSessionEnd(); } catch { /* not fatal */ }
				}
				removeJournal(answersDir, raw.sessionId); // the final body wins over any journal
				const events = readEvents(logPath);
				return send(res, 200, { ok: true, today: todayRow(history(events), today()), carved: carvedCount(schedule(events, policy), policy) });
			}
			if (path === '/api/session/progress') {
				if (req.method !== 'POST') return send(res, 405, { error: 'method' });
				const decision = storeProgress(answersDir, unwrap(parseProgressBody(await readJson(req, 1_048_576))));
				return send(res, 200, decision === 'store' ? { ok: true } : { ok: true, [decision === 'stale' ? 'stale' : 'closed']: true });
			}
			if (path === '/api/grade') {
				if (req.method !== 'POST') return send(res, 405, { error: 'method' });
				const b = unwrap(parseGradeBody(await readJson(req, 102_400)));
				const card = cardIndex(loadSets(refs())).get(b.card);
				if (!card) return send(res, 404, { error: 'card' });
				const quick = shortCircuit(card, b.answer);
				if (quick) return send(res, 200, { ...quick, auto: true });
				try { return send(res, 200, await runGrader(g, prompt, card, b.answer)); } catch { return send(res, 503, { error: 'grader' }); }
			}
			if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'Method not allowed');
			serveStatic(res, path === '/learn' ? '/' : path, webDir);
		} catch (e) {
			if (e.bad) send(res, 400, { error: e.message });
			else if (e.code === 409) send(res, 409, { error: e.message });
			else if (e.code === 413) send(res, 413, { error: '본문이 너무 큽니다' });
			else send(res, 500, { error: String(e.message ?? e) });
		}
	});
	await new Promise((ok, no) => { server.once('error', no); server.listen(port, host, ok); });
	const url = `http://${host}:${server.address().port}`;
	extraRoute.start?.();
	return { url, close: async () => { await extraRoute.close?.(); await new Promise((ok) => { server.close(ok); server.closeIdleConnections?.(); }); } };
};
