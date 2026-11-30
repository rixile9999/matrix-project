import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ERRORS, TERMS, errorText, lessonText, readLessonsFiles, termText } from './note-lessons.mjs';
import { inline, normalize, problemTitle } from './note-text.mjs';

// The book of a field: `<field>/NOTES.md`, generated whole from every `*.lessons.md` of the folder. It holds only what a reader needs:
// no problem ids, dates, times, verdicts, providers or help flags. Problems follow the goal's criteria, then the rest by id; an item that
// repeats an earlier one (same title, message or English name) appears once, under the first problem.
export const GENERATED = '<!-- Generated from the *.lessons.md files of this folder. Do not edit: it is rewritten whole. -->';
const hash = text => createHash('sha256').update(text).digest('hex');
const FIELD = /^[-a-zA-Z0-9_]+$/;

// GOAL.md read leniently (the learning server is strict about it; a book must not fail on it): the title and the problems in criterion order.
export function readGoal(text) {
  const block = /^```study-goal[ \t]*\n([\s\S]*?)\n```[ \t]*$/m.exec(text ?? '');
  try {
    const goal = JSON.parse(block?.[1] ?? '');
    return { title: typeof goal.title === 'string' ? goal.title : '', order: (Array.isArray(goal.criteria) ? goal.criteria : []).map(c => String(c?.problem ?? '').replace(/\.md$/, '')).filter(Boolean) };
  } catch { return { title: '', order: [] }; }
}

// `files`: [{id, items}] from the lessons files. `titles`: id -> problem title. Returns '' when no item survives.
export function composeBook({ field, goal = { title: '', order: [] }, files, titles = {} }) {
  const rank = id => { const at = goal.order.indexOf(id); return at < 0 ? Infinity : at; };
  const ordered = [...files].sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id, 'en', { numeric: true }));
  const seen = { lessons: new Set(), errors: new Set(), terms: new Set() };
  const fresh = (group, value) => { const k = normalize(value); if (seen[group].has(k)) return false; seen[group].add(k); return true; };
  const sections = [], errors = [], terms = [];
  for (const file of ordered) {
    const lessons = file.items.lessons.filter(item => fresh('lessons', item.title));
    if (lessons.length) sections.push('## ' + inline(titles[file.id] || file.id) + '\n\n' + lessons.map(item => lessonText(item, 3)).join('\n\n'));
    errors.push(...file.items.errors.filter(item => fresh('errors', item.message)));
    terms.push(...file.items.terms.filter(item => fresh('terms', item.english)));
  }
  if (errors.length) sections.push('## ' + ERRORS + '\n\n' + errors.map(item => errorText(item, 3)).join('\n\n'));
  if (terms.length) sections.push('## ' + TERMS + '\n\n' + terms.map(termText).join('\n'));
  return sections.length ? GENERATED + '\n\n# ' + inline(goal.title || field) + '\n\n' + sections.join('\n\n') + '\n' : '';
}

// The book as the folder holds it now. `extra`: {id, items} that stand in for (or add to) the lessons file of that id, used by a dry run.
export function bookOf({ root, field, safeRead, extra = [] }) {
  const { found, skipped } = readLessonsFiles({ root, field, safeRead });
  const files = [...found.filter(file => !extra.some(e => e.id === file.id)), ...extra];
  const dir = join(root, field), titles = {};
  for (const file of files) titles[file.id] = problemTitle(safeRead(join(dir, file.id + '.md')), '');
  const text = composeBook({ field, goal: readGoal(safeRead(join(dir, 'GOAL.md'))), files, titles });
  return { text, skipped };
}

// Writes `<field>/NOTES.md` whole and atomically. A NOTES.md that is not ours (no generated comment) is never replaced.
export function writeBook({ root, field, safeRead }) {
  const { text, skipped } = bookOf({ root, field, safeRead });
  const path = join(root, field, 'NOTES.md');
  if (!text) return { path, text, changed: false, skipped };
  if (existsSync(path)) {
    if (lstatSync(path).isSymbolicLink()) throw new Error('Symlink book file');
    const current = readFileSync(path, 'utf8');
    if (!current.startsWith(GENERATED)) throw new Error(field + '/NOTES.md was not generated here; it is left as it is');
    if (current === text) return { path, text, changed: false, skipped };
  }
  const temp = path + '.' + randomUUID() + '.tmp';
  try { writeFileSync(temp, text, { flag: 'wx', mode: 0o644 }); renameSync(temp, path); } finally { if (existsSync(temp)) unlinkSync(temp); }
  return { path, text, changed: true, skipped };
}

// The Notion copy of a book: the page is titled `<field> · 노트`, and the generated-file comment stays out of it.
export function bookPage(text, field) {
  const lines = text.split('\n').filter(line => line !== GENERATED);
  const at = lines.findIndex(line => line.startsWith('# '));
  const title = '# ' + field + ' · 노트';
  if (at < 0) lines.unshift(title, ''); else lines[at] = title;
  return lines.join('\n').replace(/^\n+/, '');
}
export const bookVersion = text => hash(text);
export const isField = name => FIELD.test(name);
