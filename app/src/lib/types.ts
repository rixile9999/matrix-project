// Contract between the server layer (+page.server.ts / +server.ts) and the Svelte pages.
// All timestamps are unix seconds.
import type { Mode } from './core/select.ts';
import type { Rating } from './core/rating.ts';

export type Problem = {
	id: string; // `${contestId}${index}`, e.g. "1850C"
	contestId: number;
	index: string;
	name: string;
	rating: number;
	tags: string[];
	solvedCount: number;
	url: string; // https://codeforces.com/problemset/problem/{contestId}/{index}
};

export type Outcome = 'solved' | 'timeout' | 'gave_up';

export type Attempt = {
	id: number;
	problem: Problem;
	mode: Mode;
	startedAt: number;
	limitSec: number;
	endedAt: number | null; // null while active
	outcome: Outcome | null; // null while active
	elapsedSec: number | null; // for 'solved': accepted submission time - startedAt
	ratingBefore: number; // derived by replay
	ratingAfter: number | null; // null while active
};

export type Offer = {
	mode: Mode;
	problem: Problem | null; // null when no candidate is available
	window: [number, number]; // problem rating range for this mode
	limitSec: number;
	pSolve: number | null; // expected solve probability for `problem`
};

/** `/` load. If an attempt is active, load redirects to /attempt/[id] instead. */
export type HomeData = {
	handle: string | null;
	problemCount: number;
	lastSyncAt: number | null;
	rating: Rating; // internal rating (CF scale) + RD
	cfRating: number | null; // actual contest rating from user.info
	offers: Offer[]; // one per mode, in order speed, standard, depth; empty if no handle/problems
	recent: Attempt[]; // last 5 finished, newest first
};
// `/` form actions (all POST, return { error?: string } via fail() on problems):
//   ?/setHandle  fields: handle, initialRating (optional number)  -> saves, fetches user.info, syncs
//   ?/sync       -> refreshes problemset + my submissions
//   ?/start      fields: mode, problemId  -> creates attempt, redirects to /attempt/[id]

/** `/attempt/[id]` load. */
export type AttemptData = { attempt: Attempt; now: number };
// `/attempt/[id]` form action: ?/giveUp -> marks gave_up, stays on page
// POST /attempt/[id]/check (no body) -> CheckResponse. Polls CF for an accepted submission,
// and resolves as 'timeout' once the deadline has passed with no accepted submission in time.
export type CheckResponse = { resolved: boolean; outcome: Outcome | null; error?: string };

/** `/history` load. */
export type HistoryData = {
	points: { t: number; r: number; rd: number }[]; // rating after each finished attempt, oldest first
	attempts: Attempt[]; // finished, newest first
	tags: { tag: string; n: number; actual: number; expected: number; deviation: number }[]; // weakest first
};

// ---------------------------------------------------------------------------
// Language study pack (Scala). Problem files: see src/lib/core/lang.ts (LangProblem),
// judged by src/lib/server/judge.ts. Hints, notes, targets and the model solution are
// withheld from the client until the session state allows them.
import type { CheatEntry, JudgeResult, LangProblem, TopicId } from './core/lang.ts';

export type LangLevel = LangProblem['level'];
export type LangKind = LangProblem['kind'];

export type LangListItem = {
	id: string;
	order: number;
	level: LangLevel;
	topic: TopicId;
	kind: LangKind;
	title: string;
	limitSec: number;
	status: 'new' | 'attempted' | 'passed'; // passed = at least one session passed
	bestSec: number | null; // fastest passing session
	clean: boolean; // some passing session used none of the problem's `avoid` keywords
	book: { id: string; chapter: number; exercise: string } | null; // set for book problems (badge "책 3.7")
};

/** A book card on /lang. passed/total count only complete problems of that book. */
export type LangBookCard = { id: string; title: string; passed: number; total: number };

