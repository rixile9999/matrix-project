import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultPolicy } from '../core/policy.mjs';
import { answersMarkdown, buildLines, history, latestSecPerLine, parseSessionBody, recordSession, todayRow } from '../core/record.mjs';
import { deepFreeze } from './freeze.mjs';

const P = defaultPolicy;
const att = (card, ok, extra = {}) => ({ card, ok, ms: 1000, ...extra });
const parsed = (card, ok) => ({ card, ok, ms: 1000, shownMs: null, over: false, auto: false, judge: 'self', reason: '', answer: '' });

test('parseSessionBody: valid, defaults, judge inference', () => {
	const r = parseSessionBody(deepFreeze({ startedAt: '2026-12-01T11:55:00+09:00', endedAt: '2026-12-01T12:05:00+09:00', secPerLine: 6.8, attempts: [
		att('a/b.2', 1, { auto: true, answer: 'x' }), att('a/b.2', 0, { judge: 'agent', reason: 'why', over: 1, shownMs: 5 }), att('c.1', 1)
	] }));
	assert.deepEqual(r.value.attempts.map((a) => [a.judge, a.auto, a.over, a.shownMs, a.reason, a.answer]), [['auto', true, false, null, '', 'x'], ['agent', false, true, 5, 'why', ''], ['self', false, false, null, '', '']]);
	assert.equal(r.value.secPerLine, 6.8);
	assert.equal(parseSessionBody({ attempts: [] }).value.attempts.length, 0);
});

test('parseSessionBody: rejects bad bodies', () => {
	const ok = { startedAt: '2026-12-01T11:55:00+09:00', endedAt: '2026-12-01T12:05:00+09:00' };
	for (const b of [null, 'x', {}, { attempts: [{ card: 'x', ok: 1, ms: 1 }] }, { attempts: [att('a.1', 2)] }, { attempts: [att('a.1', 1, { ms: -1 })] },
		{ attempts: [att('a.1', 1, { ms: 'x' })] }, { attempts: [att('a.1', 1, { judge: 'bogus' })] }, { ...ok, attempts: [att('a.1', 1)], endedAt: 'nope' }, { attempts: [att('a.1', 1)] }]) {
		assert.ok(parseSessionBody(b).error, JSON.stringify(b));
	}
});

test('buildLines: one line per set, stamp, key shape, numeric-string result keys, no answer/reason', () => {
	const as = deepFreeze([att('f/a.2', 1, { auto: true, judge: 'auto', answer: 'SECRET', reason: 'R', shownMs: null, over: false }), att('g.1', 0, { judge: 'self' }), att('f/a.2', 0, { judge: 'agent' }), att('f/a.10', 1, { judge: 'self' })]);
	const lines = buildLines({ attempts: as, at: '2026-12-01T12:05:00+09:00', elapsed: 10, secPerLine: 6.8, stamp: (s) => ({ field: s.split('/')[0], id: null }) });
	assert.equal(lines.length, 2);
	const [a, g] = lines;
	assert.deepEqual(Object.keys(a), ['at', 'field', 'id', 'event', 'set', 'asked', 'missed', 'results', 'attempts', 'secPerLine', 'elapsed']);
	assert.deepEqual([a.set, a.asked, a.missed, a.results, a.secPerLine, a.elapsed], ['f/a', 3, 1, { 2: [1, 0], 10: [1] }, 6.8, 10]);
	assert.deepEqual(a.attempts[0], { n: 2, ok: 1, ms: 1000, shownMs: null, over: false, auto: true, judge: 'auto' });
	assert.deepEqual([g.set, g.field, g.results], ['g', 'g', { 1: [0] }]);
	assert.ok(!JSON.stringify(lines).includes('SECRET'));
	assert.equal(buildLines({ attempts: as, at: 'x', elapsed: 0, secPerLine: 1, stamp: () => ({}) })[0].field, undefined);
});

test('recordSession: elapsed minutes, secPerLine fallback to latest event then policy', () => {
	const body = deepFreeze({ attempts: [parsed('s.1', 1)], startedAt: '2026-12-01T11:55:20+09:00', endedAt: '2026-12-01T12:05:00+09:00', secPerLine: null });
	const ev = deepFreeze([{ event: 'drilled', set: 's', at: '2026-11-30T10:00:00+09:00', results: {}, secPerLine: 5 }]);
	assert.deepEqual(recordSession({ body, events: ev, at: 'T', policy: P }).lines.map((l) => [l.elapsed, l.secPerLine, l.event]), [[10, 5, 'drilled']]);
	assert.equal(recordSession({ body, events: [], at: 'T', policy: P }).lines[0].secPerLine, 8);
	assert.equal(recordSession({ body: { ...body, secPerLine: 6.8 }, events: ev, at: 'T', policy: P }).lines[0].secPerLine, 6.8);
	assert.equal(recordSession({ body: { ...body, endedAt: body.startedAt.replace('11:55:20', '11:50:00') }, events: [], at: 'T', policy: P }).lines[0].elapsed, 0);
});

test('answersMarkdown: header, reason line, adaptive fence', () => {
	const md = answersMarkdown(deepFreeze([
		{ card: 'a.1', ok: 0, judge: 'agent', reason: 'line one\n  line two', answer: 'code `a`\nSECOND' },
		{ card: 'a.2', ok: 1, judge: 'self', reason: '', answer: 'has ``` fence' }
	]));
	assert.equal(md, '### a.1 · 틀림 · agent\n> line one line two\n```\ncode `a`\nSECOND\n```\n\n### a.2 · 맞음 · self\n````\nhas ``` fence\n````\n\n');
});

test('history: per date, sorted, avgSec rounding, no attempts -> null; todayRow; latestSecPerLine', () => {
	const ev = deepFreeze([
		{ event: 'drilled', set: 's', at: '2026-11-30T09:00:00+09:00', results: { 1: [1, 0], 2: [1] } },
		{ event: 'drilled', set: 's', at: '2026-11-29T23:59:00+09:00', results: { 1: [1] }, attempts: [{ ms: 1000 }, { ms: 2040 }], secPerLine: 7 },
		{ event: 'drilled', set: 't', at: '2026-11-29T10:00:00+09:00', results: { 5: [0] }, attempts: [{ ms: 1000 }] },
		{ event: 'asked' }
	]);
	const h = history(ev);
	assert.deepEqual(h, [{ date: '2026-11-29', asked: 2, correct: 1, avgSec: 1.3 }, { date: '2026-11-30', asked: 3, correct: 2, avgSec: null }]);
	assert.deepEqual(todayRow(h, '2026-11-30'), { asked: 3, correct: 2, avgSec: null });
	assert.deepEqual(todayRow(h, '2026-12-01'), { asked: 0, correct: 0, avgSec: null });
	assert.equal(latestSecPerLine(ev, P), 7);
});
