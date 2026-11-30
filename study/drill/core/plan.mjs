// Which cards to ask today. Pure.
import { resolveNeeds } from './set.mjs';
import { carvedCount, cardStates, introducedOn } from './schedule.mjs';
import { history, latestSecPerLine } from './record.mjs';

// Stable topological order: a set comes after the sets it needs; ties keep the given order (= priority)
export const orderSets = (sets) => {
	const needs = resolveNeeds(sets), rest = [...sets], out = [], placed = new Set();
	while (rest.length) {
		let i = rest.findIndex((s) => needs.get(s.id).every((n) => placed.has(n)));
		if (i < 0) i = 0; // cycle: fall back to the given order
		const [s] = rest.splice(i, 1);
		placed.add(s.id);
		out.push(s);
	}
	return out;
};

// `introduced` (card ids first drilled today) keeps the daily new-card cap across sessions:
// cards started today but not yet learned come back, and only the remaining quota is filled with unseen cards.
export const planSession = ({ sets, states, today, introduced, policy }) => {
	const reviews = [], fresh = [];
	for (const s of orderSets(sets)) {
		for (const card of [...s.cards].sort((a, b) => a.n - b.n)) {
			const id = `${s.id}.${card.n}`, st = states.get(id) ?? { stage: -1, due: null };
			const base = { id, set: s.id, n: card.n, title: card.title, prompt: card.prompt, code: card.code, format: s.format, lang: s.lang };
			if (st.due && st.due <= today) reviews.push({ ...base, kind: 'review', stage: st.stage });
			else if (st.stage === -1) fresh.push({ ...base, kind: 'new', stage: -1 });
		}
	}
	if (reviews.length > policy.maxDueForNew) return reviews;
	const started = fresh.filter((c) => introduced.has(c.id)), unseen = fresh.filter((c) => !introduced.has(c.id));
	return [...reviews, ...started, ...unseen.slice(0, Math.max(0, policy.maxNew - introduced.size))];
};

// Everything GET /api/session returns
export const buildSession = ({ sets, events, today, policy, schedule = cardStates }) => {
	const states = schedule(events, policy);
	return {
		today, secPerLine: latestSecPerLine(events, policy), carved: carvedCount(states, policy), policy,
		cards: planSession({ sets, states, today, introduced: introducedOn(events, today), policy }), history: history(events)
	};
};
