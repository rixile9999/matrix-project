import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { replay, replayEach } from '../app/src/lib/core/memo-sched.ts';
import { gradeFromChecklist } from '../app/src/lib/core/memo.ts';
import { addDays, drilledEvents } from './drill/core/schedule.mjs';
import { buildSession } from './drill/core/plan.mjs';
import { defaultPolicy } from './drill/core/policy.mjs';
import { parseLessonsFile } from './coach/note-lessons.mjs';
import { dateOf } from './coach/note-text.mjs';

const AGAIN = 1, GOOD = 3;
const CARVED_INTERVAL_DAYS = 35;
const day = (event) => String(event.at).slice(0, 10);
const daySeconds = (date) => Date.parse(`${date}T00:00:00Z`) / 1000;
const dueDay = (memory) => memory.card.due.toISOString().slice(0, 10);

// Use the calendar day written in the log. A later retry that day is practice.
function addReview(reviews, date, rating) {
	const at = daySeconds(date);
	if (Number.isFinite(at) && !reviews.has(at)) reviews.set(at, { at, rating });
}

export function studyCardStates(events, policy) {
	const byCard = new Map();
	for (const e of drilledEvents(events)) {
		for (const [n, tries] of Object.entries(e.results)) {
			if (!Array.isArray(tries) || ![0, 1].includes(tries[0])) continue;
			const id = `${e.set}.${n}`;
			const reviews = byCard.get(id) ?? new Map();
			byCard.set(id, reviews);
			if (reviews.size) addReview(reviews, day(e), tries[0] === 1 ? GOOD : AGAIN);
			// Completion of same-session learning starts FSRS with a next-day recall.
			else if (tries.filter((t) => t === 1).length >= policy.learnCorrect) addReview(reviews, day(e), AGAIN);
		}
	}
	const states = new Map();
	for (const [id, reviews] of byCard) {
		const memories = replayEach([...reviews.values()]);
		const latest = memories.at(-1);
		const carved = memories.some((m) => m.lastRating === GOOD && m.card.scheduled_days >= CARVED_INTERVAL_DAYS);
		states.set(id, latest ? { stage: carved ? policy.steps.length : 0, due: dueDay(latest) } : { stage: -1, due: null });
	}
	return states;
}

export function nextNoteReview(note, recalls) {
	const reviews = new Map();
	for (const e of recalls) {
		const { asked, missed, items } = e;
		if (Number.isInteger(items) && asked < items) continue; // a partial recall does not move the note
		if (!Number.isInteger(asked) || !Number.isInteger(missed) || asked <= 0 || missed < 0 || missed > asked) continue;
		addReview(reviews, day(e), gradeFromChecklist(asked - missed, asked));
	}
	const memory = replay([...reviews.values()]);
	return memory ? dueDay(memory) : addDays(note, 1);
}

// ---- notes as review questions ----
const FENCE = /^\s{0,3}(`{3,})\s*([^`\s]*)\s*$/;
const LESSONS_PROMPT = '이 규칙을 보여 주는 예문을 쓴다.', TERM_PROMPT = '이 용어가 쓰인 예문을 쓴다.';

// The info string of the first fenced block of a text, ignoring the lessons data block.
export const langOf = (text) => {
	for (const line of String(text).split('\n')) { const m = FENCE.exec(line); if (m && m[2] && m[2] !== 'study-lessons') return m[2]; }
	return '';
};

// Cards of verified lessons files in the given order: lessons before terms, errors left out (a message is recognized, not produced).
export const lessonCards = (files) => files.flatMap(({ items }) => [
	...items.lessons.map((l) => ({ title: l.title, prompt: LESSONS_PROMPT, code: l.example })),
	...items.terms.map((t) => ({ title: `${t.name} (${t.english})`, prompt: TERM_PROMPT, code: t.example }))
]);

// The set of a note: the verified lessons of the problems noted that day. Numbers are positions, 1-based.
// A hand-written day note is not asked here: its headings are not questions, so a coach still writes those (README, 노트).
export const noteSet = ({ date, lessonFiles }) => {
	const cards = lessonCards(lessonFiles);
	if (!cards.length) return null;
	return { id: `notes/${date}`, needs: [], lang: langOf(lessonFiles.map((f) => f.text).join('\n')), format: 'code', cards: cards.map((c, i) => ({ n: i + 1, ...c })) };
};

