import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ERRORS, TERMS, errorText, lessonText, readLessonsFiles, termText } from './note-lessons.mjs';
import { asCode, heading, inline, normalize, problemTitle } from './note-text.mjs';
import { mergeKeeps } from './verified.mjs';

// The book of a field: `<field>/NOTES.md`, generated whole from every `*.lessons.md` of the folder. It holds only what a reader needs:
// no problem ids, dates, times, verdicts, providers or help flags. Problems follow the goal's criteria, then the rest by id; an item that
// repeats an earlier one (same title, message or English name) appears once, under the first problem; once a field's goal is complete the
// items of the same meaning that the merge file names are left out too.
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

// The merge file `<field>/NOTES.merge.md` (see merge.mjs): groups of items that say the same rule, by key. `keep` stays, every `drop` is left out of
// the book while its keeper is in it. The lessons files are never changed; deleting the merge file restores the full book.
export const MERGE_FILE = 'NOTES.merge.md';
export const SECTIONS = ['lessons', 'errors', 'terms'];
const KEYS = { lessons: item => normalize(item.title), errors: item => normalize(item.message), terms: item => normalize(item.english) };

// Read leniently: a missing or broken file means no groups, a group that does not have the shape is skipped.
export function readMergeGroups(text) {
  const block = /^```study-merge[ \t]*\n([\s\S]*?)\n```[ \t]*$/m.exec(text ?? '');
  try {
    const list = JSON.parse(block?.[1] ?? '').groups;
    const text = value => typeof value === 'string' && value !== '';
    return (Array.isArray(list) ? list : []).filter(g => g && SECTIONS.includes(g.section) && text(g.keep) && Array.isArray(g.drop) && g.drop.length && g.drop.every(text)).map(g => ({ section: g.section, keep: g.keep, drop: [...g.drop] }));
  } catch { return []; }
}
export function mergeFileText({ field, provider, model = '', effort = '', createdAt, groups }) {
  const front = ['field: ' + field, 'provider: ' + provider, ...(model ? ['model: ' + model] : []), ...(effort ? ['effort: ' + effort] : []), 'created_at: ' + createdAt];
  const list = groups.map(g => '- ' + g.section + ' · ' + asCode(g.keep) + ' ← ' + g.drop.map(asCode).join(', '));
  return '---\n' + front.join('\n') + '\n---\n\n```study-merge\n' + JSON.stringify({ groups }, null, 2) + '\n```\n\n' + heading(1, inline(field) + ' · merged') + (list.length ? '\n\n' + list.join('\n') : '') + '\n';
}

// The items of the book in order, once each: the lessons files in goal order, a repeated title, message or English name only where it first
// occurs. `ordered`: the files in book order. `items`: per section [{file, key, item}].
export function bookItems({ goal = { title: '', order: [] }, files }) {
  const rank = id => { const at = goal.order.indexOf(id); return at < 0 ? Infinity : at; };
  const ordered = [...files].sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id, 'en', { numeric: true }));
  const items = { lessons: [], errors: [], terms: [] }, seen = { lessons: new Set(), errors: new Set(), terms: new Set() };
  for (const file of ordered) for (const section of SECTIONS) for (const item of file.items[section]) {
    const key = KEYS[section](item);
    if (!seen[section].has(key)) { seen[section].add(key); items[section].push({ file: file.id, key, item }); }
  }
  return { ordered, items };
}

// What is left of a section's items under the stored groups. The decision is the verified `mergeKeeps`; this only reads the facts off the keys.
function surviving(section, entries, groups) {
  const mine = groups.filter(g => g.section === section);
  const keepers = new Set(mine.map(g => g.keep)), drops = new Map(), here = new Set(entries.map(e => e.key));
  for (const g of mine) for (const key of g.drop) if (!drops.has(key)) drops.set(key, g);
  const flags = mergeKeeps(entries.map(({ key }) => { const g = drops.get(key); return { drop: Boolean(g), keeper: keepers.has(key), keeperHere: Boolean(g) && here.has(g.keep), keeperDropped: Boolean(g) && drops.has(g.keep) }; }));
  return entries.filter((_, at) => flags[at]);
}

// How many items the groups leave out of the book (0 without groups).
export function countLeftOut({ goal, files, groups }) {
  const { items } = bookItems({ goal, files });
  return SECTIONS.reduce((sum, section) => sum + items[section].length - surviving(section, items[section], groups).length, 0);
}

// `files`: [{id, items}] from the lessons files. `titles`: id -> problem title. `groups`: the merge file's groups. Returns '' when no item survives.
export function composeBook({ field, goal = { title: '', order: [] }, files, titles = {}, groups = [] }) {
  const { ordered, items } = bookItems({ goal, files });
  const left = Object.fromEntries(SECTIONS.map(section => [section, surviving(section, items[section], groups)]));
  const sections = [];
  for (const file of ordered) {
    const lessons = left.lessons.filter(entry => entry.file === file.id);
    if (lessons.length) sections.push('## ' + inline(titles[file.id] || file.id) + '\n\n' + lessons.map(entry => lessonText(entry.item, 3)).join('\n\n'));
  }
  if (left.errors.length) sections.push('## ' + ERRORS + '\n\n' + left.errors.map(entry => errorText(entry.item, 3)).join('\n\n'));
  if (left.terms.length) sections.push('## ' + TERMS + '\n\n' + left.terms.map(entry => termText(entry.item)).join('\n'));
  return sections.length ? GENERATED + '\n\n# ' + inline(goal.title || field) + '\n\n' + sections.join('\n\n') + '\n' : '';
}

// The folder's lessons files, goal and titles as the book reads them. `extra`: {id, items} that stand in for (or add to) the lessons file of
// that id, used by a dry run.
export function bookParts({ root, field, safeRead, extra = [] }) {
  const { found, skipped } = readLessonsFiles({ root, field, safeRead });
  const files = [...found.filter(file => !extra.some(e => e.id === file.id)), ...extra];
  const dir = join(root, field), titles = {};
  for (const file of files) titles[file.id] = problemTitle(safeRead(join(dir, file.id + '.md')), '');
  return { field, goal: readGoal(safeRead(join(dir, 'GOAL.md'))), files, titles, skipped, groups: readMergeGroups(safeRead(join(dir, MERGE_FILE))) };
}

// The book as the folder holds it now. `groups` replaces the merge file's groups (a dry run of the merge).
export function bookOf({ root, field, safeRead, extra = [], groups }) {
  const { skipped, ...parts } = bookParts({ root, field, safeRead, extra });
  return { text: composeBook({ ...parts, groups: groups ?? parts.groups }), skipped };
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
