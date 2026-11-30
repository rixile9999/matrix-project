import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { reviewText } from '../grade.mjs';
import { parseReply } from '../index.mjs';
import { checkItems, lessonsFileText, parseLessonsFile } from '../note-lessons.mjs';
import { main, produceLessons, safeReader } from '../lessons.mjs';
import { at, fakeRun, folder, replyOf, RECORDED } from './lessons-fixture.mjs';

// Which items are kept, pending or dropped is the verified `noteHome` rule (kind 'taught') and `lessonsDue`; these tests cover the boundary:
// reading a problem's records into the request, the reply's shape, the verifier calls through an injected runner and the files written.
const produce = (f, generate, extra = {}) => produceLessons({ root: f.root, field: 'scala', id: 'p001', generate, run: fakeRun, ...extra });
const logged = f => readFileSync(join(f.root, 'log.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);

test('the request carries the problem and its children, failed attempts with their executed output oldest first, the passing submission, the questions and the titles already in the book', async t => {
  const f = folder(t);
  f.put('p001.1.md', '# Child\n\n```scala\ndef fold1(xs: List[Int]): Int\n```\n');
  f.put('p001.1.answer.md', '---\nattempt: 1\n---\nchild answer');
  f.put('p001.1.review.md', reviewText({ verdict: 'fail', passed: 0, total: 2, answer: 'scala/p001.1.answer.md', answerHash: 'h', tests: 't', testsHash: 't', at, output: 'FAIL  fold1(List()) == 0\n0/2' }));
  f.put('p000.lessons.md', lessonsFileText({ problem: 'scala/p000', title: 'Earlier', provider: 'qwen', createdAt: at, items: { lessons: [{ title: 'Reused  title', example: 'val a = 1 // 1', line: '' }], errors: [], terms: [] } }));
  const child = { at, field: 'scala', id: 'p001.1', parent: 'p001', depth: 1, proposal: false };
  f.append(f.asked, { ...f.asked, id: 'p001.1', question: 'Child question' }, { ...f.asked, id: 'p009', question: 'Other problem' }, f.rows[0], f.rows[1], { ...child, event: 'reviewed', verdict: 'fail', judge: 'tests', answer: 'scala/p001.1.answer.md', passed: 0, total: 2 }, f.rows[2], f.rows[3]);
  let request;
  await produce(f, async r => { request = r; return replyOf(); }, { dryRun: true });
  assert.equal(request.action, 'lessons');
  assert.equal(request.provider, 'qwen');
  assert.ok(request.problem.includes('# Operations') && request.problem.includes('def fold1'));
  const grading = request.grading;
  assert.ok(grading.indexOf('p001 attempt 1 (fail)') < grading.indexOf('p001.1 attempt 1 (fail)'));
  assert.ok(grading.includes('Required: B') && grading.includes('FAIL  fold1(List()) == 0') && grading.includes('pure(f)'));
  assert.ok(!grading.includes('case Some(x)'));
  assert.ok(request.draft.includes('case Some(x) => Some(f(x))') && !request.draft.includes('attempt: 2'));
  assert.equal(request.message, '- What is a type parameter?\n- Child question');
  assert.equal(request.selection, 'Reused title');
});

test('the reply is checked for shape before anything runs: counts, types, sizes and single lines', () => {
  const reply = replyOf();
  assert.deepEqual(checkItems(reply).lessons[0], { title: 'A size is counted', example: 'val sizeOf = List(1, 2, 3).size // 3', line: 'One line.' });
  assert.deepEqual(checkItems({ ...reply, lessons: [{ title: ' t ', example: 'val a = 1 // 1\n', extra: 'dropped' }] }).lessons, [{ title: 't', example: 'val a = 1 // 1', line: '' }]);
  const refused = bad => assert.throws(() => checkItems({ ...reply, ...bad }), /Invalid lessons reply/);
  refused({ lessons: [] });
  refused({ lessons: Array.from({ length: 7 }, () => reply.lessons[0]) });
  refused({ errors: Array.from({ length: 5 }, () => reply.errors[0]) });
  refused({ terms: 'none' });
  refused({ lessons: [{ title: 'two\nlines', example: 'val a = 1 // 1' }] });
  refused({ lessons: [{ title: 'no example' }] });
  refused({ errors: [{ message: 'm', meaning: 'x'.repeat(301), example: 'e' }] });
  refused({ terms: [null] });
  assert.deepEqual(checkItems({ lessons: reply.lessons }).errors, []);
  const parsed = parseReply(JSON.stringify(replyOf({ extra: 1 })), 'lessons');
  assert.deepEqual(Object.keys(parsed), ['message', 'lessons', 'errors', 'terms']);
  assert.throws(() => parseReply(JSON.stringify({ message: 'm' }), 'lessons'), /Invalid lessons reply/);
});

test('each path through the verifier: verified is kept; a failed check, an unscreened or uncheckable example stays pending; a required name, an unrecorded error go nowhere and are never run', async t => {
  const f = folder(t);
  f.append(f.asked, ...f.rows);
  const calls = [];
  const run = async (command, args, options) => { calls.push(readFileSync(join(options.cwd, 'answer.scala'), 'utf8')); return fakeRun(command, args, options); };
  const reply = replyOf({
    lessons: [
      { title: 'Kept', example: 'val sizeOf = List(1, 2, 3).size // 3', line: '' },
      { title: 'Failed check', example: 'val wrong = 1 // 2', line: '' },
      { title: 'Unscreened', example: 'import scala.io.Source\nval two = 2 // 2', line: '' },
      { title: 'Defines a required name', example: 'def map[A, B](xs: List[A])(f: A => B): List[B] = xs.map(f)\nmap(List(1))(_ + 1) // List(2)', line: '' },
      { title: 'Not checkable', example: 'val plain = 1', line: '' }
    ],
    errors: [{ message: 'never printed', meaning: 'm', example: 'val a = 1 // 1' }, { message: RECORDED, meaning: 'm', example: 'val b = 2 // 2' }],
    terms: [{ name: 'n', english: 'No result comment', definition: 'd', example: 'def idOf[T](x: T): T = x' }]
  });
  const result = await produceLessons({ root: f.root, field: 'scala', id: 'p001', generate: async () => reply, run, dryRun: true });
  assert.deepEqual(result.kept.lessons.map(i => i.title), ['Kept']);
  assert.deepEqual(result.kept.errors.map(i => i.message), [RECORDED]);
  assert.deepEqual(result.pending.lessons.map(i => i.title), ['Failed check', 'Unscreened', 'Not checkable']);
  assert.deepEqual(result.pending.terms.map(i => i.english), ['No result comment']);
  const nowhere = result.dropped.filter(d => d.place === 'nowhere');
  assert.deepEqual(nowhere.map(d => d.label), ['Defines a required name', 'never printed']);
  assert.match(nowhere[0].reason, /defines `map`/);
  assert.match(nowhere[1].reason, /does not occur in any recorded executed output/);
  // run only for the three screened examples that may run: kept lesson, failed check, recorded error
  assert.equal(calls.length, 3);
  assert.ok(!calls.some(code => code.includes('def map') || code.includes('val a = 1')));
  assert.ok(result.draft.includes('Failed check') && !result.draft.includes('Defines a required name') && !result.draft.includes('never printed'));
});

test('a verifier that is not installed writes nothing and the same problem succeeds later; a pass is required and a problem is processed once', async t => {
  const f = folder(t);
  f.append(f.asked, ...f.rows);
  const before = readFileSync(join(f.root, 'log.jsonl'), 'utf8');
  await assert.rejects(produce(f, async () => replyOf({ lessons: [{ title: 'T', example: 'val missing = 1 // 1', line: '' }] })), /Verifier unavailable/);
  assert.equal(existsSync(join(f.root, 'scala/p001.lessons.md')), false);
  assert.equal(existsSync(join(f.root, 'scala/NOTES.md')), false);
  assert.equal(readFileSync(join(f.root, 'log.jsonl'), 'utf8'), before);
  await assert.rejects(produce(f, async () => { throw new Error('coach down'); }), /coach down/);
  assert.equal(existsSync(join(f.root, 'scala/p001.lessons.md')), false);
  const result = await produce(f, async () => replyOf());
  assert.equal(result.written, true);
  assert.deepEqual(logged(f).at(-1), { ...logged(f).at(-1), event: 'noted', field: 'scala', id: 'p001', provider: 'qwen', lessons: 1, errors: 1, terms: 1 });
  await assert.rejects(produce(f, async () => replyOf()), /already has lessons/);
  const g = folder(t);
  g.append(g.asked, g.rows[0], g.rows[1]);
  await assert.rejects(produceLessons({ root: g.root, field: 'scala', id: 'p001', generate: async () => replyOf(), run: fakeRun }), /no executed pass/);
  await assert.rejects(produceLessons({ root: g.root, field: 'scala', id: 'p001.1', generate: async () => replyOf(), run: fakeRun }), /Only a root problem/);
});

test('the lessons file is written once: front matter, one JSON block equal to the rendered items; empty lists when nothing survives', async t => {
  const f = folder(t);
  f.append(f.asked, ...f.rows);
  const result = await produce(f, async () => replyOf(), { now: () => new Date(at), model: 'm1', effort: 'high' });
  const text = readFileSync(join(f.root, 'scala/p001.lessons.md'), 'utf8');
  assert.equal(text, result.lessons);
  assert.match(text, /^---\nproblem: scala\/p001\nprovider: qwen\nmodel: m1\neffort: high\ncreated_at: 2026-11-30T12:00:00.000Z\nverified: true\n---\n\n```study-lessons\n/);
  const { items, meta } = parseLessonsFile(text);
  assert.deepEqual(items, result.kept);
  assert.equal(meta.verified, 'true');
  const rendered = text.slice(text.indexOf('\n```\n', text.indexOf('study-lessons')) + 5);
  assert.ok(rendered.startsWith('\n# Operations\n\n## A size is counted\n```scala\nval sizeOf = List(1, 2, 3).size // 3\n```\nOne line.'));
  assert.ok(rendered.includes('### `Required: B`') && rendered.includes('- **타입 매개변수 (type parameter)** — A name for a type.'));
  const g = folder(t);
  g.append(g.asked, ...g.rows);
  const none = await produceLessons({ root: g.root, field: 'scala', id: 'p001', run: fakeRun, generate: async () => replyOf({ lessons: [{ title: 'W', example: 'val wrong = 1 // 2', line: '' }], errors: [], terms: [] }) });
  assert.deepEqual(none.counts, { lessons: 0, errors: 0, terms: 0 });
  assert.deepEqual(parseLessonsFile(readFileSync(join(g.root, 'scala/p001.lessons.md'), 'utf8')).items, { lessons: [], errors: [], terms: [] });
  assert.equal(existsSync(join(g.root, 'scala/NOTES.md')), false);
  assert.equal(logged(g).at(-1).lessons, 0);
});

test('the backfill command: refusals, --dry-run writes nothing and prints the would-be files, then a real run writes both', async t => {
  const f = folder(t);
  f.append(f.asked, ...f.rows);
  const lines = [], io = { log: line => lines.push(line), generate: async () => replyOf(), run: fakeRun };
  const args = [...['scala/p001.md', '--dir', f.root]];
  const logBefore = readFileSync(join(f.root, 'log.jsonl'), 'utf8');
  await main([...args, '--dry-run'], io);
  assert.ok(lines[0].includes('kept 1 lessons, 1 errors, 1 terms'));
  assert.ok(lines[0].includes('--- scala/p001.lessons.md (not written) ---') && lines[0].includes('--- scala/NOTES.md (not written) ---') && lines[0].includes('# Operations'));
  assert.equal(existsSync(join(f.root, 'scala/p001.lessons.md')), false);
  assert.equal(existsSync(join(f.root, 'scala/NOTES.md')), false);
  assert.equal(readFileSync(join(f.root, 'log.jsonl'), 'utf8'), logBefore);
  await main(args, io);
  assert.ok(lines[1].endsWith('wrote scala/p001.lessons.md and scala/NOTES.md'));
  assert.ok(readFileSync(join(f.root, 'scala/NOTES.md'), 'utf8').startsWith('<!-- Generated'));
  await assert.rejects(main(args, io), /already has lessons/);
  await main([...args, '--dry-run'], io);
  assert.ok(lines[2].includes('not written'));
  await assert.rejects(main(['scala/p001.1.md', '--dir', f.root], io), /root problem/);
  await assert.rejects(main(['scala/p001.md', '--provider', 'gpt', '--dir', f.root], io), /Unknown provider/);
  await assert.rejects(main(['scala/p001.md', '--bogus'], io), /Unknown option/);
  await assert.rejects(main(['--dir', f.root], io), /Usage/);
  const g = folder(t);
  g.append(g.asked);
  await assert.rejects(main(['scala/p001.md', '--dir', g.root], io), /no executed pass/);
  assert.equal(safeReader()(join(g.root, 'nothing')), '');
});
