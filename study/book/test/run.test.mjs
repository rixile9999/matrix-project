import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyRun, cleanOutput, compareLines, isRunnable, pairBlocks, view } from '../web/run.mjs';
import { createBookHandler, runReply } from '../http.mjs';

const fence = (info, content) => ({ type: 'fence', info, content });
const say = (content) => ({ type: 'inline', content });
const code = '@main def a(): Unit = println(1)';

test('pure decisions of predict-then-run', () => {
	const cmp = (a, g) => { const c = compareLines(a, g); return [c.k, c.n, c.rows.map((r) => (r.ok ? 1 : 0)).join('')]; };
	const ok = (stdout) => ({ state: 'ok', stdout, stderr: '' });
	const v = (o) => { const r = view({ phase: 'done', edited: false, expected: { kind: 'plain', text: '1\n2' }, guess: '', result: ok('1\n2'), ...o }); return [r.kind, r.cmp ? `${r.cmp.k}/${r.cmp.n}` : r.key ?? r.title ?? r.lines?.length ?? null]; };
	const rows = [
		// classifyRun: process outcome -> state
		[classifyRun({ exitCode: 0 }), 'ok'], [classifyRun({ exitCode: 1 }), 'error'], [classifyRun({ error: new Error('timed out after 10s') }), 'timeout'],
		[classifyRun({ error: new Error('output too large') }), 'error'], [classifyRun({ error: Object.assign(new Error('spawn'), { code: 'ENOENT' }) }), 'unavailable'],
		// runReply: state -> HTTP status and body (busy is 429, output of an ok run is stdout, of an error run stderr)
		[runReply({ state: 'busy' })[0], 429], [runReply({ state: 'timeout', ms: 5 })[1], { state: 'timeout', stdout: '', stderr: '', ms: 5 }],
		[runReply({ state: 'ok', output: '\u001b[90mCompiling project (Scala 3.3.8)\u001b[0m\n[\u001b[33mwarn\u001b[0m] ./m.scala:1\nhi \n', ms: 1 })[1], { state: 'ok', stdout: 'hi', stderr: '', ms: 1 }],
		[runReply({ state: 'error', output: '[error] x', ms: 1 })[1].stderr, '[error] x'], [runReply({ state: 'unavailable' })[0], 503],
		[cleanOutput('Error compiling project (Scala 3.3.8)\nCompilation failed\n[error] ./m.scala:2:1'), '[error] ./m.scala:2:1'],
		// compareLines: [matched, total, per-row match]
		[cmp('1\n2\n3', '1\n2\n3'), [3, 3, '111']], [cmp('1\n2\n3', '1\nX\n3'), [2, 3, '101']], [cmp('1\n2\n3', '1\n2'), [2, 3, '110']],
		[cmp('1\n2', '1\n2\n3'), [2, 3, '110']], [cmp('1  \n2', '1\n2   \n\n'), [2, 2, '11']], [cmp('', 'x'), [0, 1, '0']],
		// view: what the result box shows
		[v({}), ['output', 2]], [v({ guess: '1\n2' }), ['match', '2/2']], [v({ guess: '1\n9' }), ['mismatch', '1/2']], [v({ guess: '1\n2\n3' }), ['mismatch', '2/3']],
		[v({ guess: '1\n9', edited: true }), ['edited', 2]],
		[v({ guess: 'x', result: { state: 'error', stderr: '[error] ./m.scala:3:1\n[error] oops' } }), ['error', 'COMPILE ERROR']],
		[v({ result: { state: 'error', stderr: 'Exception in thread "main" java.lang.Boom' } }), ['error', 'ERROR']],
		[view({ phase: 'done', edited: false, expected: null, guess: '', result: { state: 'error', stderr: '1000\nException in thread "main" java.lang.StackOverflowError\n\tat a.b(a.scala:3)\n\t...\n' } }).lines, ['1000', 'Exception in thread "main" java.lang.StackOverflowError']],
		[v({ result: { state: 'timeout' } }), ['notice', 'timeout']], [v({ result: { state: 'busy' } }), ['notice', 'busy']], [v({ result: { state: 'fail' } }), ['notice', 'fail']],
		[view({ phase: 'done', edited: false, expected: { kind: 'text', text: 'boom' }, guess: 'it dies', result: { state: 'error', stderr: 'Exception' } }).guess, 'it dies'],
		[view({ phase: 'done', edited: true, expected: { kind: 'text', text: 'boom' }, guess: 'it dies', result: { state: 'error', stderr: 'Exception' } }).guess, null],
		[view({ phase: 'done', edited: false, expected: { kind: 'text', text: 'boom' }, guess: 'g', result: ok('fine') }).kind, 'output'],
		[view({ phase: 'revealed', expected: { kind: 'plain', text: '1\n2' }, guess: '1\n3' }).cmp.k, 1], [view({ phase: 'revealed', expected: { kind: 'plain', text: '1' }, guess: '' }).cmp, null],
		// which block is runnable / which fence is its expected result
		[isRunnable('scala', code), true], [isRunnable('scala', 'import stainless.lang._\n' + code), false], [isRunnable('scala', 'val x = 1'), false], [isRunnable('python', code), false],
		[pairBlocks([fence('scala', code), say('실행 전에 맞혀 보자'), fence('', '1')]), [{ code: 0, expected: 2, kind: 'plain' }]],
		[pairBlocks([fence('scala', code), say('commentary'), fence('text', '[error]'), say('Predict the output'), fence('', '1')]), [{ code: 0, expected: 4, kind: 'plain' }]],
		[pairBlocks([fence('scala', code), say('맞혀 보자'), fence('text', 'boom'), fence('', 'later')]), [{ code: 0, expected: 2, kind: 'text' }]],
		[pairBlocks([fence('scala', code), say('it prints'), fence('', '1')]), [{ code: 0, expected: 2, kind: 'plain' }]],
		[pairBlocks([fence('scala', code), say('it prints'), fence('text', '1')]), [{ code: 0, expected: null, kind: null }]],
		[pairBlocks([fence('scala', code), { type: 'heading_open' }, fence('', '1')]), [{ code: 0, expected: null, kind: null }]],
		[pairBlocks([fence('scala', code), fence('scala', code), say('맞혀'), fence('', '1')]).map((p) => p.expected), [null, 3]],
		[pairBlocks([fence('text', 'x'), fence('scala', 'val x = 1'), fence('', '1')]), []]
	];
	for (const [got, want] of rows) assert.deepEqual(got, want);
});

