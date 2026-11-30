import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dueNotes, reviewDue } from '../../memorization.mjs';
import { parseSet } from '../../drill/core/set.mjs';

test('due notes follow the FSRS rule of STATS.md and count only dated note files', t => {
  const dir = mkdtempSync(join(tmpdir(), 'review-notes-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.deepEqual(dueNotes({ notesDir: join(dir, 'missing'), events: [], today: '2026-12-01' }), []);
  mkdirSync(join(dir, 'notes'));
  for (const name of ['2026-11-28.md', '2026-11-29.md', '2026-11-30.md', '2026-11-30.pending-ab12.md', 'README.md']) writeFileSync(join(dir, 'notes', name), '# note');
  const notesDir = join(dir, 'notes');
  assert.deepEqual(dueNotes({ notesDir, events: [], today: '2026-11-30' }), ['2026-11-28', '2026-11-29']);
  assert.deepEqual(dueNotes({ notesDir, events: [], today: '2026-12-01' }), ['2026-11-28', '2026-11-29', '2026-11-30']);
  const recalled = [{ at: '2026-11-30T09:00:00+09:00', event: 'recalled', note: '2026-11-28', asked: 3, missed: 0 }, { at: '2026-11-30T09:05:00+09:00', event: 'recalled', note: 'no-file', asked: 1, missed: 1 }];
  const later = dueNotes({ notesDir, events: recalled, today: '2026-12-01' });
  assert.ok(!later.includes('2026-11-28'));assert.ok(later.includes('2026-11-29') && !later.includes('no-file'));
});
test('card count is what a drill session would ask today', t => {
  const set = parseSet('---\nchunk: demo\nlang: scala\n---\n### 1 One\n> Write one\n```scala\nval a = 1\n```\n### 2 Two\n> Write two\n```scala\nval b = 2\n```\n', { id: 'f/demo' });
  const dir = mkdtempSync(join(tmpdir(), 'review-cards-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const today = '2026-11-30';
  assert.deepEqual(reviewDue({ sets: [set], events: [], notesDir: dir, today }), { cards: 2, notes: [] });
  assert.deepEqual(reviewDue({ sets: [], events: [], notesDir: dir, today }), { cards: 0, notes: [] });
  // card 1 learned yesterday (three correct tries) is due today; card 2 is still new
  const learned = [{ at: '2026-11-29T10:00:00+09:00', event: 'drilled', set: 'f/demo', results: { 1: [1, 1, 1] }, attempts: [] }];
  const due = reviewDue({ sets: [set], events: learned, notesDir: dir, today });
  assert.equal(due.cards, 2);
  assert.equal(reviewDue({ sets: [set], events: learned, notesDir: dir, today: '2026-11-29' }).cards, 1);
});
