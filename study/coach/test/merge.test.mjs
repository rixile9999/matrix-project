import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseReply } from '../index.mjs';
import { MERGE_FILE, bookOf, composeBook, readMergeGroups, writeBook } from '../book.mjs';
import { lessonsFileText } from '../note-lessons.mjs';
import { main } from '../lessons.mjs';
import { judgeGroups, mergeFacts, offerOf, produceMerge } from '../merge.mjs';
import { safeReader } from '../lessons.mjs';
import { at, folder } from './lessons-fixture.mjs';

// Which groups are accepted, which items are left out and when the merge is due are the verified rules (`acceptsMergeGroups`, `mergeKeeps`,
// `mergeIsDue`, `mergeIsWorthAsking`); these tests cover the boundary: the request and reply text, the numbers-to-keys mapping, the merge
// file, the book composed with groups, the log line and the command. The coach is always an injected function.
const item = title => ({ title, example: 'val a = 1 // 1', line: '' });
const err = (message, meaning) => ({ message, meaning, example: 'val e = 1 // 1' });
const term = (name, english, definition) => ({ name, english, definition, example: 'val t = 1 // 1' });
const GOAL = '# Goal\n\n```study-goal\n{"title":"Scala","criteria":[{"id":"a","problem":"p001.md","description":"x"},{"id":"b","problem":"p002.md","description":"y"}]}\n```\n';
const pass2 = { at, field: 'scala', id: 'p002', parent: null, depth: 0, proposal: false, event: 'reviewed', verdict: 'pass', judge: 'tests', answer: 'scala/p002.answer.md' };
const FIRST = [item('Map keeps the shape'), item('Flat map chains')];
const SECOND = [item('Chaining with for')];

