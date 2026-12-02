// The book reader: GET /book (page + assets), /api/book (catalogue), /api/book/<book>/<chapter> (Markdown), /book/<book>/figures/<name>.svg.
// POST /api/book/run runs one code block ("predict, then run"): scala-cli in a fresh temp dir, 10 s, 64 KB of output, one run at a time. Nothing is recorded.
// spawnRun merges stdout and stderr, so an `ok` run returns all output as `stdout` and an `error` run returns it as `stderr`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { originAllowed } from '../coach/rules.mjs';
import { spawnRun } from '../coach/grade.mjs';
import { CODE_LIMIT, OUTPUT_CAP, RUN_TIMEOUT_MS, classifyRun, cleanOutput } from './web/run.mjs';

const web = join(dirname(fileURLToPath(import.meta.url)), 'web');
const ASSETS = { 'reader.js': 'text/javascript; charset=utf-8', 'run.mjs': 'text/javascript; charset=utf-8', 'reader.css': 'text/css; charset=utf-8' };
export const SCALA_ARGS = ['run', '--scala', '3.3.8', 'm.scala'];

// Pure decisions
export const validBook = (id) => /^[a-z0-9-]+$/.test(id ?? '');
export const validChapter = (id) => /^(ch\d\d|prologue|epilogue)$/.test(id ?? '');
export const validFigure = (name) => /^[a-z0-9-]+\.svg$/.test(name ?? '');
const rank = (id) => (id === 'prologue' ? -1 : id === 'epilogue' ? 1e9 : Number(id.slice(2)));
// File names in a book directory -> chapter ids in reading order (OUTLINE.md, BIBLE.md and the like are not chapters).
export const chapterIds = (files) => files.flatMap((f) => { const m = /^(.+)\.md$/.exec(f); return m && validChapter(m[1]) ? [m[1]] : []; }).sort((a, b) => rank(a) - rank(b));
export const isBook = (files) => files.some((f) => /^ch\d\d\.md$/.test(f));
export const firstHeading = (md, fallback) => /^#\s+(.+?)\s*$/m.exec(md)?.[1] ?? fallback;
// '/api/book/fp/ch01' -> route; anything not matching the contract -> null (404)
export const route = (path) => {
	if (path === '/book' || path === '/book/') return { kind: 'page' };
	if (path === '/api/book') return { kind: 'list' };
	if (path === '/api/book/run') return { kind: 'run' };
	let m = /^\/book\/([^/]+)$/.exec(path);
	if (m && Object.hasOwn(ASSETS, m[1])) return { kind: 'asset', name: m[1] };
	m = /^\/api\/book\/([^/]+)\/([^/]+)$/.exec(path);
	if (m && validBook(m[1]) && validChapter(m[2])) return { kind: 'chapter', book: m[1], chapter: m[2] };
	m = /^\/book\/([^/]+)\/figures\/([^/]+)$/.exec(path);
	if (m && validBook(m[1]) && validFigure(m[2])) return { kind: 'figure', book: m[1], name: m[2] };
	return null;
};

const send = (res, code, body, type) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
const notFound = (res) => send(res, 404, 'Not found', 'text/plain; charset=utf-8');

// HTTP status and body for a run. `outcome`: {state, output, ms}; `ms` is how long it took.
export const runReply = ({ state, output = '', ms = 0 }) => {
	const text = cleanOutput(output);
	if (state === 'busy') return [429, { state, stdout: '', stderr: '', ms }];
	if (state === 'unavailable') return [503, { state: 'error', stdout: '', stderr: 'scala-cli not found', ms }];
	return [200, { state, stdout: state === 'ok' ? text : '', stderr: state === 'error' ? text : '', ms }];
};

const json = (res, code, body) => send(res, code, JSON.stringify(body), 'application/json; charset=utf-8');
const jsonType = (h) => /^application\/json\s*(;|$)/i.test(h ?? '');
// Whole body as text, or null once it passes `limit` bytes.
const readBody = (req, limit) => new Promise((ok) => {
	const parts = []; let size = 0;
	req.on('data', (c) => { size += c.length; if (size > limit) { parts.length = 0; ok(null); req.removeAllListeners('data'); req.resume(); } else parts.push(c); });
	req.on('end', () => ok(Buffer.concat(parts).toString('utf8')));
	req.on('error', () => ok(null));
});

