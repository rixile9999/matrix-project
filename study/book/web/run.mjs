// Predict, then run: the pure decisions. No DOM, no I/O. The server (http.mjs) and the reader (reader.js) both import this file.
export const CODE_LIMIT = 32 * 1024; // bytes of request body
export const RUN_TIMEOUT_MS = 10_000;
export const OUTPUT_CAP = 64 * 1024;
export const ERROR_LINES = 12;

const MARKER = /맞혀|예측|predict|guess/i;
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const kind = (info) => String(info ?? '').trim().split(/\s+/)[0];

// A ```scala block with @main and no Stainless import runs as a program.
export const isRunnable = (info, content) => kind(info) === 'scala' && /@main\b/.test(content ?? '') && !/import\s+stainless/.test(content ?? '');

// Which fence is a runnable block's expected result? Read from the markdown-it token stream ({type, info, content}).
// Scan forward from the code until a heading or another scala fence. The first fence that follows a "predict" paragraph wins;
// without any, the first fence counts only if it is a plain one. A ```text fence is a crash or compile error the book shows.
// -> [{code, expected: index | null, kind: 'plain' | 'text' | null}]
export const pairBlocks = (tokens) => {
	const out = [];
	tokens.forEach((tok, i) => {
		if (tok.type !== 'fence' || !isRunnable(tok.info, tok.content)) return;
		const seen = [];
		let marked = false;
		for (let j = i + 1; j < tokens.length; j++) {
			const u = tokens[j];
			if (u.type === 'heading_open') break;
			if (u.type === 'inline' && MARKER.test(u.content ?? '')) marked = true;
			if (u.type !== 'fence') continue;
			const k = kind(u.info);
			if (k !== '' && k !== 'text') break;
			seen.push({ index: j, kind: k === 'text' ? 'text' : 'plain', marked });
			if (marked) break;
		}
		const pick = seen.find((c) => c.marked) ?? (seen[0]?.kind === 'plain' ? seen[0] : null);
		out.push({ code: i, expected: pick?.index ?? null, kind: pick?.kind ?? null });
	});
	return out;
};

// Server: how a finished (or failed) process counts. `error` is what spawnRun rejected with, if it did.
export const classifyRun = ({ exitCode, error }) => {
	if (error) return error.code === 'ENOENT' ? 'unavailable' : /^timed out/.test(error.message ?? '') ? 'timeout' : 'error';
	return exitCode === 0 ? 'ok' : 'error';
};

// Output for display: no ANSI, no compiler chatter or warnings, no trailing blanks.
export const cleanOutput = (text) => String(text ?? '').replace(ANSI, '').replace(/\r\n?/g, '\n').split('\n')
	.filter((l) => !/^\[(?:warn|info|hint)\]/.test(l) && !/^(?:Compiling|Compiled|Error compiling) project\b/.test(l) && l.trim() !== 'Compilation failed')
	.map((l) => l.trimEnd()).join('\n').trim();

export const isCompileError = (text) => /^\[error\]/m.test(String(text ?? ''));
// Stack frames ("\tat …") and their elision are noise next to the exception that matters.
export const meaningfulLines = (text, max = ERROR_LINES) => String(text ?? '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '' && !/^\s+at\s/.test(l) && l.trim() !== '...').slice(0, max);
export const hasGuess = (guess) => String(guess ?? '').trim() !== '';

const rows = (text) => { const l = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((x) => x.trimEnd()); while (l.length && l[l.length - 1] === '') l.pop(); return l; };
// Line by line, trailing whitespace ignored. n is the longer of the two; a missing line never matches.
export const compareLines = (actual, guess) => {
	const a = rows(actual), g = rows(guess), n = Math.max(a.length, g.length);
	const list = Array.from({ length: n }, (_, i) => ({ actual: a[i] ?? null, guess: g[i] ?? null, ok: a[i] !== undefined && a[i] === g[i] }));
	return { rows: list, k: list.filter((r) => r.ok).length, n };
};

// What the result box shows. `state`: { phase: 'done' | 'revealed', edited, expected: {kind, text} | null, guess, result: {state, stdout, stderr} }
// result.state is the server's, or 'fail' when the request itself failed.
export const view = ({ phase, edited, expected, guess, result }) => {
	const typed = hasGuess(guess);
	if (phase === 'revealed') return { kind: 'book', cmp: expected?.kind === 'plain' && typed ? compareLines(expected.text, guess) : null, guess: expected?.kind === 'text' && typed ? guess : null };
	const s = result?.state;
	if (s === 'timeout' || s === 'busy') return { kind: 'notice', key: s };
	if (s === 'error') {
		const text = result.stderr || result.stdout || '';
		return { kind: 'error', title: isCompileError(text) ? 'COMPILE ERROR' : 'ERROR', lines: meaningfulLines(text), guess: !edited && expected?.kind === 'text' && typed ? guess : null };
	}
	if (s !== 'ok') return { kind: 'notice', key: 'fail' };
	const lines = rows(result.stdout);
	if (edited) return { kind: 'edited', lines };
	if (expected?.kind === 'plain' && typed) { const cmp = compareLines(result.stdout, guess); return { kind: cmp.k === cmp.n ? 'match' : 'mismatch', cmp }; }
	return { kind: 'output', lines, guess: expected?.kind === 'text' && typed ? guess : null };
};
