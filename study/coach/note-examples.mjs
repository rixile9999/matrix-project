import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTests } from './grade.mjs';
import { screen, testsSource } from './subproblem.mjs';
import { exampleMayRun, noteHome } from './verified.mjs';

// Boundary for generated examples in the day's notes: it pulls code out of text, reads the result comments and runs the example.
// Where the item goes is the verified `noteHome` rule (shared/Server.scala); nothing here decides that.
// Text screening is a hurdle, not a sandbox: an example runs locally with the learner's privileges, like generated sub-problems.
export const MAX_CHECKS = 8;
const FENCE_OPEN = /^\s{0,3}(`{3,})\s*([A-Za-z0-9_+#.-]*)\s*$/;
const DECLARATION = /^(?:(?:def|val|var|lazy|class|object|trait|enum|type|case|given|extension|import|package|for|while|do|end|return|throw|yield|abstract|sealed|final|private|protected|override|implicit|inline|opaque)\b|[@})\]])/;

// Code blocks of a Markdown text (Scala or untagged), in order. A fence closes only on a line of at least as many backticks.
export function codeBlocks(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE_OPEN.exec(lines[i]);
    if (!open) continue;
    const body = [];
    let j = i + 1;
    while (j < lines.length && !new RegExp('^\\s{0,3}`{' + open[1].length + ',}\\s*$').test(lines[j])) body.push(lines[j++]);
    if (['', 'scala', 'sc', 'scala3'].includes(open[2].toLowerCase())) blocks.push(body.join('\n'));
    i = j;
  }
  return blocks;
}

// Same-length copy with string and char literal contents blanked, so brackets and `==` inside literals are never read.
const mask = text => text.replace(/"(?:[^"\\]|\\.)*"/g, m => '"' + '_'.repeat(m.length - 2) + '"').replace(/'(?:\\.|[^'\\])'/g, m => "'" + '_'.repeat(m.length - 2) + "'");
const balanced = text => {
  const stack = [], pairs = { ')': '(', ']': '[', '}': '{' };
  for (const ch of mask(text)) {
    if ('([{'.includes(ch)) stack.push(ch);
    else if (')]}'.includes(ch) && stack.pop() !== pairs[ch]) return false;
  }
  return stack.length === 0;
};

// Line comments outside strings and block comments, with the code before them. `triple`: a multi-line string appears (not supported).
export function lineComments(code) {
  const found = [];
  let mode = 'code', triple = false;
  String(code).split('\n').forEach((text, line) => {
    for (let i = 0; i < text.length; i++) {
      if (mode === 'triple') { const end = text.indexOf('"""', i); if (end < 0) return; i = end + 2; mode = 'code'; continue; }
      if (mode === 'block') { const end = text.indexOf('*/', i); if (end < 0) return; i = end + 1; mode = 'code'; continue; }
      if (text.startsWith('"""', i)) { mode = 'triple'; triple = true; i += 2; continue; }
      if (text[i] === '"') { const match = /^"(?:[^"\\]|\\.)*"/.exec(text.slice(i)); if (!match) return; i += match[0].length - 1; continue; }
      if (text[i] === "'") { const match = /^'(?:\\.|[^'\\])'/.exec(text.slice(i)); if (match) i += match[0].length - 1; continue; }
      if (text.startsWith('/*', i)) { mode = 'block'; i += 1; continue; }
      if (text.startsWith('//', i)) { found.push({ line, pre: text.slice(0, i), comment: text.slice(i + 2) }); return; }
    }
  });
  return { comments: found, triple };
}

