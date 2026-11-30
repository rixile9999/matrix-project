// node --test drill/test/server.test.mjs  (startDrill on port 4611 with temp dirs and stub grader executables)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDrill } from '../index.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4611, BASE = `http://127.0.0.1:${PORT}`;
const jl = (xs) => xs.map((x) => JSON.stringify(x)).join('\n') + '\n';
const card = (n, title, code) => `### ${n} ${title}\n\`\`\`scala\n${code}\n\`\`\`\n\n`;
const head = (id, needs, extra = '') => `---\nid: ${id}\nneeds: [${needs.join(', ')}]\n${extra}---\n`;
const write = (dir, rel, text) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
const drilled = (day, set, results, extra = {}) => ({ at: `2026-11-${day}T12:00:00+09:00`, event: 'drilled', set, results, ...extra });
const NOW = () => new Date(2026, 11, 1, 12, 0, 0);

// alpha/adv (needs base) listed before beta/x and alpha/base, to exercise needs ordering
const makeDir = () => {
	const dir = mkdtempSync(join(tmpdir(), 'drill-'));
	write(dir, 'sets/base.md', head('alpha/base', []) + card(1, 'one', 'val a = 1   // one') + card(2, 'two', 'val b = 2\nb + 1') + '### ~3 retired\n```scala\nretired()\n```\n\n' + card(4, 'four', 'val d = 4'));
	write(dir, 'sets/adv.md', head('alpha/adv', ['base']) + card(1, 'a1', 'adv1') + card(2, 'a2', 'adv2') + card(3, 'a3', 'adv3'));
	write(dir, 'sets/x.md', head('beta/x', [], 'lang: Go\nformat: text\n') + card(1, 'x1', 'x1()') + card(2, 'x2', 'x2()') + card(3, 'x3', 'x3()'));
	write(dir, 'log.jsonl', jl([
		drilled(29, 'alpha/base', { 1: [1, 1, 1], 2: [1, 1, 1] }, { attempts: [{ n: 1, ms: 10000 }, { n: 1, ms: 20000 }, { n: 2, ms: 30000 }] }),
		drilled(30, 'alpha/base', { 1: [1], 2: [0, 1, 1, 1], 4: [1, 1] })
	]));
	return { dir, refs: ['adv', 'x', 'base'].map((f) => ({ id: { adv: 'alpha/adv', x: 'beta/x', base: 'alpha/base' }[f], path: join(dir, 'sets', `${f}.md`) })) };
};
const withServer = async (fx, fn, opts = {}) => {
	const srv = await startDrill({ sets: fx.refs, logPath: join(fx.dir, 'log.jsonl'), answersDir: join(fx.dir, 'answers'), port: PORT, now: NOW, ...opts });
	try { return await fn(srv); } finally { await srv.close(); }
};
const get = async () => (await fetch(`${BASE}/api/session`)).json();
const post = (body) => fetch(`${BASE}/api/session`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
const rawGet = (path) => new Promise((ok, no) => request({ host: '127.0.0.1', port: PORT, path }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }).on('error', no).end());
const lines = (dir) => readFileSync(join(dir, 'log.jsonl'), 'utf8');
const iso = (h, m) => new Date(2026, 11, 1, h, m).toISOString();

test('startDrill returns url and close', async () => {
	await withServer(makeDir(), async (srv) => assert.equal(srv.url, BASE));
	await withServer(makeDir(), async () => assert.equal((await fetch(`${BASE}/api/session`)).status, 200)); // port is free again
});

test('selection: reviews, needs ordering, max 5 new, retired skipped, defaults, history, policy', () => withServer(makeDir(), async () => {
	const s = await get();
	assert.equal(s.today, '2026-12-01');
	assert.equal(s.secPerLine, 8);
	assert.equal(s.carved, 0);
	assert.equal(s.policy.maxNew, 5);
	assert.deepEqual(s.cards.map((c) => [c.id, c.kind, c.stage]), [
		['alpha/base.2', 'review', 0],
		['beta/x.1', 'new', -1], ['beta/x.2', 'new', -1], ['beta/x.3', 'new', -1],
		['alpha/base.4', 'new', -1], ['alpha/adv.1', 'new', -1]
	]);
	assert.deepEqual(s.cards[0], { id: 'alpha/base.2', set: 'alpha/base', n: 2, title: 'two', prompt: '', code: 'val b = 2\nb + 1', format: 'code', lang: '', kind: 'review', stage: 0 });
	assert.deepEqual([s.cards[1].format, s.cards[1].lang], ['text', 'Go']);
	assert.ok(!s.cards.some((c) => c.id === 'alpha/base.3'));
	assert.deepEqual(s.history, [{ date: '2026-11-29', asked: 6, correct: 6, avgSec: 20 }, { date: '2026-11-30', asked: 7, correct: 6, avgSec: null }]);
}));

