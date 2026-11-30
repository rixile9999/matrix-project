import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultPolicy } from '../core/policy.mjs';
import { buildSession, orderSets, planSession } from '../core/plan.mjs';
import { cardStates, introducedOn } from '../core/schedule.mjs';
import { deepFreeze } from './freeze.mjs';

const P = defaultPolicy;
const set = (id, needs, ns, extra = {}) => ({ id, needs, lang: '', format: 'code', cards: ns.map((n) => ({ n, title: `t${n}`, prompt: '', code: `c${n}` })), ...extra });
const d = (date, s, results, extra = {}) => ({ at: `${date}T12:00:00+09:00`, event: 'drilled', set: s, results, ...extra });
const plan = (sets, events, today, policy = P) => planSession({ sets, states: cardStates(events, policy), today, introduced: introducedOn(events, today), policy });
const ids = (cs) => cs.map((c) => c.id);

test('orderSets: needs first, ties keep given order, cycles fall back', () => {
	const sets = deepFreeze([set('a/adv', ['base'], [1]), set('b/x', [], [1]), set('a/base', [], [1])]);
	assert.deepEqual(orderSets(sets).map((s) => s.id), ['b/x', 'a/base', 'a/adv']);
	const cyc = deepFreeze([set('c/p', ['q'], [1]), set('c/q', ['p'], [1])]);
	assert.deepEqual(orderSets(cyc).map((s) => s.id), ['c/p', 'c/q']);
});

test('plan: reviews first, then new in needs order, card numbers ascending, shape and ordering', () => {
	const sets = deepFreeze([set('a/adv', ['base'], [1, 2, 3]), set('b/x', [], [3, 1, 2], { format: 'text', lang: 'Go' }), set('a/base', [], [1, 2, 4])]);
	const ev = deepFreeze([d('2026-11-29', 'a/base', { 1: [1, 1, 1], 2: [1, 1, 1] }), d('2026-11-30', 'a/base', { 1: [1] })]);
	const cs = plan(sets, ev, '2026-12-01');
	assert.deepEqual(ids(cs), ['a/base.2', 'b/x.1', 'b/x.2', 'b/x.3', 'a/base.4', 'a/adv.1']);
	assert.deepEqual(cs[0], { id: 'a/base.2', set: 'a/base', n: 2, title: 't2', prompt: '', code: 'c2', format: 'code', lang: '', kind: 'review', stage: 0 });
	assert.deepEqual([cs[1].kind, cs[1].stage, cs[1].format, cs[1].lang], ['new', -1, 'text', 'Go']);
});

test('plan: more than maxDueForNew reviews -> no new cards', () => {
	const sets = deepFreeze([set('f/many', [], Array.from({ length: 21 }, (_, i) => i + 1)), set('f/fresh', [], [1])]);
	const ev = deepFreeze([d('2026-11-28', 'f/many', Object.fromEntries(Array.from({ length: 21 }, (_, i) => [i + 1, [1, 1, 1]])))]);
	const cs = plan(sets, ev, '2026-12-01');
	assert.equal(cs.length, 21);
	assert.ok(cs.every((c) => c.kind === 'review'));
	assert.equal(plan(sets, ev, '2026-12-01', { ...P, maxDueForNew: 30 }).length, 22);
});

test('daily new cap across sessions: started-today cards return, quota shrinks', () => {
	const sets = deepFreeze([set('b/x', [], [1, 2, 3]), set('a/y', [], [1, 2, 3, 4])]);
	assert.equal(plan(sets, [], '2026-12-01').length, 5);
	const ev = deepFreeze([d('2026-12-01', 'b/x', { 1: [1, 1, 1], 2: [1] })]);
	const cs = plan(sets, ev, '2026-12-01');
	// x.1 learned (due tomorrow), x.2 started today and returns, 5 - 2 unseen added
	assert.deepEqual(ids(cs), ['b/x.2', 'b/x.3', 'a/y.1', 'a/y.2']);
	assert.deepEqual(ids(plan(sets, ev, '2026-12-01', { ...P, maxNew: 2 })), ['b/x.2']);
});

test('buildSession: secPerLine from policy start or latest event, carved, history, policy passthrough', () => {
	const sets = deepFreeze([set('s', [], [1, 2])]);
	const empty = buildSession({ sets, events: [], today: '2026-12-01', policy: P });
	assert.deepEqual([empty.secPerLine, empty.carved, empty.history, empty.policy], [8, 0, [], P]);
	const ev = deepFreeze([d('2026-11-30', 's', { 1: [1, 1, 1] }, { secPerLine: 9 }), d('2026-11-30', 's', { 2: [1] }, { secPerLine: 5, attempts: [{ n: 2, ms: 3000 }] })]);
	const s = buildSession({ sets, events: ev, today: '2026-12-01', policy: { ...P, secPerLine: { ...P.secPerLine, start: 4 } } });
	assert.equal(s.secPerLine, 5);
	assert.deepEqual(s.history, [{ date: '2026-11-30', asked: 4, correct: 4, avgSec: 3 }]);
	assert.deepEqual(ids(s.cards), ['s.1', 's.2']);
});
