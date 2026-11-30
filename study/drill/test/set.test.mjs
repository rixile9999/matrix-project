import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardIndex, parseSet, resolveNeeds } from '../core/set.mjs';
import { deepFreeze } from './freeze.mjs';

const body = '### 1 one\n```scala\nA\n```\n\n### 2 two\n> part a\n> part b\n\n```scala\nB\n```\n\n### ~3 gone\n```scala\nR\n```\n\n### 4 four\n> `x` y\n```text\nD\n```\n\n### 5 nocode\n';

test('full header: id, needs, lang, format, comments stripped', () => {
	const text = deepFreeze(`---\nid: early-stop   # the id\nneeds: [array-bounds, "b c"]\nlang: Scala 3\nformat: text\n---\n${body}`);
	const s = parseSet(text);
	assert.deepEqual([s.id, s.needs, s.lang, s.format], ['early-stop', ['array-bounds', 'b c'], 'Scala 3', 'text']);
	assert.deepEqual(s.cards, [
		{ n: 1, title: 'one', prompt: '', code: 'A' }, { n: 2, title: 'two', prompt: 'part a part b', code: 'B' }, { n: 4, title: 'four', prompt: '`x` y', code: 'D' }
	]);
});

test('id precedence: caller > id > chunk > fallbackId; defaults for lang/format/needs', () => {
	const t = (h, o) => parseSet(`---\n${h}\n---\n${body}`, o);
	assert.equal(t('id: a\nchunk: b', { id: 'z' }).id, 'z');
	assert.equal(t('id: a\nchunk: b').id, 'a');
	assert.equal(t('chunk: b').id, 'b');
	assert.equal(t('needs: []', { fallbackId: 'f' }).id, 'f');
	const s = t('chunk: b\nformat: weird');
	assert.deepEqual([s.needs, s.lang, s.format], [[], '', 'code']);
});

test('no front matter, unclosed front matter, CRLF-free fences of any length', () => {
	assert.deepEqual(parseSet(body, { id: 'p' }).cards.map((c) => c.n), [1, 2, 4]);
	assert.equal(parseSet('---\nid: x\n### 1 t\n```\nA\n```\n', { id: 'p' }).cards.length, 1);
	const s = parseSet('### 1 t\n````\n```\ninner\n```\n````\n', { id: 'p' });
	assert.equal(s.cards[0].code, '```\ninner\n```');
});

test('needs resolution: same id, sibling suffix, ignores unknown and other parents', () => {
	const mk = (id, needs) => ({ id, needs, cards: [] });
	const sets = deepFreeze([mk('f/a', []), mk('f/b', ['a', 'nope', 'g/c']), mk('g/c', ['a']), mk('solo', ['f/a']), mk('f/self', ['self'])]);
	const m = resolveNeeds(sets);
	assert.deepEqual(m.get('f/b'), ['f/a', 'g/c']); // full id matches too
	assert.deepEqual(m.get('g/c'), []); // "a" lives under f/, not g/
	assert.deepEqual(m.get('solo'), ['f/a']);
	assert.deepEqual(m.get('f/self'), []);
});

test('cardIndex', () => {
	const sets = deepFreeze([parseSet('---\nlang: Go\nformat: text\n---\n' + body, { id: 'p/q' })]);
	const idx = cardIndex(sets);
	assert.deepEqual([...idx.keys()], ['p/q.1', 'p/q.2', 'p/q.4']);
	assert.deepEqual(idx.get('p/q.2'), { n: 2, title: 'two', prompt: 'part a part b', code: 'B', id: 'p/q.2', set: 'p/q', format: 'text', lang: 'Go' });
});
