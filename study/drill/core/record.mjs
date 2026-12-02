// Attempts -> log lines and answer files; log events -> history. Pure.
import { drilledEvents } from './schedule.mjs';

const JUDGES = ['auto', 'agent', 'self'];
const num = (x) => typeof x === 'number' && Number.isFinite(x);

// Validate a list of attempts (the final body and a progress snapshot share it) -> { value: attempts } | { error }
export const parseAttempts = (list) => {
	const attempts = [];
	for (const a of list) {
		if (!a || typeof a.card !== 'string' || !/^\S+\.\d+$/.test(a.card)) return { error: 'card가 올바르지 않습니다' };
		if (a.ok !== 0 && a.ok !== 1) return { error: 'ok는 0 또는 1' };
		if (!num(a.ms) || a.ms < 0) return { error: 'ms가 올바르지 않습니다' };
		if (a.judge !== undefined && !JUDGES.includes(a.judge)) return { error: 'judge가 올바르지 않습니다' };
		const judge = a.judge ?? (a.auto ? 'auto' : 'self');
		attempts.push({ card: a.card, ok: a.ok, ms: a.ms, shownMs: num(a.shownMs) ? a.shownMs : null, over: Boolean(a.over), auto: judge === 'auto', judge, reason: typeof a.reason === 'string' ? a.reason : '', answer: typeof a.answer === 'string' ? a.answer : '', ...(a.changed === true ? { changed: true } : {}) });
	}
	return { value: attempts };
};

// Validate a POST /api/session body -> { value: { attempts, startedAt, endedAt, secPerLine } } | { error }
export const parseSessionBody = (b) => {
	if (!b || typeof b !== 'object' || !Array.isArray(b.attempts)) return { error: 'attempts가 없습니다' };
	const parsed = parseAttempts(b.attempts);
	if (parsed.error) return parsed;
	const attempts = parsed.value;
	if (!attempts.length) return { value: { attempts, startedAt: null, endedAt: null, secPerLine: null } };
	if (Number.isNaN(Date.parse(b.startedAt)) || Number.isNaN(Date.parse(b.endedAt))) return { error: '시각이 올바르지 않습니다' };
	return { value: { attempts, startedAt: b.startedAt, endedAt: b.endedAt, secPerLine: num(b.secPerLine) ? b.secPerLine : null } };
};

// secPerLine of the most recent drilled event, else the policy start value
export const latestSecPerLine = (events, policy) => {
	const ds = drilledEvents(events).filter((e) => num(e.secPerLine));
	return ds.length ? ds.at(-1).secPerLine : policy.secPerLine.start;
};

const split = (card) => { const i = card.lastIndexOf('.'); return [card.slice(0, i), card.slice(i + 1)]; };

// One drilled line per set, in order of first appearance. `at` is a local-offset ISO string chosen by the caller.
export const buildLines = ({ attempts, at, elapsed, secPerLine, stamp, unfinished = false }) => {
	const bySet = new Map();
	for (const a of attempts) { const [set, n] = split(a.card); bySet.set(set, [...(bySet.get(set) ?? []), { ...a, n: +n }]); }
	return [...bySet].map(([set, as]) => {
		const results = {};
		for (const a of as) (results[a.n] ??= []).push(a.ok);
		return {
			at, ...stamp(set), event: 'drilled', set, asked: as.length, missed: as.filter((a) => a.ok !== 1).length, results,
			attempts: as.map(({ n, ok, ms, shownMs, over, auto, judge, changed }) => ({ n, ok, ms, shownMs, over, auto, judge, ...(changed ? { changed: true } : {}) })), secPerLine, elapsed,
			...(unfinished ? { unfinished: true } : {})
		};
	});
};

const fence = (s) => '`'.repeat(Math.max(3, ...[...s.matchAll(/`+/g)].map((m) => m[0].length + 1)));

// Raw answers for the answers file (never for the log)
export const answersMarkdown = (attempts) => attempts.map((a) =>
	`### ${a.card} · ${a.ok === 1 ? '맞음' : '틀림'} · ${a.judge}${a.changed ? ' · 수정' : ''}\n${a.reason ? `> ${a.reason.replace(/\s*\n\s*/g, ' ')}\n` : ''}${fence(a.answer)}\n${a.answer}\n${fence(a.answer)}\n\n`).join('');

// What a finished session writes: { lines, answers }
export const recordSession = ({ body, events, at, policy, stamp = () => ({}), unfinished = false }) => ({
	lines: buildLines({
		attempts: body.attempts, at, stamp, unfinished, secPerLine: body.secPerLine ?? latestSecPerLine(events, policy),
		elapsed: Math.max(0, Math.round((Date.parse(body.endedAt) - Date.parse(body.startedAt)) / 60_000))
	}),
	answers: answersMarkdown(body.attempts)
});

// Per date aggregate of drilled events, oldest first
export const history = (events) => {
	const days = new Map();
	for (const e of drilledEvents(events)) {
		const date = String(e.at).slice(0, 10), d = days.get(date) ?? { date, asked: 0, correct: 0, ms: [] };
		for (const tries of Object.values(e.results)) { d.asked += tries.length; d.correct += tries.filter((t) => t === 1).length; }
		for (const a of e.attempts ?? []) if (num(a.ms)) d.ms.push(a.ms);
		days.set(date, d);
	}
	return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).map((d) => ({
		date: d.date, asked: d.asked, correct: d.correct,
		avgSec: d.ms.length ? Math.round(d.ms.reduce((a, b) => a + b, 0) / d.ms.length / 100) / 10 : null
	}));
};

export const todayRow = (hist, date) => { const r = hist.find((h) => h.date === date); return { asked: r?.asked ?? 0, correct: r?.correct ?? 0, avgSec: r?.avgSec ?? null }; };
