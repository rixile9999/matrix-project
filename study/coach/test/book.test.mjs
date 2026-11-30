import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bookPage, composeBook, GENERATED, readGoal, writeBook } from '../book.mjs';
import { lessonsFileText } from '../note-lessons.mjs';
import { safeReader } from '../lessons.mjs';
import { at, folder } from './lessons-fixture.mjs';

// The book is generated text: the order, the merging and the omissions below are checked on real files in a temporary folder.
const item = (title, line = '') => ({ title, example: 'val a = 1 // 1', line });
const items = (lessons, errors = [], terms = []) => ({ lessons, errors, terms });
const GOAL = '# Goal\n\n```study-goal\n{"title":"Monad / 모나드","criteria":[{"id":"a","problem":"p003.md","description":"x"},{"id":"b","problem":"p001.md","description":"y"}]}\n```\n';

function put(f, id, title, content) {
  f.put(id + '.md', '---\nid: ' + id + '\n---\n# ' + title + '\n');
  f.put(id + '.lessons.md', lessonsFileText({ problem: 'scala/' + id, title, provider: 'codex', model: 'secret-model', createdAt: at, items: content }));
}

test('the book follows the goal order, merges repeats under the first problem, omits what is empty and shows no ids, dates, times or providers', t => {
  const f = folder(t);
  f.put('GOAL.md', GOAL);
  put(f, 'p001', 'Second by goal', items([item('Shared  rule'), item('Own rule of the second')], [{ message: 'boom', meaning: 'm1', example: 'val e = 1 // 1' }], [{ name: 'a', english: 'Type  parameter', definition: 'd1', example: 'val t = 1 // 1' }]));
  put(f, 'p003', 'First by goal', items([item('Shared rule', 'from the first')], [{ message: 'boom', meaning: 'm3', example: 'val e = 1 // 1' }], [{ name: 'b', english: 'Type parameter', definition: 'd3', example: 'val t = 1 // 1' }]));
  put(f, 'p002', 'Unlisted', items([item('Shared rule')]));
  put(f, 'p004', 'Empty problem', items([]));
  const book = writeBook({ root: f.root, field: 'scala', safeRead: safeReader() });
  assert.equal(book.text, readFileSync(join(f.root, 'scala/NOTES.md'), 'utf8'));
  assert.ok(book.text.startsWith(GENERATED + '\n\n# Monad / 모나드\n\n## First by goal\n'));
  const headings = book.text.split('\n').filter(line => /^##? /.test(line));
  assert.deepEqual(headings, ['# Monad / 모나드', '## First by goal', '## Second by goal', '## 자주 만나는 오류', '## 용어']);
  assert.equal((book.text.match(/Shared rule/g) ?? []).length, 1);
  assert.ok(book.text.includes('### Shared rule\n```scala\nval a = 1 // 1\n```\nfrom the first'));
  assert.ok(book.text.indexOf('Own rule of the second') > book.text.indexOf('## Second by goal'));
  assert.equal((book.text.match(/boom/g) ?? []).length, 1);
  assert.ok(book.text.includes('m3') && !book.text.includes('m1'));
  assert.equal((book.text.match(/\(Type/g) ?? []).length, 1);
  assert.ok(!/p00\d|20\d\d-\d\d|secret-model|codex|created_at|verified|help|\d:\d\d/.test(book.text.replace(GENERATED, '')));
  assert.ok(!book.text.includes('Unlisted') && !book.text.includes('Empty problem'));
});

test('the book is regenerated whole when a lessons file is added, left alone when nothing changed, and never replaces a file that is not generated', t => {
  const f = folder(t);
  assert.equal(writeBook({ root: f.root, field: 'scala', safeRead: safeReader() }).changed, false);
  assert.equal(existsSync(join(f.root, 'scala/NOTES.md')), false);
  put(f, 'p001', 'One', items([item('First rule')]));
  assert.equal(writeBook({ root: f.root, field: 'scala', safeRead: safeReader() }).changed, true);
  assert.ok(readFileSync(join(f.root, 'scala/NOTES.md'), 'utf8').startsWith(GENERATED + '\n\n# scala\n\n## One\n'));
  assert.equal(writeBook({ root: f.root, field: 'scala', safeRead: safeReader() }).changed, false);
  put(f, 'p002', 'Two', items([item('Second rule')]));
  writeFileSync(join(f.root, 'scala/NOTES.md'), readFileSync(join(f.root, 'scala/NOTES.md'), 'utf8') + 'hand edit\n');
  const next = writeBook({ root: f.root, field: 'scala', safeRead: safeReader() });
  assert.ok(next.changed && next.text.includes('Second rule') && !next.text.includes('hand edit'));
  writeFileSync(join(f.root, 'scala/NOTES.md'), '# My own notes\n');
  assert.throws(() => writeBook({ root: f.root, field: 'scala', safeRead: safeReader() }), /was not generated here/);
  assert.equal(readFileSync(join(f.root, 'scala/NOTES.md'), 'utf8'), '# My own notes\n');
  f.put('p003.lessons.md', 'not a lessons file');
  writeFileSync(join(f.root, 'scala/NOTES.md'), GENERATED + '\n');
  assert.deepEqual(writeBook({ root: f.root, field: 'scala', safeRead: safeReader() }).skipped.map(s => s.split(':')[0]), ['p003.lessons.md']);
});

test('a goal that cannot be read does not stop the book; the Notion copy is titled by field and carries no generated comment', () => {
  assert.deepEqual(readGoal('no block'), { title: '', order: [] });
  assert.deepEqual(readGoal('```study-goal\n{broken\n```'), { title: '', order: [] });
  assert.deepEqual(readGoal(GOAL), { title: 'Monad / 모나드', order: ['p003', 'p001'] });
  const text = composeBook({ field: 'scala', files: [{ id: 'p001', items: items([item('Rule')]) }], titles: { p001: 'Title' } });
  const page = bookPage(text, 'scala');
  assert.ok(page.startsWith('# scala · 노트\n\n## Title\n') && !page.includes('Generated from'));
  assert.equal(composeBook({ field: 'scala', files: [{ id: 'p001', items: items([]) }] }), '');
});
