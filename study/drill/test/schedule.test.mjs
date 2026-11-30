import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultPolicy } from '../core/policy.mjs';
import { addDays, cardStates, carvedCount, introducedOn } from '../core/schedule.mjs';
import { deepFreeze } from './freeze.mjs';

const d = (date, set, results) => ({ at: `${date}T12:00:00+09:00`, event: 'drilled', set, results });
const P = defaultPolicy;

test('addDays crosses months and years', () => {
	assert.equal(addDays('2026-11-30', 1), '2026-12-01');
	assert.equal(addDays('2026-12-31', 35), '2027-02-04');
});

test('new card: needs learnCorrect correct tests in one event; due after steps[0]', () => {
	const ev = deepFreeze([d('2026-11-29', 's', { 1: [1, 1], 2: [1, 0, 1, 1], 3: [0, 0, 0] })]);
	const m = cardStates(ev, P);
	assert.equal(m.get('s.1').stage, -1);
	assert.deepEqual(m.get('s.2'), { stage: 0, due: '2026-11-30' });
	assert.equal(m.get('s.3').stage, -1);
});

test('stages climb on a correct first try, reset on a wrong one, local date from at', () => {
	const ev = deepFreeze([
		d('2026-11-01', 'f/s', { 1: [1, 1, 1] }),
		d('2026-11-02', 'f/s', { 1: [1] }), // stage 1, due +3
		d('2026-11-05', 'f/s', { 1: [0, 1] }), // reset, due +1
		d('2026-11-06', 'f/s', { 1: [1] }), // stage 1
		{ at: '2026-11-07T00:30:00+09:00', event: 'drilled', set: 'f/s', results: { 1: [1] } } // stage 2, date is the written one
	]);
	assert.deepEqual(cardStates(ev, P).get('f/s.1'), { stage: 2, due: '2026-11-14' });
});

test('carving: passing the last step carves; carved cards stay put; carvedCount', () => {
	const days = ['2026-01-01', '2026-01-02', '2026-01-05', '2026-01-12', '2026-01-28', '2026-03-04'];
	const ev = deepFreeze([d(days[0], 's', { 1: [1, 1, 1], 2: [1, 1, 1] }), ...days.slice(1).map((x) => d(x, 's', { 1: [1] })), d('2026-04-01', 's', { 1: [0] })]);
	const m = cardStates(ev, P);
	assert.deepEqual(m.get('s.1'), { stage: 5, due: null });
	assert.equal(carvedCount(m, P), 1);
	assert.equal(m.get('s.2').stage, 0);
});

test('policy values are used, not constants', () => {
	const p = { ...P, steps: [2, 4], learnCorrect: 1 };
	const ev = deepFreeze([d('2026-11-01', 's', { 1: [1] }), d('2026-11-03', 's', { 1: [1] }), d('2026-11-07', 's', { 1: [1] })]);
	const m = cardStates(ev, p);
	assert.deepEqual(m.get('s.1'), { stage: 2, due: null });
	assert.equal(carvedCount(m, p), 1);
});

test('other events and malformed drilled lines are ignored', () => {
	const ev = deepFreeze([{ at: '2026-11-01T01:00:00+09:00', event: 'activated', chunk: 'x' }, { at: '2026-11-01T01:00:00+09:00', event: 'drilled', field: 'old' }, d('2026-11-01', 's', { 1: [1, 1, 1] })]);
	assert.deepEqual([...cardStates(ev, P).keys()], ['s.1']);
});

test('introducedOn: first-ever attempt date, across sets', () => {
	const ev = deepFreeze([d('2026-11-30', 'a', { 1: [1] }), d('2026-12-01', 'a', { 1: [1], 2: [0] }), d('2026-12-01', 'b', { 1: [1] })]);
	assert.deepEqual([...introducedOn(ev, '2026-12-01')].sort(), ['a.2', 'b.1']);
	assert.deepEqual([...introducedOn(ev, '2026-11-30')], ['a.1']);
});
