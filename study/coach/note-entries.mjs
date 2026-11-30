import { join } from 'node:path';
import { existsSync, lstatSync } from 'node:fs';
import { reviewOutput } from './grade.mjs';
import { codeBlocks, definesAny, requiredNames, verifyExample } from './note-examples.mjs';
import { noteHome } from './verified.mjs';

// Boundary for the day's notes: it reads the records behind each log event (review files, chat, example files) and writes the entry text.
// The decision where material goes is the verified `noteHome` rule (shared/Server.scala). Entries follow the README note shape.
// Text from records is escaped so it renders literally in a Markdown preview; sync-notion.mjs reads the same escapes back.
export const escapeMarkdown = text => String(text ?? '').replace(/[\\`*_{}\[\]<>#!|&~$]/g, '\\$&').replace(/\r?\n/g, ' ').replace(/^([-+])/, '\\$1').replace(/^(\d+)([.)])/, '$1\\$2');
export const UNVERIFIED = '코치 설명 · Coach notes';
const FIELD = /^[-a-zA-Z0-9_]+$/;
const ID = /^p\d+(?:\.\d+)*$/;
const QUESTION_LIMIT = 600;
const EXAMPLES_PER_ENTRY = 3;
const OUTPUT_LINES = 8;
const LINE_LIMIT = 200;
const dir = '[-a-zA-Z0-9_]+', stem = 'p\\d+(?:\\.\\d+)*(?:\\.proposal)?';
const ANSWER_PATH = new RegExp('^(' + dir + '/' + stem + ')\\.answer(\\d*)\\.md$');
const EXAMPLE_PATH = new RegExp('^' + dir + '/' + stem + '\\.example\\d*\\.md$');
const clip = text => String(text).trim().slice(0, LINE_LIMIT);

export function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const total = Math.round(ms / 1000), minutes = Math.floor(total / 60), seconds = total % 60;
  return minutes ? minutes + 'm' + (seconds ? String(seconds).padStart(2, '0') + 's' : '') : seconds + 's';
}
const fenced = (text, lang = 'text') => {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(match => match[0].length + 1)));
  return fence + lang + '\n' + text + '\n' + fence;
};

// The decisive lines of an executed output: the failing case names, or else the first compile-error block. Bounded.
export function decisiveLines(output) {
  const lines = String(output ?? '').split('\n').map(line => line.trimEnd());
  const failing = lines.filter(line => /^FAIL\b/.test(line));
  if (failing.length) {
    const shown = failing.slice(0, 5).map(clip);
    return failing.length > 5 ? [...shown, '… +' + (failing.length - 5)] : shown;
  }
  const start = lines.findIndex(line => /^\[error\]/.test(line));
  if (start < 0) return [];
  const block = [];
  for (let i = start; i < lines.length && block.length < OUTPUT_LINES && /^\[error\]/.test(lines[i]); i++) {
    if (i > start && /^\[error\]\s+\S+:\d+:\d+\s*$/.test(lines[i])) break;
    block.push(clip(lines[i]));
  }
  return block;
}

// What the learner's tests-judged submission looked like: the log's `answered` line for this attempt, if any.
const attemptOf = answer => Number(ANSWER_PATH.exec(answer ?? '')?.[2] || 1);
const sameProblem = (a, b) => a.field === b.field && a.id === b.id && Boolean(a.proposal) === Boolean(b.proposal);
function answeredFor(rows, review) {
  const earlier = rows.filter(row => row.event === 'answered' && sameProblem(row, review) && row.at <= review.at);
  return earlier.find(row => row.attempt === attemptOf(review.answer)) ?? earlier.at(-1) ?? null;
}
const hasExecutedReview = (rows, answered) => rows.some(row => row.event === 'reviewed' && row.judge === 'tests' && sameProblem(row, answered) && row.at >= answered.at && attemptOf(row.answer) === (answered.attempt ?? 1));

function timing(answered) {
  if (!answered) return '';
  const work = duration(answered.workMs), limit = duration(answered.limitMs);
  return work && limit ? work + ' / ' + limit + (answered.overLimit ? ' 초과' : '') : work;
}
const helpOf = answered => (answered?.help ? 'help ' + escapeMarkdown(answered.help) : '');

const solved = (rows, row) => !row.proposal && rows.some(e => e.event === 'reviewed' && e.judge === 'tests' && e.verdict === 'pass' && e.field === row.field && e.id === row.id);
const nameOf = row => escapeMarkdown([row.field, row.id ?? row.set ?? row.note].filter(Boolean).join('/'));

export function createEntryBuilder({ root, safeRead, rows, run, executables, signal }) {
  const inside = (field, id) => FIELD.test(field ?? '') && ID.test(id ?? '') && existsSync(join(root, field)) && !lstatSync(join(root, field)).isSymbolicLink();
  const problemFile = row => (inside(row.field, row.id) ? join(root, row.field, row.id + (row.proposal === true ? '.proposal' : '') + '.md') : '');
  // Names an unsolved problem asks the learner to write. A solved problem has none: nothing there is an answer to hide.
  const unsolvedNames = row => {
    const file = problemFile(row);
    return file && !solved(rows, row) && existsSync(file) ? requiredNames(safeRead(file)) : new Set();
  };
  const homeOf = (kind = 'logged') => noteHome({ kind, unsolvedAnswer: false, code: false, screened: false, checked: 0, ran: false, compiled: false, held: 0 });

  async function verifiedBlocks(markdown, row) {
    const names = unsolvedNames(row), shown = [];
    for (const code of codeBlocks(markdown).slice(0, EXAMPLES_PER_ENTRY)) {
      signal?.throwIfAborted();
      const result = await verifyExample(code, { unsolvedNames: names, run, executables, signal });
      if (result.place === 'canonical') shown.push(code.trim());
    }
    return shown;
  }
  const executedMark = blocks => blocks.map(code => '실행 확인 · executed\n\n' + fenced(code, 'scala')).join('\n\n');

  // The coach's recorded reply to the question logged at `row.at`.
  function reply(row) {
    if (!inside(row.field, row.id)) return '';
    const file = join(root, row.field, row.id + (row.proposal === true ? '.proposal' : '') + '.chat.md');
    if (!existsSync(file)) return '';
    const section = safeRead(file).split(/^## /m).find(part => part.startsWith(row.at + ' '));
    const coach = section?.split(/^### Coach\n/m)[1] ?? '';
    return coach.split(/\n<!-- study:feedback /)[0];
  }

  function executed(row) {
    const answered = answeredFor(rows, row), name = nameOf(row), verdict = String(row.verdict);
    const match = ANSWER_PATH.exec(row.answer ?? '');
    let output = '';
    if (match && inside(row.field, row.id) && match[1].startsWith(row.field + '/')) {
      const file = join(root, match[1] + '.review' + match[2] + '.md');
      const text = existsSync(file) ? safeRead(file) : '';
      if (/^judge: tests$/m.test(text) && new RegExp('^verdict: ' + verdict + '$', 'm').test(text)) output = reviewOutput(text);
    }
    const counts = Number.isFinite(row.passed) && Number.isFinite(row.total) ? row.passed + '/' + row.total : '';
    const compile = verdict === 'fail' && !counts ? '컴파일 오류' : '';
    const lines = ['fail', 'partial'].includes(verdict) ? decisiveLines(output) : [];
    const head = [escapeMarkdown(verdict), counts, compile, timing(answered), helpOf(answered)].filter(Boolean).join(' · ');
    return '### ' + (['fail', 'partial'].includes(verdict) ? '틀린 것' : '오늘') + ' · ' + name + '\n' + head + '\n' + (lines.length ? '\n' + fenced(lines.join('\n')) + '\n' : '');
  }

  // One entry per log event, or '' when the event is folded into another entry.
  async function entry(row) {
    const name = nameOf(row);
    if (homeOf('logged') !== 'canonical') return '';
    if (row.event === 'reviewed' && row.judge === 'tests') return homeOf('executed') === 'canonical' ? executed(row) : '';
    if (row.event === 'reviewed') return '### ' + (['fail', 'partial'].includes(row.verdict) ? '틀린 것' : '오늘') + ' · ' + name + '\n판정 ' + escapeMarkdown(row.verdict) + ' · 원인 ' + escapeMarkdown(row.cause ?? 'unknown') + (row.gap ? ' · 빈 곳 ' + escapeMarkdown(row.gap) : '') + '\n';
    if (row.event === 'answered') {
      if (hasExecutedReview(rows, row)) return '';
      return '### 오늘 · ' + name + '\n제출' + [timing(row), helpOf(row)].filter(Boolean).map(part => ' · ' + part).join('') + '\n';
    }
    if (row.event === 'asked') {
      const blocks = await verifiedBlocks(reply(row), row);
      return '### 물은 것 · ' + name + '\n> ' + escapeMarkdown(String(row.question ?? '').slice(0, QUESTION_LIMIT)) + '\n' + (blocks.length ? '\n' + executedMark(blocks) + '\n' : '');
    }
    if (row.event === 'example') {
      const path = typeof row.path === 'string' && EXAMPLE_PATH.test(row.path) && inside(row.field, row.id) && existsSync(join(root, row.path)) ? row.path : '';
      const blocks = path ? await verifiedBlocks(safeRead(join(root, path)).replace(/^---\n[\s\S]*?\n---\n/, ''), row) : [];
      const label = row.kind === 'fact' ? '문법 예제' + (row.gap ? ' · ' + escapeMarkdown(row.gap) : '') : '예제 저장';
      return '### 오늘 · ' + name + '\n' + label + ' · ' + escapeMarkdown(row.path ?? '') + (blocks.length ? '\n\n' + executedMark(blocks) : ' · 검증 대기') + '\n';
    }
    return '### 오늘 · ' + name + '\n' + (row.event === 'drilled' ? '암기' : '노트 복습') + ' 기록 · 질문 ' + (Number.isFinite(row.asked) ? row.asked : '—') + '개 · 놓친 항목 ' + (Number.isFinite(row.missed) ? row.missed : '—') + '개\n';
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
