import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseTests, replyRoute, publishesChild, acceptsAgent, lessonsAreDue, lessonsMayStart, noteEntry, progressListed, uploadIsDue, noteStatus, mergeIsDue, mergeIsWorthAsking } from '../rules.mjs';

// The plain decisions of the server (coach/rules.mjs): one table per function, at the boundary where the result changes.
// The rules that corrupt records or leak answers are proved instead (frontend/shared/Server.scala).
test('chooseTests: a proposal is never graded, two files need a key, one file is chosen', () => {
  const none = { scalaFile: false, pythonFile: false, keyScala: false, keyPython: false, proposal: false };
  const both = { ...none, scalaFile: true, pythonFile: true };
  assert.deepEqual([
    chooseTests({ ...none, scalaFile: true }), chooseTests({ ...none, pythonFile: true }), chooseTests(none),
    chooseTests({ ...none, scalaFile: true, proposal: true }),
    chooseTests(both), chooseTests({ ...both, keyScala: true }), chooseTests({ ...both, keyPython: true }), chooseTests({ ...both, keyScala: true, keyPython: true }),
    chooseTests({ ...both, keyPython: true, proposal: true }),
  ], ['scala', 'python', 'none', 'none', 'none', 'scala', 'python', 'scala', 'none']);
});
test('replyRoute: a subproblem wins over a fact, neither is rejected', () => {
  assert.deepEqual([replyRoute({ hasSubproblem: true, hasFact: true }), replyRoute({ hasSubproblem: false, hasFact: true }), replyRoute({ hasSubproblem: false, hasFact: false })], ['descend', 'fact', 'reject']);
});
test('publishesChild: all four facts are needed', () => {
  const all = { requested: true, screened: true, solutionPassed: true, stubFailed: true };
  assert.deepEqual([publishesChild(all), ...Object.keys(all).map(k => publishesChild({ ...all, [k]: false }))], [true, false, false, false, false]);
});
test('acceptsAgent: the CLI default and a listed choice pass; an unlisted model or unsupported effort does not', () => {
  const given = { providerKnown: true, modelGiven: true, modelListed: true, effortGiven: true, effortSupported: true };
  const bare = { providerKnown: true, modelGiven: false, modelListed: false, effortGiven: false, effortSupported: false };
  assert.deepEqual([acceptsAgent(given), acceptsAgent(bare), acceptsAgent({ ...given, effortGiven: false, effortSupported: false })], [true, true, true]);
  assert.deepEqual([
    acceptsAgent({ ...given, providerKnown: false }), acceptsAgent({ ...given, modelListed: false }), acceptsAgent({ ...given, effortSupported: false }),
    acceptsAgent({ ...bare, effortGiven: true, effortSupported: true }),
  ], [false, false, false, false]);
});
test('lessonsAreDue and lessonsMayStart: due needs a passed root without lessons; start needs idle and past the wait', () => {
  assert.deepEqual([lessonsAreDue({ passed: true, root: true, hasLessons: false }), lessonsAreDue({ passed: false, root: true, hasLessons: false }),
    lessonsAreDue({ passed: true, root: false, hasLessons: false }), lessonsAreDue({ passed: true, root: true, hasLessons: true })], [true, false, false, false]);
  assert.deepEqual([lessonsMayStart({ due: true, busy: false, waitOver: true }), lessonsMayStart({ due: false, busy: false, waitOver: true }),
    lessonsMayStart({ due: true, busy: true, waitOver: true }), lessonsMayStart({ due: true, busy: false, waitOver: false })], [true, false, false, false]);
});
test('noteEntry: every event kind, and an unknown kind is refused', () => {
  const table = { submitted: 'none', judged: 'none', asked: 'none', example: 'none', drilled: 'line', recalled: 'line', 'session-ended': 'none', 'day-closed': 'progress', lessons: 'lessons' };
  assert.deepEqual(Object.fromEntries(Object.keys(table).map(kind => [kind, noteEntry(kind)])), table);
  assert.throws(() => noteEntry('posed'), /unknown note event/);
  assert.throws(() => noteEntry('toString'), /unknown note event/);
});
test('progressListed: only a worked past day without a pass on or before it', () => {
  const day = { today: 20, day: 19, worked: true, hasPass: false, passDay: 0 };
  assert.deepEqual([progressListed(day), progressListed({ ...day, hasPass: true, passDay: 20 }), progressListed({ ...day, hasPass: true, passDay: 19 }),
    progressListed({ ...day, day: 20 }), progressListed({ ...day, worked: false })], [true, true, false, false, false]);
});
test('uploadIsDue: configured, changed, settled and past the wait', () => {
  const due = { configured: true, content: 'b', sent: 'a', settled: true, waitOver: true };
  assert.deepEqual([uploadIsDue(due), uploadIsDue({ ...due, sent: 'b' }), uploadIsDue({ ...due, configured: false }), uploadIsDue({ ...due, settled: false }), uploadIsDue({ ...due, waitOver: false })],
    [true, false, false, false, false]);
});
test('noteStatus: priority error, working, uploading, retrying, unconfigured, idle', () => {
  const quiet = { paused: false, writing: false, uploading: false, failed: false, unconfigured: false };
  const all = { paused: true, writing: true, uploading: true, failed: true, unconfigured: true };
  assert.equal(noteStatus(quiet), 'idle');
  assert.deepEqual(['paused', 'writing', 'uploading', 'failed', 'unconfigured'].map(k => noteStatus({ ...quiet, [k]: true })), ['error', 'working', 'uploading', 'retrying', 'unconfigured']);
  const order = ['paused', 'writing', 'uploading', 'failed', 'unconfigured'];
  assert.deepEqual(order.map((_, i) => noteStatus(Object.fromEntries(order.map((k, j) => [k, j >= i])))), ['error', 'working', 'uploading', 'retrying', 'unconfigured']);
  assert.equal(noteStatus(all), 'error');
});
test('mergeIsDue: a non-empty goal fully met, lessons present, idle and past the wait', () => {
  const due = { met: [true, true], lessons: [true, true], hasMerge: false, busy: false, waitOver: true };
  assert.deepEqual([mergeIsDue(due), mergeIsDue({ ...due, met: [] }), mergeIsDue({ ...due, met: [true, false] }), mergeIsDue({ ...due, lessons: [true, false] }),
    mergeIsDue({ ...due, hasMerge: true }), mergeIsDue({ ...due, busy: true }), mergeIsDue({ ...due, waitOver: false })], [true, false, false, false, false, false, false]);
});
test('mergeIsWorthAsking: some section needs two items', () => {
  assert.deepEqual([mergeIsWorthAsking({ lessons: 1, errors: 1, terms: 1 }), mergeIsWorthAsking({ lessons: 2, errors: 0, terms: 0 }), mergeIsWorthAsking({ lessons: 0, errors: 0, terms: 2 })], [false, true, true]);
});
