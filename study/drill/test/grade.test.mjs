import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCHEMA, gradeArgv, gradeMessage, parseGradeBody, parseGraderOutput, shortCircuit } from '../core/grade.mjs';
import { deepFreeze } from './freeze.mjs';

const card = deepFreeze({ title: 'first', prompt: '지시 `x`', code: 'val a = 1   // one', format: 'code', lang: 'Scala 3' });

test('gradeMessage: code and text kinds, defaults', () => {
	assert.equal(gradeMessage(card, 'val a = 3'), '카드 제목: first\n지시문: 지시 `x`\n종류: 코드\n언어: Scala 3\n기준 답:\nval a = 1   // one\n\n학습자 답:\nval a = 3');
	assert.equal(gradeMessage({ ...card, prompt: '', lang: '', format: 'text' }, 'z'), '카드 제목: first\n지시문: (없음)\n종류: 글\n언어: (없음)\n기준 답:\nval a = 1   // one\n\n학습자 답:\nz');
});

test('gradeArgv: exact order, schema parses', () => {
	const a = gradeArgv('SYS', 'MSG');
	assert.deepEqual(a, ['-p', '--model', 'haiku', '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--system-prompt', 'SYS', '--output-format', 'json', '--json-schema', SCHEMA, 'MSG']);
	assert.equal(JSON.parse(SCHEMA).required.join(), 'ok,reason');
});

test('parseGraderOutput: structured_output only', () => {
	const out = (o) => JSON.stringify(o);
	assert.deepEqual(parseGraderOutput(out({ structured_output: { ok: false, reason: '다르다', extra: 1 } })), { ok: false, reason: '다르다' });
	for (const bad of ['not json', out({}), out({ structured_output: { ok: 'yes', reason: '' } }), out({ structured_output: { ok: true } }), out({ structured_output: null }), out({ ok: true, reason: '' })]) assert.equal(parseGraderOutput(bad), null, bad);
});

test('parseGradeBody and shortCircuit', () => {
	assert.deepEqual(parseGradeBody({ card: 'a.1', answer: 'x', more: 1 }), { value: { card: 'a.1', answer: 'x' } });
	for (const b of [null, 'x', {}, { card: 'a' }, { card: 1, answer: 'x' }, { answer: 'x' }]) assert.ok(parseGradeBody(b).error);
	assert.deepEqual(shortCircuit(card, '  val a = 1 // other\n\n'), { ok: true, reason: '' });
	assert.equal(shortCircuit(card, 'val a = 3'), null);
	assert.equal(shortCircuit({ ...card, format: 'text' }, 'val a = 1'), null); // text keeps // comments
});
