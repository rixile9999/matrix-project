// Agent grading: request check, grader argv/message, output parsing. Pure.
import { sameAnswer } from './text.mjs';

export const SCHEMA = '{"type":"object","properties":{"ok":{"type":"boolean"},"reason":{"type":"string"}},"required":["ok","reason"],"additionalProperties":false}';

// Validate a POST /api/grade body -> { value: { card, answer } } | { error }
export const parseGradeBody = (b) => (!b || typeof b !== 'object' || typeof b.card !== 'string' || typeof b.answer !== 'string' ? { error: 'card, answer가 필요합니다' } : { value: { card: b.card, answer: b.answer } });

export const gradeMessage = (card, answer) =>
	`카드 제목: ${card.title}\n지시문: ${card.prompt || '(없음)'}\n종류: ${card.format === 'text' ? '글' : '코드'}\n언어: ${card.lang || '(없음)'}\n기준 답:\n${card.code}\n\n학습자 답:\n${answer}`;

export const gradeArgv = (systemPrompt, message) => ['-p', '--model', 'haiku', '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--system-prompt', systemPrompt, '--output-format', 'json', '--json-schema', SCHEMA, message];

// Grader stdout -> { ok, reason } | null when it does not fit the format
export const parseGraderOutput = (stdout) => {
	try {
		const r = JSON.parse(stdout).structured_output;
		if (r && typeof r.ok === 'boolean' && typeof r.reason === 'string') return { ok: r.ok, reason: r.reason };
	} catch { /* not JSON */ }
	return null;
};

// A matching normalized answer needs no grader
export const shortCircuit = (card, answer) => (sameAnswer(answer, card.code, card.format) ? { ok: true, reason: '' } : null);
