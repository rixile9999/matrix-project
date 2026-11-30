import { join } from 'node:path';
import { existsSync, lstatSync } from 'node:fs';
import { definesAny, requiredNames } from './note-examples.mjs';
import { dateOf, escapeMarkdown, inline, problemTitle } from './note-text.mjs';
import { noteEntry, noteHome, progressListed } from './verified.mjs';

// Boundary for the day's notes. A day's note holds three things: the lessons of a problem on the day they are written, one line per
// problem still in progress at a session's end, and the compact memorisation lines. Which event adds which of them is the verified
// `noteEntry` rule (shared/Server.scala); submissions, verdicts, questions and examples are in the log and the review files, not in notes.
// Text from records is escaped so it renders literally in a Markdown preview; sync-notion.mjs reads the same escapes back.
export { escapeMarkdown };
export const UNVERIFIED = '코치 설명 · Coach notes';
const FIELD = /^[-a-zA-Z0-9_]+$/;
const ID = /^p\d+(?:\.\d+)*$/;
const WORK = ['answered', 'asked', 'example', 'reviewed'];
const KINDS = { answered: 'submitted', reviewed: 'judged', asked: 'asked', example: 'example', drilled: 'drilled', recalled: 'recalled', 'session-ended': 'session-ended' };

const solved = (rows, row) => !row.proposal && rows.some(e => e.event === 'reviewed' && e.judge === 'tests' && e.verdict === 'pass' && e.field === row.field && e.id === row.id);
const nameOf = row => escapeMarkdown([row.field, row.id ?? row.set ?? row.note].filter(Boolean).join('/'));

// `lessonsBlock(row)`: the text of the lessons written for the problem of a passed `row` (the caller reads the lessons file).
export function createEntryBuilder({ root, safeRead, rows, lessonsBlock = () => '' }) {
  const inside = (field, id) => FIELD.test(field ?? '') && ID.test(id ?? '') && existsSync(join(root, field)) && !lstatSync(join(root, field)).isSymbolicLink();
  const problemFile = row => (inside(row.field, row.id) ? join(root, row.field, row.id + (row.proposal === true ? '.proposal' : '') + '.md') : '');
  // Names an unsolved problem asks the learner to write. A solved problem has none: nothing there is an answer to hide.
  const unsolvedNames = row => {
    const file = problemFile(row);
    return file && !solved(rows, row) && existsSync(file) ? requiredNames(safeRead(file)) : new Set();
  };

  // One line per problem worked on that day (up to the session's end) with no executed pass on record.
  function progress(row, upto) {
    const seen = rows.slice(0, upto ?? rows.length), day = dateOf(new Date(row.at)), worked = new Map();
    for (const e of seen) if (WORK.includes(e.event) && inside(e.field, e.id) && dateOf(new Date(e.at)) === day) { const id = String(e.id).split('.')[0]; worked.set(e.field + '/' + id, { field: e.field, id }); }
    const lines = [];
    for (const [key, { field, id }] of worked) {
      const passed = seen.some(e => e.event === 'reviewed' && e.judge === 'tests' && e.verdict === 'pass' && e.field === field && e.id === id && e.proposal !== true);
      if (!progressListed({ worked: true, passed })) continue;
      const file = join(root, field, id + '.md');
      lines.push('- 진행 중 · ' + inline(problemTitle(existsSync(file) ? safeRead(file) : '', key)));
    }
    return lines.join('\n');
  }
  const line = row => '### 오늘 · ' + nameOf(row) + '\n' + (row.event === 'drilled' ? '암기' : '노트 복습') + ' 기록 · 질문 ' + (Number.isFinite(row.asked) ? row.asked : '—') + '개 · 놓친 항목 ' + (Number.isFinite(row.missed) ? row.missed : '—') + '개\n';

  // The entry of one log event, or '' when the event adds none. `context.kind: 'lessons'` is the lessons of the problem a pass row names;
  // `context.upto` is how many log lines the session's end can see.
  function entry(row, context = {}) {
    const kind = context.kind ?? KINDS[row.event];
    if (!kind) return '';
    switch (noteEntry(kind)) {
      case 'line': return line(row);
      case 'progress': return progress(row, context.upto);
      case 'lessons': return lessonsBlock(row);
      default: return '';
    }
  }
  // Names the unsolved problems among `subset` ask the learner to write: code that defines one is an answer, wherever it appears.
  const unsolved = subset => { const names = new Set(); for (const row of subset) if (row.field && row.id) for (const name of unsolvedNames(row)) names.add(name); return names; };
  return { entry, unsolved };
}

// ---- the day's page: the canonical note, then the unverified material in one titled section ----
const OMITTED = '(생략 · 진행 중인 문제의 풀이 가능 코드 / omitted: answer to an unsolved problem)';

// A pending draft made ready for the page: no title line, headings one level down, and no code that would be an unsolved answer.
// Whether a block goes nowhere is asked of the verified rule; fences are the only structure read here.
export function prepareDraft(text, names = new Set()) {
  const out = [];
  let fence = '', block = [];
  for (const line of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (!fence) {
      const open = /^\s{0,3}(`{3,})\s*([A-Za-z0-9_+#.-]*)\s*$/.exec(line);
      if (open) { fence = open[1]; block = [line]; continue; }
      if (/^# /.test(line)) continue;
      const heading = /^(#{2,6}) (.*)$/.exec(line);
      out.push(heading ? (heading[1].length === 2 ? '### ' + heading[2] : '**' + heading[2] + '**') : line);
      continue;
    }
    block.push(line);
    if (new RegExp('^\\s{0,3}`{' + fence.length + ',}\\s*$').test(line)) {
      const code = block.slice(1, -1).join('\n');
      const hidden = noteHome({ kind: 'generated', unsolvedAnswer: definesAny(code, names), code: true, screened: false, checked: 0, ran: false, compiled: false, held: 0 }) === 'nowhere';
      out.push(hidden ? OMITTED : block.join('\n'));
      fence = '';
    }
  }
  if (fence) out.push(...block);
  return out.join('\n').trim();
}

export function composePage(canonical, drafts) {
  const body = drafts.filter(Boolean).join('\n\n');
  return body ? canonical.replace(/\s+$/, '') + '\n\n---\n\n## ' + UNVERIFIED + '\n\n> 미검증 생성 자료 · 복습과 암기에는 쓰지 않는다 / Generated and unverified; not used for recall\n\n' + body + '\n' : canonical;
}
