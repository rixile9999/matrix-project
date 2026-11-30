// Text comparison shared by the server (grade short-circuit) and the session (auto verdict). Pure.
// format 'code': strip // comments, trim lines, drop blank lines, collapse runs of spaces.
// format 'text': same, but // is kept (prose answers have no comments).
export const normalize = (text, format = 'code') =>
	String(text ?? '')
		.split(/\r?\n/)
		.map((l) => (format === 'code' ? l.replace(/\/\/.*$/, '') : l).replace(/[ \t\f\v]+/g, ' ').trim())
		.filter((l) => l !== '')
		.join('\n');

export const lineCount = (text, format = 'code') => Math.max(1, normalize(text, format).split('\n').length);

export const sameAnswer = (answer, reference, format = 'code') => normalize(answer, format) === normalize(reference, format);
