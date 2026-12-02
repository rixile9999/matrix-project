import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { db, tx } from './db.ts';
import {
	LIMIT_SEC, answerText, gradeItem, optionOrder, passes, recommend, singleAttempt, struggled, validConcept,
	type Concept, type ItemStatus, type TrackItem, type TrackMeta
} from '#lib/core/track.ts';
import type { TrackHomeData, TrackItemView, TrackNode, TrackSessionData, TrackSummary } from '#lib/types.ts';

const MAX_ANSWER = 500;
const now = () => Math.floor(Date.now() / 1000);

// ---------- content on disk ----------
// Authors add content while the app runs: read on every call; anything half written does not exist.
const readJson = (file: string): unknown => {
	try {
		return JSON.parse(readFileSync(file, 'utf8'));
	} catch {
		return null;
	}
};
const isStr = (v: unknown): v is string => typeof v === 'string';
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const SAFE = /^[A-Za-z0-9_-]+$/;
const trackDir = (id: string) => resolve(process.env.TRACKS_DIR ?? 'tracks', id);

/** The track `id`, or null (bad id, missing or unparsable _track.json). */
export function findTrack(id: string): TrackMeta | null {
	if (!/^[a-z0-9-]+$/.test(id)) return null;
	const m = readJson(join(trackDir(id), '_track.json')) as TrackMeta | null;
	const ok =
		!!m && typeof m === 'object' && isStr(m.title) && isStr(m.subtitle) && !!m.goal && isStr(m.goal.caption) && strs(m.goal.lines) &&
		strs(m.layers) && strs(m.order);
	return ok ? { ...m, id } : null;
}

function loadConcept(track: TrackMeta, id: string): Concept | null {
	if (!SAFE.test(id)) return null;
	const c = readJson(join(trackDir(track.id), `${id}.json`)) as Concept | null;
	try {
		return c && validConcept(c, id) && c.layer < track.layers.length ? c : null;
	} catch {
		return null;
	}
}

/** The concepts that exist, in curriculum order. */
const concepts = (track: TrackMeta): Concept[] => [...new Set(track.order)].flatMap((id) => loadConcept(track, id) ?? []);

/** The concept `id` of the track, or null (not in `order`, missing, invalid). */
export const findConcept = (trackId: string, id: string): Concept | null => {
	const t = findTrack(trackId);
	return t && t.order.includes(id) ? loadConcept(t, id) : null;
};

// ---------- database rows ----------
type SessionRow = { id: number; track: string; concept_id: string; started_at: number; ended_at: number | null };
type ItemRow = { id: number; session_id: number; idx: number; started_at: number; hints: number; ended_at: number | null; status: ItemStatus | null; elapsed_sec: number | null };
type TryRow = { answer: string; ok: number; msg: string | null };

const latestSession = (trackId: string, conceptId: string) =>
	db().prepare('SELECT * FROM track_sessions WHERE track = ? AND concept_id = ? ORDER BY id DESC LIMIT 1').get(trackId, conceptId) as SessionRow | undefined;
const itemRows = (sessionId: number) => db().prepare('SELECT * FROM track_items WHERE session_id = ? ORDER BY idx').all(sessionId) as ItemRow[];
const triesOf = (itemId: number) => db().prepare('SELECT answer, ok, msg FROM track_tries WHERE item_id = ? ORDER BY id').all(itemId) as TryRow[];

const insertSession = (trackId: string, conceptId: string) =>
	Number(db().prepare('INSERT INTO track_sessions(track, concept_id, started_at) VALUES(?,?,?)').run(trackId, conceptId, now()).lastInsertRowid);

