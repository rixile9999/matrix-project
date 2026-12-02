import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it as base } from 'vitest';
import { db, withAccount } from './db.ts';
import * as t from './track.ts';
import { optionOrder } from '#lib/core/track.ts';

const root = mkdtempSync(join(tmpdir(), 'matrix-track-'));
const previous = process.env.MATRIX_DATA;
process.env.MATRIX_DATA = root;
afterAll(() => {
	if (previous === undefined) delete process.env.MATRIX_DATA;
	else process.env.MATRIX_DATA = previous;
	rmSync(root, { recursive: true, force: true });
});
/** Every test runs in its own fresh account. */
const it = (name: string, fn: () => void) => base(name, () => withAccount(randomUUID(), fn));

const TRACK = 'ml';
const dot = () => t.findConcept(TRACK, 'dot')!;
const view = () => t.sessionView(TRACK, 'dot')!;
/** Displayed position of the original option index `orig` of dot's choice item (item 2) in the latest session. */
const position = (orig: number) => {
	const id = (db().prepare('SELECT id FROM track_sessions ORDER BY id DESC LIMIT 1').get() as { id: number }).id;
	return optionOrder(dot().items[2], id, 2).indexOf(orig);
};
const fresh = () => {
	t.startSession(TRACK, 'dot');
	t.begin(TRACK, 'dot');
};
/** Answers items 0 and 1 right, then item 2 with the given choice (original index), and ends the session. */
function runDot(choice: number) {
	fresh();
	t.answer(TRACK, 'dot', '8');
	t.next(TRACK, 'dot');
	t.answer(TRACK, 'dot', 'a.T @ b');
	t.next(TRACK, 'dot');
	t.answer(TRACK, 'dot', String(position(choice)));
	t.next(TRACK, 'dot');
}

describe('lookup', () => {
	it('returns null or throws for unknown tracks and concepts', () => {
		expect(t.findTrack('nope')).toBeNull();
		expect(t.findTrack('../ml')).toBeNull();
		expect(t.findConcept(TRACK, 'nope')).toBeNull();
		expect(t.findConcept('nope', 'dot')).toBeNull();
		expect(t.homeView('nope')).toBeNull();
		expect(t.sessionView(TRACK, 'nope')).toBeNull();
		expect(t.sessionView(TRACK, 'dot')).toBeNull(); // no session yet
		expect(() => t.startSession(TRACK, 'nope')).toThrow();
		expect(() => t.begin(TRACK, 'dot')).toThrow();
		expect(() => t.answer(TRACK, 'dot', '1')).toThrow();
	});

	it('home view lists every concept, ground layer first', () => {
		const h = t.homeView(TRACK)!;
		expect(h.total).toBe(28);
		expect(h.passed).toBe(0);
		expect(h.recommended?.id).toBe('dot');
		expect(h.layers[0].nodes[0]).toMatchObject({ id: 'dot', status: 'new', ready: true, best: 0 });
	});
});

describe('a full run', () => {
	it('passes dot and moves on to the next concept', () => {
		t.startSession(TRACK, 'dot');
		expect(view().step).toBe('concept');
		expect(view().steps).toEqual(['todo', 'todo', 'todo']);
		t.begin(TRACK, 'dot');
		expect(view().step).toBe('item');
		expect(view().steps).toEqual(['now', 'todo', 'todo']);
		t.answer(TRACK, 'dot', '8');
		expect(view().item!.done!.status).toBe('ok');
		expect(() => t.answer(TRACK, 'dot', '8')).toThrow(); // finished: must go next
		t.next(TRACK, 'dot');
		t.answer(TRACK, 'dot', 'a.T @ b');
		t.next(TRACK, 'dot');
		expect(view().item!.options).toHaveLength(4);
		t.answer(TRACK, 'dot', String(position(0)));
		const done = view().item!.done!;
		expect(done.correct).toBe(done.picked);
		t.next(TRACK, 'dot');

		const v = view();
		expect(v.step).toBe('summary');
		expect(v.steps).toEqual(['ok', 'ok', 'ok']);
		expect(v.summary).toMatchObject({ passed: true, firstTry: 3, cards: [] });
		expect(v.summary!.next).toEqual({ id: 'matvec', title: expect.any(String) });
		expect(() => t.answer(TRACK, 'dot', '1')).toThrow(); // ended

		const h = t.homeView(TRACK)!;
		expect(h.passed).toBe(1);
		expect(h.recommended?.id).toBe('matvec');
		expect(h.layers[0].nodes[0]).toMatchObject({ id: 'dot', status: 'passed', best: 3 });
	});

	it('a wrong choice fails the run, and a later passing session still counts', () => {
		runDot(1);
		expect(view().summary).toMatchObject({ passed: false, firstTry: 2 });
		expect(t.homeView(TRACK)!.layers[0].nodes[0]).toMatchObject({ status: 'tried', best: 2 });
		t.startSession(TRACK, 'dot'); // restart
		expect(view().step).toBe('concept');
		runDot(0);
		expect(t.homeView(TRACK)!.layers[0].nodes[0]).toMatchObject({ status: 'passed', best: 3 });
		t.startSession(TRACK, 'dot'); // a new unfinished session does not undo it
		expect(t.homeView(TRACK)!.layers[0].nodes[0]).toMatchObject({ status: 'passed', best: 3 });
	});
});

