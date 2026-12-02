// Decisions of the learning server as plain pure functions on facts (no files, processes or HTTP). The callers read text, files and the
// log into booleans, numbers and lists, and only carry out what these return. One table test per family: coach/test/rules.test.mjs.

/** Which tests file grades a problem: 'scala' | 'python' | 'none'. A proposal is never graded; two files need a key to break the tie. */
export function chooseTests({ scalaFile, pythonFile, keyScala, keyPython, proposal }) {
  if (proposal) return 'none';
  if (scalaFile && pythonFile) return keyScala ? 'scala' : keyPython ? 'python' : 'none';
  if (scalaFile) return 'scala';
  if (pythonFile) return 'python';
  return 'none';
}

/** Reply to a "smaller problem" request: 'descend' | 'fact' | 'reject'. */
export function replyRoute({ hasSubproblem, hasFact }) {
  return hasSubproblem ? 'descend' : hasFact ? 'fact' : 'reject';
}

/** A smaller problem is published only if it was requested, screened, its solution passed and a body-less stub failed. */
export function publishesChild({ requested, screened, solutionPassed, stubFailed }) {
  return Boolean(requested && screened && solutionPassed && stubFailed);
}

/** Whether a request's provider, model and effort may reach a coach process. An effort needs a given model that supports it. */
export function acceptsAgent({ providerKnown, modelGiven, modelListed, effortGiven, effortSupported }) {
  return Boolean(providerKnown && (!modelGiven || modelListed) && (!effortGiven || (modelGiven && effortSupported)));
}

/** Whether the problem's lessons are to be written now. */
export function lessonsAreDue({ passed, root, hasLessons }) {
  return Boolean(passed && root && !hasLessons);
}

/** Whether a due lessons job starts now: nothing learner-facing in flight and the wait after a failure is over. */
export function lessonsMayStart({ due, busy, waitOver }) {
  return Boolean(due && !busy && waitOver);
}

const ENTRIES = { drilled: 'line', recalled: 'line', 'day-closed': 'progress', lessons: 'lessons',
  submitted: 'none', judged: 'none', asked: 'none', example: 'none', 'session-ended': 'none' };
/** What an event adds to the day's note: 'none' | 'line' | 'progress' | 'lessons'. An unknown kind throws. */
export function noteEntry(kind) {
  if (!Object.hasOwn(ENTRIES, kind)) throw new Error('unknown note event: ' + kind);
  return ENTRIES[kind];
}

/** Whether a problem worked on `day` is listed as still in progress (days are whole numbers; `passDay` is read only with `hasPass`). Today is never closed. */
export function progressListed({ today, day, worked, hasPass, passDay }) {
  return Boolean(day < today && worked && !(hasPass && passDay <= day));
}

/** Whether a local file is uploaded now: configured, content changed, settled, and the wait after a failure is over. */
export function uploadIsDue({ configured, content, sent, settled, waitOver }) {
  return Boolean(configured && content !== sent && settled && waitOver);
}

/** What the note line shows, in priority order: 'error' | 'working' | 'uploading' | 'retrying' | 'unconfigured' | 'idle'. */
export function noteStatus({ paused, writing, uploading, failed, unconfigured }) {
  if (paused) return 'error';
  if (writing) return 'working';
  if (uploading) return 'uploading';
  if (failed) return 'retrying';
  if (unconfigured) return 'unconfigured';
  return 'idle';
}

/** Whether the merge of a field's book is to run now: a non-empty goal fully met, every lessons file there, nothing merged yet, idle, past the wait. */
export function mergeIsDue({ met, lessons, hasMerge, busy, waitOver }) {
  return Boolean(met.length > 0 && met.every(Boolean) && lessons.every(Boolean) && !hasMerge && !busy && waitOver);
}

/** Whether the coach has anything to choose from: some section has two items. */
export function mergeIsWorthAsking({ lessons, errors, terms }) {
  return lessons >= 2 || errors >= 2 || terms >= 2;
}

// ---- grading verdict ----
// Unknown words throw instead of being guessed (as a count read as text that is no integer does).
const whole = text => { text = String(text); if (!/^[+-]?\d+$/.test(text)) throw new Error('not a count: ' + text); return BigInt(text); };
/** Facts of one test run -> {verdict: 'pass'|'fail'|'unavailable', passed, total (number|null), reason: ''|'inconsistent'|'no-results'}. `passed`/`total` are the last k/n summary line as text. */
export function gradeVerdict({ exitZero, passLines, failLines, hasSummary, passed, total, isScala, errAnswer, errTests, verified }) {
  const [p, t] = [whole(passed), whole(total)];
  const counts = hasSummary ? [Number(p), Number(t)] : passLines + failLines > 0 ? [passLines, passLines + failLines] : [null, null];
  // A verified problem's tests compile against its reference answer, so an error inside them comes from the learner's interface.
  const fails = failLines > 0 || (hasSummary && p < t) || (isScala && !exitZero && (errAnswer || (verified && errTests)));
  if (fails) return { verdict: 'fail', passed: counts[0], total: counts[1], reason: '' };
  const consistent = !hasSummary || (p === t && t > 0n);
  if (exitZero && consistent) return { verdict: 'pass', passed: counts[0], total: counts[1], reason: '' };
  return { verdict: 'unavailable', passed: null, total: null, reason: exitZero ? 'inconsistent' : 'no-results' };
}

