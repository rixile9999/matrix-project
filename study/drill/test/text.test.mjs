import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, lineCount, sameAnswer } from '../core/text.mjs';

test('normalize (code): strips // comments, trims, collapses spaces, drops blank lines', () => {
	assert.equal(normalize('  a   b  // hi\n\n\t c\t\td  \r\n// only\n'), 'a b\nc d');
	assert.equal(normalize(''), '');
	assert.equal(normalize(null), '');
	assert.equal(normalize(undefined), '');
	assert.equal(normalize('x // y'), normalize('x'));
	assert.equal(normalize('if a\n  b'), 'if a\nb');
	assert.equal(normalize('a\r\nb'), 'a\nb');
});

test('normalize defaults to the code format', () => {
	assert.equal(normalize('a // b'), normalize('a // b', 'code'));
});

test('normalize (text): keeps // but still trims and collapses', () => {
	assert.equal(normalize('  see http://x   y  \n\n  z ', 'text'), 'see http://x y\nz');
	assert.equal(normalize('a // b', 'text'), 'a // b');
	assert.equal(normalize('// all\n', 'text'), '// all');
});

test('lineCount counts normalized lines, at least 1', () => {
	assert.equal(lineCount('a\n\n// c\nb'), 2);
	assert.equal(lineCount('a\n\n// c\nb', 'text'), 3);
	assert.equal(lineCount(''), 1);
	assert.equal(lineCount('// only'), 1);
	assert.equal(lineCount('a\nb\nc', 'code'), 3);
});

test('sameAnswer (code): comments and spacing do not matter, content does', () => {
	assert.ok(sameAnswer('xs.map(f)   // why', 'xs.map(f)'));
	assert.ok(sameAnswer('  a  b\n\n c', 'a b\nc // note'));
	assert.ok(!sameAnswer('xs.map(f)', 'xs.map(g)'));
	assert.ok(!sameAnswer('a\nb', 'a b'));
	assert.ok(!sameAnswer('', 'a'));
	assert.ok(sameAnswer('', '// nothing'));
});

test('sameAnswer (text): // is content', () => {
	assert.ok(sameAnswer('left  // right', 'left // right', 'text'));
	assert.ok(!sameAnswer('left', 'left // right', 'text'));
	assert.ok(sameAnswer('left', 'left // right', 'code'));
	assert.ok(sameAnswer(' a \n\n b ', 'a\nb', 'text'));
});
