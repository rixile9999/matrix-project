import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeVerdict, needsRun, reviewPlan, chooseTests, submitPlan, replyRoute, learningStanding, publishesChild, acceptsAgent, noteHome, exampleMayRun, lessonsAreDue, lessonsMayStart, noteEntry, progressListed, uploadIsDue, noteStatus, acceptsMergeGroups, mergeKeeps, mergeIsDue, mergeIsWorthAsking } from '../verified.mjs';

// The decisions are proved in frontend/shared/Server.scala (laws in frontend/verification/ServerLaws.scala). These checks cover only
// the generated facade: plain JS values in, the expected JS shape out, once per outcome kind. They do not restate the rules.
const run = { exitZero: true, passLines: 0, failLines: 0, hasSummary: false, passed: '0', total: '0', isScala: true, errAnswer: false, errTests: false, verified: false };
test('gradeVerdict: pass, fail and unavailable carry counts or null and a reason code', () => {
  assert.deepEqual({ ...gradeVerdict({ ...run, passLines: 2, hasSummary: true, passed: '2', total: '2' }) }, { verdict: 'pass', passed: 2, total: 2, reason: '' });
  assert.deepEqual({ ...gradeVerdict({ ...run, passLines: 1, failLines: 1 }) }, { verdict: 'fail', passed: 1, total: 2, reason: '' });
  assert.deepEqual({ ...gradeVerdict(run) }, { verdict: 'pass', passed: null, total: null, reason: '' });
  assert.deepEqual({ ...gradeVerdict({ ...run, exitZero: false, errAnswer: true }) }, { verdict: 'fail', passed: null, total: null, reason: '' });
  assert.deepEqual({ ...gradeVerdict({ ...run, hasSummary: true, passed: '3', total: '2' }) }, { verdict: 'unavailable', passed: null, total: null, reason: 'inconsistent' });
  assert.deepEqual({ ...gradeVerdict({ ...run, exitZero: false }) }, { verdict: 'unavailable', passed: null, total: null, reason: 'no-results' });
  assert.equal(gradeVerdict({ ...run, hasSummary: true, passed: '99999999999999999999', total: '99999999999999999999' }).passed, 1e20);
});
test('reviewPlan and needsRun: every show kind, and unknown words are refused rather than guessed', () => {
  const plan = (review, logged, hasTests, outcome) => ({ ...reviewPlan({ review, logged, hasTests, run: outcome }) });
  assert.deepEqual(plan('none', false, true, 'pass'), { writeReview: true, appendLog: true, show: 'outcome' });
  assert.deepEqual(plan('none', false, true, 'unavailable'), { writeReview: false, appendLog: false, show: 'unavailable' });
  assert.deepEqual(plan('none', false, false, 'not-run'), { writeReview: false, appendLog: false, show: 'nothing' });
  assert.deepEqual(plan('own', false, false, 'not-run'), { writeReview: false, appendLog: true, show: 'existing' });
  assert.deepEqual(plan('foreign', false, true, 'fail'), { writeReview: false, appendLog: false, show: 'existing' });
  assert.deepEqual([needsRun('none', true), needsRun('none', false), needsRun('foreign', true), needsRun('own-other', true)], [true, false, false, false]);
  assert.throws(() => reviewPlan({ review: 'mine', logged: false, hasTests: true, run: 'pass' }), /unknown review state/);
  assert.throws(() => reviewPlan({ review: 'none', logged: false, hasTests: true, run: 'passed' }), /unknown run outcome/);
});
test('chooseTests, submitPlan and replyRoute: one call per outcome kind', () => {
  const files = { scalaFile: true, pythonFile: false, keyScala: false, keyPython: false, proposal: false };
  assert.deepEqual([chooseTests(files), chooseTests({ ...files, scalaFile: false, pythonFile: true }), chooseTests({ ...files, proposal: true })], ['scala', 'python', 'none']);
  const same = { sameId: false, sameBody: false, latestSame: false, unchanged: true, logged: false };
  assert.deepEqual({ ...submitPlan(same) }, { conflict: false, writeFile: true, appendAnswered: true, repeated: false });
  assert.deepEqual({ ...submitPlan({ ...same, latestSame: true }) }, { conflict: false, writeFile: false, appendAnswered: false, repeated: true });
  assert.deepEqual({ ...submitPlan({ ...same, sameId: true, sameBody: true }) }, { conflict: false, writeFile: false, appendAnswered: true, repeated: false });
  assert.deepEqual({ ...submitPlan({ ...same, sameId: true }) }, { conflict: true, writeFile: false, appendAnswered: false, repeated: false });
  assert.deepEqual([replyRoute({ hasSubproblem: true, hasFact: true }), replyRoute({ hasSubproblem: false, hasFact: true }), replyRoute({ hasSubproblem: false, hasFact: false })], ['descend', 'fact', 'reject']);
});
test('learningStanding and publishesChild: one call per outcome kind, shapes only', () => {
  const at = (met, passed, child = false, proposal = false) => ({ ...learningStanding({ met, passed, child, proposal }) });
  assert.deepEqual(at([], true), { status: '', move: 'stay', index: -1 });
  assert.deepEqual(at([true, false, false], true), { status: 'in_progress', move: 'advance', index: 1 });
  assert.deepEqual(at([true, true], true), { status: 'mastered', move: 'done', index: -1 });
  assert.deepEqual(at([true, false], true, true), { status: 'in_progress', move: 'return', index: -1 });
  assert.deepEqual(at([false], false), { status: 'in_progress', move: 'stay', index: -1 });
  assert.deepEqual([publishesChild({ requested: true, screened: true, solutionPassed: true, stubFailed: true }), publishesChild({ requested: true, screened: true, solutionPassed: true, stubFailed: false })], [true, false]);
});
test('acceptsAgent: plain booleans in, one boolean out', () => {
  const given = { providerKnown: true, modelGiven: true, modelListed: true, effortGiven: true, effortSupported: true };
  assert.deepEqual([acceptsAgent(given), acceptsAgent({ ...given, effortSupported: false }), acceptsAgent({ ...given, providerKnown: false })], [true, false, false]);
});
test('noteHome and exampleMayRun: plain facts in, one word or boolean out; an unknown kind is refused', () => {
  const generated = { kind: 'generated', unsolvedAnswer: false, code: true, screened: true, checked: 1, ran: true, compiled: true, held: 1 };
  assert.deepEqual([noteHome({ ...generated, kind: 'executed' }), noteHome({ ...generated, kind: 'logged' }), noteHome(generated), noteHome({ ...generated, held: 0 }), noteHome({ ...generated, unsolvedAnswer: true })], ['canonical', 'canonical', 'canonical', 'pending', 'nowhere']);
  assert.deepEqual([exampleMayRun(generated), exampleMayRun({ ...generated, screened: false }), exampleMayRun({ ...generated, kind: 'logged' })], [true, false, false]);
  assert.throws(() => noteHome({ ...generated, kind: 'draft' }), /unknown note item/);
});
test('taught items, lessonsAreDue, noteEntry, progressListed, lessonsMayStart, uploadIsDue and noteStatus: plain values in, one word or boolean out; unknown words are refused', () => {
  const taught = { kind: 'taught', recorded: true, unsolvedAnswer: false, code: true, screened: true, checked: 1, ran: true, compiled: true, held: 1 };
  assert.deepEqual([noteHome(taught), noteHome({ ...taught, held: 0 }), noteHome({ ...taught, recorded: false }), noteHome({ ...taught, unsolvedAnswer: true })], ['canonical', 'pending', 'nowhere', 'nowhere']);
  assert.deepEqual([exampleMayRun(taught), exampleMayRun({ ...taught, recorded: false })], [true, false]);
  assert.throws(() => noteHome({ ...taught, recorded: undefined }), /needs 'recorded'/);
  assert.deepEqual([lessonsAreDue({ passed: true, root: true, hasLessons: false }), lessonsAreDue({ passed: true, root: true, hasLessons: true })], [true, false]);
  assert.deepEqual(['drilled', 'session-ended', 'day-closed', 'lessons', 'asked'].map(noteEntry), ['line', 'none', 'progress', 'lessons', 'none']);
  assert.throws(() => noteEntry('posed'), /unknown note event/);
  const day = { today: 20, day: 19, worked: true, hasPass: false, passDay: 0 };
  assert.deepEqual([progressListed(day), progressListed({ ...day, hasPass: true, passDay: 19 }), progressListed({ ...day, hasPass: true, passDay: 20 }), progressListed({ ...day, day: 20 })], [true, false, true, false]);
  assert.deepEqual([lessonsMayStart({ due: true, busy: false, waitOver: true }), lessonsMayStart({ due: true, busy: true, waitOver: true })], [true, false]);
  const upload = { configured: true, content: 'b', sent: 'a', settled: true, waitOver: true };
  assert.deepEqual([uploadIsDue(upload), uploadIsDue({ ...upload, sent: 'b' }), uploadIsDue({ ...upload, configured: false })], [true, false, false]);
  const quiet = { paused: false, writing: false, uploading: false, failed: false, unconfigured: false };
  assert.deepEqual([quiet, { ...quiet, writing: true }, { ...quiet, uploading: true }, { ...quiet, failed: true }, { ...quiet, unconfigured: true }, { ...quiet, paused: true, writing: true }].map(noteStatus), ['idle', 'working', 'uploading', 'retrying', 'unconfigured', 'error']);
});
test('the merge rules: numbers and plain facts in, one boolean per group or item out', () => {
  assert.deepEqual([...acceptsMergeGroups({ count: 3, groups: [{ keep: 2, drops: [1] }, { keep: 3, drops: [2] }, { keep: 3, drops: [0] }, { keep: 3, drops: [1] }] })], [true, false, false, false]);
  assert.deepEqual([...acceptsMergeGroups({ count: 3, groups: [] })], []);
  const stand = { drop: true, keeper: false, keeperHere: true, keeperDropped: false };
  assert.deepEqual([...mergeKeeps([stand, { ...stand, keeperHere: false }, { ...stand, drop: false }])], [false, true, true]);
  assert.deepEqual([...mergeKeeps([])], []);
  const due = { met: [true, true], lessons: [true, true], hasMerge: false, busy: false, waitOver: true };
  assert.deepEqual([mergeIsDue(due), mergeIsDue({ ...due, met: [] }), mergeIsDue({ ...due, lessons: [true, false] }), mergeIsDue({ ...due, busy: true })], [true, false, false, false]);
  assert.deepEqual([mergeIsWorthAsking({ lessons: 1, errors: 1, terms: 1 }), mergeIsWorthAsking({ lessons: 1, errors: 2, terms: 0 })], [false, true]);
});