// ---- what to record for a saved answer ----
const REVIEWS = ['none', 'own', 'own-other', 'foreign'], RUNS = ['not-run', 'pass', 'fail', 'unavailable'];
const known = (list, word, what) => { if (!list.includes(word)) throw new Error(`unknown ${what}: ${word}`); return word; };
/** Whether the tests are to be run for an answer: no review file beside it yet, and the problem has tests. review: 'none'|'own'|'own-other'|'foreign'. */
export function needsRun(review, hasTests) {
  return Boolean(known(REVIEWS, review, 'review state') === 'none' && hasTests);
}
/** review as above; run: 'not-run'|'pass'|'fail'|'unavailable'. -> {writeReview, appendLog, show: 'existing'|'outcome'|'unavailable'|'nothing'}. */
export function reviewPlan({ review, logged, hasTests, run }) {
  known(REVIEWS, review, 'review state'); known(RUNS, run, 'run outcome');
  if (review !== 'none') return { writeReview: false, appendLog: review === 'own' && !logged, show: 'existing' };
  if (!hasTests) return { writeReview: false, appendLog: false, show: 'nothing' };
  if (run === 'pass' || run === 'fail') return { writeReview: true, appendLog: !logged, show: 'outcome' };
  return { writeReview: false, appendLog: false, show: 'unavailable' };
}

// ---- submit plan ----
/** -> {conflict, writeFile, appendAnswered, repeated}. A request id already on an answer file with another body conflicts; the same body is a retry. */
export function submitPlan({ sameId, sameBody, latestSame, unchanged, logged }) {
  if (sameId) return sameBody ? { conflict: false, writeFile: false, appendAnswered: !logged, repeated: false } : { conflict: true, writeFile: false, appendAnswered: false, repeated: false };
  if (latestSame && unchanged) return { conflict: false, writeFile: false, appendAnswered: false, repeated: true };
  return { conflict: false, writeFile: true, appendAnswered: !logged, repeated: false };
}

// ---- learning goal and next step ----
/** `met`: per criterion in attempt order, whether an executed passing run is on record. -> {status: ''|'in_progress'|'mastered', move: 'stay'|'return'|'advance'|'done', index (-1 unless advancing)}. */
export function learningStanding({ met, passed, child, proposal }) {
  const first = met.indexOf(false), status = met.length === 0 ? '' : first < 0 ? 'mastered' : 'in_progress';
  const stay = { status, move: 'stay', index: -1 };
  if (proposal || !passed) return stay;
  if (child) return { status, move: 'return', index: -1 };
  return status === 'in_progress' ? { status, move: 'advance', index: first } : status === 'mastered' ? { status, move: 'done', index: -1 } : stay;
}

// ---- where an item of the day's notes goes ----
// kind: 'executed' (an executed result) | 'logged' (a fact the log records) | 'generated' (coach-written) | 'taught' (coach-written from a passed problem; needs `recorded`).
const mayRun = f => Boolean(f.code && f.screened && f.checked > 0 && !f.unsolvedAnswer);
const itemKind = f => {
  known(['executed', 'logged', 'generated', 'taught'], f.kind, 'note item');
  if (f.kind === 'taught' && f.recorded === undefined) throw new Error("a taught item needs 'recorded'");
  return f.kind;
};
/** Whether a generated example may be executed at all (before it is): screened code with something to check, which is no unsolved problem's answer. */
export function exampleMayRun(f) {
  const kind = itemKind(f);
  return Boolean(kind === 'generated' ? mayRun(f) : kind === 'taught' && f.recorded && mayRun(f));
}
/** -> 'canonical' | 'pending' | 'nowhere'. Generated material is canonical only if it ran, compiled and every one of its (at least one) checks held. */
export function noteHome(f) {
  const kind = itemKind(f);
  if (kind === 'executed' || kind === 'logged') return 'canonical';
  if (f.unsolvedAnswer || (kind === 'taught' && !f.recorded)) return 'nowhere';
  return mayRun(f) && f.ran && f.compiled && f.held === f.checked ? 'canonical' : 'pending';
}

// ---- merging the items of a field book that state the same rule ----
/** One boolean per proposed group, in order: accepted. `count`: the section's items; numbers are 1-based, 0 names no item. A group needs a keeper and drops in the book, no repeat, nothing an earlier accepted group took. */
export function acceptsMergeGroups({ count, groups }) {
  const used = [];
  return groups.map(({ keep, drops }) => {
    const ok = drops.length > 0 && keep >= 1 && keep <= count && drops.every(n => n >= 1 && n <= count) && !drops.includes(keep) && new Set(drops).size === drops.length
      && !used.includes(keep) && !drops.some(n => used.includes(n));
    if (ok) used.push(keep, ...drops);
    return ok;
  });
}
/** One boolean per item of a section, in book order: false is left out. Only a dropped, non-keeper item whose keeper is in the book and not itself dropped is left out. */
export function mergeKeeps(items) {
  return items.map(({ drop, keeper, keeperHere, keeperDropped }) => !(drop && !keeper && keeperHere && !keeperDropped));
}

// Same-origin gate before any context leaves or a CLI starts: the Host must name this machine (loopback, or a name given at
// start such as the tailnet name `tailscale serve` forwards), and a browser Origin must be that same host over http or https.
export function originAllowed({ host, origin, names }) {
  const m = /^([a-z0-9.-]+)(?::\d{1,5})?$/i.exec(host ?? '');
  if (!m || !['127.0.0.1', 'localhost', ...names].map(n => n.toLowerCase()).includes(m[1].toLowerCase())) return false;
  return !origin || origin === `http://${host}` || origin === `https://${host}`;
}