/** `/lang/book/[book]` load (404 for an unknown book). Action ?/start (field: problemId) creates a session and redirects to /lang/[id]. */
export type LangBookData = {
	id: string;
	title: string;
	passed: number;
	total: number;
	resume: { problemId: string; title: string; chapter: number; exercise: string } | null; // first unpassed in book order; null when empty or all passed
	chapters: { chapter: number; title: string; passed: number; total: number; problems: LangListItem[] }[]; // chapter order; problems in exercise order, [] = 준비 중
};

/** Where a book problem sits, for the problem screen's breadcrumb. */
export type LangBookRef = { id: string; title: string; chapter: number; chapterTitle: string; exercise: string };

/** One topic of the /lang matrix; `levels[0..2]` are levels 1..3, each in problem order. Only topics with problems appear. */
export type LangTopicRow = { topic: TopicId; label: string; levels: [LangListItem[], LangListItem[], LangListItem[]] };

/** continue = next unpassed level 2 · warmup = a level 1 (see suggestWarmup in core/study.ts) · challenge = next unpassed level 3. */
export type LangSuggestion = { key: 'continue' | 'warmup' | 'challenge'; label: string; problemId: string; title: string };

/** `/lang` load. Action ?/start (field: problemId) creates a session and redirects to /lang/[id]. */
export type LangHomeData = {
	books: LangBookCard[]; // _books.json order
	topics: LangTopicRow[]; // TOPICS order; includes book problems (item.book != null), the client filters them
	levels: { level: LangLevel; label: string; passed: number; total: number }[]; // always 3 entries; NON-book problems only
	suggestions: LangSuggestion[]; // only those with a candidate; NON-book problems only
};

export type LangFinished = {
	outcome: 'passed' | 'revealed'; // revealed = gave up and looked at the solution
	elapsedSec: number;
	overtime: boolean; // passed after limitSec
	avoided: string[]; // avoid-keywords used in the passing code
	solution: string; // model answer (Scala source)
	notes: string;
	targets: string[];
	lookedUp: string[]; // cheat sheet entry ids opened during this session, first-opened order, deduplicated
};

/** `/lang/[id]` load: the latest session of that problem; redirects to /lang if there is none. */
export type LangSessionData = {
	problem: {
		id: string; order: number; level: LangLevel; topic: TopicId; kind: LangKind; title: string; limitSec: number; statement: string; starter: string;
		avoid: string[]; // only for kind 'refactor' (shown in the header note), else []
		book: LangBookRef | null; // book problems only
		given: string | null; // Given.scala (read-only code the problem builds on); not secret, always sent
	};
	session: {
		id: number;
		startedAt: number;
		code: string; // code of the last run, or the starter
		hints: string[]; // hints revealed so far (0–2)
		refs: string[]; // related cheat entry ids: [] until hint 1 is revealed or the session is finished (withheld otherwise)
		intent: string | null; // 출제 취지: null under the same rule as refs, and for problems without one
		lastResult: JudgeResult | null;
		finished: LangFinished | null;
	};
	cheat: CheatEntry[]; // the whole cheat sheet (static), topic order; topics not written yet are absent
	now: number;
	nextId: string | null; // non-book: next non-book problem of the same level; book: next problem in book order (crosses chapters)
};
// `/lang/[id]` form actions: ?/restart (new session for this problem, same page), ?/reveal (give up -> finished.outcome 'revealed')
// POST /lang/[id]/run     JSON body { code: string } -> LangRunResponse (judges, records the run; first pass finishes the session)
// POST /lang/[id]/hint    no body -> LangHintResponse (reveals the next hint; refs appear with hint 1)
// POST /lang/[id]/lookup  JSON body { entryId: string } -> LangLookupResponse (append-only; ignored without an open session)
export type LangRunResponse = { result: JudgeResult; finished: boolean; error?: string };
export type LangHintResponse = { hints: string[]; refs: string[]; intent: string | null; error?: string };
export type LangLookupResponse = { recorded: boolean };

/** `/lang/cheatsheet` load. `passedBy[entryId]`: problems already passed that list the entry in `refs` (others would leak hints). */
export type LangCheatData = { entries: CheatEntry[]; passedBy: Record<string, { id: string; title: string }[]> };

