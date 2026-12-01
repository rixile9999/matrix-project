// Text helpers shared by the dated notes, the lessons files and the field book: how record and coach text is written into Markdown.
// Text from records is escaped so it renders literally in a Markdown preview; sync-notion.mjs reads the same escapes back.
export const dateOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Days as whole numbers (the verified rules compare them) and the date before a date.
export const dayNumber = date => { const [y, m, d] = date.split('-').map(Number); return Math.floor(Date.UTC(y, m - 1, d) / 86400000); };
export const previousDay = date => new Date((dayNumber(date) - 1) * 86400000).toISOString().slice(0, 10);

export const escapeMarkdown = text => String(text ?? '').replace(/[\\`*_{}\[\]<>#!|&~$]/g, '\\$&').replace(/\r?\n/g, ' ').replace(/^([-+])/, '\\$1').replace(/^(\d+)([.)])/, '$1\\$2');

// Escaped text that keeps its own inline code spans: coach text may quote `foldLeft` and should read as code.
export function inline(text) {
  return String(text ?? '').replace(/\r?\n/g, ' ').split(/(`[^`]+`)/).map((part, at) => (at % 2 ? part : escapeMarkdown(part))).join('').trim();
}
// A message as a code span when it can be one, else escaped.
export const asCode = text => { const value = String(text ?? '').replace(/\r?\n/g, ' ').trim(); return value && !value.includes('`') ? '`' + value + '`' : escapeMarkdown(value); };

// Equality of titles, messages and names: trimmed, runs of white space collapsed.
export const normalize = text => String(text ?? '').trim().replace(/\s+/g, ' ');

export const fenced = (text, lang = 'scala') => {
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map(match => match[0].length + 1)));
  return fence + lang + '\n' + text + '\n' + fence;
};

// Notion reads headings of two or three levels; anything deeper is a bold line.
export const heading = (level, text) => (level <= 3 ? '#'.repeat(level) + ' ' + text : '**' + text + '**');

// The title of a problem file: its first level-one heading after the front matter, else `fallback`.
export function problemTitle(markdown, fallback) {
  const body = String(markdown ?? '').replace(/^---\n[\s\S]*?\n---\n/, '');
  return /^# (.+)$/m.exec(body)?.[1].trim() || fallback;
}