// ---------- home ----------
/** Per concept: passed (some ended session answered every item right), tried (any session), best (most right items in one ended session). */
function progress(trackId: string, list: Concept[]) {
	const sessions = db().prepare('SELECT id, concept_id, ended_at FROM track_sessions WHERE track = ?').all(trackId) as Pick<SessionRow, 'id' | 'concept_id' | 'ended_at'>[];
	const rows = db()
		.prepare('SELECT i.session_id, i.status FROM track_items i JOIN track_sessions s ON s.id = i.session_id WHERE s.track = ? AND i.status IS NOT NULL')
		.all(trackId) as { session_id: number; status: ItemStatus }[];
	const statuses = new Map<number, ItemStatus[]>();
	for (const r of rows) statuses.set(r.session_id, [...(statuses.get(r.session_id) ?? []), r.status]);

	const count = new Map(list.map((c) => [c.id, c.items.length]));
	const passed = new Set<string>();
	const tried = new Set<string>();
	const best = new Map<string, number>();
	for (const s of sessions) {
		const n = count.get(s.concept_id);
		if (n === undefined) continue;
		tried.add(s.concept_id);
		if (s.ended_at === null) continue;
		const st = statuses.get(s.id) ?? [];
		best.set(s.concept_id, Math.max(best.get(s.concept_id) ?? 0, st.filter((x) => x !== 'bad').length));
		if (passes(st, n)) passed.add(s.concept_id);
	}
	return { passed, tried, best };
}

/** Prerequisites that exist; the others are ignored. */
const needs = (list: Concept[]) => {
	const ids = new Set(list.map((c) => c.id));
	return list.map((c) => ({ id: c.id, need: c.need.filter((n) => ids.has(n)) }));
};

/** Null for an unknown track. */
export function homeView(trackId: string): TrackHomeData | null {
	const t = findTrack(trackId);
	if (!t) return null;
	const list = concepts(t);
	const { passed, tried, best } = progress(t.id, list);
	const ready = new Map(needs(list).map((c) => [c.id, c.need.every((n) => passed.has(n))]));
	const node = (c: Concept): TrackNode => ({
		id: c.id, layer: c.layer, title: c.title, formula: c.formula, itemCount: c.items.length,
		status: passed.has(c.id) ? 'passed' : tried.has(c.id) ? 'tried' : 'new',
		best: best.get(c.id) ?? 0,
		ready: ready.get(c.id) ?? false
	});
	const rec = list.find((c) => c.id === recommend(needs(list), passed));
	return {
		track: { id: t.id, title: t.title, subtitle: t.subtitle, goal: t.goal },
		passed: passed.size,
		total: list.length,
		itemTotal: list.reduce((n, c) => n + c.items.length, 0),
		recommended: rec ? { id: rec.id, title: rec.title, layer: rec.layer } : null,
		layers: t.layers.map((name, layer) => {
			const nodes = list.filter((c) => c.layer === layer).map(node);
			return { layer, name, passed: nodes.filter((n) => n.status === 'passed').length, nodes };
		})
	};
}

// ---------- sessions ----------
function requireConcept(trackId: string, conceptId: string): Concept {
	const c = findConcept(trackId, conceptId);
	if (!c) throw new Error('개념을 찾을 수 없습니다.');
	return c;
}

/** Starts a new session of the concept (an unfinished one is abandoned: the latest session counts). */
export function startSession(trackId: string, conceptId: string): void {
	requireConcept(trackId, conceptId);
	insertSession(trackId, conceptId);
}

/** The session every action applies to: the latest one, which must still be running. */
function openSession(trackId: string, conceptId: string): SessionRow {
	const s = latestSession(trackId, conceptId);
	if (!s) throw new Error('진행 중인 세션이 없습니다. 먼저 개념을 시작하세요.');
	if (s.ended_at !== null) throw new Error('이미 끝난 세션입니다. 다시 풀려면 다시 시작하세요.');
	return s;
}

/** The current item row (highest idx) of the open session; null while the concept card is showing. */
const currentRow = (s: SessionRow): ItemRow | null => itemRows(s.id).at(-1) ?? null;

/** The current item, which must be open (no status yet). */
function openItem(trackId: string, conceptId: string) {
	const c = requireConcept(trackId, conceptId);
	const s = openSession(trackId, conceptId);
	const row = currentRow(s);
	if (!row) throw new Error('먼저 개념 카드를 읽고 시작하세요.');
	if (row.status !== null) throw new Error('이미 끝난 문제입니다. 다음으로 넘어가세요.');
	const item = c.items[row.idx];
	if (!item) throw new Error('문제를 찾을 수 없습니다.');
	return { s, row, item };
}

