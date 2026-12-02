// Concept tracks: content format and pure helpers (grading, option order, pass rules, recommendation).
// Content lives in tracks/<track>/_track.json (TrackMeta) and tracks/<track>/<conceptId>.json (Concept).
// Text fields are Korean; `code` spans use backticks (rendered with renderInline).
import { gradeExpr, type EnvSpec, type Verdict } from './matexpr.ts';

type ItemBase = {
	q: string; // the question
	note: string; // shown after the item is finished
	card: string; // review-card question generated when the learner struggled
	h?: string; // one hint
	run?: string; // recorded output of a real run, shown after finishing
};
export type NumItem = ItemBase & { t: 'num'; a: number; tol?: number; wrong?: Record<string, string> }; // wrong: known wrong value -> message
export type ShapeItem = ItemBase & { t: 'shape'; a: [number, number] };
export type ChoiceItem = ItemBase & { t: 'choice'; o: string[]; a: number }; // a: index into o
export type ExprItem = ItemBase & { t: 'expr'; env: EnvSpec; a: string; wrongs?: [string, string][]; ban?: [string, string] };
export type LineItem = ItemBase & { t: 'line'; lines: string[]; a: number; fixed: string }; // a: index of the buggy line
export type TrackItem = NumItem | ShapeItem | ChoiceItem | ExprItem | LineItem;
export type ItemType = TrackItem['t'];

export type Concept = {
	id: string; // file name without .json
	layer: number; // index into TrackMeta.layers
	title: string;
	need: string[]; // prerequisite concept ids; each must come earlier in TrackMeta.order
	formula: string; // one line, plain text
	say: string[]; // 2–3 short sentences
	why: string; // where the layers above use this
	items: TrackItem[];
};
export type TrackMeta = {
	id: string;
	title: string;
	subtitle: string;
	goal: { caption: string; lines: string[] }; // the formulas the track builds up to
	layers: string[]; // layer names, ground first
	order: string[]; // concept ids in curriculum order
};

export const ITEM_TYPES: ItemType[] = ['num', 'shape', 'choice', 'expr', 'line'];
export const KIND_LABEL: Record<ItemType, string> = { num: '숫자 답', shape: '모양', choice: '선택', expr: '수식', line: '버그 찾기' };
export const LIMIT_SEC: Record<ItemType, number> = { num: 60, shape: 45, choice: 60, expr: 90, line: 120 };
export const READ_SEC = 60; // time box for the concept card
/** choice and line are answered once; the others may be retried until right or given up. */
export const singleAttempt = (t: ItemType) => t === 'choice' || t === 'line';

/**
 * Grades one answer. `answer` is the typed text for num/shape/expr, and the ORIGINAL index
 * (into `o` or `lines`) for choice/line.
 */
export function gradeItem(item: TrackItem, answer: string | number, rng: () => number = Math.random): Verdict {
	switch (item.t) {
		case 'choice':
		case 'line':
			return { ok: answer === item.a };
		case 'expr':
			return gradeExpr(String(answer).replace(/^[^=]*=/, ''), item, rng);
		case 'shape': {
			const n = (String(answer).match(/\d+/g) ?? []).map(Number);
			if (n.length !== 2) return { ok: false, msg: '행과 열, 숫자 두 개로 답한다.' };
			if (n[0] === item.a[0] && n[1] === item.a[1]) return { ok: true };
			return { ok: false, msg: n[0] === item.a[1] && n[1] === item.a[0] ? '행과 열이 바뀌었다.' : '모양이 다르다.' };
		}
		case 'num': {
			const text = String(answer).replace(/[,\s_]/g, '').replace('−', '-');
			const n = text === '' ? NaN : Number(text);
			if (!Number.isFinite(n)) return { ok: false, msg: '숫자로 답한다.' };
			if (Math.abs(n - item.a) <= (item.tol ?? 0) + 1e-12) return { ok: true };
			return { ok: false, msg: item.wrong?.[String(n)] ?? '값이 다르다.' };
		}
	}
}

