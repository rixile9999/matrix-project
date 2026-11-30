import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { gradeVerdict } from './verified.mjs';

// Executes a problem's tests file against a submitted answer. Submitted code runs locally with the learner's own privileges:
// the temporary directory, fixed argv and timeout bound the run, they are not a sandbox.
export const GRADE_LIMIT = 4000;
const DEFAULT_TIMEOUT_MS = 90_000;
const MAX_OUTPUT_BYTES = 262_144;
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const NOISE = /^(?:Compiling|Compiled|Error compiling) project\b/;
const oneLine = text => String(text ?? '').split('\n').find(line => line.trim())?.trim().slice(0, 200) ?? '';

// Output cleaned for display and parsing: no ANSI, no build chatter, no temp-dir path, bounded.
export function tidy(output, directory = '') {
  let text = String(output).replace(ANSI, '').replace(/\r\n?/g, '\n');
  if (directory) text = text.split(directory).join('.');
  text = text.split('\n').filter(line => !NOISE.test(line)).map(line => line.trimEnd()).join('\n').trim();
  return text.length > GRADE_LIMIT ? text.slice(0, 2800) + '\n…\n' + text.slice(-1000) : text;
}

// Text becomes facts here (unverified); the verdict itself is the Stainless-verified rule in shared/Server.scala (coach/verified.mjs).
// Anything without evidence is `null` (not recorded): an append-only log can never correct a false fail.
// `tests` is the tests file's name: a compile error reported inside it counts against the learner only for a `verified` problem,
// whose tests compile against its reference answer, so the error comes from the submitted answer's interface (e.g. a wrong signature).
export function gradeFacts(output, { exitCode, kind, tests = '', verified = false }) {
  const lines = String(output).replace(ANSI, '').replace(/\r\n?/g, '\n').split('\n');
  let pass = 0, fail = 0, summary = null;
  for (const line of lines) {
    const match = /^(PASS|FAIL)\b[:\s]*(.*)$/.exec(line);
    if (match) match[1] === 'PASS' ? pass++ : fail++;
    const total = /^(\d+)\/(\d+)$/.exec(line.trim());
    if (total) summary = [total[1], total[2]];
  }
  const errors = lines.filter(line => /^\[error\]/.test(line));
  return {
    exitZero: exitCode === 0, passLines: pass, failLines: fail, hasSummary: summary !== null,
    passed: summary?.[0] ?? '0', total: summary?.[1] ?? '0', isScala: kind === 'scala',
    errAnswer: errors.some(line => /\banswer\.scala\b/.test(line)), errTests: Boolean(tests) && errors.some(line => line.includes(tests)), verified: Boolean(verified)
  };
}

export function parseVerdict(output, { exitCode, kind, tests = '', verified = false }) {
  const result = gradeVerdict(gradeFacts(output, { exitCode, kind, tests, verified }));
  if (result.verdict === 'unavailable') return { verdict: null, passed: null, total: null, reason: result.reason === 'inconsistent' ? 'inconsistent test summary' : `exit status ${exitCode} without test results` };
  return { verdict: result.verdict, passed: result.passed, total: result.total, reason: '' };
}

export function extractScala(body) {
  const blocks = [...body.matchAll(/```[^\n]*\n([\s\S]*?)\n?```/g)].map(match => match[1]);
  return blocks.length ? blocks.join('\n\n') : body;
}

// Default process runner: fixed argv, no shell, merged and bounded output, timeout, process-group kill, abort signal.
export function spawnRun(command, args, { cwd, signal, timeoutMs = DEFAULT_TIMEOUT_MS, maxBytes = MAX_OUTPUT_BYTES } = {}) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let bytes = 0, output = '', failure = null, settled = false;
    const stop = error => { failure ??= error; try { if (process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); } catch {} };
    const aborted = () => stop(new Error('cancelled'));
    const timer = setTimeout(() => stop(new Error(`timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
    signal?.addEventListener('abort', aborted, { once: true });
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', aborted); error ? reject(error) : resolve(value); };
    child.on('error', error => finish(error));
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', chunk => { bytes += Buffer.byteLength(chunk); if (bytes > maxBytes) stop(new Error('output too large')); else output += chunk; });
    }
    child.on('close', code => failure ? finish(failure) : finish(null, { code, output }));
  });
}

// `files`: { testsPath (absolute), projectPath (absolute or ''), body }. `run(command, args, {cwd, signal, timeoutMs})` -> {code, output}.
// Resolves {state:'graded', verdict, passed, total, output} or {state:'unavailable', reason}; never throws for a failed run.
export async function runTests({ kind, testsPath, projectPath = '', body, verified = false, signal, timeoutMs = DEFAULT_TIMEOUT_MS, run = spawnRun, executables = {} }) {
  const directory = await mkdtemp(join(tmpdir(), 'study-grade-'));
  const command = kind === 'scala' ? executables.scala ?? 'scala-cli' : executables.python ?? 'python3';
  try {
    let args;
    if (kind === 'scala') {
      const tests = basename(testsPath);
      await writeFile(join(directory, 'answer.scala'), extractScala(body), { mode: 0o600 });
      await copyFile(testsPath, join(directory, tests));
      if (projectPath) await copyFile(projectPath, join(directory, 'project.scala'));
      args = ['run', ...(projectPath ? ['project.scala'] : []), 'answer.scala', tests];
    } else {
      await writeFile(join(directory, 'answer.md'), body, { mode: 0o600 });
      args = ['-I', testsPath, join(directory, 'answer.md')];
    }
    let result;
    try { result = await run(command, args, { cwd: directory, signal, timeoutMs }); }
    catch (error) { return { state: 'unavailable', reason: error?.code === 'ENOENT' ? `${command} not found` : oneLine(error?.message) || 'grader failed to run' }; }
    const output = tidy(result.output ?? '', directory);
    const parsed = parseVerdict(output, { exitCode: result.code, kind, tests: basename(testsPath), verified });
    if (!parsed.verdict) return { state: 'unavailable', reason: parsed.reason };
    return { state: 'graded', ...parsed, output };
  } catch (error) {
    return { state: 'unavailable', reason: oneLine(error?.message) || 'grader failed to run' };
  } finally { await rm(directory, { recursive: true, force: true }); }
}

// Review file: front matter in a fixed order, then the output in a fence no line of the output can close.
export function reviewText({ verdict, passed, total, answer, answerHash, tests, testsHash, at, output }) {
  const fence = '`'.repeat(Math.max(3, ...[...output.matchAll(/`+/g)].map(match => match[0].length + 1)));
  return '---\nverdict: ' + verdict + '\ncause: ' + (verdict === 'pass' ? 'none' : 'unknown') + '\ngap: null\njudge: tests\nanswer: ' + answer + '\nanswerHash: ' + answerHash + '\ntests: ' + tests + '\ntestsHash: ' + testsHash + '\npassed: ' + (passed ?? 'null') + '\ntotal: ' + (total ?? 'null') + '\ngraded_at: ' + at + '\n---\n# 실행 채점 / Executed tests\n\n' + fence + 'text\n' + output + '\n' + fence + '\n';
}

export function reviewOutput(text) {
  const match = /^(`{3,})text\n([\s\S]*?)\n\1\n?$/m.exec(text);
  return match ? match[2] : '';
}

export const numberOrNull = value => { const n = Number(value); return value == null || value === 'null' || value === '' || !Number.isFinite(n) ? null : n; };
