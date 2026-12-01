import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTests } from './grade.mjs';

// Boundary for a coach-proposed smaller problem: text screening, the generated tests file, the problem file, and the two executions
// that verify it. Whether the child is published is decided by the `publishesChild` rule (rules.mjs); nothing here decides that.
// The screen raises the bar for generated code; it is not a sandbox. Verification runs it locally with the learner's privileges.
const LIMITS = { title: 200, prompt: 4000, signature: 400, setup: 4000, solution: 8000, expression: 400 };
const FORBIDDEN = [
  /\/\/>/, /\bimport\b/, /\bsys\b/, /\bjava/, /\bscala\s*\.\s*(?:io|sys)\b/, /\bscala\s*\.\s*util\s*\.\s*Using\b/,
  /\b(?:Runtime|Process|System|Thread|File|Paths|URL|Socket|Class)/, /\breflect/, /\bgetClass\b/, /@main\b/, /\bextends\s+App\b/, /\?\?\?/, /\\u/
];
const norm = text => text.replace(/\s+/g, ' ').trim();

// Returns {ok:true, value} with exactly the six known fields, or {ok:false, reason}.
export function screen(sub) {
  const bad = reason => ({ ok: false, reason });
  if (!sub || typeof sub !== 'object' || Array.isArray(sub)) return bad('shape');
  const text = (value, max, empty = false) => typeof value === 'string' && value.length <= max && (empty || value.trim() !== '');
  const { title, prompt, signature, setup, cases, solution } = sub;
  if (!text(title, LIMITS.title) || !text(prompt, LIMITS.prompt) || !text(signature, LIMITS.signature) || !text(setup, LIMITS.setup, true) || !text(solution, LIMITS.solution)) return bad('field');
  if (!Array.isArray(cases) || cases.length < 2 || cases.length > 8) return bad('cases');
  for (const item of cases) {
    if (!item || typeof item !== 'object' || !text(item.call, LIMITS.expression) || !text(item.expect, LIMITS.expression) || /[\n\r]/.test(item.call + item.expect)) return bad('case');
  }
  if (/[\n\r{]/.test(signature.trim()) || !/^def\s+[A-Za-z_]\w*/.test(signature.trim()) || /=\s*$/.test(signature.trim())) return bad('signature');
  if (!norm(solution).startsWith(norm(signature))) return bad('solution');
  const code = [signature, setup, solution, ...cases.flatMap(item => [item.call, item.expect])];
  if (code.some(part => FORBIDDEN.some(pattern => pattern.test(part)))) return bad('forbidden');
  return { ok: true, value: { title, prompt, signature: signature.trim(), setup, cases: cases.map(item => ({ call: item.call, expect: item.expect })), solution } };
}

// Fixed template in the style of a hand-written tests file: one PASS/FAIL line per case, final k/n, a throwing case is a FAIL.
export function testsSource({ id, setup, cases }) {
  const main = 't' + id.replace(/\W/g, '_') + 'Tests';
  return [
    '//> using scala 3.3.8',
    '// ' + id + ' grading: scala-cli run [project.scala] <answer>.scala ' + id + '.tests.scala',
    ...(setup.trim() ? ['', setup.trim()] : []),
    '',
    '@main def ' + main + '(): Unit =',
    '  val cases: List[(String, () => Boolean)] = List(',
    cases.map(item => '    ' + JSON.stringify(item.call + ' == ' + item.expect) + ' -> (() => (' + item.call + ') == (' + item.expect + '))').join(',\n'),
    '  )',
    '  var failed = 0',
    '  for (name, check) <- cases do',
    '    val ok = try check() catch case e: Throwable => false',
    '    if !ok then failed += 1',
    '    println(s"${if ok then "PASS" else "FAIL"}  $name")',
    '  println(s"${cases.size - failed}/${cases.size}")',
    ''
  ].join('\n');
}

export const stubSource = signature => signature.trim() + ' = ???\n';

// Regular problem file: no solution, no test text; the signature and any given declarations are all the learner sees.
export function problemSource({ id, field, parent, depth, limit, provider, at, title, prompt, signature, setup }) {
  const fenced = code => '```scala\n' + code.trim() + '\n```\n';
  return '---\nid: ' + id + '\nfield: ' + field + '\nparent: ' + parent + '\ndepth: ' + depth + '\nlimit: ' + limit + '\nsource: coach\nprovider: ' + provider + '\nverified: true\ncreated_at: ' + at + '\n---\n# ' + title.replace(/\s+/g, ' ').trim() + '\n\n' + prompt.trim() + '\n\n' + fenced(signature) + (setup.trim() ? '\n' + fenced(setup) : '');
}

// Runs the reference solution and a body-less stub against the generated tests in a temporary directory.
// `solutionPassed`: every generated case ran and passed. `stubFailed`: every case ran and at least one failed (a compile error is not a failure here).
export async function verifySubproblem({ id, sub, projectPath = '', signal, run, timeoutMs = 60_000, executables }) {
  const directory = await mkdtemp(join(tmpdir(), 'study-child-'));
  const total = sub.cases.length;
  try {
    const source = testsSource({ id, setup: sub.setup, cases: sub.cases });
    const testsPath = join(directory, id + '.tests.scala');
    await writeFile(testsPath, source, { mode: 0o600 });
    const grade = body => runTests({ kind: 'scala', testsPath, projectPath, body, verified: false, signal, run, timeoutMs, executables });
    const [solution, stub] = await Promise.all([grade(sub.solution), grade(stubSource(sub.signature))]);
    return {
      source,
      solutionPassed: solution.state === 'graded' && solution.verdict === 'pass' && solution.total === total && solution.passed === total,
      stubFailed: stub.state === 'graded' && stub.verdict === 'fail' && stub.total === total && stub.passed < total
    };
  } finally { await rm(directory, { recursive: true, force: true }); }
}
