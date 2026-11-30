// Drilled log events -> card stages. Pure. Cards are keyed "<set id>.<n>"; the date of an event is `at.slice(0, 10)`.
export const addDays = (dateStr, days) => new Date(Date.parse(`${dateStr}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const drilled = (e) => e && e.event === 'drilled' && typeof e.set === 'string' && e.results && typeof e.results === 'object';
export const drilledEvents = (events) => events.filter(drilled);
const day = (e) => String(e.at).slice(0, 10);

// Map card id -> { stage, due }; cards never drilled are absent (= stage -1). stage === steps.length means carved.
export const cardStates = (events, policy) => {
	const steps = policy.steps, states = new Map();
	for (const e of drilledEvents(events)) {
		for (const [n, tries] of Object.entries(e.results)) {
			const k = `${e.set}.${n}`, s = { ...(states.get(k) ?? { stage: -1, due: null }) };
			if (s.stage === -1) { if (tries.filter((t) => t === 1).length >= policy.learnCorrect) { s.stage = 0; s.due = addDays(day(e), steps[0]); } }
			else if (s.stage >= steps.length) { /* carved: no longer scheduled */ }
			else if (tries[0] === 1) { s.stage++; s.due = s.stage < steps.length ? addDays(day(e), steps[s.stage]) : null; }
			else { s.stage = 0; s.due = addDays(day(e), steps[0]); }
			states.set(k, s);
		}
	}
	return states;
};

export const carvedCount = (states, policy) => [...states.values()].filter((s) => s.stage >= policy.steps.length).length;

// Card ids whose first-ever drilled attempt happened on `date`
export const introducedOn = (events, date) => {
	const first = new Map();
	for (const e of drilledEvents(events)) for (const n of Object.keys(e.results)) { const id = `${e.set}.${n}`; if (!first.has(id)) first.set(id, day(e)); }
	return new Set([...first].filter(([, d]) => d === date).map(([id]) => id));
};
