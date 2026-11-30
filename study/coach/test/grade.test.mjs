import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, copyFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gradeFacts, parseVerdict, tidy, extractScala, spawnRun, runTests, reviewText, reviewOutput } from '../grade.mjs';
import { testsSource, stubSource } from '../subproblem.mjs';

const scala = { kind: 'scala' }, python = { kind: 'python' };
// Text becomes facts here and nowhere else; what the facts mean (pass, fail, unavailable) is the verified rule's job and has no example table.
test('fact extraction from run output, and the hand-off to the verified verdict rule', () => {
  const facts = (output, options, expected) => {
    const found = gradeFacts(output, options);
    assert.deepEqual(Object.fromEntries(Object.keys(expected).map(key => [key, found[key]])), expected, JSON.stringify(output));
  };
  const none = { passLines: 0, failLines: 0, hasSummary: false };
  facts('PASS  a\nPASS  b\n2/2\n', { exitCode: 0, ...scala }, { passLines: 2, failLines: 0, hasSummary: true, passed: '2', total: '2', exitZero: true, isScala: true });
  facts('PASS  a\nFAIL  b\n1/2\n', { exitCode: 0, ...scala }, { passLines: 1, failLines: 1, hasSummary: true, passed: '1', total: '2' });
  facts('FAIL: reason', { exitCode: 1, ...python }, { ...none, failLines: 1, exitZero: false, isScala: false });
  facts('PASS: ok', { exitCode: 0, ...python }, { ...none, passLines: 1 });
  facts('6 cases passed', { exitCode: 0, ...python }, none);
  facts('', { exitCode: 0, ...python }, none);
  facts('  PASS  indented is not a case\nFAILED is not a case word\n', { exitCode: 0, ...scala }, none);
  facts('PASS  a\n1/1\n2/3\n', { exitCode: 0, ...scala }, { hasSummary: true, passed: '2', total: '3' });
  facts('0/0\n', { exitCode: 0, ...scala }, { hasSummary: true, passed: '0', total: '0' });
  facts('[\u001b[31merror\u001b[0m] ./answer.scala:2:17\n', { exitCode: 1, ...scala }, { errAnswer: true, errTests: false });
  facts(' [error] ./answer.scala:2:17\n[error] ./useranswer.scala:1\nExperience: answer.scala\n', { exitCode: 1, ...scala }, { errAnswer: false });
  facts('[error] ./p001.tests.scala:3:1\n', { exitCode: 1, ...scala }, { errTests: false, errAnswer: false, verified: false });
  facts('[error] ./p001.tests.scala:3:1\n', { exitCode: 1, ...scala, tests: 'p001.tests.scala', verified: true }, { errTests: true, errAnswer: false, verified: true });
  facts('Exception in thread main', { exitCode: 1, ...scala }, { errAnswer: false, errTests: false });
  // the rule's answer comes back in the shape runTests expects; the reason sentences are composed here
  assert.deepEqual(parseVerdict('PASS  a\nPASS  b\n2/2\n', { exitCode: 0, ...scala }), { verdict: 'pass', passed: 2, total: 2, reason: '' });
  assert.deepEqual(parseVerdict('0/0\n', { exitCode: 0, ...scala }), { verdict: null, passed: null, total: null, reason: 'inconsistent test summary' });
  assert.deepEqual(parseVerdict('Exception in thread main', { exitCode: 3, ...scala }), { verdict: null, passed: null, total: null, reason: 'exit status 3 without test results' });
});
test('output cleaning and answer extraction', () => {
  assert.equal(tidy('\u001b[90mCompiling project (Scala 3)\u001b[0m\r\n[\u001b[31merror\u001b[0m] /tmp/x/answer.scala:1\n', '/tmp/x'), '[error] ./answer.scala:1');
  assert.ok(tidy('x'.repeat(9000)).length < 4000);
  assert.ok(tidy('a\n'.repeat(3000) + '7/7').endsWith('7/7'));
  assert.equal(extractScala('prose\n```scala\ndef a = 1\n```\nmore\n```\ndef b = 2\n```\n'), 'def a = 1\n\ndef b = 2');
  assert.equal(extractScala('def a = 1\n'), 'def a = 1\n');
  const output = 'a ``` b\n````\nPASS';
  assert.equal(reviewOutput(reviewText({ verdict: 'pass', passed: null, total: null, answer: 'x/p.answer.md', answerHash: 'h', tests: 'x/p.tests.py', testsHash: 't', at: 'now', output })), output);
  assert.equal(reviewOutput(reviewText({ verdict: 'fail', passed: 0, total: 1, answer: 'a', answerHash: 'h', tests: 't', testsHash: 't', at: 'now', output: '' })), '');
});
test('runTests builds the directory and argv, hides runner failures, and removes the temp directory', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'grade-unit-'));
  try {
    writeFileSync(join(dir, 'p001.tests.scala'), '// tests');writeFileSync(join(dir, 'project.scala'), '//> using scala 3.3.8');
    let seen;
    const run = async (command, args, options) => { seen = { command, args, cwd: options.cwd, files: readdirSync(options.cwd).sort(), timeoutMs: options.timeoutMs }; return { code: 0, output: 'PASS  a\n1/1\n' }; };
    const ok = await runTests({ kind: 'scala', testsPath: join(dir, 'p001.tests.scala'), projectPath: join(dir, 'project.scala'), body: 'def a = 1', run, timeoutMs: 5000 });
    assert.deepEqual([ok.state, ok.verdict, ok.passed, ok.total], ['graded', 'pass', 1, 1]);
    assert.deepEqual(seen.args, ['run', 'project.scala', 'answer.scala', 'p001.tests.scala']);assert.deepEqual(seen.files, ['answer.scala', 'p001.tests.scala', 'project.scala']);assert.equal(seen.timeoutMs, 5000);assert.equal(existsSync(seen.cwd), false);
    const without = await runTests({ kind: 'scala', testsPath: join(dir, 'p001.tests.scala'), body: 'x', run });
    assert.deepEqual(seen.args, ['run', 'answer.scala', 'p001.tests.scala']);assert.equal(without.state, 'graded');
    for (const [error, reason] of [[Object.assign(Error('spawn x ENOENT'), { code: 'ENOENT' }), 'scala-cli not found'], [Error('timed out after 90s'), 'timed out after 90s']]) {
      const lost = await runTests({ kind: 'scala', testsPath: join(dir, 'p001.tests.scala'), body: 'x', run: async () => { throw error; } });
      assert.deepEqual([lost.state, lost.reason], ['unavailable', reason]);
    }
    const missing = await runTests({ kind: 'scala', testsPath: join(dir, 'absent.scala'), body: 'x', run });
    assert.equal(missing.state, 'unavailable');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('the default runner has no shell, merges and bounds output, times out and honours abort', async () => {
  const node = process.execPath, cwd = tmpdir();
  const merged = await spawnRun(node, ['-e', 'console.log("out $(not-shell)");console.error("err");process.exit(3)'], { cwd });
  assert.equal(merged.code, 3);assert.ok(merged.output.includes('out $(not-shell)')&&merged.output.includes('err'));
  await assert.rejects(spawnRun('definitely-not-installed-binary', [], { cwd }), { code: 'ENOENT' });
  await assert.rejects(spawnRun(node, ['-e', 'setInterval(()=>{},1000)'], { cwd, timeoutMs: 150 }), /timed out/);
  await assert.rejects(spawnRun(node, ['-e', 'console.log("x".repeat(5000))'], { cwd, maxBytes: 1024 }), /too large/);
  const controller = new AbortController();setTimeout(() => controller.abort(), 100);
  await assert.rejects(spawnRun(node, ['-e', 'setInterval(()=>{},1000)'], { cwd, signal: controller.signal }), /cancelled/);
});
const monad = new URL('../../monad/', import.meta.url).pathname;
const hasScalaCli = spawnSync('scala-cli', ['--version'], { stdio: 'ignore' }).error === undefined && existsSync(join(monad, 'p001.tests.scala'));
test('real scala-cli grades a correct, a wrong and a non-compiling compose, and the generated tests template', { skip: !hasScalaCli && 'scala-cli or the monad fixtures are not available' }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'grade-real-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ['p001.tests.scala', 'project.scala']) copyFileSync(join(monad, name), join(dir, name));
  const sig = 'def compose[A, B, C](f: A => Option[B], g: B => Option[C]): A => Option[C] =\n';
  const grade = body => runTests({ kind: 'scala', testsPath: join(dir, 'p001.tests.scala'), projectPath: join(dir, 'project.scala'), body, timeoutMs: 180_000 });
  const good = await grade('```scala\n' + sig + '  a => f(a) match\n    case Some(b) => g(b)\n    case None => None\n```');
  if (good.state === 'unavailable') return t.skip('scala-cli could not run here: ' + good.reason);
  assert.deepEqual([good.verdict, good.passed, good.total], ['pass', 7, 7]);
  const wrong = await grade(sig + '  a => None');
  assert.deepEqual([wrong.verdict, wrong.passed, wrong.total], ['fail', 4, 7]);
  const broken = await grade(sig + '  a => f(a) matc');
  assert.equal(broken.verdict, 'fail');assert.ok(/answer\.scala/.test(broken.output));
  const absent = await grade('def other = 1');
  assert.equal(absent.state, 'unavailable');
  // the generated tests template compiles and grades for real beside the project file: the reference passes, the stub fails, a throwing case is a FAIL line
  const header = 'def unwrap(o: Option[Int]): Int', reference = header + ' = o match { case Some(x) => x; case None => 0 }';
  const generated = cases => { writeFileSync(join(dir, 'p900.1.tests.scala'), testsSource({ id: 'p900.1', setup: '', cases })); return body => runTests({ kind: 'scala', testsPath: join(dir, 'p900.1.tests.scala'), projectPath: join(dir, 'project.scala'), body, timeoutMs: 180_000 }); };
  const two = generated([{ call: 'unwrap(Some(5))', expect: '5' }, { call: 'unwrap(None)', expect: '0' }]);
  const right = await two(reference);assert.deepEqual([right.verdict, right.passed, right.total], ['pass', 2, 2]);
  const stub = await two(stubSource(header));assert.deepEqual([stub.verdict, stub.passed, stub.total], ['fail', 0, 2]);
  const throwing = await generated([{ call: 'unwrap(Some(5))', expect: '5' }, { call: 'unwrap(Some(1 / 0))', expect: '0' }])(reference);
  assert.deepEqual([throwing.verdict, throwing.passed, throwing.total], ['fail', 1, 2]);assert.ok(throwing.output.includes('FAIL  unwrap(Some(1 / 0)) == 0'));
});
