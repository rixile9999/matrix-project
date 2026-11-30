// Card set files: parsing and `needs` resolution. Pure.
const FORMATS = ['code', 'text'];

// Front matter -> plain object of strings (`# comment` tails and quotes removed); `needs` becomes an array
const parseHeader = (lines) => {
	const out = {};
	for (const l of lines) {
		const m = /^([A-Za-z_]\w*):\s*(.*?)\s*$/.exec(l);
		if (!m) continue;
		const v = m[2].replace(/(^|\s+)#.*$/, '').trim();
		if (m[1] === 'needs') { const a = /^\[(.*)\]$/.exec(v); out.needs = (a ? a[1] : v).split(',').map((s) => s.trim().replace(/^(['"])(.*)\1$/, '$2')).filter(Boolean); }
		else out[m[1]] = v.replace(/^(['"])(.*)\1$/, '$2');
	}
	return out;
};

// parseSet(text, { id, fallbackId }) -> { id, needs, lang, format, cards: [{ n, title, prompt, code }] }
// id: the caller's `id`, else header `id`, else header `chunk`, else `fallbackId`.
// Cards: `### <n> <title>`, optional `> ` prompt lines, first fenced block. `### ~n` (retired) is skipped.
export const parseSet = (text, { id, fallbackId = '' } = {}) => {
	const lines = String(text).split('\n');
	let head = {}, i = 0;
	if (lines[0]?.trim() === '---') {
		const end = lines.findIndex((l, k) => k > 0 && l.trim() === '---');
		if (end > 0) { head = parseHeader(lines.slice(1, end)); i = end + 1; }
	}
	const cards = [];
	let cur = null, promptOpen = false;
	for (; i < lines.length; i++) {
		const h = /^###\s+(.*)$/.exec(lines[i]);
		if (h) {
			const m = /^(\d+)\s+(.*)$/.exec(h[1]);
			cur = m ? { n: +m[1], title: m[2].trim(), prompt: [], code: null } : null;
			if (cur) cards.push(cur);
			promptOpen = Boolean(cur);
			continue;
		}
		if (promptOpen) {
			const q = /^>\s?(.*)$/.exec(lines[i]);
			if (q) { cur.prompt.push(q[1].trim()); continue; }
			if (lines[i].trim()) promptOpen = false;
		}
		const f = /^(`{3,})/.exec(lines[i]);
		if (!f) continue;
		const body = [], close = new RegExp(`^${f[1]}\`*\\s*$`);
		for (i++; i < lines.length && !close.test(lines[i]); i++) body.push(lines[i]);
		if (cur && cur.code === null) cur.code = body.join('\n');
	}
	return {
		id: id ?? (head.id || head.chunk || fallbackId), needs: head.needs ?? [], lang: head.lang ?? '',
		format: FORMATS.includes(head.format) ? head.format : 'code',
		cards: cards.filter((c) => c.code !== null).map((c) => ({ n: c.n, title: c.title, prompt: c.prompt.filter(Boolean).join(' '), code: c.code }))
	};
};

const dirOf = (id) => id.slice(0, Math.max(0, id.lastIndexOf('/')));

// Which set does a `needs` item point at? Same id, or an id ending in `/<item>` under the same parent path. Unknown items drop out.
export const resolveNeeds = (sets) => {
	const ids = sets.map((s) => s.id);
	return new Map(sets.map((s) => [s.id, s.needs.flatMap((n) => {
		const hit = ids.find((o) => o !== s.id && (o === n || (o.endsWith(`/${n}`) && dirOf(o) === dirOf(s.id))));
		return hit === undefined ? [] : [hit];
	})]));
};

// Card id -> { ...card, id, set, format, lang } over every live card of every set
export const cardIndex = (sets) => new Map(sets.flatMap((s) => s.cards.map((c) => [`${s.id}.${c.n}`, { ...c, id: `${s.id}.${c.n}`, set: s.id, format: s.format, lang: s.lang }])));

// Select known sets and their transitive prerequisites, preserving catalogue order.
// null means the whole catalogue; [] means no sets. Unknown IDs are rejected.
export const selectSets = (sets, ids = null) => {
  if (ids === null) return { value: sets };
  const known = new Set(sets.map(s => s.id));
  if (ids.some(id => !known.has(id))) return { error: 'Unknown card set' };
  const selected = new Set(ids), needs = resolveNeeds(sets);
  const visit = id => { for (const dep of needs.get(id) ?? []) if (!selected.has(dep)) { selected.add(dep); visit(dep); } };
  for (const id of ids) visit(id);
  return { value: sets.filter(s => selected.has(s.id)) };
};