function field(t, { passed = true } = {}) {
  const f = folder(t);
  f.put('GOAL.md', GOAL);
  const lessons = (id, title, items) => { f.put(id + '.md', '# ' + title + '\n'); f.put(id + '.lessons.md', lessonsFileText({ problem: 'scala/' + id, title, provider: 'codex', createdAt: at, items })); };
  lessons('p001', 'One', { lessons: FIRST, errors: [err('Required: A => Option[C]', 'The function must return an Option'), err('Required: A => Option[Any]', 'A function that returns an option is needed'), err('Found: Unit', 'A result is missing')], terms: [term('펑터', 'functor', 'A mappable thing'), term('모나드', 'monad', 'A flat-mappable thing')] });
  lessons('p002', 'Two', { lessons: SECOND, errors: [], terms: [term('펑터 법칙', 'functor law', 'Identity and composition')] });
  if (passed) f.append(f.asked, ...f.rows, pass2);
  return f;
}
const logged = f => readFileSync(join(f.root, 'log.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const reply = merge => async () => ({ provider: 'qwen', message: 'ok', merge });
const read = (f, name) => readFileSync(join(f.root, 'scala', name), 'utf8');
const PROPOSED = [
  { keep: 'E2', drop: ['E1'] }, { keep: 'L1', drop: ['E3'] }, { keep: 'E3', drop: ['E2'] }, { keep: 'L9', drop: ['L1'] }, { keep: 'L1', drop: ['L2', 'L2'] },
  { keep: 'T1', drop: ['T1'] }, { keep: 'L3', drop: [] }, { keep: 'x', drop: ['L1'] }, { keep: 'L1', drop: ['L3'] }
];

test('the request numbers the items per section in book order; the reply is checked for shape only and carries nothing but names', async t => {
  const f = field(t);
  let request;
  await produceMerge({ root: f.root, field: 'scala', generate: async r => { request = r; return { message: 'm', merge: [] }; }, dryRun: true });
  assert.equal(request.action, 'merge');
  assert.equal(request.provider, 'qwen');
  assert.equal(request.problem, [
    'L1 Map keeps the shape', 'L2 Flat map chains', 'L3 Chaining with for',
    'E1 Required: A => Option[C] — The function must return an Option', 'E2 Required: A => Option[Any] — A function that returns an option is needed', 'E3 Found: Unit — A result is missing',
    'T1 펑터 (functor) — A mappable thing', 'T2 모나드 (monad) — A flat-mappable thing', 'T3 펑터 법칙 (functor law) — Identity and composition'
  ].join('\n'));
  const parsed = parseReply(JSON.stringify({ message: 'm', merge: [{ keep: 'E1', drop: ['E2'], text: 'new words' }], note: 'x' }), 'merge');
  assert.deepEqual(parsed, { message: 'm', merge: [{ keep: 'E1', drop: ['E2'] }] });
  assert.deepEqual(parseReply(JSON.stringify({ message: 'm', merge: [] }), 'merge').merge, []);
  for (const merge of [undefined, 'E1', [{ keep: 1, drop: [] }], [{ keep: 'E1', drop: 'E2' }], [{ keep: 'E1', drop: [2] }], [null], [{ keep: 'E'.repeat(13), drop: [] }], Array.from({ length: 101 }, () => ({ keep: 'E1', drop: [] }))]) {
    assert.throws(() => parseReply(JSON.stringify({ message: 'm', merge }), 'merge'), /Invalid merge reply/);
  }
});

test('each reply group is judged by the rule in reply order: an invalid one never stops the others; groups are stored by key, not by number, and nothing is written in a dry run', async t => {
  const f = field(t);
  const before = readFileSync(join(f.root, 'log.jsonl'), 'utf8');
  const result = await produceMerge({ root: f.root, field: 'scala', generate: reply(PROPOSED), dryRun: true, now: () => new Date(at) });
  assert.deepEqual(result.proposals.map(p => p.accepted), [true, false, false, false, false, false, false, false, true]);
  assert.deepEqual(result.proposals.map(p => p.why), ['', "a drop names no item of the keeper's section", 'an item is already in an earlier group', 'the keeper names no item', 'a drop is listed twice', 'the keeper is among its drops', 'it drops nothing', 'the keeper names no item', '']);
  assert.deepEqual(result.groups, [{ section: 'errors', keep: 'Required: A => Option[Any]', drop: ['Required: A => Option[C]'] }, { section: 'lessons', keep: 'Map keeps the shape', drop: ['Chaining with for'] }]);
  assert.deepEqual(result.proposals[0].dropTexts, ['Required: A => Option[C] — The function must return an Option']);
  assert.equal(result.merged, 2);
  assert.deepEqual(readMergeGroups(result.file), result.groups);
  assert.ok(result.book.includes('Required: A => Option[Any]') && !result.book.includes('Option[C]') && !result.book.includes('Chaining with for') && !result.book.includes('## Two'));
  assert.ok(result.book.includes('functor law'));
  assert.equal(existsSync(join(f.root, 'scala', MERGE_FILE)), false);
  assert.equal(existsSync(join(f.root, 'scala/NOTES.md')), false);
  assert.equal(readFileSync(join(f.root, 'log.jsonl'), 'utf8'), before);
  // a number beyond what the coach was shown, and a number in another section, name nothing
  assert.deepEqual(judgeGroups([{ keep: 'E1', drop: ['E4'] }, { keep: 'E1', drop: ['L1'] }, { keep: 'E1', drop: ['e2'] }], { lessons: 3, errors: 3, terms: 3 }).map(j => j.accepted), [false, false, true]);
});

test('the merge file is written once with the accepted groups by key, the lessons files are untouched, the book is regenerated, one log line is added, and a second run refuses', async t => {
  const f = field(t);
  const lessonsBefore = [read(f, 'p001.lessons.md'), read(f, 'p002.lessons.md')];
  const fullBook = writeBook({ root: f.root, field: 'scala', safeRead: safeReader() }).text;
  const result = await produceMerge({ root: f.root, field: 'scala', generate: reply(PROPOSED), now: () => new Date(at), model: 'm1', effort: 'high' });
  assert.equal(result.written, true);
  const text = read(f, MERGE_FILE);
  assert.equal(text, result.file);
  assert.match(text, /^---\nfield: scala\nprovider: qwen\nmodel: m1\neffort: high\ncreated_at: 2026-11-30T12:00:00.000Z\n---\n\n```study-merge\n\{\n  "groups": \[/);
  assert.ok(text.includes('# scala · merged\n\n- errors · `Required: A => Option[Any]` ← `Required: A => Option[C]`\n- lessons · `Map keeps the shape` ← `Chaining with for`\n'));
  assert.deepEqual(logged(f).at(-1), { at, field: 'scala', id: null, parent: null, depth: null, event: 'noted', provider: 'qwen', merged: 2 });
  assert.deepEqual([read(f, 'p001.lessons.md'), read(f, 'p002.lessons.md')], lessonsBefore);
  const book = read(f, 'NOTES.md');
  assert.equal(book, result.book);
  assert.ok(!book.includes('Option[C]') && !book.includes('Chaining with for') && book.includes('Option[Any]'));
  let asked = 0;
  await assert.rejects(produceMerge({ root: f.root, field: 'scala', generate: async () => { asked++; return { merge: [] }; } }), /already exists/);
  assert.equal(asked, 0);
  // the dry run of a field that is merged already still shows what the coach would choose; deleting the file restores the full book
  assert.equal((await produceMerge({ root: f.root, field: 'scala', generate: reply([]), dryRun: true })).groups.length, 0);
  writeFileSync(join(f.root, 'scala', MERGE_FILE), 'garbage');
  assert.equal(bookOf({ root: f.root, field: 'scala', safeRead: safeReader() }).text, fullBook);
  writeFileSync(join(f.root, 'scala', MERGE_FILE), text);
  assert.equal(writeBook({ root: f.root, field: 'scala', safeRead: safeReader() }).changed, false);
});

test('an unavailable coach writes nothing and the same field succeeds later; a book with fewer than two items in every section needs no coach and gets an empty file', async t => {
  const f = field(t);
  const before = readFileSync(join(f.root, 'log.jsonl'), 'utf8');
  await assert.rejects(produceMerge({ root: f.root, field: 'scala', generate: async () => { throw new Error('coach down'); } }), /coach down/);
  await assert.rejects(produceMerge({ root: f.root, field: 'scala', generate: reply([{ keep: 1, drop: [] }]) }), /Invalid merge reply/);
  assert.equal(existsSync(join(f.root, 'scala', MERGE_FILE)), false);
  assert.equal(existsSync(join(f.root, 'scala/NOTES.md')), false);
  assert.equal(readFileSync(join(f.root, 'log.jsonl'), 'utf8'), before);
  assert.equal((await produceMerge({ root: f.root, field: 'scala', generate: reply([]) })).written, true);
  assert.deepEqual(readMergeGroups(read(f, MERGE_FILE)), []);
  assert.deepEqual(logged(f).at(-1).merged, 0);
  const g = folder(t);
  g.put('p001.lessons.md', lessonsFileText({ problem: 'scala/p001', title: 'One', provider: 'codex', createdAt: at, items: { lessons: [item('Only rule')], errors: [], terms: [] } }));
  const lone = await produceMerge({ root: g.root, field: 'scala', generate: async () => { throw new Error('must not be asked'); } });
  assert.deepEqual([lone.asked, lone.written, lone.groups], [false, true, []]);
  assert.match(read(g, MERGE_FILE), /"groups": \[\]/);
  await assert.rejects(produceMerge({ root: g.root, field: 'nothing', generate: reply([]) }), /does not exist/);
  await assert.rejects(produceMerge({ root: g.root, field: '../x', generate: reply([]) }), /Not a field name/);
});

test('the book with groups: order is kept, a keeper stays, dropped items are gone, a keeper that is absent or itself dropped keeps its items, other sections and a broken file change nothing', () => {
  const files = [{ id: 'p001', items: { lessons: [item('A'), item('B'), item('C')], errors: [err('e1', 'm'), err('e2', 'm')], terms: [] } }];
  const titles = text => text.split('\n').filter(line => /^### /.test(line)).map(line => line.slice(4));
  const book = groups => titles(composeBook({ field: 'x', files, groups }));
  assert.deepEqual(book([]), ['A', 'B', 'C', '`e1`', '`e2`']);
  assert.deepEqual(book([{ section: 'lessons', keep: 'C', drop: ['A'] }]), ['B', 'C', '`e1`', '`e2`']);
  assert.deepEqual(book([{ section: 'lessons', keep: 'B', drop: ['A', 'C'] }]), ['B', '`e1`', '`e2`']);
  assert.deepEqual(book([{ section: 'lessons', keep: 'Z', drop: ['A'] }]), ['A', 'B', 'C', '`e1`', '`e2`']);
  assert.deepEqual(book([{ section: 'lessons', keep: 'B', drop: ['A'] }, { section: 'lessons', keep: 'C', drop: ['B'] }]), ['A', 'B', 'C', '`e1`', '`e2`']);
  assert.deepEqual(book([{ section: 'errors', keep: 'e2', drop: ['e1', 'A'] }]), ['A', 'B', 'C', '`e2`']);
  assert.deepEqual(book([{ section: 'terms', keep: 'A', drop: ['B'] }]), ['A', 'B', 'C', '`e1`', '`e2`']);
  assert.deepEqual(readMergeGroups(undefined), []);
  assert.deepEqual(readMergeGroups('```study-merge\n{broken\n```'), []);
  assert.deepEqual(readMergeGroups('```study-merge\n{"groups":"all"}\n```'), []);
  const mixed = { groups: [{ section: 'errors', keep: 'a', drop: ['b'] }, { section: 'other', keep: 'a', drop: ['b'] }, { section: 'errors', keep: '', drop: ['b'] }, { section: 'errors', keep: 'a', drop: [] }, { section: 'errors', keep: 'a', drop: [1] }, null] };
  assert.deepEqual(readMergeGroups('```study-merge\n' + JSON.stringify(mixed) + '\n```'), [{ section: 'errors', keep: 'a', drop: ['b'] }]);
});

test('a book too long for one request is cut: only numbered items can be named; the facts of the due rule come from the goal, the log and the lessons files', async t => {
  const long = n => Array.from({ length: n }, (_, i) => item('Rule ' + i + ' ' + 'x'.repeat(250)));
  const entries = n => long(n).map((it, i) => ({ file: 'p001', key: 'k' + i, item: it }));
  const offered = offerOf({ lessons: entries(200), errors: [], terms: [] });
  assert.ok(offered.offered.lessons.length < 200 && offered.text.length <= 28000 && offered.text.split('\n').length === offered.offered.lessons.length);
  assert.ok(offered.text.endsWith('x'.repeat(250)) && offered.text.startsWith('L1 Rule 0'));
  const f = field(t, { passed: false });
  const rows = () => logged(f);
  const facts = () => mergeFacts({ root: f.root, field: 'scala', rows: rows() });
  assert.deepEqual(facts(), { met: [false, false], lessons: [true, true], hasMerge: false });
  f.append(f.asked, ...f.rows);
  assert.deepEqual(facts().met, [true, false]);
  f.append({ ...pass2, proposal: true }, { ...pass2, verdict: 'fail' });
  assert.deepEqual(facts().met, [true, false]);
  f.append(pass2);
  assert.deepEqual(facts().met, [true, true]);
  f.put(MERGE_FILE, 'x');
  assert.equal(facts().hasMerge, true);
  assert.deepEqual(mergeFacts({ root: f.root, field: 'nothing', rows: rows() }), { met: [], lessons: [], hasMerge: false });
});

test('the command: --dry-run prints each group with its items and the verdict and writes nothing; a real run writes the file and the book; it refuses a second run and bad usage', async t => {
  const f = field(t);
  const lines = [], io = { log: line => lines.push(line), generate: reply(PROPOSED.slice(0, 3)) };
  const args = ['--merge', 'scala', '--dir', f.root];
  await main([...args, '--dry-run'], io);
  assert.ok(lines[0].startsWith('scala · qwen · 3 lessons, 3 errors, 3 terms'));
  assert.ok(lines[0].includes('  accepted  E2 ← E1\n            keep  Required: A => Option[Any] — A function that returns an option is needed\n            drop  E1 Required: A => Option[C] — The function must return an Option'));
  assert.ok(lines[0].includes("  rejected  L1 ← E3 — a drop names no item of the keeper's section\n            keep  Map keeps the shape\n            drop  E3 (no such item)"));
  assert.ok(lines[0].includes('3 proposed · 1 accepted · 1 left out of the book') && lines[0].includes('--- scala/NOTES.merge.md (not written) ---') && lines[0].includes('--- scala/NOTES.md (not written) ---'));
  assert.equal(existsSync(join(f.root, 'scala', MERGE_FILE)), false);
  await main(args, io);
  assert.ok(lines[1].endsWith('wrote scala/NOTES.merge.md and scala/NOTES.md'));
  assert.equal(readMergeGroups(read(f, MERGE_FILE)).length, 1);
  await assert.rejects(main(args, io), /already exists/);
  await main([...args, '--dry-run'], io);
  assert.ok(lines[2].includes('not written'));
  await assert.rejects(main(['--merge', 'scala', 'scala/p001.md', '--dir', f.root], io), /Usage/);
  await assert.rejects(main(['--merge', '--dir', f.root], io), /needs a value/);
  await assert.rejects(main(['--merge', 'a/b', '--dir', f.root], io), /Usage/);
  await assert.rejects(main([...args, '--provider', 'gpt'], io), /Unknown provider/);
});

test('the command runs as a process: a book too small to merge needs no coach, prints the result and exits 0; a second real run exits 1', async t => {
  const f = folder(t);
  f.put('p001.md', '# One\n'); f.put('p001.lessons.md', lessonsFileText({ problem: 'scala/p001', title: 'One', provider: 'codex', createdAt: at, items: { lessons: [item('Only rule')], errors: [], terms: [] } }));
  writeBook({ root: f.root, field: 'scala', safeRead: safeReader() });
  const run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('../lessons.mjs', import.meta.url)), '--merge', 'scala', '--dir', f.root, ...args], { encoding: 'utf8', timeout: 30000 });
  const dry = run('--dry-run');
  assert.equal(dry.status, 0, dry.stderr); assert.match(dry.stdout, /not written/); assert.ok(!existsSync(join(f.root, 'scala', MERGE_FILE)));
  assert.equal(run().status, 0); assert.ok(existsSync(join(f.root, 'scala', MERGE_FILE)));
  const again = run(); assert.equal(again.status, 1); assert.ok(again.stderr.trim());
});