const FIELD = /^[-a-zA-Z0-9_]+$/;
const readPlain = (path) => (existsSync(path) && !lstatSync(path).isSymbolicLink() ? readFileSync(path, 'utf8') : '');

// First `noted` row (not a book merge) of each problem, in log order
const firstNoted = (events) => {
	const seen = new Set();
	return events.filter((e) => e.event === 'noted' && !('merged' in e) && FIELD.test(e.field ?? '') && /^p\d+$/.test(e.id ?? '') && !seen.has(`${e.field}/${e.id}`) && seen.add(`${e.field}/${e.id}`));
};

// Boundary: the set of notes/<date>, or null when it holds no askable item
export function noteSetOf({ dir, events, date }) {
	const lessonFiles = [];
	for (const e of firstNoted(events)) {
		if (dateOf(new Date(e.at)) !== date) continue;
		const text = readPlain(join(dir, e.field, `${e.id}.lessons.md`));
		try { const f = parseLessonsFile(text); if (f.meta.verified === 'true') lessonFiles.push({ text, items: f.items }); } catch { /* unreadable or absent */ }
	}
	return noteSet({ date, lessonFiles });
}

// Notes due today or earlier that have an askable item: [{ date, set, due }]
export function dueNoteSets({ dir, events, today }) {
	const dates = new Set(firstNoted(events).map((e) => dateOf(new Date(e.at))));
	const recalls = new Map();
	for (const e of events) if (e.event === 'recalled' && e.note) recalls.set(e.note, [...(recalls.get(e.note) ?? []), e]);
	return [...dates].sort().flatMap((date) => {
		const due = nextNoteReview(date, recalls.get(date) ?? []);
		const set = due <= today ? noteSetOf({ dir, events, date }) : null;
		return set ? [{ date, set, due }] : [];
	});
}

// The schedule with every card of a due note added as a review (stage 0, due on the note's review day)
export const withNotes = (schedule, dir, today) => (events, policy) => {
	const states = new Map(schedule(events, policy));
	for (const { set, due } of dueNoteSets({ dir, events, today: today() })) for (const c of set.cards) states.set(`${set.id}.${c.n}`, { stage: 0, due });
	return states;
};

// The log line of a note session: a `drilled` line of set notes/<date> becomes a `recalled` line. `itemsOf(date)` is the number of askable items.
export const recalledLine = (line, itemsOf) => {
	const date = /^notes\/(\d{4}-\d{2}-\d{2})$/.exec(line.set ?? '')?.[1];
	if (!date) return line;
	const { at, field, id, parent, depth, event, asked, missed, set, ...rest } = line;
	const tries = Object.values(line.results ?? {});
	return { at, field: null, id: null, parent: null, depth: null, event: 'recalled', note: date, asked: tries.length, missed: tries.filter((t) => t[0] !== 1).length, items: itemsOf(date), set, ...rest };
};


// Dates of notes/YYYY-MM-DD.md whose next recall is today or earlier (same rule as STATS.md "노트 복습"), askable or not.
export function dueNotes({ notesDir, events, today }) {
	if (!existsSync(notesDir)) return [];
	const recalls = new Map();
	for (const e of events) if (e.event === 'recalled' && e.note) recalls.set(e.note, [...(recalls.get(e.note) ?? []), e]);
	return readdirSync(notesDir).flatMap((name) => /^(\d{4}-\d{2}-\d{2})\.md$/.exec(name)?.[1] ?? [])
		.filter((note) => nextNoteReview(note, recalls.get(note) ?? []) <= today).sort();
}

// What today's review holds: cards a drill session would ask (due + today's new, note questions too) and due notes with a question.
// `sets` are parsed card sets.
export function reviewDue({ sets, events, notesDir, today, policy = defaultPolicy }) {
	const notes = dueNoteSets({ dir: dirname(notesDir), events, today });
	const cards = buildSession({ sets, events, today, policy, schedule: studyCardStates }).cards.length + notes.reduce((n, x) => n + x.set.cards.length, 0);
	return { cards, notes: notes.map((x) => x.date) };
}