const finish = (row: ItemRow, status: ItemStatus) => {
	const t = now();
	db().prepare('UPDATE track_items SET ended_at = ?, status = ?, elapsed_sec = ? - started_at WHERE id = ?').run(t, status, t, row.id);
};

/** Leaves the concept card and opens item 0. */
export function begin(trackId: string, conceptId: string): void {
	requireConcept(trackId, conceptId);
	const s = openSession(trackId, conceptId);
	if (currentRow(s)) throw new Error('이미 시작한 세션입니다.');
	db().prepare('INSERT INTO track_items(session_id, idx, started_at) VALUES(?,?,?)').run(s.id, 0, now());
}

/**
 * Grades an answer to the open item. raw: the picked position in the displayed options (choice/line),
 * or the typed text (num/shape/expr). Choice/line finish at once; the others finish on a right answer.
 */
export function answer(trackId: string, conceptId: string, raw: unknown): void {
	const { s, row, item } = openItem(trackId, conceptId);
	const text = String(raw ?? '').trim();
	let stored = text;
	let verdict: { ok: boolean; msg?: string };
	if (singleAttempt(item.t)) {
		const order = optionOrder(item, s.id, row.idx);
		const pos = Number(text);
		if (!/^\d+$/.test(text) || pos >= order.length) throw new Error('선택지를 고르세요.');
		stored = String(order[pos]);
		verdict = gradeItem(item, order[pos]);
	} else {
		if (text === '') throw new Error('답을 입력하세요.');
		if (text.length > MAX_ANSWER) throw new Error(`답이 너무 깁니다. (최대 ${MAX_ANSWER}자)`);
		verdict = gradeItem(item, text);
	}
	tx(() => {
		const first = !db().prepare('SELECT 1 FROM track_tries WHERE item_id = ?').get(row.id);
		db().prepare('INSERT INTO track_tries(item_id, at, answer, ok, msg) VALUES(?,?,?,?,?)').run(row.id, now(), stored, verdict.ok ? 1 : 0, verdict.msg ?? null);
		if (singleAttempt(item.t)) finish(row, verdict.ok ? 'ok' : 'bad');
		else if (verdict.ok) finish(row, first ? 'ok' : 'retry');
	});
}

/** Reveals the current item's hint (idempotent). */
export function useHint(trackId: string, conceptId: string): void {
	const { row, item } = openItem(trackId, conceptId);
	if (!item.h) throw new Error('이 문제에는 힌트가 없습니다.');
	db().prepare('UPDATE track_items SET hints = 1 WHERE id = ?').run(row.id);
}

/** Gives up the open item: status 'bad'. */
export function reveal(trackId: string, conceptId: string): void {
	finish(openItem(trackId, conceptId).row, 'bad');
}

/** After a finished item: opens the next one, or ends the session after the last. */
export function next(trackId: string, conceptId: string): void {
	const c = requireConcept(trackId, conceptId);
	const s = openSession(trackId, conceptId);
	const row = currentRow(s);
	if (!row) throw new Error('먼저 개념 카드를 읽고 시작하세요.');
	if (row.status === null) throw new Error('아직 끝나지 않은 문제입니다.');
	tx(() => {
		if (row.idx + 1 >= c.items.length) db().prepare('UPDATE track_sessions SET ended_at = ? WHERE id = ?').run(now(), s.id);
		else db().prepare('INSERT INTO track_items(session_id, idx, started_at) VALUES(?,?,?)').run(s.id, row.idx + 1, now());
	});
}

