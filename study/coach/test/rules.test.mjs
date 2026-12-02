import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseTests, replyRoute, publishesChild, acceptsAgent, lessonsAreDue, lessonsMayStart, noteEntry, progressListed, uploadIsDue, noteStatus, mergeIsDue, mergeIsWorthAsking,
  gradeVerdict, needsRun, reviewPlan, submitPlan, learningStanding, noteHome, exampleMayRun, acceptsMergeGroups, mergeKeeps, originAllowed } from '../rules.mjs';

// The plain decisions of the server (coach/rules.mjs): one table per function or family, at the boundary where the result changes.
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

// ---- the decisions that decide what is written or shown ----
test('gradeVerdict: a failed case, a short summary or a compile fault fail; a clean exit with a consistent summary passes; the rest is unavailable', () => {
  const run = { exitZero: true, passLines: 0, failLines: 0, hasSummary: false, passed: '0', total: '0', isScala: true, errAnswer: false, errTests: false, verified: false };
  const of = facts => ({ ...gradeVerdict({ ...run, ...facts }) });
  const out = (verdict, passed, total, reason = '') => ({ verdict, passed, total, reason });
  assert.deepEqual([
    of({ passLines: 2, hasSummary: true, passed: '2', total: '2' }), of({ passLines: 1, failLines: 1 }), of({ passLines: 3, failLines: 1, hasSummary: true, passed: '3', total: '4' }),
    of({}), of({ hasSummary: true, passed: '1', total: '2' }),
    of({ exitZero: false, errAnswer: true }), of({ exitZero: false, errAnswer: true, isScala: false }),
    of({ exitZero: false, errTests: true, verified: true }), of({ exitZero: false, errTests: true }),
    of({ hasSummary: true, passed: '3', total: '2' }), of({ hasSummary: true, passed: '0', total: '0' }), of({ exitZero: false }),
    of({ hasSummary: true, passed: '99999999999999999999', total: '99999999999999999999' }),
  ], [
    out('pass', 2, 2), out('fail', 1, 2), out('fail', 3, 4),
    out('pass', null, null), out('fail', 1, 2),
    out('fail', null, null), out('unavailable', null, null, 'no-results'),
    out('fail', null, null), out('unavailable', null, null, 'no-results'),
    out('unavailable', null, null, 'inconsistent'), out('unavailable', null, null, 'inconsistent'), out('unavailable', null, null, 'no-results'),
    out('pass', 1e20, 1e20),
  ]);
  assert.throws(() => gradeVerdict({ ...run, passed: 'x' }), /not a count/);
});
test('reviewPlan and needsRun: an existing review is kept, a graded run is written once, an ungraded run writes nothing', () => {
  const plan = (review, logged, hasTests, run) => ({ ...reviewPlan({ review, logged, hasTests, run }) });
  const rows = [
    ['none', false, true, 'pass', { writeReview: true, appendLog: true, show: 'outcome' }], ['none', true, true, 'fail', { writeReview: true, appendLog: false, show: 'outcome' }],
    ['none', false, true, 'unavailable', { writeReview: false, appendLog: false, show: 'unavailable' }], ['none', false, true, 'not-run', { writeReview: false, appendLog: false, show: 'unavailable' }],
    ['none', false, false, 'not-run', { writeReview: false, appendLog: false, show: 'nothing' }],
    ['own', false, true, 'not-run', { writeReview: false, appendLog: true, show: 'existing' }], ['own', true, true, 'not-run', { writeReview: false, appendLog: false, show: 'existing' }],
    ['own-other', false, true, 'not-run', { writeReview: false, appendLog: false, show: 'existing' }], ['foreign', false, true, 'fail', { writeReview: false, appendLog: false, show: 'existing' }],
  ];
  assert.deepEqual(rows.map(([review, logged, hasTests, run]) => plan(review, logged, hasTests, run)), rows.map(row => row[4]));
  assert.deepEqual([needsRun('none', true), needsRun('none', false), needsRun('own', true), needsRun('own-other', true), needsRun('foreign', true)], [true, false, false, false, false]);
  assert.throws(() => reviewPlan({ review: 'mine', logged: false, hasTests: true, run: 'pass' }), /unknown review state/);
  assert.throws(() => reviewPlan({ review: 'none', logged: false, hasTests: true, run: 'passed' }), /unknown run outcome/);
  assert.throws(() => needsRun('mine', true), /unknown review state/);
});
test('submitPlan: a request id with another body conflicts, a retry writes no file, a repeat records nothing, a change is written', () => {
  const base = { sameId: false, sameBody: false, latestSame: false, unchanged: true, logged: false };
  const plan = facts => ({ ...submitPlan({ ...base, ...facts }) });
  const out = (conflict, writeFile, appendAnswered, repeated) => ({ conflict, writeFile, appendAnswered, repeated });
  assert.deepEqual([
    plan({}), plan({ logged: true }), plan({ latestSame: true }), plan({ latestSame: true, unchanged: false }),
    plan({ sameId: true, sameBody: true }), plan({ sameId: true, sameBody: true, logged: true }), plan({ sameId: true }), plan({ sameId: true, latestSame: true, logged: true }),
  ], [out(false, true, true, false), out(false, true, false, false), out(false, false, false, true), out(false, true, true, false),
    out(false, false, true, false), out(false, false, false, false), out(true, false, false, false), out(true, false, false, false)]);
});
test('learningStanding: no goal stays, the first unmet criterion is next, a mastered goal is done, a child returns, a proposal stays', () => {
  const at = (met, passed, child = false, proposal = false) => ({ ...learningStanding({ met, passed, child, proposal }) });
  const out = (status, move, index = -1) => ({ status, move, index });
  assert.deepEqual([
    at([], true), at([true, false, false], true), at([false, true], true), at([true, true], true), at([true, true], false), at([false], false),
    at([true, false], true, true), at([], true, true), at([true, false], true, false, true), at([true, true], true, true, true),
  ], [out('', 'stay'), out('in_progress', 'advance', 1), out('in_progress', 'advance', 0), out('mastered', 'done'), out('mastered', 'stay'), out('in_progress', 'stay'),
    out('in_progress', 'return'), out('', 'return'), out('in_progress', 'stay'), out('mastered', 'stay')]);
});
test('noteHome and exampleMayRun: executed and logged stay, an unsolved answer goes nowhere, only an executed passing example is canonical', () => {
  const g = { kind: 'generated', unsolvedAnswer: false, code: true, screened: true, checked: 2, ran: true, compiled: true, held: 2 };
  const t = { ...g, kind: 'taught', recorded: true };
  const rows = [
    [{ ...g, kind: 'executed', code: false }, 'canonical', false], [{ ...g, kind: 'logged', code: false }, 'canonical', false],
    [g, 'canonical', true], [{ ...g, ran: false }, 'pending', true], [{ ...g, compiled: false }, 'pending', true], [{ ...g, held: 1 }, 'pending', true],
    [{ ...g, screened: false }, 'pending', false], [{ ...g, code: false }, 'pending', false], [{ ...g, checked: 0, held: 0 }, 'pending', false],
    [{ ...g, unsolvedAnswer: true }, 'nowhere', false],
    [t, 'canonical', true], [{ ...t, held: 0 }, 'pending', true], [{ ...t, unsolvedAnswer: true }, 'nowhere', false], [{ ...t, recorded: false }, 'nowhere', false],
  ];
  assert.deepEqual(rows.map(([item]) => [noteHome(item), exampleMayRun(item)]), rows.map(([, home, may]) => [home, may]));
  assert.throws(() => noteHome({ ...g, kind: 'draft' }), /unknown note item/);
  assert.throws(() => exampleMayRun({ ...t, recorded: undefined }), /needs 'recorded'/);
});
test('merge rules: an accepted group takes its items, each rejection reason refuses, a keeper is left out of nothing', () => {
  const accepts = (count, groups) => acceptsMergeGroups({ count, groups });
  assert.deepEqual(accepts(3, [{ keep: 2, drops: [1] }, { keep: 3, drops: [2] }, { keep: 3, drops: [0] }, { keep: 3, drops: [1] }]), [true, false, false, false]);
  const reasons = [
    { keep: 1, drops: [] }, { keep: 0, drops: [2] }, { keep: 4, drops: [2] }, { keep: 1, drops: [4] }, { keep: 1, drops: [0] }, { keep: 1, drops: [1, 2] }, { keep: 1, drops: [2, 2] },
  ];
  assert.deepEqual(reasons.map(group => accepts(3, [group])[0]), reasons.map(() => false));
  assert.deepEqual([accepts(3, [{ keep: 1, drops: [2, 3] }])[0], accepts(3, []).length], [true, 0]);
  assert.deepEqual(accepts(4, [{ keep: 1, drops: [2] }, { keep: 3, drops: [2] }, { keep: 2, drops: [4] }, { keep: 3, drops: [4] }]), [true, false, false, true]);
  const stand = { drop: true, keeper: false, keeperHere: true, keeperDropped: false };
  assert.deepEqual(mergeKeeps([stand, { ...stand, keeperHere: false }, { ...stand, keeperDropped: true }, { ...stand, keeper: true }, { ...stand, drop: false }]), [false, true, true, true, true]);
  assert.deepEqual(mergeKeeps([]), []);
});
test('originAllowed: loopback or a given name, and a browser origin only from that same host', () => {
  const names = ['mac.tail.ts.net'];
  const at = (host, origin) => originAllowed({ host, origin, names });
  assert.deepEqual([
    at('127.0.0.1:4610'), at('localhost:4610', 'http://localhost:4610'), at('mac.tail.ts.net:4610', 'https://mac.tail.ts.net:4610'), at('MAC.tail.ts.net'),
    at('evil.example:4610'), at('mac.tail.ts.net.evil.example:4610'), at('127.0.0.1:4610', 'https://evil.example'), at('mac.tail.ts.net:4610', 'https://mac.tail.ts.net:9999'),
    at(''), at('127.0.0.1:4610@evil'), originAllowed({ host: 'mac.tail.ts.net:4610', names: [] }),
  ], [true, true, true, true, false, false, false, false, false, false, false]);
});
