import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codeBlocks, extractChecks, verifyExample } from '../note-examples.mjs';
import { createEntryBuilder, composePage, escapeMarkdown, prepareDraft } from '../note-entries.mjs';

// What an event adds to the day's note is the verified `noteEntry` rule and which problems a closed day lists is `progressListed`; these tests
// cover only the boundary that reads records and problem files into those facts and writes the entry text.
const at = '2026-11-30T12:00:00.000Z', DAY = '2026-11-30';
const pass = id => ({ at, field: 'monad', id, event: 'reviewed', verdict: 'pass', cause: 'none', gap: null, judge: 'tests', answer: 'monad/' + id + '.answer.md', passed: 1, total: 1 });
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'note-entries-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'monad'));
  const put = (name, text) => writeFileSync(join(root, 'monad', name), text);
  const build = (rows, lessonsBlock) => createEntryBuilder({ root, safeRead: path => readFileSync(path, 'utf8'), rows, lessonsBlock });
  return { root, put, build };
}

test('a drill or a recall is one compact line; submissions, verdicts, questions and examples add nothing, whatever they hold', async t => {
  const f = fixture(t);
  const drill = { at, field: 'scala', set: 'core/a', id: null, event: 'drilled', asked: 3, missed: 1 };
  const recall = { at, field: null, id: null, note: '2026-11-28', event: 'recalled', asked: 2, missed: 0 };
  const builder = f.build([drill, recall]);
  assert.equal(builder.entry(drill), '### 오늘 · scala/core/a\n암기 기록 · 질문 3개 · 놓친 항목 1개\n');
  assert.equal(builder.entry(recall), '### 오늘 · 2026-11-28\n노트 복습 기록 · 질문 2개 · 놓친 항목 0개\n');
  const noisy = { at, field: 'monad', id: 'p001', source: 'monad/p001.md', question: 'def pure[A](a: A) what?', verdict: 'fail', path: 'monad/p001.example.md', workMs: 1, help: 'ai' };
  for (const event of ['asked', 'answered', 'reviewed', 'example', 'posed', 'noted']) assert.equal(builder.entry({ ...noisy, event }), '');
});

test('a closed day lists the problems worked on that day that have no pass on or before it, by title, and nothing else', async t => {
  const f = fixture(t);
  f.put('p001.md', '---\nid: p001\n---\n# 구성 / Composition\n');
  f.put('p002.md', '# Operations\n');
  const later = '2026-12-02T12:00:00.000Z', close = day => ({ at: later, event: 'day-closed', day }), today = { today: '2026-12-03' };
  const rows = [
    { at: '2026-11-28T12:00:00.000Z', field: 'monad', id: 'p004', event: 'asked' },
    { at, field: 'monad', id: 'p001', event: 'answered' },
    { at, field: 'monad', id: 'p001.1', parent: 'p001', event: 'asked' },
    { at, field: 'monad', id: 'p001.3', parent: 'p001', proposal: true, event: 'answered' },
    { at, field: 'monad', id: 'p002', event: 'asked' },
    { at, field: 'monad', id: 'p003', event: 'answered' },
    { ...pass('p002') },
    { at: later, field: 'monad', id: 'p005', event: 'answered' },
    { at: later, field: 'monad', id: 'p001', event: 'reviewed', verdict: 'pass', judge: 'tests' }
  ];
  const builder = f.build(rows);
  // p001 (with its child and proposal) and p003 have no pass by the end of the day; p002 passed that day; p004 was another day; p005 is later.
  // p001 passes two days later: the day still lists it.
  assert.equal(builder.entry(close(DAY), today), '- 진행 중 · 구성 / Composition\n- 진행 중 · monad/p003');
  assert.equal(builder.entry(close('2026-11-28'), today), '- 진행 중 · monad/p004');
  assert.equal(builder.entry(close('2026-12-02'), today), '- 진행 중 · monad/p005');
  // today is never closed, and a day nothing was worked on lists nothing
  assert.equal(builder.entry(close('2026-12-03'), today), '');
  assert.equal(builder.entry(close('2026-11-29'), today), '');
  // an old session-ended record adds nothing
  assert.equal(builder.entry({ at, event: 'session-ended' }, today), '');
});

test('a pass row names the lessons of its problem through the caller; an unsolved problem asks for names that are hidden from drafts', async t => {
  const f = fixture(t);
  f.put('p001.md', '# P\n\n```scala\ndef pure[A](a: A): Option[A]\n```\n');
  const row = pass('p001'), seen = [];
  const builder = f.build([row], r => { seen.push(r.id); return 'BLOCK'; });
  assert.equal(builder.entry(row, { kind: 'lessons' }), 'BLOCK');
  assert.equal(builder.entry(row), '');
  assert.deepEqual(seen, ['p001']);
  assert.deepEqual([...f.build([{ at, field: 'monad', id: 'p001', event: 'asked' }]).unsolved([{ field: 'monad', id: 'p001' }])], ['pure']);
  assert.deepEqual([...builder.unsolved([row])], []);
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
test('verifyExample for a taught item: an unrecorded item is never run; a missing verifier is reported, not mistaken for a failed check', async () => {
  let calls = 0;
  const run = async () => { calls++; return { code: 0, output: 'PASS  a\n1/1\n' }; };
  const code = 'val a = 1 // 1';
  const kept = await verifyExample(code, { kind: 'taught', recorded: true, run });
  assert.deepEqual([kept.place, kept.attempted, kept.facts.recorded, calls], ['canonical', true, true, 1]);
  const unrecorded = await verifyExample(code, { kind: 'taught', recorded: false, run });
  assert.deepEqual([unrecorded.place, unrecorded.attempted, calls], ['nowhere', false, 1]);
  const required = await verifyExample('def map[A](a: A) = a // map(1) == 1', { kind: 'taught', unsolvedNames: new Set(['map']), run });
  assert.deepEqual([required.place, calls], ['nowhere', 1]);
  const lost = await verifyExample(code, { kind: 'taught', run: async () => { throw Object.assign(new Error('spawn'), { code: 'ENOENT' }); } });
  assert.deepEqual([lost.place, lost.attempted, lost.facts.ran, lost.unavailable], ['pending', true, false, 'scala-cli not found']);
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
