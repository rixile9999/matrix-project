// The merge of a field book: one coach call picks which items say the same thing, writes no text, and the server keeps the choice in
// `<field>/NOTES.merge.md`. Facts and effects are here; which groups are accepted, which items are left out and when it is due are the
// rules `acceptsMergeGroups` and `mergeKeeps` (verified) and `mergeIsDue` and `mergeIsWorthAsking` (plain, rules.mjs).
import { appendFileSync, existsSync, linkSync, lstatSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { askCoach, checkMerge } from './index.mjs';
import { MERGE_FILE, SECTIONS, bookItems, bookParts, composeBook, countLeftOut, isField, mergeFileText, readGoal, writeBook } from './book.mjs';
import { PROVIDERS } from './note-lessons.mjs';
import { isPass, lessonsPath, readRows, safeReader } from './lessons.mjs';
import { acceptsMergeGroups } from './verified.mjs';
import { mergeIsDue, mergeIsWorthAsking } from './rules.mjs';

const fail = message => { throw new Error(message); };
const LETTER = { lessons: 'L', errors: 'E', terms: 'T' }, SECTION = { L: 'lessons', E: 'errors', T: 'terms' };
const LINE = { lessons: item => item.title, errors: item => item.message + ' — ' + item.meaning, terms: item => item.name + ' (' + item.english + ') — ' + item.definition };
const LINE_LIMIT = 300, BUDGET = 28000;
const clip = text => (text.length > LINE_LIMIT ? text.slice(0, LINE_LIMIT - 1) + '…' : text);

// The facts of `mergeIsDue` for one field: per criterion of its goal, an executed pass of the problem and its lessons file.
export function mergeFacts({ root, field, rows, safeRead = safeReader() }) {
  const order = readGoal(safeRead(join(root, field, 'GOAL.md'))).order;
  return {
    met: order.map(id => rows.some(row => row.field === field && row.id === id && row.proposal !== true && isPass(row))),
    lessons: order.map(id => existsSync(lessonsPath(root, field, id))),
    hasMerge: existsSync(join(root, field, MERGE_FILE))
  };
}
export const fieldProvider = (rows, field) => [...rows].reverse().find(row => row.field === field && PROVIDERS.includes(row.provider))?.provider ?? 'codex';

// The items as the coach sees them: numbered per section in book order, one line each. A book too long for one request is cut; only a
// numbered item can be named. `offered`: per section the entries in number order.
export function offerOf(items) {
  const offered = { lessons: [], errors: [], terms: [] }, lines = [];
  let size = 0;
  for (const section of SECTIONS) for (const entry of items[section]) {
    const line = LETTER[section] + (offered[section].length + 1) + ' ' + clip(LINE[section](entry.item));
    if (size + line.length + 1 > BUDGET) break;
    offered[section].push(entry); lines.push(line); size += line.length + 1;
  }
  return { offered, text: lines.join('\n') };
}

// A name of the reply as {section, number}, or null.
const refOf = text => { const match = /^([LET])(\d{1,4})$/.exec(String(text).trim().toUpperCase()); return match ? { section: SECTION[match[1]], number: Number(match[2]) } : null; };

// Why a group was not accepted, for the person reading the command's output. The verdict itself is the verified rule; this only explains it.
function reasonOf({ keep, drops }, count, taken) {
  if (keep < 1 || keep > count) return 'the keeper names no item';
  if (!drops.length) return 'it drops nothing';
  if (drops.some(n => n < 1 || n > count)) return 'a drop names no item of the keeper\'s section';
  if (drops.includes(keep)) return 'the keeper is among its drops';
  if (new Set(drops).size < drops.length) return 'a drop is listed twice';
  if (taken.has(keep) || drops.some(n => taken.has(n))) return 'an item is already in an earlier group';
  return 'rejected';
}

// Judges the reply's groups. Each is turned into facts (numbers of the keeper's section; a number that names nothing there is 0) and the
// verified rule decides, in reply order, per section.
export function judgeGroups(merge, counts) {
  const facts = merge.map(group => {
    const keep = refOf(group.keep);
    return { section: keep?.section ?? null, keep: keep?.number ?? 0, drops: group.drop.map(name => { const ref = refOf(name); return ref && ref.section === keep?.section ? ref.number : 0; }) };
  });
  const verdict = new Array(facts.length).fill(false), taken = {}, why = new Array(facts.length).fill('');
  for (const section of [...SECTIONS, null]) {
    const at = facts.map((fact, i) => i).filter(i => facts[i].section === section);
    if (!at.length) continue;
    const count = section ? counts[section] : 0;
    const flags = acceptsMergeGroups({ count, groups: at.map(i => ({ keep: facts[i].keep, drops: facts[i].drops })) });
    const used = taken[section] = new Set();
    at.forEach((i, k) => {
      verdict[i] = flags[k];
      if (flags[k]) { used.add(facts[i].keep); facts[i].drops.forEach(n => used.add(n)); } else why[i] = reasonOf(facts[i], count, used);
    });
  }
  return facts.map((fact, i) => ({ ...fact, accepted: verdict[i], why: why[i] }));
}

// Section 1-3 for one field: asks (when there is anything to choose from), judges, and builds the file text. `dryRun` writes nothing. Throws
// before writing anything if the coach is unavailable, so the caller may retry later.
export async function produceMerge({ root, field, generate = askCoach, signal, now = () => new Date(), provider, model = '', effort = '', dryRun = false, safeRead = safeReader() }) {
  if (!isField(field)) fail('Not a field name: ' + field);
  const dir = join(root, field), path = join(dir, MERGE_FILE);
  if (!existsSync(dir) || lstatSync(dir).isSymbolicLink()) fail(field + ' does not exist');
  if (!dryRun && existsSync(path)) fail(field + '/' + MERGE_FILE + ' already exists: the book is merged once; delete it to start over');
  const parts = bookParts({ root, field, safeRead });
  const { items } = bookItems(parts);
  const { offered, text } = offerOf(items);
  const counts = { lessons: offered.lessons.length, errors: offered.errors.length, terms: offered.terms.length };
  const chosen = provider ?? fieldProvider(readRows(root, safeRead), field);
  const asked = mergeIsWorthAsking(counts);
  const reply = asked ? await generate({ provider: chosen, model, effort, action: 'merge', problem: text }, { signal }) : { merge: [] };
  const merge = checkMerge(reply.merge);
  const judged = judgeGroups(merge, counts);
  const keyOf = (section, number) => offered[section][number - 1].key;
  const proposals = merge.map((group, i) => {
    const j = judged[i];
    return { keep: group.keep, drop: group.drop, accepted: j.accepted, why: j.why, section: j.section, text: j.section && j.keep >= 1 && j.keep <= counts[j.section] ? clip(LINE[j.section](offered[j.section][j.keep - 1].item)) : '', dropTexts: j.section ? j.drops.map(n => (n >= 1 && n <= counts[j.section] ? clip(LINE[j.section](offered[j.section][n - 1].item)) : '')) : [] };
  });
  const groups = judged.flatMap(j => (j.accepted ? [{ section: j.section, keep: keyOf(j.section, j.keep), drop: j.drops.map(n => keyOf(j.section, n)) }] : []));
  const createdAt = now().toISOString(), used = reply.provider ?? chosen;
  const result = { field, provider: used, asked, counts, proposals, groups, merged: countLeftOut({ goal: parts.goal, files: parts.files, groups }), written: false, book: composeBook({ ...parts, groups }), file: mergeFileText({ field, provider: used, model: reply.model ?? model, effort: reply.effort ?? effort, createdAt, groups }) };
  if (dryRun) return result;
  // Exclusive and atomic: the file appears whole or not at all, and an existing one is never replaced.
  const temp = path + '.' + randomUUID() + '.tmp';
  try { writeFileSync(temp, result.file, { flag: 'wx', mode: 0o644 }); linkSync(temp, path); } finally { if (existsSync(temp)) unlinkSync(temp); }
  appendFileSync(join(root, 'log.jsonl'), JSON.stringify({ at: createdAt, field, id: null, parent: null, depth: null, event: 'noted', provider: used, merged: result.merged }) + '\n');
  result.written = true;
  // The merge is kept even if the book cannot be written (for instance a NOTES.md that is not ours); the caller is told.
  try { result.book = writeBook({ root, field, safeRead }).text; } catch (error) { result.book = ''; result.bookError = error.message; }
  return result;
}
export function describeMerge(result, { dry }) {
  const out = [`${result.field} · ${result.provider} · ${result.counts.lessons} lessons, ${result.counts.errors} errors, ${result.counts.terms} terms${result.asked ? '' : ' (nothing to choose from: the coach was not asked)'}`];
  for (const p of result.proposals) {
    out.push((p.accepted ? '  accepted  ' : '  rejected  ') + p.keep + ' ← ' + p.drop.join(', ') + (p.accepted ? '' : ' — ' + p.why));
    out.push('            keep  ' + (p.text || '(no such item)'));
    p.drop.forEach((name, i) => out.push('            drop  ' + name + ' ' + (p.dropTexts[i] || '(no such item)')));
  }
  out.push(`${result.proposals.length} proposed · ${result.groups.length} accepted · ${result.merged} left out of the book`);
  if (dry) out.push('', '--- ' + result.field + '/' + MERGE_FILE + ' (not written) ---', result.file, '--- ' + result.field + '/NOTES.md (not written) ---', result.book || '(no book: nothing survived)');
  else out.push('wrote ' + result.field + '/' + MERGE_FILE + (result.book ? ' and ' + result.field + '/NOTES.md' : '') + (result.bookError ? '\nbook not written: ' + result.bookError : ''));
  return out.join('\n');
}