test('sets and log are re-read on every request; missing set files are skipped; sets may be a function', async () => {
	const fx = makeDir();
	await withServer(fx, async () => {
		assert.equal((await get()).cards.length, 6);
		write(fx.dir, 'sets/x.md', head('beta/x', []) + card(1, 'only', 'o'));
		assert.equal((await get()).cards.filter((c) => c.set === 'beta/x').length, 1);
	});
	let refs = [fx.refs[2]];
	await withServer(fx, async () => {
		assert.ok((await get()).cards.every((c) => c.set === 'alpha/base'));
		refs = [...refs, { id: 'gone', path: join(fx.dir, 'nope.md') }, fx.refs[0]];
		assert.deepEqual([...new Set((await get()).cards.map((c) => c.set))], ['alpha/base', 'alpha/adv']);
	}, { sets: () => refs });
});

test('no new cards when more than 20 reviews are due; secPerLine from latest drilled event', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'drill-'));
	write(dir, 'many.md', head('f/many', []) + Array.from({ length: 21 }, (_, i) => card(i + 1, `t${i + 1}`, `c${i + 1}`)).join(''));
	write(dir, 'fresh.md', head('f/fresh', []) + card(1, 'n', 'n1'));
	const results = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [i + 1, [1, 1, 1]]));
	write(dir, 'log.jsonl', jl([drilled(28, 'f/many', results, { secPerLine: 9 }), drilled(28, 'f/many', {}, { secPerLine: 5 })]));
	await withServer({ dir, refs: [{ id: 'f/many', path: join(dir, 'many.md') }, { id: 'f/fresh', path: join(dir, 'fresh.md') }] }, async () => {
		const s = await get();
		assert.equal(s.cards.length, 21);
		assert.ok(s.cards.every((c) => c.kind === 'review'));
		assert.equal(s.secPerLine, 5);
	});
});

