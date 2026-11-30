import { existsSync, readdirSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { reviewOutput } from './grade.mjs';
import { codeBlocks, definesAny, requiredNames, verifyExample } from './note-examples.mjs';
import { asCode, fenced, heading, inline, normalize } from './note-text.mjs';

// Boundary for the lessons of a passed problem: it reads the problem's records into the coach request, checks the reply's shape, hands every
// example to the verifier and writes the result as Markdown. Where an item goes is the verified `noteHome` rule (kind 'taught').
// The lessons file is the record: `<field>/pNNN.lessons.md`, front matter, one `study-lessons` JSON block, then the same items rendered.
export const PROVIDERS = ['codex', 'claude', 'qwen', 'agy'];
const FIELD = /^[-a-zA-Z0-9_]+$/;
const LIMITS = { title: 200, line: 300, message: 200, meaning: 300, name: 80, english: 80, definition: 300, example: 4000 };
const COUNTS = { lessons: [1, 6], errors: [0, 4], terms: [0, 6] };
const ATTEMPTS = 8, SUBMISSION_LIMIT = 2000, OUTPUT_LIMIT = 1500, QUESTIONS = 20, QUESTION_LIMIT = 600, FIELD_LIMIT = 30000;
const ANSWER = /^([-a-zA-Z0-9_]+\/p\d+(?:\.\d+)*)\.answer(\d*)\.md$/;

// ---- the reply and the stored items: shape only ----
const one = (value, limit, name) => {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\r\n]/.test(value)) throw new Error('Invalid lessons reply: ' + name);
  return value.trim();
};
const code = (value, name) => {
  if (typeof value !== 'string' || !value.trim() || value.length > LIMITS.example) throw new Error('Invalid lessons reply: ' + name);
  return value.replace(/\s+$/, '');
};
// Keeps only the known fields, trimmed; a wrong type, size or count rejects the whole reply. A stored file may hold empty lists.
export function checkItems(value, { stored = false } = {}) {
  const list = (key, build) => {
    const items = value?.[key] ?? [];
    const [low, high] = COUNTS[key];
    if (!Array.isArray(items) || items.length < (stored ? 0 : low) || items.length > high) throw new Error('Invalid lessons reply: ' + key);
    return items.map(item => { if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid lessons reply: ' + key); return build(item); });
  };
  return {
    lessons: list('lessons', i => ({ title: one(i.title, LIMITS.title, 'title'), example: code(i.example, 'example'), line: i.line === '' || i.line == null ? '' : one(i.line, LIMITS.line, 'line') })),
    errors: list('errors', i => ({ message: one(i.message, LIMITS.message, 'message'), meaning: one(i.meaning, LIMITS.meaning, 'meaning'), example: code(i.example, 'example') })),
    terms: list('terms', i => ({ name: one(i.name, LIMITS.name, 'name'), english: one(i.english, LIMITS.english, 'english'), definition: one(i.definition, LIMITS.definition, 'definition'), example: code(i.example, 'example') }))
  };
}

// ---- reading the records of a problem into the coach request ----
const unfront = text => String(text ?? '').replace(/^---\n[\s\S]*?\n---\n/, '');
const clipped = (text, limit) => (text.length > limit ? text.slice(0, limit) + '\n…' : text);
const rootOf = (field, id) => ({ own: row => row.field === field && (row.id === id || String(row.id ?? '').startsWith(id + '.')) });

export function readMaterial({ root, safeRead, rows, field, id, titles = [] }) {
  const { own } = rootOf(field, id), dir = join(root, field);
  const family = new RegExp('^' + id + '(?:\\.\\d+)*\\.md$');
  const files = existsSync(dir) ? readdirSync(dir).filter(name => family.test(name)).sort((a, b) => a.split('.').length - b.split('.').length || a.localeCompare(b, 'en', { numeric: true })) : [];
  const problems = files.map(name => safeRead(join(dir, name)));
  const attempts = [];
  for (const row of rows) {
    if (row.event !== 'reviewed' || row.judge !== 'tests' || row.proposal === true || !own(row)) continue;
    const match = ANSWER.exec(row.answer ?? '');
    if (!match || !match[1].startsWith(field + '/')) continue;
    const review = safeRead(join(root, match[1] + '.review' + match[2] + '.md'));
    if (!/^judge: tests$/m.test(review) || !new RegExp('^verdict: ' + row.verdict + '$', 'm').test(review)) continue;
    attempts.push({ problem: row.id, attempt: Number(match[2] || 1), verdict: row.verdict, submission: unfront(safeRead(join(root, match[1] + '.answer' + match[2] + '.md'))).trim(), output: reviewOutput(review) });
  }
  const passing = attempts.find(a => a.problem === id && a.verdict === 'pass') ?? null;
  const shown = attempts.filter(a => a !== passing).slice(-ATTEMPTS);
  const grading = shown.map(a => '### ' + a.problem + ' attempt ' + a.attempt + ' (' + a.verdict + ')\nSubmission:\n' + clipped(a.submission, SUBMISSION_LIMIT) + '\nExecuted output:\n' + clipped(a.output, OUTPUT_LIMIT)).join('\n\n');
  const questions = rows.filter(row => row.event === 'asked' && own(row) && typeof row.question === 'string').slice(-QUESTIONS).map(row => '- ' + row.question.slice(0, QUESTION_LIMIT).replace(/\n/g, ' ')).join('\n');
  return {
    problems, attempts, outputs: attempts.map(a => a.output).filter(Boolean), passing, required: new Set(problems.flatMap(text => [...requiredNames(text)])),
    request: {
      action: 'lessons',
      problem: clipped(problems.join('\n\n---\n\n'), FIELD_LIMIT),
      draft: clipped(passing?.submission ?? '', FIELD_LIMIT),
      grading: grading.length > FIELD_LIMIT ? grading.slice(-FIELD_LIMIT) : grading,
      message: questions,
      selection: clipped(titles.join('\n'), FIELD_LIMIT)
    }
  };
}

// ---- verifying the items ----
// The example text as the verifier reads it: the first Scala block if the coach fenced it, else the text itself.
export const exampleOf = text => (/^\s{0,3}`{3,}/m.test(text) ? (codeBlocks(text)[0] ?? '') : text).trim();

function why(result, { required, recorded, code }) {
  const { facts } = result;
  const names = [...required].filter(name => definesAny(code, new Set([name])));
  if (facts.unsolvedAnswer) return 'example defines ' + names.map(name => '`' + name + '`').join(', ') + ', which the problem asks for';
  if (!recorded) return 'message does not occur in any recorded executed output';
  if (!facts.screened) return 'example refused by the text screen';
  if (!facts.checked) return 'no checkable result comment';
  if (!facts.ran) return 'not executed: ' + (result.unavailable || 'unavailable');
  if (!facts.compiled) return 'did not compile';
  return 'a result comment did not hold (' + facts.held + ' of ' + facts.checked + ' checks)';
}

// `reply`: {lessons, errors, terms} after `checkItems`. Returns {kept, pending, dropped}: `kept` reach the lessons file; `pending` stay in
// the day's unverified section; `dropped` go nowhere. A verifier that is missing (not the item's fault) throws, so nothing is written.
export async function verifyItems(reply, { required = new Set(), outputs = [], run, executables, signal } = {}) {
  const kept = { lessons: [], errors: [], terms: [] }, pending = { lessons: [], errors: [], terms: [] }, dropped = [];
  const plan = [
    ...reply.lessons.map(item => ({ group: 'lessons', kind: 'lesson', label: item.title, item })),
    ...reply.errors.map(item => ({ group: 'errors', kind: 'error', label: item.message, item })),
    ...reply.terms.map(item => ({ group: 'terms', kind: 'term', label: item.english, item }))
  ];
  for (const entry of plan) {
    signal?.throwIfAborted();
    const text = exampleOf(entry.item.example), recorded = entry.kind !== 'error' || outputs.some(output => output.includes(entry.item.message));
    const result = await verifyExample(text, { unsolvedNames: required, kind: 'taught', recorded, run, executables, signal });
    if (result.attempted && !result.facts.ran && /not found|cancelled/.test(result.unavailable)) throw new Error('Verifier unavailable: ' + result.unavailable);
    const item = { ...entry.item, example: text };
    if (result.place === 'canonical') kept[entry.group].push(item);
    else {
      if (result.place === 'pending') pending[entry.group].push(item);
      dropped.push({ kind: entry.kind, label: entry.label, place: result.place, reason: why(result, { required, recorded, code: text }) });
    }
  }
  return { kept, pending, dropped };
}

// ---- rendering: the same text for the lessons file, the dated note and the book ----
export const lessonText = (item, level) => [heading(level, inline(item.title)), fenced(item.example), item.line ? inline(item.line) : ''].filter(Boolean).join('\n');
export const errorText = (item, level) => [heading(level, asCode(item.message)), inline(item.meaning), fenced(item.example)].join('\n');
export const termText = item => '- **' + inline(item.name) + ' (' + inline(item.english) + ')** — ' + inline(item.definition) + '\n' + fenced(item.example).split('\n').map(line => '  ' + line).join('\n');
export const ERRORS = '자주 만나는 오류';
export const TERMS = '용어';

// One problem's items under `level` (its heading is the caller's). Lessons sit one level below the problem; errors and terms get their own
// headings at the same level as lessons.
export function renderItems(items, level) {
  const parts = items.lessons.map(item => lessonText(item, level));
  if (items.errors.length) parts.push([heading(level, ERRORS), ...items.errors.map(item => errorText(item, level + 1))].join('\n\n'));
  if (items.terms.length) parts.push([heading(level, TERMS), items.terms.map(termText).join('\n')].join('\n\n'));
  return parts.join('\n\n');
}
export const isEmpty = items => !items.lessons.length && !items.errors.length && !items.terms.length;
export const countsOf = items => ({ lessons: items.lessons.length, errors: items.errors.length, terms: items.terms.length });

// The dated note's block: one heading for the problem, everything below it shifted down a level (deeper levels are bold lines).
export const dayBlock = (title, items) => (isEmpty(items) ? '' : heading(3, inline(title)) + '\n\n' + renderItems(items, 4) + '\n');

// ---- the lessons file ----
export function lessonsFileText({ problem, title, provider, model = '', effort = '', createdAt, items }) {
  const front = ['problem: ' + problem, 'provider: ' + provider, ...(model ? ['model: ' + model] : []), ...(effort ? ['effort: ' + effort] : []), 'created_at: ' + createdAt, 'verified: true'];
  const body = isEmpty(items) ? '' : '\n\n' + renderItems(items, 2);
  return '---\n' + front.join('\n') + '\n---\n\n```study-lessons\n' + JSON.stringify(items, null, 2) + '\n```\n\n' + heading(1, inline(title)) + body + '\n';
}
export function parseLessonsFile(text) {
  const front = /^---\n([\s\S]*?)\n---\n/.exec(text);
  const block = /^```study-lessons[ \t]*\n([\s\S]*?)\n```[ \t]*$/m.exec(text);
  if (!front || !block) throw new Error('Not a lessons file');
  const meta = Object.fromEntries(front[1].split('\n').map(line => { const at = line.indexOf(': '); return [line.slice(0, at), line.slice(at + 2)]; }));
  return { meta, items: checkItems(JSON.parse(block[1]), { stored: true }) };
}
// The lessons files of one field folder, as {id, items} in id order; a file that does not parse is skipped and named.
export function readLessonsFiles({ root, field, safeRead }) {
  const dir = join(root, field), found = [], skipped = [];
  if (!FIELD.test(field) || !existsSync(dir) || lstatSync(dir).isSymbolicLink()) return { found, skipped };
  for (const name of readdirSync(dir).filter(n => /^p\d+\.lessons\.md$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    try { found.push({ id: name.replace('.lessons.md', ''), ...parseLessonsFile(safeRead(join(dir, name))) }); } catch (error) { skipped.push(name + ': ' + error.message); }
  }
  return { found, skipped };
}
export const titlesOf = found => found.flatMap(file => file.items.lessons.map(item => normalize(item.title)));
