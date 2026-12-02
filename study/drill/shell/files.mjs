// File effects: read sets and the log, append log lines and answers.
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseSet } from '../core/set.mjs';

export const readEvents = (logPath) => {
	if (!existsSync(logPath)) return [];
	return readFileSync(logPath, 'utf8').split('\n').filter((l) => l.trim()).map((l, i) => {
		try { return JSON.parse(l); } catch { throw new Error(`${basename(logPath)} ${i + 1}번째 줄을 읽을 수 없습니다`); }
	});
};

// Parsed sets in the given order. An item is a file reference { id, path } (a missing file is skipped) or an already parsed set.
export const loadSets = (refs) => refs.flatMap((r) => {
	if (Array.isArray(r.cards)) return [{ needs: [], lang: '', format: 'code', ...r }];
	return existsSync(r.path) ? [parseSet(readFileSync(r.path, 'utf8'), { id: r.id, fallbackId: basename(r.path).replace(/\.md$/, '') })] : [];
});

export const appendLines = (logPath, lines) => {
	const lead = existsSync(logPath) && statSync(logPath).size && !readFileSync(logPath, 'utf8').endsWith('\n') ? '\n' : '';
	appendFileSync(logPath, lead + lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
};

export const appendAnswers = (dir, date, text) => {
	mkdirSync(dir, { recursive: true });
	appendFileSync(join(dir, `${date}.drill.md`), text);
};
