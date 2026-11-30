import { existsSync, readdirSync } from 'node:fs';
import { replay, replayEach } from '../app/src/lib/core/memo-sched.ts';
import { gradeFromChecklist } from '../app/src/lib/core/memo.ts';
import { addDays, drilledEvents } from './drill/core/schedule.mjs';
import { buildSession } from './drill/core/plan.mjs';
import { defaultPolicy } from './drill/core/policy.mjs';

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
		const { asked, missed } = e;
		if (!Number.isInteger(asked) || !Number.isInteger(missed) || asked <= 0 || missed < 0 || missed > asked) continue;
		addReview(reviews, day(e), gradeFromChecklist(asked - missed, asked));
	}
	const memory = replay([...reviews.values()]);
	return memory ? dueDay(memory) : addDays(note, 1);
}

// Dates of notes/YYYY-MM-DD.md whose next recall is today or earlier (same rule as STATS.md "노트 복습").
export function dueNotes({ notesDir, events, today }) {
	if (!existsSync(notesDir)) return [];
	const recalls = new Map();
	for (const e of events) if (e.event === 'recalled' && e.note) recalls.set(e.note, [...(recalls.get(e.note) ?? []), e]);
	return readdirSync(notesDir).flatMap((name) => /^(\d{4}-\d{2}-\d{2})\.md$/.exec(name)?.[1] ?? [])
		.filter((note) => nextNoteReview(note, recalls.get(note) ?? []) <= today).sort();
}

// What today's review holds: cards a drill session would ask (due + today's new) and due note dates. `sets` are parsed card sets.
export function reviewDue({ sets, events, notesDir, today, policy = defaultPolicy }) {
	const cards = buildSession({ sets, events, today, policy, schedule: studyCardStates }).cards.length;
	return { cards, notes: dueNotes({ notesDir, events, today }) };
}
