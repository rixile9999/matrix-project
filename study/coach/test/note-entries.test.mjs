import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reviewText } from '../grade.mjs';
import { codeBlocks, extractChecks, verifyExample } from '../note-examples.mjs';
import { createEntryBuilder, composePage, decisiveLines, duration, escapeMarkdown, prepareDraft } from '../note-entries.mjs';

// Where an item goes (canonical, pending, nowhere) is the verified `noteHome` rule; these tests cover only the boundary that reads
// records and example comments into facts, runs the example through an injected runner, and writes the entries.
const at = '2026-11-30T15:03:42.724Z';
const problem = '# Operations\n\n```scala\ndef pure[A](a: A): Option[A]\ndef map[A, B](oa: Option[A])(f: A => B): Option[B]\n```\n';
const answered = (id, attempt, extra = {}) => ({ at, field: 'monad', id, event: 'answered', attempt, workMs: 130000, limitMs: 300000, overLimit: false, help: 'none', ...extra });
const reviewed = (id, answer, extra = {}) => ({ at: '2026-11-30T15:04:00.000Z', field: 'monad', id, event: 'reviewed', verdict: 'fail', cause: 'unknown', gap: null, judge: 'tests', answer, passed: null, total: null, ...extra });
const asked = (id, extra = {}) => ({ at, field: 'monad', id, source: 'monad/' + id + '.md', event: 'asked', topic: id, question: 'def pure[A](a: A) what?', ...extra });

function fixture(t, { runner } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'note-entries-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'monad'));
  const put = (name, text) => writeFileSync(join(root, 'monad', name), text);
  const review = (name, answer, verdict, output, counts = {}) => put(name, reviewText({ verdict, passed: counts.passed ?? null, total: counts.total ?? null, answer, answerHash: 'h', tests: 'monad/t.scala', testsHash: 't', at: 'now', output }));
  const calls = [];
  const run = runner ?? (async () => ({ code: 0, output: 'PASS  a\n1/1\n' }));
  const wrapped = async (...args) => { calls.push(args); return run(...args); };
  const build = rows => createEntryBuilder({ root, safeRead: path => readFileSync(path, 'utf8'), rows, run: runner ? run : wrapped });
  return { root, put, review, calls, build };
}