describe('num answers', () => {
	it('wrong then right gives retry, with the message in between', () => {
		fresh();
		t.answer(TRACK, 'dot', '12');
		let item = view().item!;
		expect(item.done).toBeNull();
		expect(item.tries).toBe(1);
		expect(item.lastMsg).toBe('부호를 놓쳤다. 2 × (−1) = −2다.');
		expect(view().steps[0]).toBe('now');
		expect(() => t.answer(TRACK, 'dot', '  ')).toThrow();
		expect(() => t.answer(TRACK, 'dot', '1'.repeat(501))).toThrow();
		t.answer(TRACK, 'dot', '8');
		item = view().item!;
		expect(item.done!.status).toBe('retry');
		expect(item.lastMsg).toBeNull();
		expect(item.tries).toBe(2);
		expect(view().steps[0]).toBe('ok');
	});
});

describe('reveal', () => {
	it('gives bad, a failed summary and review cards', () => {
		fresh();
		t.reveal(TRACK, 'dot');
		expect(view().item!.done!.status).toBe('bad');
		expect(view().steps[0]).toBe('bad');
		t.next(TRACK, 'dot');
		t.reveal(TRACK, 'dot');
		t.next(TRACK, 'dot');
		t.reveal(TRACK, 'dot');
		t.next(TRACK, 'dot');
		const s = view().summary!;
		expect(s.passed).toBe(false);
		expect(s.cards).toEqual(dot().items.map((i) => i.card));
		expect(s.next).toBeNull(); // dot itself is still the recommendation
		expect(t.homeView(TRACK)!.recommended?.id).toBe('dot');
	});
});

describe('withheld data', () => {
	it('an open item contains no answer, note, or hint', () => {
		fresh();
		const json = JSON.stringify(view());
		expect(json).not.toContain(dot().items[0].note);
		expect(json).not.toContain(dot().items[0].card);
		expect(view().item!.hasHint).toBe(false);
		t.answer(TRACK, 'dot', '8');
		t.next(TRACK, 'dot');
		const open = JSON.stringify(view());
		expect(open).not.toContain(dot().items[1].note);
		expect(open).not.toContain(dot().items[1].h!);
		expect(view().item).toMatchObject({ hasHint: true, hint: null });
		t.answer(TRACK, 'dot', 'a.T @ b');
		t.next(TRACK, 'dot');
		expect(JSON.stringify(view())).not.toContain(dot().items[2].note);
		expect(() => t.useHint(TRACK, 'dot')).toThrow(); // no hint on this item
	});

	it('the hint is exposed once asked for and marks the item struggled', () => {
		fresh();
		t.answer(TRACK, 'dot', '8');
		t.next(TRACK, 'dot');
		t.useHint(TRACK, 'dot');
		t.useHint(TRACK, 'dot'); // idempotent
		expect(view().item!.hint).toBe(dot().items[1].h);
		t.answer(TRACK, 'dot', 'a.T @ b');
		t.next(TRACK, 'dot');
		t.answer(TRACK, 'dot', String(position(0)));
		t.next(TRACK, 'dot');
		const s = view().summary!;
		expect(s.passed).toBe(true);
		expect(s.rows[1].hints).toBe(1);
		expect(s.cards).toEqual([dot().items[1].card]);
	});
});

describe('choice answers', () => {
	it('rejects positions out of range or not numbers', () => {
		fresh();
		t.answer(TRACK, 'dot', '8');
		t.next(TRACK, 'dot');
		t.answer(TRACK, 'dot', 'a.T @ b');
		t.next(TRACK, 'dot');
		for (const bad of ['4', '-1', '1.5', 'x', '', null]) expect(() => t.answer(TRACK, 'dot', bad)).toThrow();
		expect(view().item!.done).toBeNull();
	});
});