// A comment that reads as a value (`Some(3)`, `(1, 1)`, `"abc"`, `true`) and not as prose: ASCII, balanced, no two words in a row.
export function valueLike(text) {
  const value = text.trim();
  if (!value || value.length > 200 || /\.\.\./.test(value)) return false;
  const bare = mask(value);
  if (/[^\x20-\x7e]/.test(bare) || !balanced(value) || /["']/.test(bare.replace(/"_*"|'_'/g, ''))) return false;
  const words = bare.replace(/"_*"|'_'/g, 'S');
  if (/[A-Za-z0-9_]\s+[A-Za-z0-9_]/.test(words)) return false;
  return !(/^[a-z]\w*$/.test(value) && !['true', 'false', 'null'].includes(value));
}

// The single top-level `==` of a comment, as [left, right], or null.
function splitEquality(text) {
  const bare = mask(text), at = [];
  let depth = 0;
  for (let i = 0; i < bare.length; i++) {
    const ch = bare[i];
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (depth === 0 && bare.startsWith('==', i) && !'=!<>'.includes(bare[i - 1] ?? ' ') && bare[i + 2] !== '=') { at.push(i); i++; }
  }
  return at.length === 1 ? [text.slice(0, at[0]).trim(), text.slice(at[0] + 2).trim()] : null;
}

// Result comments that can be checked, as {expr, expect}: top-level lines only, in three shapes.
//   `expr // lhs == rhs`  -> lhs == rhs        `val name = expr // value` -> name == value        `expr // value` -> expr == value
// `println(x) // v` checks x. Anything else (prose, nested lines, text that does not read as a value) is not a check.
export function extractChecks(code) {
  const { comments, triple } = lineComments(code);
  if (triple) return [];
  const checks = [];
  for (const { pre, comment } of comments) {
    const value = comment.trim();
    if (/^\s/.test(pre) || !valueLike(value)) continue;
    const equality = splitEquality(value);
    if (equality && equality[0] && equality[1]) { checks.push({ expr: equality[0], expect: equality[1] }); continue; }
    if (value.includes('==')) continue;
    const source = pre.trim();
    if (!source || !balanced(source) || !/[\w)\]}"'`]$/.test(source)) continue;
    const bound = /^(?:lazy\s+)?val\s+([A-Za-z_]\w*)\s*(?::[^=]+)?=\s*\S/.exec(source);
    if (bound) { checks.push({ expr: bound[1], expect: value }); continue; }
    if (DECLARATION.test(source)) continue;
    const printed = /^println\(([\s\S]*)\)$/.exec(source);
    checks.push({ expr: printed && balanced(printed[1]) ? printed[1].trim() : source, expect: value });
  }
  return checks;
}

// The same text screen generated sub-problems pass (coach/subproblem.mjs). It wants a whole sub-problem, so the example is its setup
// and the checks are its cases (padded to the two it requires; the padding is never run).
export function screenExample(code, checks) {
  const cases = checks.slice(0, MAX_CHECKS).map(item => ({ call: item.expr, expect: item.expect }));
  while (cases.length < 2) cases.push({ call: '0', expect: '0' });
  return screen({ title: 'example', prompt: 'example', signature: 'def noteExample(): Unit', setup: code, cases, solution: 'def noteExample(): Unit = ()' }).ok;
}

export const wrapExample = code => 'object Example:\n' + String(code).split('\n').map(line => line ? '  ' + line : line).join('\n') + '\n';

// Names a problem asks the learner to write: declarations in its own code blocks.
export function requiredNames(problemMarkdown) {
  const names = new Set();
  for (const block of codeBlocks(problemMarkdown)) for (const match of block.matchAll(/\b(?:def|class|object|trait|enum|type|val)\s+([A-Za-z_]\w*)/g)) names.add(match[1]);
  return names;
}
export const definesAny = (code, names) => [...names].some(name => new RegExp('\\b(?:def|val|var|class|object|trait|enum|type|given)\\s+' + name.replace(/[$]/g, '\\$') + '\\b').test(code));

// Runs one example and returns where it goes. `facts` carries what the verified rule needs; it is run only if the rule lets it.
// `kind: 'taught'` is a lesson, error or term of a passed problem: `unsolvedNames` are then the names the problem asks for (solved or not)
// and `recorded` says an error's message occurs in a recorded executed output. `unavailable` is why a run that was meant to happen did not.
export async function verifyExample(code, { unsolvedNames = new Set(), kind = 'generated', recorded = true, run, executables, signal, timeoutMs = 60_000 } = {}) {
  const checks = extractChecks(code).slice(0, MAX_CHECKS);
  const facts = { kind, unsolvedAnswer: definesAny(code, unsolvedNames), code: true, screened: screenExample(code, checks), checked: checks.length, ran: false, compiled: false, held: 0, ...(kind === 'taught' ? { recorded } : {}) };
  const attempted = exampleMayRun(facts);
  let unavailable = '';
  if (attempted) {
    const directory = await mkdtemp(join(tmpdir(), 'study-note-'));
    try {
      const testsPath = join(directory, 'note.tests.scala');
      await writeFile(testsPath, testsSource({ id: 'note', setup: 'import Example.*', cases: checks.map(item => ({ call: item.expr, expect: item.expect })) }), { mode: 0o600 });
      const result = await runTests({ kind: 'scala', testsPath, body: wrapExample(code), run, executables, signal, timeoutMs });
      facts.ran = result.state === 'graded';
      facts.compiled = facts.ran && result.passed !== null && result.total !== null;
      facts.held = facts.compiled && result.total === checks.length ? result.passed : 0;
      if (result.state === 'unavailable') unavailable = result.reason;
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
  return { place: noteHome(facts), checks, facts, attempted, unavailable };
}