// ---------------------------------------------------------------------------
// Concept tracks (e.g. /track/ml). Content format and pure rules: src/lib/core/track.ts.
// Server: src/lib/server/track.ts. Answers, notes, hints and recorded runs are withheld from the
// client until the session state allows them; grading happens on the server.
// Text fields (q, note, hint, say, why, messages) use backtick `code` spans: render with renderInline.
import type { ItemStatus, ItemType } from './core/track.ts';

export type TrackNode = {
	id: string;
	layer: number;
	title: string;
	formula: string;
	itemCount: number;
	status: 'new' | 'tried' | 'passed'; // passed = some finished session answered every item right
	best: number; // most items answered right in one finished session (0 if none)
	ready: boolean; // every prerequisite is passed
};

/** `/track/[track]` load (404 for an unknown track). Action ?/start (field: conceptId) creates a session and redirects to /track/[track]/[concept]. */
export type TrackHomeData = {
	track: { id: string; title: string; subtitle: string; goal: { caption: string; lines: string[] } };
	passed: number; // concepts passed
	total: number; // concepts
	itemTotal: number; // items in all concepts
	recommended: { id: string; title: string; layer: number } | null; // see recommend() in core/track.ts; null when all passed
	layers: { layer: number; name: string; passed: number; nodes: TrackNode[] }[]; // ground first; nodes in curriculum order
};

export type TrackItemView = {
	idx: number; // 0-based position in the concept
	t: ItemType;
	q: string;
	limitSec: number;
	options: string[]; // choice: options in this session's (shuffled) order; line: the code lines in order; otherwise []
	startedAt: number;
	tries: number; // answers submitted so far
	lastMsg: string | null; // message of the latest wrong answer (num/shape/expr), null if none
	hasHint: boolean;
	hint: string | null; // the hint text once it has been asked for
	done: null | {
		status: ItemStatus;
		answer: string; // the correct answer as text
		correct: number | null; // choice/line: position of the correct entry in `options`; else null
		picked: number | null; // choice/line: position the learner picked; else null
		fixed: string | null; // line: the corrected line; else null
		note: string;
		run: string | null; // recorded output of a real run, if the item has one
		elapsedSec: number;
		over: boolean; // finished after limitSec
	};
};

export type TrackSummary = {
	passed: boolean; // every item right (on any try) in this session
	firstTry: number; // items with status 'ok'
	elapsedSec: number; // sum over items
	allottedSec: number; // sum of the items' limits
	rows: { idx: number; t: ItemType; status: ItemStatus; tries: number; elapsedSec: number; limitSec: number; over: boolean; hints: number }[];
	cards: string[]; // review-card questions of the struggled items (see struggled() in core/track.ts)
	next: { id: string; title: string } | null; // recommended next concept; null when everything is passed
};

/** `/track/[track]/[concept]` load: the latest session of that concept (404 unknown track/concept; redirect to /track/[track] if there is no session). */
export type TrackSessionData = {
	track: { id: string; title: string };
	concept: {
		id: string; layer: number; layerName: string; title: string; formula: string; say: string[]; why: string; itemCount: number;
		need: { id: string; title: string; passed: boolean }[];
	};
	step: 'concept' | 'item' | 'summary'; // concept = reading the concept card; item = `item` is the current one (open, or finished and waiting for ?/next)
	startedAt: number; // session start (the concept card's clock runs READ_SEC from here)
	steps: ('todo' | 'now' | 'ok' | 'bad')[]; // one per item; ok covers status 'ok' and 'retry'
	item: TrackItemView | null; // set when step === 'item'
	summary: TrackSummary | null; // set when step === 'summary'
	now: number;
};
// `/track/[track]/[concept]` form actions (all POST; failures return fail(400, { error })):
//   ?/begin    leave the concept card and open item 0
//   ?/answer   field `answer`: the typed text (num/shape/expr) or the picked position in `options` (choice/line).
//              choice/line finish on the first answer; the others finish only on a right answer.
//   ?/hint     reveal the current item's hint
//   ?/reveal   give up the current item (status 'bad') and show the answer
//   ?/next     after the current item is finished: open the next item, or end the session after the last one
//   ?/restart  start a new session of this concept
