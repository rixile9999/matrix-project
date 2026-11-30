import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screen, testsSource, stubSource, problemSource } from '../subproblem.mjs';

// Text becomes facts here (unverified); whether a child is published is the verified `publishesChild` rule. The screen raises the bar, it is not a sandbox.
const sub = { title: 'Unwrap', prompt: 'Write unwrap.', signature: 'def unwrap(o: Option[Int]): Int', setup: 'case class Box(n: Int)', cases: [{ call: 'unwrap(Some(5))', expect: '5' }, { call: 'unwrap(None)', expect: '0' }], solution: 'def unwrap(o: Option[Int]): Int =\n  o match { case Some(x) => x; case None => 0 }' };
const mutate = change => screen({ ...sub, ...change });
test('screen keeps exactly the six known fields and rejects every unusable shape', () => {
  const ok = screen({ ...sub, path: 'evil', verified: true });
  assert.equal(ok.ok, true);assert.deepEqual(Object.keys(ok.value), ['title', 'prompt', 'signature', 'setup', 'cases', 'solution']);
  assert.equal(mutate({ setup: '' }).ok, true);
  for (const [label, change] of Object.entries({
    title: { title: ' ' }, prompt: { prompt: 7 }, longSolution: { solution: 'def unwrap(o: Option[Int]): Int = 0' + ' '.repeat(8000) }, oneCase: { cases: sub.cases.slice(0, 1) }, nineCases: { cases: Array(9).fill(sub.cases[0]) },
    notAList: { cases: 'unwrap(None) == 0' }, emptyExpect: { cases: [sub.cases[0], { call: 'unwrap(None)', expect: '' }] }, multiline: { cases: [sub.cases[0], { call: 'unwrap(\nNone)', expect: '0' }] },
    notDef: { signature: 'val unwrap: Int', solution: 'val unwrap: Int = 1' }, bodied: { signature: 'def unwrap(o: Option[Int]): Int =' }, braced: { signature: 'def unwrap(o: Option[Int]) {' },
    otherSolution: { solution: 'def other(o: Option[Int]): Int = 0' }
  })) assert.equal(mutate(change).ok, false, label);
  assert.equal(screen(null).ok, false);assert.equal(screen([]).ok, false);
});
test('screen rejects directives, imports, I/O, processes, threads, reflection, entry points and stub markers in every code field', () => {
  const tokens = ['//> using dep x', 'import scala.io.Source', 'scala.io.Source', 'scala.sys.exit()', 'sys.exit(1)', 'java.io.File("x")', 'javax.swing.JFrame', 'scala.util.Using(x)(y)', 'Runtime.getRuntime', 'Process("ls")', 'System.exit(0)', 'new Thread(r)', 'Files.readString(p)', 'Paths.get(x)', 'new URL(x)', 'new Socket()', 'classOf[Int]; Class.forName(x)', 'x.getClass', 'x.getClass().getName', 'jdk.reflect', '@main def run() = ()', 'object A extends App', 'def f = ???', '"\\u0069mport"'];
  for (const token of tokens) {
    for (const field of ['setup', 'solution', 'signature']) {
      const change = field === 'solution' ? { solution: sub.solution + '\n' + token } : field === 'signature' ? { signature: sub.signature + ' // ' + token, solution: sub.solution } : { setup: token };
      assert.equal(mutate(change).ok, false, field + ': ' + token);
    }
    assert.equal(mutate({ cases: [{ call: 'unwrap(None) // ' + token, expect: '0' }, sub.cases[1]] }).ok, false, 'call: ' + token);
    assert.equal(mutate({ cases: [sub.cases[0], { call: 'unwrap(None)', expect: '0 /* ' + token + ' */' }] }).ok, false, 'expect: ' + token);
  }
  // prose is not code: the title and prompt may talk about imports
  assert.equal(mutate({ prompt: 'Do not import anything; use match.' }).ok, true);
});
test('the generated tests file follows the hand-written template; the stub has no body; the problem file hides the solution', () => {
  const source = testsSource({ id: 'p001.1', setup: sub.setup, cases: [{ call: 'f("a\\"b")', expect: '"x"' }, sub.cases[1]] });
  assert.equal(source, [
    '//> using scala 3.3.8', '// p001.1 grading: scala-cli run [project.scala] <answer>.scala p001.1.tests.scala', '', 'case class Box(n: Int)', '',
    '@main def tp001_1Tests(): Unit =', '  val cases: List[(String, () => Boolean)] = List(',
    '    "f(\\"a\\\\\\"b\\") == \\"x\\"" -> (() => (f("a\\"b")) == ("x")),', '    "unwrap(None) == 0" -> (() => (unwrap(None)) == (0))', '  )',
    '  var failed = 0', '  for (name, check) <- cases do', '    val ok = try check() catch case e: Throwable => false', '    if !ok then failed += 1',
    '    println(s"${if ok then "PASS" else "FAIL"}  $name")', '  println(s"${cases.size - failed}/${cases.size}")', ''
  ].join('\n'));
  assert.ok(!testsSource({ id: 'p001.1', setup: '', cases: sub.cases }).includes('\n\n\n'));
  assert.equal(stubSource('def unwrap(o: Option[Int]): Int '), 'def unwrap(o: Option[Int]): Int = ???\n');
  const text = problemSource({ id: 'p001.1', field: 'scala', parent: 'p001', depth: 1, limit: '90s', provider: 'codex', at: 'now', title: 'Unwrap\nit', prompt: 'Write it.', signature: sub.signature, setup: sub.setup });
  assert.ok(text.endsWith('# Unwrap it\n\nWrite it.\n\n```scala\ndef unwrap(o: Option[Int]): Int\n```\n\n```scala\ncase class Box(n: Int)\n```\n'));
  assert.ok(!text.includes('None') && !text.includes('match'));
});