// ---------- session view ----------
function itemView(item: TrackItem, row: ItemRow, sessionId: number): TrackItemView {
	const order = optionOrder(item, sessionId, row.idx);
	const options = item.t === 'choice' ? order.map((i) => item.o[i]) : item.t === 'line' ? item.lines : [];
	const tries = triesOf(row.id);
	const last = tries.at(-1);
	const pick = (original: number) => (order.length ? order.indexOf(original) : null);
	const elapsed = row.elapsed_sec ?? 0;
	const done = row.status === null ? null : {
		status: row.status,
		answer: answerText(item),
		correct: item.t === 'choice' || item.t === 'line' ? pick(item.a) : null,
		picked: (item.t === 'choice' || item.t === 'line') && last ? pick(Number(last.answer)) : null,
		fixed: item.t === 'line' ? item.fixed : null,
		note: item.note,
		run: item.run ?? null,
		elapsedSec: elapsed,
		over: elapsed > LIMIT_SEC[item.t]
	};
	return {
		idx: row.idx, t: item.t, q: item.q, limitSec: LIMIT_SEC[item.t], options, startedAt: row.started_at,
		tries: tries.length,
		lastMsg: last && !last.ok ? last.msg : null,
		hasHint: !!item.h,
		hint: row.hints > 0 ? (item.h ?? null) : null,
		done
	};
}

function summaryView(trackId: string, c: Concept, list: Concept[], rows: ItemRow[]): TrackSummary {
	const mine = rows.filter((r) => r.idx < c.items.length && r.status !== null);
	const table = mine.map((r) => {
		const t = c.items[r.idx].t;
		const elapsed = r.elapsed_sec ?? 0;
		return { idx: r.idx, t, status: r.status!, tries: triesOf(r.id).length, elapsedSec: elapsed, limitSec: LIMIT_SEC[t], over: elapsed > LIMIT_SEC[t], hints: r.hints };
	});
	const { passed } = progress(trackId, list);
	const rec = recommend(needs(list), passed);
	const nextC = rec && rec !== c.id ? list.find((x) => x.id === rec) : undefined;
	return {
		passed: passes(table.map((r) => r.status), c.items.length),
		firstTry: table.filter((r) => r.status === 'ok').length,
		elapsedSec: table.reduce((n, r) => n + r.elapsedSec, 0),
		allottedSec: table.reduce((n, r) => n + r.limitSec, 0),
		rows: table,
		cards: table.filter(struggled).map((r) => c.items[r.idx].card),
		next: nextC ? { id: nextC.id, title: nextC.title } : null
	};
}

/** The latest session of the concept as the page sees it; null for an unknown track/concept or no session. */
export function sessionView(trackId: string, conceptId: string): TrackSessionData | null {
	const t = findTrack(trackId);
	const c = t && t.order.includes(conceptId) ? loadConcept(t, conceptId) : null;
	if (!t || !c) return null;
	const s = latestSession(t.id, c.id);
	if (!s) return null;
	const list = concepts(t);
	const rows = itemRows(s.id);
	const cur = rows.at(-1);
	const step = !cur ? 'concept' : s.ended_at !== null ? 'summary' : 'item';
	if (step === 'item' && !c.items[cur!.idx]) return null; // content shrank under a running session

	const { passed } = progress(t.id, list);
	const known = new Map(list.map((x) => [x.id, x]));
	const steps = c.items.map((_, i): TrackSessionData['steps'][number] => {
		const r = rows[i];
		return !r ? 'todo' : r.status === 'bad' ? 'bad' : r.status ? 'ok' : step === 'item' && r === cur ? 'now' : 'todo';
	});
	return {
		track: { id: t.id, title: t.title },
		concept: {
			id: c.id, layer: c.layer, layerName: t.layers[c.layer], title: c.title, formula: c.formula, say: c.say, why: c.why, itemCount: c.items.length,
			need: c.need.flatMap((id) => (known.has(id) ? [{ id, title: known.get(id)!.title, passed: passed.has(id) }] : []))
		},
		step,
		startedAt: s.started_at,
		steps,
		item: step === 'item' ? itemView(c.items[cur!.idx], cur!, s.id) : null,
		summary: step === 'summary' ? summaryView(t.id, c, list, rows) : null,
		now: now()
	};
}
