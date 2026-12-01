// node coach/lessons.mjs <field>/<pNNN>.md [--provider codex] [--model …] [--effort …] [--dir <study dir>] [--dry-run]
// node coach/lessons.mjs --merge <field> [--provider codex] [--model …] [--effort …] [--dir <study dir>] [--dry-run]   (see merge.mjs)
// Writes the lessons of one already-passed root problem and regenerates the field's book. Never contacts Notion.
import { appendFileSync, existsSync, linkSync, lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { askCoach } from './index.mjs';
import { spawnRun } from './grade.mjs';
import { bookOf, writeBook } from './book.mjs';
import { PROVIDERS, checkItems, countsOf, dayBlock, isEmpty, lessonsFileText, readLessonsFiles, readMaterial, renderItems, titlesOf, verifyItems } from './note-lessons.mjs';
import { problemTitle } from './note-text.mjs';
import { lessonsAreDue } from './verified.mjs';

const FIELD = /^[-a-zA-Z0-9_]+$/, ID = /^p\d+$/;
export const isPass = row => row?.event === 'reviewed' && row.judge === 'tests' && row.verdict === 'pass';
const fail = message => { throw new Error(message); };

export function safeReader() {
  return path => { if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new Error('Symlink note file'); return existsSync(path) ? readFileSync(path, 'utf8') : ''; };
}
export function readRows(root, safeRead = safeReader()) {
  return safeRead(join(root, 'log.jsonl')).split('\n').slice(0, -1).filter(Boolean).map(raw => JSON.parse(raw));
}
export const parseProblem = text => { const match = /^([-a-zA-Z0-9_]+)\/(p\d+)\.md$/.exec(text ?? ''); return match ? { field: match[1], id: match[2] } : null; };
export const lessonsPath = (root, field, id) => join(root, field, id + '.lessons.md');
export const providerOf = (rows, field, id) => [...rows].reverse().find(row => row.field === field && (row.id === id || String(row.id ?? '').startsWith(id + '.')) && PROVIDERS.includes(row.provider))?.provider ?? 'codex';

// The unverified items as the day's "코치 설명" draft: what the coach wrote that no execution confirmed.
function pendingDraft(title, pending) {
  return isEmpty(pending) ? '' : '# 검증 대기 자료\n\n## ' + title + '\n\n' + renderItems(pending, 3) + '\n';
}

// Section 1 for one problem. `dryRun` returns the would-be files and writes nothing. Throws before writing anything if the coach or the
// verifier is unavailable, so the caller may retry later.
export async function produceLessons({ root, field, id, generate = askCoach, run = spawnRun, executables, signal, now = () => new Date(), provider, model = '', effort = '', dryRun = false, safeRead = safeReader() }) {
  if (!FIELD.test(field) || !ID.test(id)) fail('Only a root problem such as monad/p002.md has lessons');
  const dir = join(root, field);
  if (!existsSync(join(dir, id + '.md')) || lstatSync(dir).isSymbolicLink()) fail(field + '/' + id + '.md does not exist');
  const rows = readRows(root, safeRead);
  const path = lessonsPath(root, field, id);
  // A dry run asks what the lessons would be if there were none yet, so an existing file does not count there.
  const due = lessonsAreDue({ passed: rows.some(row => row.field === field && row.id === id && row.proposal !== true && isPass(row)), root: true, hasLessons: existsSync(path) && !dryRun });
  if (!due) fail(rows.some(row => row.field === field && row.id === id && isPass(row)) ? field + '/' + id + ' already has lessons' : field + '/' + id + ' has no executed pass on record');
  const existing = readLessonsFiles({ root, field, safeRead }).found;
  const material = readMaterial({ root, safeRead, rows, field, id, titles: titlesOf(existing) });
  const chosen = provider ?? providerOf(rows, field, id);
  const reply = await generate({ provider: chosen, model, effort, ...material.request }, { signal });
  const items = checkItems(reply);
  const { kept, pending, dropped } = await verifyItems(items, { required: material.required, outputs: material.outputs, run, executables, signal });
  const title = problemTitle(safeRead(join(dir, id + '.md')), id);
  const createdAt = now().toISOString();
  const text = lessonsFileText({ problem: field + '/' + id, title, provider: reply.provider ?? chosen, model: reply.model ?? model, effort: reply.effort ?? effort, createdAt, items: kept });
  const result = { field, id, title, provider: reply.provider ?? chosen, kept, pending, dropped, counts: countsOf(kept), lessons: text, draft: pendingDraft(title, pending), block: dayBlock(title, kept), written: false };
  if (dryRun) { result.book = bookOf({ root, field, safeRead, extra: [{ id, items: kept }] }).text; return result; }
  // Exclusive and atomic: the file appears whole or not at all, and an existing one is never replaced.
  const temp = path + '.' + randomUUID() + '.tmp';
  try { writeFileSync(temp, text, { flag: 'wx', mode: 0o644 }); linkSync(temp, path); } finally { if (existsSync(temp)) unlinkSync(temp); }
  appendFileSync(join(root, 'log.jsonl'), JSON.stringify({ at: createdAt, field, id, parent: null, depth: 0, source: field + '/' + id + '.md', proposal: false, event: 'noted', provider: result.provider, ...result.counts }) + '\n');
  result.written = true;
  // The lessons are kept even if the book cannot be written (for instance a NOTES.md that is not ours); the caller is told.
  try { result.book = writeBook({ root, field, safeRead }).text; } catch (error) { result.book = ''; result.bookError = error.message; }
  return result;
}

export function describe(result, { dry }) {
  const out = [`${result.field}/${result.id}.md · ${result.provider} · kept ${result.counts.lessons} lessons, ${result.counts.errors} errors, ${result.counts.terms} terms`];
  for (const kind of ['lessons', 'errors', 'terms']) for (const item of result.kept[kind]) out.push('  kept     ' + kind.slice(0, -1) + ' · ' + (item.title ?? item.message ?? item.english));
  for (const item of result.dropped) out.push('  dropped  ' + item.kind + ' · ' + item.label + ' — ' + item.reason + (item.place === 'pending' ? ' (stays in the unverified section)' : ''));
  if (dry) out.push('', '--- ' + result.field + '/' + result.id + '.lessons.md (not written) ---', result.lessons, '--- ' + result.field + '/NOTES.md (not written) ---', result.book || '(no book: nothing survived)');
  else out.push('wrote ' + result.field + '/' + result.id + '.lessons.md' + (result.book ? ' and ' + result.field + '/NOTES.md' : '') + (result.bookError ? '\nbook not written: ' + result.bookError : ''));
  return out.join('\n');
}

function parseArgs(argv) {
  const options = { dir: resolve(dirname(fileURLToPath(import.meta.url)), '..'), dry: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') options.dry = true;
    else if (['--provider', '--model', '--effort', '--dir', '--merge'].includes(arg)) { const value = argv[++i]; if (value == null || value.startsWith('--')) fail(arg + ' needs a value'); options[arg.slice(2)] = value; }
    else if (arg.startsWith('--')) fail('Unknown option ' + arg);
    else rest.push(arg);
  }
  if (options.provider && !PROVIDERS.includes(options.provider)) fail('Unknown provider ' + options.provider);
  if (options.merge !== undefined) {
    if (rest.length || !FIELD.test(options.merge)) fail('Usage: node coach/lessons.mjs --merge <field> [--provider codex] [--model …] [--effort …] [--dir <study dir>] [--dry-run]');
    return options;
  }
  if (rest.length !== 1) fail('Usage: node coach/lessons.mjs <field>/<pNNN>.md [--provider codex] [--model …] [--effort …] [--dir <study dir>] [--dry-run]');
  const problem = parseProblem(rest[0]);
  if (!problem) fail('The problem must be a root problem file such as monad/p002.md');
  return { ...problem, ...options };
}

export async function main(argv, io = { log: console.log, generate: askCoach, run: spawnRun }) {
  const options = parseArgs(argv);
  if (options.merge !== undefined) {
    // Loaded here because merge.mjs reads this file's helpers.
    const { describeMerge, produceMerge } = await import('./merge.mjs');
    const merged = await produceMerge({ root: resolve(options.dir), field: options.merge, provider: options.provider, model: options.model ?? '', effort: options.effort ?? '', dryRun: options.dry, generate: io.generate });
    io.log(describeMerge(merged, { dry: options.dry }));
    return merged;
  }
  const result = await produceLessons({ root: resolve(options.dir), field: options.field, id: options.id, provider: options.provider, model: options.model ?? '', effort: options.effort ?? '', dryRun: options.dry, generate: io.generate, run: io.run });
  io.log(describe(result, { dry: options.dry }));
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Not awaited at the top level: merge.mjs imports this file, so its import can only finish once this module has.
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