test('POST appends one line per set with stamp, writes answers file, calls onSessionEnd after, empty attempts writes nothing, bad body 400', async () => {
	const fx = makeDir(), { dir } = fx;
	const seen = [];
	await withServer(fx, async () => {
		const before = lines(dir);
		assert.equal((await post({ startedAt: iso(12, 0), endedAt: iso(12, 5), secPerLine: 6.8, attempts: [] })).status, 200);
		assert.equal(lines(dir), before);
		assert.equal(existsSync(join(dir, 'answers')), false);
		assert.equal(seen.length, 0);

		for (const bad of ['nope', '{}', '{"attempts":[{"card":"x","ok":1,"ms":1}]}', '{"attempts":[{"card":"a/b.1","ok":2,"ms":1}]}']) assert.equal((await post(bad)).status, 400);
		assert.equal(lines(dir), before);

		const secret = 'SECRET_ANSWER_TEXT';
		const r = await post({
			startedAt: iso(11, 55), endedAt: iso(12, 5), secPerLine: 6.8,
			attempts: [
				{ card: 'alpha/base.2', ok: 1, ms: 4000, shownMs: null, over: false, auto: true, answer: `val b = 2\n${secret}` },
				{ card: 'beta/x.1', ok: 0, ms: 8000, shownMs: 6000, over: true, auto: false, answer: 'wrong' }
			]
		});
		assert.equal(r.status, 200);
		assert.deepEqual(await r.json(), { ok: true, today: { asked: 2, correct: 1, avgSec: 6 }, carved: 0 });
		assert.equal(seen.length, 1);

		const text = lines(dir);
		assert.ok(text.endsWith('\n') && !text.includes('\n\n') && !text.includes(secret));
		const added = text.slice(before.length).split('\n').filter(Boolean).map((l) => JSON.parse(l));
		assert.deepEqual(added.map((e) => e.set), ['alpha/base', 'beta/x']);
		const [a, b] = added;
		assert.deepEqual([a.event, a.field, a.id, a.parent, a.depth, a.asked, a.missed, a.secPerLine, a.elapsed], ['drilled', 'alpha', null, null, null, 1, 0, 6.8, 10]);
		assert.deepEqual(a.results, { 2: [1] });
		assert.deepEqual(a.attempts, [{ n: 2, ok: 1, ms: 4000, shownMs: null, over: false, auto: true, judge: 'auto' }]);
		assert.deepEqual([b.field, b.asked, b.missed, b.results], ['beta', 1, 1, { 1: [0] }]);
		assert.match(a.at, /^2026-12-01T12:05:00[+-]\d\d:\d\d$/);

		const md = readFileSync(join(dir, 'answers', '2026-12-01.drill.md'), 'utf8');
		assert.match(md, /### alpha\/base\.2 · 맞음 · auto/);
		assert.match(md, /### beta\/x\.1 · 틀림 · self/);
		assert.ok(md.includes(secret));

		const s = await get();
		assert.equal(s.secPerLine, 6.8);
		assert.ok(!s.cards.some((c) => c.id === 'alpha/base.2')); // first try right -> stage 1, due later
		assert.deepEqual(s.history.at(-1), { date: '2026-12-01', asked: 2, correct: 1, avgSec: 6 });
	}, { stamp: (id) => ({ field: id.split('/')[0], id: null, parent: null, depth: null }), onSessionEnd: async () => { seen.push(lines(dir).split('\n').filter(Boolean).length); } });
	assert.equal(seen[0], 4); // the log was already written when the hook ran
});

test('onSessionEnd failing still gives a successful response; default stamp adds nothing', async () => {
	const fx = makeDir();
	await withServer(fx, async () => {
		const r = await post({ startedAt: iso(12, 0), endedAt: iso(12, 1), attempts: [{ card: 'beta/x.1', ok: 1, ms: 1000 }] });
		assert.equal(r.status, 200);
		const e = JSON.parse(lines(fx.dir).trim().split('\n').at(-1));
		assert.deepEqual(Object.keys(e).slice(0, 3), ['at', 'event', 'set']);
	}, { onSessionEnd: async () => { throw new Error('boom'); } });
});

test('static serving: core modules, web dir, traversal and everything else 404', async () => {
	const fx = makeDir(), web = join(fx.dir, 'web');
	write(fx.dir, 'web/index.html', '<h1>hi</h1>');
	write(fx.dir, 'web/app.js', 'export {}');
	write(fx.dir, 'secret.txt', 's');
	await withServer(fx, async () => {
		const t = await fetch(`${BASE}/core/text.mjs`);
		assert.equal(t.status, 200);
		assert.match(t.headers.get('content-type'), /^text\/javascript/);
		assert.equal(await t.text(), readFileSync(join(root, 'core', 'text.mjs'), 'utf8'));
		assert.equal((await fetch(`${BASE}/core/policy.mjs`)).status, 200);
		assert.equal(await (await fetch(`${BASE}/`)).text(), '<h1>hi</h1>');
		assert.match((await fetch(`${BASE}/`)).headers.get('content-type'), /^text\/html/);
		assert.equal((await fetch(`${BASE}/app.js`)).status, 200);
		for (const p of ['/nope.html', '/core/nope.mjs', '/core/', '/core', '/shell/server.mjs', '/index.mjs', '/grader.md', '/cli.mjs', '/test/server.test.mjs', '/web/index.html',
			'/../index.mjs', '/%2e%2e/index.mjs', '/..%2findex.mjs', '/core/../shell/server.mjs', '/core/%2e%2e/shell/server.mjs', '/core/..%2fshell%2fserver.mjs', '/%00', '/%zz']) assert.equal(await rawGet(p), 404, p);
		assert.equal((await fetch(`${BASE}/anything`, { method: 'PUT' })).status, 405);
	}, { webDir: web });
});

test('web/index.html is optional when no web dir exists: 404 instead of a crash', () => withServer(makeDir(), async () => {
	assert.ok([200, 404].includes((await fetch(`${BASE}/`)).status));
	assert.equal((await fetch(`${BASE}/core/text.mjs`)).status, 200);
}, { webDir: join(tmpdir(), 'drill-no-such-web') }));

test('daily new-card cap holds across sessions on the same day', () => withServer(makeDir(), async () => {
	const a = (card, ok) => ({ card, ok, ms: 1000, auto: true });
	const res = await post({ startedAt: iso(12, 0), endedAt: iso(12, 0), secPerLine: 8, attempts: [a('beta/x.1', 1), a('beta/x.1', 1), a('beta/x.1', 1), a('beta/x.2', 1)] });
	assert.equal(res.status, 200);
	// x.1 is learned (due tomorrow), x.2 was started today and comes back, only 5 - 2 = 3 unseen cards are added
	assert.deepEqual((await get()).cards.filter((c) => c.kind === 'new').map((c) => c.id), ['beta/x.2', 'beta/x.3', 'alpha/base.4', 'alpha/adv.1']);
}));

test('prompt parsing through the API: single line, multi-line, absent', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'drill-'));
	write(dir, 'p.md', head('f/p', []) + '### 1 one\n> first `x` line\n```scala\nA\n```\n\n### 2 two\n> part a\n> part b\n\n```scala\nB\n```\n\n### 3 three\n```scala\nC\n```\n');
	write(dir, 'log.jsonl', '');
	await withServer({ dir, refs: [{ id: 'f/p', path: join(dir, 'p.md') }] }, async () => {
		const s = await get();
		assert.deepEqual(s.cards.map((c) => [c.n, c.title, c.prompt, c.code]), [[1, 'one', 'first `x` line', 'A'], [2, 'two', 'part a part b', 'B'], [3, 'three', '', 'C']]);
	});
});

