// Every tunable rule of the drill, as plain data. Pass a modified copy to change behaviour; core functions never read anything else.
export const defaultPolicy = Object.freeze({
	steps: Object.freeze([1, 3, 7, 16, 35]), // days between reviews; passing the last one carves the card
	maxNew: 5, // new cards per day, across sessions
	maxDueForNew: 20, // no new cards when more reviews than this are due
	learnCorrect: 3, // correct tests that finish a new card within a session
	lags: Object.freeze([1, 2, 4]), // steps inserted before the next test of a new card, per correct answer
	relearnLag: 1, // steps inserted before re-testing a missed card
	reviewsPerNewShow: 2, // one new-card show after this many review tests
	secPerLine: Object.freeze({ start: 8, min: 3, max: 15, every: 5, lookback: 10, minLookback: 5, fasterAt: 0.9, slowerBelow: 0.75, faster: 0.85, slower: 1.15 }),
	showMinSec: 6, // show time = max(showMinSec, lines × secPerLine)
	testMinSec: 10, // review-card test limit = max(testMinSec, lines × testSecPerLine); new cards have none
	testSecPerLine: 10
});
