// node --test drill/test/notes.test.mjs  (notes as review questions; temp study dirs only)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { dateOf } from '../../coach/note-text.mjs';
import { dueNoteSets, nextNoteReview, noteSetOf, recalledLine, reviewDue } from '../../memorization.mjs';

const write = (dir, rel, text) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
const items = { lessons: [{ title: 'L1', example: 'val a = 1', line: '' }, { title: 'L2', example: 'val b = 2', line: '' }], errors: [{ message: 'E', meaning: 'm', example: 'bad' }], terms: [{ name: 'T', english: 'Term', definition: 'd', example: 'val t = 3' }] };
const lessons = (verified, it = items) => `---\nproblem: f/p001\nverified: ${verified}\n---\n\n\`\`\`study-lessons\n${JSON.stringify(it, null, 2)}\n\`\`\`\n\n# x\n\n\`\`\`scala\nval a = 1\n\`\`\`\n`;
const noted = (at, id, extra = {}) => ({ at, field: 'f', id, parent: null, depth: 0, event: 'noted', lessons: 2, errors: 1, terms: 1, ...extra });
const D = dateOf(new Date('2026-11-30T16:11:10.198Z'));
test('note questions: lessons then terms, no errors; an unverified file and a hand-written day note are not asked', () => {
	const dir = mkdtempSync(join(tmpdir(), 'drill-notes-'));
	write(dir, 'f/p001.lessons.md', lessons(true));
	write(dir, 'f/p002.lessons.md', lessons(false)); // not verified: never asked
	write(dir, `notes/${D}.md`, `# ${D}\n\n### Old rule · gap\n\n\`\`\`scala\nval old = 1\n\`\`\`\n`);
	const ev = [noted('2026-11-30T16:11:10.198Z', 'p001'), noted('2026-11-30T16:11:11.198Z', 'p001', { merged: 2 }), noted('2026-11-30T16:11:12.198Z', 'p002')];
	const set = noteSetOf({ dir, events: ev, date: D });
	assert.deepEqual(set.cards.map((c) => [c.n, c.title, c.prompt, c.code]), [
		[1, 'L1', '이 규칙을 보여 주는 예문을 쓴다.', 'val a = 1'], [2, 'L2', '이 규칙을 보여 주는 예문을 쓴다.', 'val b = 2'], [3, 'T (Term)', '이 용어가 쓰인 예문을 쓴다.', 'val t = 3']]);
	assert.deepEqual([set.id, set.lang, set.format, set.needs], [`notes/${D}`, 'scala', 'code', []]);
	assert.equal(noteSetOf({ dir, events: [noted('2026-11-30T16:11:10.198Z', 'p002')], date: D }), null); // only an unverified file and a hand-written note
	assert.equal(noteSetOf({ dir, events: ev, date: '2000-01-01' }), null);
	// a due note appears once its review day came; a later-noted problem keeps earlier numbers
	assert.deepEqual(dueNoteSets({ dir, events: ev, today: D }).map((x) => x.date), []);
	assert.deepEqual(dueNoteSets({ dir, events: ev, today: '2099-01-01' }).map((x) => [x.date, x.set.cards.length]), [[D, 3]]);
	assert.deepEqual(reviewDue({ sets: [], events: ev, notesDir: join(dir, 'notes'), today: '2099-01-01' }), { cards: 3, notes: [D] });
});

test('recalled line from a notes/ line; a partial recall does not move the note', () => {
	const line = { at: '2026-12-02T10:00:00+09:00', field: 'notes', id: null, parent: null, depth: null, event: 'drilled', set: 'notes/2026-12-01', asked: 5, missed: 3,
		results: { 1: [0, 1], 2: [1], 3: [0, 0, 1] }, attempts: [], secPerLine: 8, elapsed: 2, unfinished: true };
	const r = recalledLine(line, () => 3);
	assert.deepEqual(r, { at: line.at, field: null, id: null, parent: null, depth: null, event: 'recalled', note: '2026-12-01', asked: 3, missed: 2, items: 3, set: 'notes/2026-12-01',
		results: line.results, attempts: [], secPerLine: 8, elapsed: 2, unfinished: true });
	assert.deepEqual(recalledLine({ ...line, set: 'alpha/base' }, () => 3), { ...line, set: 'alpha/base' }); // card sets stay drilled lines
	const full = { ...r, asked: 3, missed: 0 }, partial = { ...r, asked: 2, missed: 0 }, byHand = { event: 'recalled', at: r.at, note: '2026-12-01', asked: 2, missed: 0 };
	assert.equal(nextNoteReview('2026-12-01', [partial]), '2026-12-02'); // as if never recalled
	assert.notEqual(nextNoteReview('2026-12-01', [full]), '2026-12-02');
	assert.notEqual(nextNoteReview('2026-12-01', [byHand]), '2026-12-02'); // no `items`: counts as before
});