export function createBookHandler(studyDir, { hosts = [], run = spawnRun } = {}) {
	let running = false;
	// The only side effects of a run: a temp dir with m.scala in it, one child process, the dir removed afterwards.
	const execute = async (code, signal) => {
		const started = Date.now();
		const dir = await mkdtemp(join(tmpdir(), 'study-book-'));
		try {
			await writeFile(join(dir, 'm.scala'), code, { mode: 0o600 });
			const real = await realpath(dir);
			const strip = (t) => String(t ?? '').split(dir).join('.').split(real).join('.');
			let result = null, error = null;
			try { result = await run('scala-cli', SCALA_ARGS, { cwd: dir, signal, timeoutMs: RUN_TIMEOUT_MS, maxBytes: OUTPUT_CAP }); } catch (e) { error = e; }
			const state = classifyRun({ exitCode: result?.code, error });
			const output = error ? (state === 'error' ? (error.message === 'output too large' ? 'output over 64 KB' : String(error.message ?? '')) : '') : result.output;
			return { state, output: strip(output), ms: Date.now() - started };
		} finally { await rm(dir, { recursive: true, force: true }); }
	};
	const runRoute = async (req, res) => {
		if (req.method !== 'POST') return send(res, 405, 'Method not allowed', 'text/plain; charset=utf-8');
		if (!jsonType(req.headers['content-type'])) return send(res, 415, 'Unsupported media type', 'text/plain; charset=utf-8');
		const declared = Number(req.headers['content-length']);
		const big = () => { res.writeHead(413, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', connection: 'close' }); res.end('Payload too large'); };
		if (declared > CODE_LIMIT) { big(); return req.resume(); }
		const body = await readBody(req, CODE_LIMIT);
		if (body === null) return big();
		let code;
		try { code = JSON.parse(body)?.code; } catch { code = undefined; }
		if (typeof code !== 'string' || code.trim() === '') return send(res, 400, 'Bad request', 'text/plain; charset=utf-8');
		if (running) return json(res, ...runReply({ state: 'busy' }));
		running = true;
		const abort = new AbortController();
		res.on('close', () => { if (!res.writableFinished) abort.abort(); }); // the page went away: free the slot
		try { json(res, ...runReply(await execute(code, abort.signal))); }
		catch { json(res, 500, { state: 'error', stdout: '', stderr: 'run failed', ms: 0 }); }
		finally { running = false; }
	};
	const root = join(studyDir, 'book');
	const files = (book) => { try { return readdirSync(join(root, book)); } catch { return []; } };
	const books = () => { try { return readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && validBook(d.name) && isBook(files(d.name))).map((d) => d.name).sort(); } catch { return []; } };
	const read = (file) => (existsSync(file) && statSync(file).isFile() ? readFileSync(file, 'utf8') : null);
	const catalogue = () => ({
		books: books().map((id) => ({
			id, title: firstHeading(read(join(root, id, 'OUTLINE.md')) ?? '', id),
			chapters: chapterIds(files(id)).map((c) => ({ id: c, title: firstHeading(read(join(root, id, `${c}.md`)) ?? '', c) }))
		}))
	});
	return async (req, res) => {
		const path = (req.url ?? '/').split('?')[0];
		if (path !== '/book' && !path.startsWith('/book/') && path !== '/api/book' && !path.startsWith('/api/book/')) return false;
		if (!originAllowed({ host: req.headers.host, origin: req.headers.origin, names: hosts })) { send(res, 403, 'Forbidden', 'text/plain; charset=utf-8'); return true; }
		const r = route(path);
		if (!r) { notFound(res); return true; }
		if (r.kind === 'run') { await runRoute(req, res); return true; }
		if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, 'Method not allowed', 'text/plain; charset=utf-8'); return true; }
		if (r.kind === 'list') send(res, 200, JSON.stringify(catalogue()), 'application/json; charset=utf-8');
		else if (r.kind === 'page' || r.kind === 'asset') {
			const name = r.kind === 'page' ? 'index.html' : r.name;
			send(res, 200, readFileSync(join(web, name)), r.kind === 'page' ? 'text/html; charset=utf-8' : ASSETS[name]);
		} else {
			const body = r.kind === 'chapter' ? read(join(root, r.book, `${r.chapter}.md`)) : read(join(root, r.book, 'figures', r.name));
			if (body === null) notFound(res);
			else send(res, 200, body, r.kind === 'chapter' ? 'text/markdown; charset=utf-8' : 'image/svg+xml');
		}
		return true;
	};
}
