import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reviewText } from '../grade.mjs';

// Shared fixtures for the lessons tests: a temporary study folder with one passed problem, and a runner that stands in for scala-cli.
// The fake runner reads the files the verifier wrote: an example that mentions `wrong` fails its checks, `broken` does not compile,
// `missing` simulates a verifier that is not installed, anything else holds every check.
export const at = '2026-11-30T12:00:00.000Z';
export const problemText = '---\nid: p001\nlimit: 5m\n---\n# Operations\n\n```scala\ndef pure[A](a: A): Option[A]\ndef map[A, B](oa: Option[A])(f: A => B): Option[B]\n```\n';
export const attempts = [
  { n: 1, verdict: 'fail', code: 'def pure[A](a: A): Option[A] = Some(a)\ndef map[A, B](oa: Option[A])(f: A => B): Option[B] = pure(f)', output: '[error] ./answer.scala:2:20\n[error] Found:    (A => B)\n[error] Required: B\nCompilation failed' },
  { n: 2, verdict: 'pass', code: 'def pure[A](a: A): Option[A] = Some(a)\ndef map[A, B](oa: Option[A])(f: A => B): Option[B] = oa match\n  case None => None\n  case Some(x) => Some(f(x))', output: 'PASS  pure(3) -> Some(3)\n1/1' }
];
export const RECORDED = 'Required: B';

export async function fakeRun(command, args, { cwd }) {
  const body = readFileSync(join(cwd, 'answer.scala'), 'utf8');
  const tests = readdirSync(cwd).filter(name => name.endsWith('.tests.scala'));
  if (body.includes('missing')) throw Object.assign(new Error('spawn scala-cli ENOENT'), { code: 'ENOENT' });
  const count = (readFileSync(join(cwd, tests[0]), 'utf8').match(/-> \(\(\) =>/g) ?? []).length;
  if (body.includes('broken')) return { code: 1, output: '[error] ./answer.scala:1:1\n[error] boom\nCompilation failed\n' };
  if (body.includes('wrong')) return { code: 1, output: 'FAIL  x == 1\n' + `0/${count}\n` };
  return { code: 0, output: Array.from({ length: count }, (_, i) => 'PASS  c' + i).join('\n') + `\n${count}/${count}\n` };
}

export function folder(t) {
  const root = mkdtempSync(join(tmpdir(), 'lessons-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scala'));
  const put = (name, text) => writeFileSync(join(root, 'scala', name), text);
  const append = (...rows) => appendFileSync(join(root, 'log.jsonl'), rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  writeFileSync(join(root, 'log.jsonl'), '');
  put('p001.md', problemText);
  // The attempts of p001 as the server leaves them: answer file, review file, and the log rows (not yet written unless asked).
  const rows = [];
  for (const a of attempts) {
    const suffix = a.n === 1 ? '' : String(a.n), answer = 'scala/p001.answer' + suffix + '.md';
    put('p001.answer' + suffix + '.md', '---\nattempt: ' + a.n + '\nhelp: none\n---\n' + a.code);
    put('p001.review' + suffix + '.md', reviewText({ verdict: a.verdict, passed: a.verdict === 'pass' ? 1 : null, total: a.verdict === 'pass' ? 1 : null, answer, answerHash: 'h', tests: 'scala/t.scala', testsHash: 't', at, output: a.output }));
    rows.push({ at, field: 'scala', id: 'p001', parent: null, depth: 0, proposal: false, event: 'answered', provider: 'qwen', attempt: a.n });
    rows.push({ at, field: 'scala', id: 'p001', parent: null, depth: 0, proposal: false, event: 'reviewed', verdict: a.verdict, cause: a.verdict === 'pass' ? 'none' : 'unknown', gap: null, judge: 'tests', answer, passed: a.verdict === 'pass' ? 1 : null, total: a.verdict === 'pass' ? 1 : null });
  }
  const asked = { at, field: 'scala', id: 'p001', parent: null, depth: 0, proposal: false, event: 'asked', provider: 'qwen', question: 'What is a type parameter?' };
  return { root, put, append, rows, asked, passRow: rows.at(-1) };
}

export const replyOf = (extra = {}) => ({
  provider: 'qwen', message: 'ok',
  lessons: [{ title: 'A size is counted', example: 'val sizeOf = List(1, 2, 3).size // 3', line: 'One line.' }],
  errors: [{ message: RECORDED, meaning: 'The value is not a plain B.', example: 'val three = 1 + 2 // 3' }],
  terms: [{ name: '타입 매개변수', english: 'type parameter', definition: 'A name for a type.', example: 'def idOf[T](x: T): T = x\nidOf(4) // 4' }],
  ...extra
});