// A fake runner stands in for scala-cli: the handler's job is the HTTP contract, the temp dir and the busy gate.
const serve = async (run) => {
	const study = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
	const handler = createBookHandler(study, run ? { run } : {});
	const server = createServer(async (req, res) => { if (!(await handler(req, res))) { res.writeHead(418); res.end(); } });
	await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
	const base = `http://127.0.0.1:${server.address().port}`;
	const post = (body, headers = { 'content-type': 'application/json' }) => fetch(`${base}/api/book/run`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
	return { base, post, close: () => { server.close(); server.closeAllConnections?.(); } };
};

test('POST /api/book/run over HTTP', async () => {
	let release; const gate = new Promise((ok) => { release = ok; });
	const seen = [];
	const s = await serve(async (cmd, args, opts) => {
		seen.push({ cmd, args, opts });
		const { readFileSync, existsSync } = await import('node:fs');
		const src = readFileSync(join(opts.cwd, 'm.scala'), 'utf8');
		seen.at(-1).dir = opts.cwd; seen.at(-1).src = src;
		if (src.includes('SLEEP')) { await gate; return { code: 0, output: 'late\n' }; }
		if (src.includes('SLOW')) throw new Error('timed out after 10s');
		if (src.includes('BAD')) return { code: 1, output: `[error] ${opts.cwd}/m.scala:1:1\n[error] nope\n` };
		return { code: 0, output: `[info] x\nhello ${opts.cwd}\n` };
	});
	try {
		let r = await s.post({ code: '@main def a(): Unit = ()' });
		assert.equal(r.status, 200);
		const ok = await r.json();
		assert.equal(ok.state, 'ok'); assert.match(ok.stdout, /^hello \.$/); assert.equal(ok.stderr, ''); assert.equal(typeof ok.ms, 'number');
		assert.deepEqual(seen[0].args, ['run', '--scala', '3.3.8', 'm.scala']); assert.equal(seen[0].cmd, 'scala-cli');
		assert.equal(seen[0].opts.timeoutMs, 10_000); assert.equal(seen[0].opts.maxBytes, 65_536);
		assert.ok(!(await import('node:fs')).existsSync(seen[0].dir), 'temp dir removed');

		const bad = await (await s.post({ code: 'BAD' })).json();
		assert.equal(bad.state, 'error'); assert.match(bad.stderr, /^\[error\] \.\/m\.scala:1:1/); assert.equal(bad.stdout, '');
		assert.deepEqual((await (await s.post({ code: 'SLOW' })).json()).state, 'timeout');

		const first = s.post({ code: 'SLEEP' });
		await new Promise((ok2) => setTimeout(ok2, 50));
		const second = await s.post({ code: 'x' });
		assert.equal(second.status, 429); assert.equal((await second.json()).state, 'busy');
		release();
		assert.equal((await (await first).json()).stdout, 'late');
		assert.equal((await (await s.post({ code: 'again' })).json()).state, 'ok', 'the slot is free again');

		assert.equal((await s.post('x'.repeat(40 * 1024))).status, 413);
		assert.equal((await s.post({ code: 'x'.repeat(33 * 1024) })).status, 413);
		assert.equal((await s.post({ code: 'x' }, { 'content-type': 'text/plain' })).status, 415);
		assert.equal((await s.post({ code: 'x' }, {})).status, 415);
		assert.equal((await s.post('{"code": 5}')).status, 400);
		assert.equal((await s.post('not json')).status, 400);
		assert.equal((await fetch(`${s.base}/api/book/run`)).status, 405);
		const evil = await new Promise((ok2) => import('node:http').then(({ request }) => request({ port: Number(new URL(s.base).port), host: '127.0.0.1', path: '/api/book/run', method: 'POST', headers: { host: 'evil.example', 'content-type': 'application/json' } }, (res) => { res.resume(); ok2(res.statusCode); }).end('{"code":"x"}')));
		assert.equal(evil, 403);
		const cross = await s.post({ code: 'x' }, { 'content-type': 'application/json', origin: 'https://evil.example' });
		assert.equal(cross.status, 403);
		assert.equal(seen.length, 5, 'rejected requests never reached the runner');
		assert.equal((await fetch(`${s.base}/book/run.mjs`)).status, 200);
	} finally { s.close(); }
});

// The real scala-cli, warm (a compile server already running): about a second each. Skipped where scala-cli is absent.
test('a real run through scala-cli', { skip: spawnSync('scala-cli', ['version']).status !== 0 && 'scala-cli not installed', timeout: 60_000 }, async () => {
	const s = await serve(undefined);
	try {
		const ok = await (await s.post({ code: '@main def a(): Unit =\n  println(6 * 7)\n  println("b")\n' })).json();
		assert.deepEqual([ok.state, ok.stdout], ['ok', '42\nb']);
		const bad = await (await s.post({ code: '@main def a(): Unit =\n  val x: Int = "s"\n' })).json();
		assert.equal(bad.state, 'error'); assert.match(bad.stderr, /^\[error\] \.\/m\.scala:2:16/); assert.doesNotMatch(bad.stderr, /study-book/);
	} finally { s.close(); }
});