/** The correct answer as text, for the reveal. */
export function answerText(item: TrackItem): string {
	switch (item.t) {
		case 'choice':
			return item.o[item.a];
		case 'line':
			return item.lines[item.a].trim();
		case 'expr':
			return item.a;
		case 'shape':
			return `(${item.a[0]}×${item.a[1]})`;
		case 'num':
			return item.a.toLocaleString('en-US', { maximumFractionDigits: 6 });
	}
}

/** Deterministic permutation of 0..n-1 from an integer seed: display position -> original index. */
export function permutation(n: number, seed: number): number[] {
	let s = (seed >>> 0) || 1;
	const next = () => {
		s ^= s << 13;
		s >>>= 0;
		s ^= s >>> 17;
		s ^= s << 5;
		s >>>= 0;
		return s / 2 ** 32;
	};
	const a = Array.from({ length: n }, (_, i) => i);
	for (let i = n - 1; i > 0; i--) {
		const j = Math.floor(next() * (i + 1));
		[a[i], a[j]] = [a[j], a[i]];
	}
	return a;
}
/** Display order of a choice item's options in one session (lines keep their order). */
export const optionOrder = (item: TrackItem, sessionId: number, idx: number): number[] =>
	item.t === 'choice' ? permutation(item.o.length, sessionId * 131 + idx * 17 + 7) : item.t === 'line' ? item.lines.map((_, i) => i) : [];

export type ItemStatus = 'ok' | 'retry' | 'bad'; // ok = right first time, retry = right after a wrong try, bad = wrong or given up
export type ItemRecord = { status: ItemStatus; hints: number; over: boolean };

/** A struggled item becomes a review card: anything but a clean, in-time, unaided first answer. */
export const struggled = (r: ItemRecord) => r.status !== 'ok' || r.hints > 0 || r.over;
/** A concept run passes when every item was answered right, on any try. */
export const passes = (statuses: ItemStatus[], itemCount: number) => itemCount > 0 && statuses.length === itemCount && statuses.every((s) => s !== 'bad');

/** Next concept to offer: the first unpassed one whose prerequisites are all passed, else the first unpassed. */
export function recommend(concepts: { id: string; need: string[] }[], passed: Set<string>): string | null {
	const open = concepts.filter((c) => !passed.has(c.id));
	return (open.find((c) => c.need.every((n) => passed.has(n))) ?? open[0])?.id ?? null;
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const isInt = (v: unknown): v is number => Number.isInteger(v);

/** Structural check of one item (the verifier checks the meaning). */
export function validItem(it: TrackItem): boolean {
	if (!it || !isStr(it.q) || !isStr(it.note) || !isStr(it.card)) return false;
	if (it.h !== undefined && !isStr(it.h)) return false;
	if (it.run !== undefined && !isStr(it.run)) return false;
	switch (it.t) {
		case 'num':
			return Number.isFinite(it.a);
		case 'shape':
			return Array.isArray(it.a) && it.a.length === 2 && it.a.every(isInt);
		case 'choice':
			return strs(it.o) && it.o.length >= 2 && isInt(it.a) && it.a >= 0 && it.a < it.o.length;
		case 'expr':
			return isStr(it.a) && !!it.env && typeof it.env === 'object';
		case 'line':
			return strs(it.lines) && isInt(it.a) && it.a >= 0 && it.a < it.lines.length && isStr(it.fixed);
		default:
			return false;
	}
}
/** Structural check of a concept file whose name (without .json) is `id`. */
export const validConcept = (c: Concept, id: string): boolean =>
	!!c && c.id === id && isInt(c.layer) && c.layer >= 0 && isStr(c.title) && isStr(c.formula) && isStr(c.why) && strs(c.say) &&
	Array.isArray(c.need) && c.need.every(isStr) && Array.isArray(c.items) && c.items.length > 0 && c.items.every(validItem);
