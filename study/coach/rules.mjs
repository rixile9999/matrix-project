// Small decisions of the learning server as plain pure functions on facts (no files, processes or HTTP). They keep the names and shapes
// the verified facade had; the rules that corrupt records or leak answers stay proved in frontend/shared/Server.scala (coach/verified.mjs).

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