// Stub grader: a node script that records argv (and its pid) and behaves per `mode`
const makeStub = (dir, mode) => {
	const file = join(dir, `stub-${mode}.mjs`), out = join(dir, `stub-${mode}.json`);
	const body = {
		ok: `console.log(JSON.stringify({ structured_output: { ok: false, reason: '다르다' } }));`,
		fail: `process.exit(3);`,
		bad: `console.log(JSON.stringify({ structured_output: { ok: 'yes' } }));`,
		garbage: `console.log('not json');`,
		slow: `setTimeout(() => {}, 60000);`
	}[mode];
	writeFileSync(file, `#!${process.execPath}\nimport { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(out)}, JSON.stringify({ argv: process.argv.slice(2), pid: process.pid, cwd: process.cwd() }));\n${body}\n`);
	chmodSync(file, 0o755);
	return { file, out, seen: () => existsSync(out) && JSON.parse(readFileSync(out, 'utf8')) };
};
const grade = (body) => fetch(`${BASE}/api/grade`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
const gradeFx = () => {
	const dir = mkdtempSync(join(tmpdir(), 'drill-'));
	write(dir, 'g.md', head('f/g', [], 'lang: Scala 3\n') + '### 1 first\n> 지시 `x`\n```scala\nval a = 1   // one\n```\n\n### 2 second\n```scala\nval b = 2\n```\n\n### ~3 retired\n```scala\nr\n```\n');
	write(dir, 'log.jsonl', '');
	return { dir, refs: [{ id: 'f/g', path: join(dir, 'g.md') }] };
};
const gOpts = (stub, extra = {}) => ({ grader: { cmd: stub, promptPath: join(root, 'grader.md'), ...extra } });

test('grade: happy path passes exact argv and user message to the grader', async () => {
	const fx = gradeFx(), stub = makeStub(fx.dir, 'ok');
	await withServer(fx, async () => {
		const r = await grade({ card: 'f/g.1', answer: 'val a = 3' });
		assert.equal(r.status, 200);
		assert.deepEqual(await r.json(), { ok: false, reason: '다르다' });
		const { argv, cwd } = stub.seen();
		const schema = '{"type":"object","properties":{"ok":{"type":"boolean"},"reason":{"type":"string"}},"required":["ok","reason"],"additionalProperties":false}';
		assert.deepEqual(argv, ['-p', '--model', 'haiku', '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence',
			'--system-prompt', readFileSync(join(root, 'grader.md'), 'utf8'), '--output-format', 'json', '--json-schema', schema,
			'카드 제목: first\n지시문: 지시 `x`\n종류: 코드\n언어: Scala 3\n기준 답:\nval a = 1   // one\n\n학습자 답:\nval a = 3']);
		assert.equal(cwd, realpathSync(tmpdir()));
		await grade({ card: 'f/g.2', answer: 'zzz' });
		assert.ok(stub.seen().argv.at(-1).startsWith('카드 제목: second\n지시문: (없음)\n종류: 코드\n'));
	}, gOpts(stub.file));
});

test('grade: normalized match short-circuits, unknown/retired card 404, bad body 400', async () => {
	const fx = gradeFx(), stub = makeStub(fx.dir, 'ok');
	await withServer(fx, async () => {
		const r = await grade({ card: 'f/g.1', answer: '  val a = 1 // other comment\n\n' });
		assert.deepEqual([r.status, await r.json()], [200, { ok: true, reason: '', auto: true }]);
		assert.equal(stub.seen(), false);
		assert.equal((await grade({ card: 'f/g.9', answer: 'x' })).status, 404);
		assert.equal((await grade({ card: 'f/g.3', answer: 'x' })).status, 404);
		for (const bad of ['nope', '{}', '{"card":"f/g.1"}', '{"card":1,"answer":"x"}', '{"answer":"x"}']) assert.equal((await grade(bad)).status, 400, bad);
		assert.equal((await fetch(`${BASE}/api/grade`)).status, 405);
		assert.equal(stub.seen(), false);
	}, gOpts(stub.file));
});

test('grade: text-format sets keep // and are asked as 글', async () => {
	const fx = gradeFx(), stub = makeStub(fx.dir, 'ok');
	write(fx.dir, 'g.md', head('f/g', [], 'format: text\n') + '### 1 first\n```\nuse // here\n```\n');
	await withServer(fx, async () => {
		assert.equal((await (await grade({ card: 'f/g.1', answer: 'use' })).json()).ok, false);
		assert.match(stub.seen().argv.at(-1), /종류: 글\n언어: \(없음\)\n/);
		assert.deepEqual(await (await grade({ card: 'f/g.1', answer: ' use  // here ' })).json(), { ok: true, reason: '', auto: true });
	}, gOpts(stub.file));
});

test('grade: grader failures give 503', async () => {
	for (const mode of ['fail', 'bad', 'garbage']) {
		const fx = gradeFx(), stub = makeStub(fx.dir, mode);
		await withServer(fx, async () => {
			const r = await grade({ card: 'f/g.1', answer: 'wrong' });
			assert.deepEqual([r.status, await r.json()], [503, { error: 'grader' }], mode);
			assert.ok(stub.seen(), mode);
		}, gOpts(stub.file));
	}
	await withServer(gradeFx(), async () => assert.equal((await grade({ card: 'f/g.1', answer: 'wrong' })).status, 503), gOpts('/nonexistent/grader'));
});

// Poll an observable process condition with real intervals. The timeout test below
// controls setTimeout only, so child startup never races a wall-clock deadline.
const waitUntil = (probe, message, timeoutMs = 5000) => new Promise((resolve, reject) => {
  const deadline = Date.now() + timeoutMs;
  const interval = setInterval(() => {
    try {
      const value = probe();
      if (value) { clearInterval(interval); resolve(value); }
      else if (Date.now() >= deadline) { clearInterval(interval); reject(new Error(message)); }
    } catch (error) { clearInterval(interval); reject(error); }
  }, 10);
});

test('grade: timeout gives 503 and kills the grader process', async (t) => {
  const fx = gradeFx(), stub = makeStub(fx.dir, 'slow');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await withServer(fx, async () => {
    let pid;
    try {
      const pending = grade({ card: 'f/g.1', answer: 'wrong' });
      const ready = await waitUntil(() => stub.seen(), 'Grader never recorded its startup PID');
      pid = ready.pid;
      assert.ok(Number.isInteger(pid) && pid > 0, 'Grader must report a valid PID');
      assert.doesNotThrow(() => process.kill(pid, 0), 'Grader must be alive before timeout');
      t.mock.timers.tick(500);
      const r = await pending;
      assert.deepEqual([r.status, await r.json()], [503, { error: 'grader' }]);
      await waitUntil(() => {
        try { process.kill(pid, 0); return false; }
        catch (error) { if (error.code === 'ESRCH') return true; throw error; }
      }, 'Timed-out grader is still alive', 2000);
    } finally {
      // A failed kill assertion must not leave the test child behind.
      if (pid) { try { process.kill(pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }
      t.mock.timers.reset();
    }
  }, gOpts(stub.file, { timeoutMs: 500 }));
});

test('judge: stored in log, inferred when absent, invalid 400; reason/answer stay out of the log; answers line format', async () => {
	const fx = makeDir(), { dir } = fx;
	await withServer(fx, async () => {
		const before = lines(dir);
		const a = (card, ok, extra) => ({ card, ok, ms: 1000, shownMs: null, over: false, auto: false, answer: 'ANS', ...extra });
		assert.equal((await post({ startedAt: iso(12, 0), endedAt: iso(12, 0), attempts: [a('beta/x.1', 1, { judge: 'bogus' })] })).status, 400);
		assert.equal(lines(dir), before);
		const r = await post({ startedAt: iso(12, 0), endedAt: iso(12, 0), attempts: [
			a('beta/x.1', 0, { judge: 'agent', reason: 'REASON_TEXT', answer: 'code `a`\nSECOND' }),
			a('beta/x.2', 1, { judge: 'self' }),
			a('beta/x.3', 1, { auto: true }),
			a('beta/x.1', 1, { auto: false })
		] });
		assert.equal(r.status, 200);
		const text = lines(dir).slice(before.length);
		assert.ok(!text.includes('REASON_TEXT') && !text.includes('ANS'));
		const [e] = text.split('\n').filter(Boolean).map((l) => JSON.parse(l));
		assert.deepEqual(e.attempts.map((x) => [x.n, x.judge, x.auto]), [[1, 'agent', false], [2, 'self', false], [3, 'auto', true], [1, 'self', false]]);
		assert.deepEqual(e.results, { 1: [0, 1], 2: [1], 3: [1] });
		assert.ok(e.attempts.every((x) => !('reason' in x) && !('answer' in x)));
		const md = readFileSync(join(dir, 'answers', '2026-12-01.drill.md'), 'utf8');
		assert.ok(md.startsWith('### beta/x.1 · 틀림 · agent\n> REASON_TEXT\n```\ncode `a`\nSECOND\n```\n\n'), md);
		assert.match(md, /### beta\/x\.2 · 맞음 · self\n```\nANS\n```\n/);
		assert.match(md, /### beta\/x\.3 · 맞음 · auto\n/);
	});
});

test('POST body over 1MB gives 413', () => withServer(makeDir(), async () => {
	const r = await post(JSON.stringify({ attempts: [], pad: 'x'.repeat(1_100_000) }));
	assert.equal(r.status, 413);
}));

test('catalogue and explicit selection: no answers, prerequisites, unknown ids, no log writes', async () => {
  const fx = makeDir();
  await withServer(fx, async () => {
    const before = lines(fx.dir);
    const catalog = await (await fetch(`${BASE}/api/sets`)).json();
    assert.deepEqual(catalog.sets.map(s => [s.id, s.count]), [['alpha/adv', 3], ['beta/x', 3], ['alpha/base', 3]]);
    assert.deepEqual(catalog.sets[0].needs, ['alpha/base']);
    assert.ok(catalog.sets.every(s => !('path' in s) && s.cards.every(c => !('code' in c) && !('prompt' in c))));
    const selected = await (await fetch(`${BASE}/api/session?set=beta%2Fx`)).json();
    assert.equal(selected.cards.length, 3);
    assert.ok(selected.cards.every(c => c.set === 'beta/x'));
    const dependent = await (await fetch(`${BASE}/api/session?set=alpha%2Fadv`)).json();
    assert.deepEqual([...new Set(dependent.cards.map(c => c.set))], ['alpha/base', 'alpha/adv']);
    for (const id of ['missing', '../../secret', '']) {
      assert.equal((await fetch(`${BASE}/api/session?set=${encodeURIComponent(id)}`)).status, 400);
    }
    assert.equal((await fetch(`${BASE}/api/sets`, { method: 'POST' })).status, 405);
    assert.equal(lines(fx.dir), before);
  });
});

test('switching sets does not reset the daily new-card budget', () => withServer(makeDir(), async () => {
  await post({ startedAt: iso(12, 0), endedAt: iso(12, 1), attempts: [1, 2, 3].map(n => ({card: `beta/x.${n}`, ok: 1, ms: 1000})) });
  const session = await (await fetch(`${BASE}/api/session?set=alpha%2Fadv`)).json();
  assert.equal(session.cards.filter(c => c.kind === 'new').length, 2);
  assert.ok(session.cards.every(c => c.set.startsWith('alpha/')));
}));