test('a submission graded by executed tests becomes one entry: verdict, counts, time against the limit, help and the failing cases', async t => {
  const f = fixture(t);
  f.put('p001.md', problem);
  f.review('p001.review.md', 'monad/p001.answer.md', 'fail', 'PASS  one\nFAIL  two == 3\nFAIL  three\n1/3', { passed: 1, total: 3 });
  const rows = [answered('p001', 1, { overLimit: true, workMs: 867573, help: 'ai' }), reviewed('p001', 'monad/p001.answer.md', { passed: 1, total: 3 })];
  const entries = f.build(rows);
  assert.equal(await entries.entry(rows[0]), '');
  const text = await entries.entry(rows[1]);
  assert.equal(text, '### 틀린 것 · monad/p001\nfail · 1/3 · 14m28s / 5m 초과 · help ai\n\n```text\nFAIL  two == 3\nFAIL  three\n```\n');
  assert.ok(!text.includes('PASS  one') && !text.includes('판정은 별도'));
});
test('a failed compile keeps only the first compile-error block, bounded, and nothing past the compiler\'s own quote', async t => {
  const f = fixture(t);
  f.put('p001.md', problem);
  const output = ['[error] ./answer.scala:6:59', '[error] Found:    X', '[error] Required: B', '[error] def map = pure(flatMap(oa))', '[error]    ^^^', '[error] ./answer.scala:9:1', '[error] second error', 'Compilation failed'].join('\n');
  f.review('p001.review.md', 'monad/p001.answer.md', 'fail', output);
  const rows = [answered('p001', 1, { workMs: 45000 }), reviewed('p001', 'monad/p001.answer.md')];
  const text = await f.build(rows).entry(rows[1]);
  assert.match(text, /^### 틀린 것 · monad\/p001\nfail · 컴파일 오류 · 45s \/ 5m · help none\n/);
  assert.ok(text.includes('[error] Found:    X') && !text.includes('second error') && !text.includes('Compilation failed'));
  assert.deepEqual(decisiveLines('[error] ./a.scala:1:1\n' + '[error] x\n'.repeat(30)).length, 8);
  assert.deepEqual(decisiveLines(['FAIL a', 'FAIL b', 'FAIL c', 'FAIL d', 'FAIL e', 'FAIL f', 'FAIL g'].join('\n')).at(-1), '… +2');
  assert.deepEqual(decisiveLines('hello'), []);
});
test('a pass has no output block; a submission without executed grading keeps a compact line; other events keep compact facts', async t => {
  const f = fixture(t);
  f.review('p001.review.md', 'monad/p001.answer.md', 'pass', 'PASS  a\n2/2', { passed: 2, total: 2 });
  const passRows = [answered('p001', 1, { workMs: 180000 }), reviewed('p001', 'monad/p001.answer.md', { verdict: 'pass', cause: 'none', passed: 2, total: 2 })];
  assert.equal(await f.build(passRows).entry(passRows[1]), '### 오늘 · monad/p001\npass · 2/2 · 3m / 5m · help none\n');
  const lone = answered('p002', 1, { workMs: 61000, help: 'notes' });
  assert.equal(await f.build([lone]).entry(lone), '### 오늘 · monad/p002\n제출 · 1m01s / 5m · help notes\n');
  const coachReview = { at, field: 'monad', id: 'p002', event: 'reviewed', verdict: 'fail', cause: 'gap', gap: 'Option' };
  assert.equal(await f.build([coachReview]).entry(coachReview), '### 틀린 것 · monad/p002\n판정 fail · 원인 gap · 빈 곳 Option\n');
  const drill = { at, field: 'scala', set: 'core/a', event: 'drilled', asked: 3, missed: 1 };
  assert.equal(await f.build([drill]).entry(drill), '### 오늘 · scala/core/a\n암기 기록 · 질문 3개 · 놓친 항목 1개\n');
  assert.equal(duration(867573), '14m28s');
  assert.equal(duration(300000), '5m');
});
test('a question keeps its text and only the examples that were executed; prose, unscreened code and an unsolved answer stay out', async t => {
  const f = fixture(t);
  f.put('p001.md', problem);
  f.put('p001.chat.md', '\n## 2026-11-30T14:00:00.000Z · agy · chat\n\n### Learner\nelse\n\n### Coach\nnot this one\n```scala\nval z = 1 // 1\n```\n\n## ' + at + ' · agy · chat\n\n### Learner\nq\n\n### Coach\nA **type parameter**.\n\n```scala\ndef pair[T](x: T): (T, T) = (x, x) // pair(1) == (1, 1)\n```\n\n```scala\nimport scala.io.Source\nval s = 1 // 1\n```\n\n```scala\ndef map[A, B](oa: Option[A])(f: A => B): Option[B] = None // map(None)(identity) == None\n```\n\n<!-- study:feedback abc -->\n```scala\nval later = 2 // 2\n```\n');
  const row = asked('p001');
  const text = await f.build([row]).entry(row);
  assert.equal(text, '### 물은 것 · monad/p001\n> def pure\\[A\\](a: A) what?\n\n실행 확인 · executed\n\n```scala\ndef pair[T](x: T): (T, T) = (x, x) // pair(1) == (1, 1)\n```\n');
  // the screened-out import and the unsolved problem's own `map` were never run: one run, for `pair`
  assert.equal(f.calls.length, 1);
  assert.ok(!text.includes('import') && !text.includes('None') && !text.includes('later') && !text.includes('not this one'));
  // once the problem is solved, defining its names is no longer an answer to hide
  const solved = [reviewed('p001', 'monad/p001.answer.md', { verdict: 'pass', cause: 'none', passed: 1, total: 1 }), row];
  const later = await f.build(solved).entry(row);
  assert.ok(later.includes('def map[A, B]'));
});
test('a question without a checkable example is only its text; an example that does not hold or compile stays pending', async t => {
  const f = fixture(t, { runner: async (command, args, options) => ({ code: 1, output: 'FAIL  x\n0/1\n' }) });
  f.put('p001.chat.md', '\n## ' + at + ' · agy · chat\n\n### Learner\nq\n\n### Coach\nProse only.\n\n```scala\nval x = 1 // 2\n```\n');
  const row = asked('p001', { question: '1. a - b' });
  assert.equal(await f.build([row]).entry(row), '### 물은 것 · monad/p001\n> 1\\. a - b\n');
  const missing = asked('p404');
  assert.equal(await f.build([missing]).entry(missing), '### 물은 것 · monad/p404\n> def pure\\[A\\](a: A) what?\n');
});
test('a saved example is a pending line until its code is executed; a syntax-fact example names its gap', async t => {
  const f = fixture(t);
  f.put('p001.example.md', '---\nsource: monad/p001.md\nverified: false\n---\n# 풀이 예제\n\n```scala\n@main def demo(): Unit =\n  println(1) // 1\n```\n');
  f.put('p001.example2.md', '---\nverified: false\nkind: fact\n---\n# 문법 예제\n\n```scala\nval n = List(1, 2).size // 2\n```\n');
  const pending = { at, field: 'monad', id: 'p001', event: 'example', path: 'monad/p001.example.md', verified: false };
  assert.equal(await f.build([pending]).entry(pending), '### 오늘 · monad/p001\n예제 저장 · monad/p001.example.md · 검증 대기\n');
  assert.equal(f.calls.length, 0);
  const fact = { at, field: 'monad', id: 'p001', event: 'example', path: 'monad/p001.example2.md', verified: false, kind: 'fact', gap: 'List size' };
  const text = await f.build([fact]).entry(fact);
  assert.equal(text, '### 오늘 · monad/p001\n문법 예제 · List size · monad/p001.example2.md\n\n실행 확인 · executed\n\n```scala\nval n = List(1, 2).size // 2\n```\n');
  const outside = { ...pending, path: '../../etc/passwd' };
  assert.equal(await f.build([outside]).entry(outside), '### 오늘 · monad/p001\n예제 저장 · ../../etc/passwd · 검증 대기\n');
});

test('result comments: the three shapes are checked; prose, nested lines and block strings are not', () => {
  assert.deepEqual(extractChecks('def pair[T](x: T): (T, T) = (x, x) // pair(1) == (1, 1)'), [{ expr: 'pair(1)', expect: '(1, 1)' }]);
  assert.deepEqual(extractChecks('val n = xs.size // 3\nval s: String = "a" // "a"'), [{ expr: 'n', expect: '3' }, { expr: 's', expect: '"a"' }]);
  assert.deepEqual(extractChecks('xs.map(_ + 1) // List(2, 3)\nprintln(n + 1) // 4\nSome(1) // Some(1)'), [{ expr: 'xs.map(_ + 1)', expect: 'List(2, 3)' }, { expr: 'n + 1', expect: '4' }, { expr: 'Some(1)', expect: 'Some(1)' }]);
  assert.deepEqual(extractChecks('f(1) // returns the next number\ng(2) // error\ndef h = 1 // 1\n  nested(3) // 3\nwrap(\n  4) // 4\nk(5) // see "above" // 5\nm(6) // 6 ...'), []);
  assert.deepEqual(extractChecks('val a = "x // y" // "x // y"'), [{ expr: 'a', expect: '"x // y"' }]);
  assert.deepEqual(extractChecks('val t = """a\nb""" // "a\\nb"\nf(1) // 1'), []);
  assert.deepEqual(extractChecks('a == b // a == b == c'), []);
  assert.deepEqual(codeBlocks('x\n```scala\nA\n```\n````\nB\n```\nstill B\n````\n```python\nC\n```\n~~~\nD\n'), ['A', 'B\n```\nstill B']);
});
test('verifyExample runs a screened example through the injected runner; the screen refuses before any run; failures stay pending', async () => {
  const calls = [];
  const runner = output => async (command, args, options) => { calls.push({ command, args, files: options.cwd }); return { code: output.code, output: output.text }; };
  const code = 'def pair[T](x: T): (T, T) = (x, x) // pair(1) == (1, 1)';
  const ok = await verifyExample(code, { run: runner({ code: 0, text: 'PASS  pair(1) == (1, 1)\n1/1\n' }) });
  assert.equal(ok.place, 'canonical');
  assert.deepEqual(calls[0].args.slice(0, 3), ['run', 'answer.scala', 'note.tests.scala']);
  const before = calls.length;
  const refused = await verifyExample('import scala.io.Source\nval s = 1 // 1', { run: runner({ code: 0, text: 'PASS  s\n1/1\n' }) });
  assert.deepEqual([refused.place, calls.length], ['pending', before]);
  const noCheck = await verifyExample('def f = 1', { run: runner({ code: 0, text: '' }) });
  assert.deepEqual([noCheck.place, calls.length], ['pending', before]);
  const held = await verifyExample(code, { run: runner({ code: 1, text: 'FAIL  pair(1) == (1, 1)\n0/1\n' }) });
  assert.deepEqual([held.place, held.facts.ran, held.facts.compiled, held.facts.held], ['pending', true, true, 0]);
  const broken = await verifyExample(code, { run: runner({ code: 1, text: '[error] ./answer.scala:2:1\n[error] boom\nCompilation failed\n' }) });
  assert.deepEqual([broken.place, broken.facts.compiled], ['pending', false]);
  const lost = await verifyExample(code, { run: async () => { throw Object.assign(Error('spawn'), { code: 'ENOENT' }); } });
  assert.deepEqual([lost.place, lost.facts.ran], ['pending', false]);
  const unsolved = await verifyExample('def map[A](a: A) = a // map(1) == 1', { unsolvedNames: new Set(['map']), run: runner({ code: 0, text: 'PASS  x\n1/1\n' }) });
  assert.deepEqual([unsolved.place, calls.length], ['nowhere', before + 2]);
});

test('pending drafts sit under one titled section after the canonical note; an unsolved answer in a draft is left out', () => {
  const draft = prepareDraft('# 검증 대기 자료\n\n## 오늘\n- a\n### 하위\n```scala\ndef map[A](a: A) = a\n```\n```scala\nval ok = 1\n```\n', new Set(['map']));
  assert.equal(draft, '### 오늘\n- a\n**하위**\n(생략 · 진행 중인 문제의 풀이 가능 코드 / omitted: answer to an unsolved problem)\n```scala\nval ok = 1\n```');
  const page = composePage('# 2026-12-01\n\n### 오늘\nfact\n', [draft]);
  assert.ok(page.startsWith('# 2026-12-01\n\n### 오늘\nfact\n\n---\n\n## 코치 설명 · Coach notes\n'));
  assert.equal(composePage('# d\n', []), '# d\n');
  assert.equal(composePage('# d\n', ['', '']), '# d\n');
});
test('text from records is escaped so a Markdown preview shows it literally', () => {
  assert.equal(escapeMarkdown('a[0] *b* _c_ `d` <e> #f !g | \\ & ~ $'), 'a\\[0\\] \\*b\\* \\_c\\_ \\`d\\` \\<e\\> \\#f \\!g \\| \\\\ \\& \\~ \\$');
  assert.equal(escapeMarkdown('line\none'), 'line one');
});
