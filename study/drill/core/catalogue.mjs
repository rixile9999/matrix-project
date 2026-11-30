// Presentation of scheduler output. Pure: no new scheduling rules or effects.
import { resolveNeeds } from './set.mjs';

export const summarizeCards = cards => ({
  total: cards.length,
  new: cards.filter(c => c.status === 'new').length,
  learning: cards.filter(c => c.status === 'learning').length,
  review: cards.filter(c => c.status === 'review').length,
  carved: cards.filter(c => c.status === 'carved').length,
  due: cards.filter(c => c.dueNow).length,
  nextDue: cards.map(c => c.due).filter(Boolean).sort()[0] ?? null
});

export const buildCatalogue = ({ sets, states, today, policy }) => {
  const needs = resolveNeeds(sets);
  const entries = sets.map(s => {
    const cards = s.cards.map(c => {
      const id = `${s.id}.${c.n}`, state = states.get(id);
      const status = !state ? 'new' : state.stage < 0 ? 'learning' : state.stage >= policy.steps.length ? 'carved' : 'review';
      const due = state?.due ?? null;
      return { id, title: c.title, status, due, dueNow: Boolean(due && due <= today) };
    });
    return { id: s.id, count: cards.length, lang: s.lang, needs: needs.get(s.id), cards, summary: summarizeCards(cards) };
  });
  return { today, sets: entries, summary: summarizeCards(entries.flatMap(s => s.cards)) };
};
