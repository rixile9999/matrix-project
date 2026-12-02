// Book reader: boundary only (fetch, DOM, storage). Decisions are the small pure functions below and in run.js (predict, then run).
import { pairBlocks, view } from './run.mjs';

const STR = {
	recall: ['암기', 'Recall'], learn: ['학습', 'Learn'], contents: ['목차', 'Contents'], prev: ['이전', 'Prev'], next: ['다음', 'Next'],
	lang: ['English', '한국어'], title: ['교본', 'Book'], empty: ['책이 없습니다', 'No books'], fail: ['불러오지 못했습니다', 'Could not load']
};
const lang = () => (localStorage.getItem('drill-language') === 'ko' ? 'ko' : 'en');
const t = (k) => STR[k][lang() === 'ko' ? 0 : 1];

// '#fp/ch02' -> {book, chapter}; unknown or malformed -> null
export const parseHash = (hash) => { const m = /^#([a-z0-9-]+)\/(ch\d\d|prologue|epilogue)$/.exec(hash); return m ? { book: m[1], chapter: m[2] } : null; };
// Where to open: the hash if it names a real chapter, else the last one read, else the first chapter.
export const pick = (books, hash, last) => {
	const has = (r) => r && books.find((b) => b.id === r.book)?.chapters.some((c) => c.id === r.chapter);
	const h = parseHash(hash), l = parseHash(`#${last ?? ''}`);
	if (has(h)) return h;
	if (has(l)) return l;
	const b = books[0];
	return b?.chapters[0] ? { book: b.id, chapter: b.chapters[0].id } : null;
};
// Where a chapter's link goes: ../../<field>/pNNN.md -> /learn?problem=…, chNN.md -> #book/chNN, otherwise unchanged
export const rewriteHref = (href, book) => {
	let m = /^\.\.\/\.\.\/([-\w]+\/p\d+(?:\.\d+)*\.md)$/.exec(href);
	if (m) return `/learn?problem=${m[1]}`;
	m = /^(?:\.\/)?(ch\d\d|prologue|epilogue)\.md$/.exec(href);
	if (m) return `#${book}/${m[1]}`;
	return href;
};
export const rewriteSrc = (src, book) => { const m = /^(?:\.\/)?figures\/([a-z0-9-]+\.svg)$/.exec(src); return m ? `/book/${book}/figures/${m[1]}` : src; };

const $ = (id) => document.getElementById(id);
let books = [], current = null;
const md = window.markdownit({ html: false, linkify: false });

// Runnable blocks and their expected-result blocks keep the default rendering inside a marked wrapper; enhance() takes it from there.
const baseFence = md.renderer.rules.fence;
md.renderer.rules.fence = (toks, i, options, env, self) => {
	const html = baseFence(toks, i, options, env, self), m = toks[i].meta;
	if (m?.run != null) return `<div class="runslot" data-run="${m.run}">${html}</div>\n`;
	if (m?.expect != null) return `<div class="expectslot" data-run="${m.expect}" data-kind="${m.kind}">${html}</div>\n`;
	return html;
};

const renderMd = (text, book) => {
	const env = {};
	const tokens = md.parse(text, env);
	pairBlocks(tokens).forEach((p, n) => {
		tokens[p.code].meta = { run: n };
		if (p.expected !== null) tokens[p.expected].meta = { expect: n, kind: p.kind };
	});
	const walk = (list) => list.forEach((tok) => {
		if (tok.type === 'link_open') tok.attrSet('href', rewriteHref(tok.attrGet('href') ?? '', book));
		if (tok.type === 'image') tok.attrSet('src', rewriteSrc(tok.attrGet('src') ?? '', book));
		if (tok.children) walk(tok.children);
	});
	walk(tokens);
	return md.renderer.render(tokens, md.options, env);
};

const labels = () => {
	document.documentElement.lang = lang();
	$('menu').textContent = t('contents'); $('to-recall').textContent = t('recall'); $('to-learn').textContent = t('learn');
	$('lang').textContent = t('lang'); document.title = t('title');
};

const toc = () => {
	const b = books.find((x) => x.id === current?.book);
	$('toc').replaceChildren();
	if (!b) return;
	const h = document.createElement('div'); h.className = 'book'; h.textContent = b.title; $('toc').append(h);
	for (const c of b.chapters) {
		const a = document.createElement('a'); a.href = `#${b.id}/${c.id}`; a.textContent = c.title;
		if (c.id === current.chapter) a.setAttribute('aria-current', 'page');
		$('toc').append(a);
	}
};

const pager = () => {
	const b = books.find((x) => x.id === current.book), i = b.chapters.findIndex((c) => c.id === current.chapter);
	const link = (c, cls, key) => {
		if (!c) return '';
		const a = document.createElement('a'); a.className = cls; a.href = `#${b.id}/${c.id}`;
		const s = document.createElement('small'); s.textContent = t(key);
		a.append(s, c.title); return a;
	};
	$('pager').replaceChildren(...[link(b.chapters[i - 1], 'prev', 'prev'), link(b.chapters[i + 1], 'next', 'next')].filter(Boolean));
};

// ---- Predict, then run. Everything lives in memory for this page: nothing is stored, nothing is sent except the code to run.
const tx = (ko, en) => (lang() === 'ko' ? ko : en);
let bound = [], pageCtl = new AbortController();
// A binding re-writes its element's text for the current language. Result boxes are thrown away, so theirs go with them; `keep` is for the long-lived parts.
const bind = (el, set, keep = false) => { set(); bound.push({ el, set, keep }); return el; };
const relabel = () => { bound = bound.filter((b) => b.keep || b.el.isConnected); bound.forEach((b) => b.set()); };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const button = (cls, text) => { const b = el('button', cls, text); b.type = 'button'; return b; };
const NOTICE = { timeout: ['10초 제한', '10 s limit'], busy: ['다른 실행이 진행 중입니다', 'another run is in progress'], fail: ['실행하지 못했습니다', 'could not run'] };
const fit = (ta) => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight + ta.offsetHeight - ta.clientHeight}px`; };
const textOf = (slot) => (slot.querySelector('code')?.textContent ?? '').replace(/\n$/, '');

const lineBox = (lines) => { const pre = el('pre', 'out'); if (lines.length) pre.textContent = lines.join('\n'); else bind(pre, () => { pre.textContent = tx('(출력 없음)', '(no output)'); pre.classList.add('quiet'); }); return pre; };
const guessBox = (guess) => { const g = el('div', 'gside'); g.append(el('div', 'tag', 'GUESS'), el('pre', 'out', guess)); return g; };
const cmpTable = (cmp) => {
	const table = el('table', 'cmp');
	for (const r of cmp.rows) {
		const tr = el('tr'); tr.dataset.ok = r.ok ? '1' : '0';
		const mark = el('td', 'mark'); mark.append(el('span', null, r.ok ? '✓' : '✗'));
		const hid = el('span', 'sr'); bind(hid, () => { hid.textContent = r.ok ? tx('일치', 'match') : tx('불일치', 'mismatch'); }); mark.append(hid);
		tr.append(mark, el('td', 'act', r.actual ?? '—'), el('td', r.ok ? 'gs' : 'gs miss', r.guess ?? '—'));
		table.append(tr);
	}
	return table;
};
const head = (tag, score) => { const h = el('div', 'rhead'); h.append(el('span', 'tag', tag)); if (score) h.append(el('span', 'score', score)); return h; };
const notice = (key) => { const p = el('p', 'note'); bind(p, () => { p.textContent = tx(...NOTICE[key]); }); return p; };

// The result box for one `view()` decision. `bookPre` is the book's own expected block, kept as it was for Reveal.
const resultBox = (v, bookPre) => {
	const box = el('div', 'runres'); box.dataset.kind = v.kind; box.setAttribute('role', 'status');
	if (v.kind === 'notice') { box.append(notice(v.key)); return box; }
	if (v.kind === 'book') {
		if (v.cmp) { box.append(head('EXPECTED', `${v.cmp.k} / ${v.cmp.n}`), cmpTable(v.cmp)); return box; }
		const wrap = el('div', 'beside'); wrap.append(bookPre); if (v.guess) wrap.append(guessBox(v.guess)); return wrap;
	}
	const hasSide = v.guess != null;
	if (v.kind === 'match' || v.kind === 'mismatch') box.append(head('OUTPUT', `${v.cmp.k} / ${v.cmp.n}`), cmpTable(v.cmp));
	else if (v.kind === 'edited') box.append(head('OUTPUT · EDITED'), lineBox(v.lines));
	else if (v.kind === 'error') box.append(head(v.title), lineBox(v.lines));
	else box.append(head('OUTPUT'), lineBox(v.lines));
	if (hasSide) { const wrap = el('div', 'beside'); wrap.append(box, guessBox(v.guess)); return wrap; }
	return box;
};

const makeRunner = (slot, exp) => {
	const orig = textOf(slot), bookPre = exp?.querySelector('pre') ?? null;
	const expected = exp ? { kind: exp.dataset.kind, text: textOf(exp) } : null;
	const st = { code: orig, guess: '', phase: 'veiled', result: null, ranEdited: false, ctl: null, timer: 0 };

	const ta = el('textarea', 'runcode'); ta.value = orig; ta.spellcheck = false; ta.wrap = 'off'; ta.rows = orig.split('\n').length;
	bind(ta, () => ta.setAttribute('aria-label', tx('실행할 코드', 'Code to run')), true);
	const pill = el('span', 'pill', 'edited'), reset = button('reset', 'Reset'), go = button('go solid', '▶ Run');
	pill.hidden = reset.hidden = true;
	const bar = el('div', 'runbar'); bar.append(pill, reset, go);
	slot.replaceChildren(bar, ta);

	const out = exp ?? el('div', 'expectslot free');
	if (!exp) { out.hidden = true; slot.after(out); }
	const veil = el('div', 'veil');
	const gta = el('textarea', 'guess'); gta.placeholder = '…'; gta.rows = 3; gta.spellcheck = false; gta.wrap = 'off';
	bind(gta, () => gta.setAttribute('aria-label', tx('예상 출력', 'Predicted output')), true);
	const status = el('span', 'status'), reveal = button('reveal', 'Reveal'), go2 = button('go solid', '▶ Run');
	const hd = el('div', 'rhead'); const lab = el('label', 'tag', 'GUESS'); gta.id = `guess-${Math.random().toString(36).slice(2, 8)}`; lab.htmlFor = gta.id; hd.append(lab, status);
	const btns = el('div', 'veilbtns'); btns.append(reveal, go2);
	veil.append(hd, gta, btns);

	const edited = () => ta.value !== orig;
	const paintBar = () => { reset.hidden = pill.hidden = !edited(); };
	const paint = () => {
		paintBar();
		const busy = st.phase === 'running';
		for (const b of [go, go2, reveal, reset]) b.disabled = busy;
		ta.readOnly = gta.readOnly = busy;
		if (!exp) out.hidden = st.phase === 'veiled';
		if (st.phase === 'veiled') { if (exp) out.replaceChildren(veil); }
		else if (st.phase === 'running') {
			if (exp) out.replaceChildren(veil); else { const box = el('div', 'runres'); box.append(el('p', 'note')); out.replaceChildren(box); }
		} else out.replaceChildren(resultBox(view({ phase: st.phase, edited: st.ranEdited, expected, guess: st.guess, result: st.result }), bookPre));
		if (st.phase !== 'running') status.textContent = '';
	};
	const tick = () => {
		const s = Math.floor((Date.now() - st.t0) / 1000), msg = `${tx('실행 중…', 'running…')} ${s}s`;
		status.textContent = msg; const note = out.querySelector('.runres .note'); if (note) note.textContent = msg;
	};
	const run = async () => {
		if (st.phase === 'running') return;
		st.guess = gta.value; st.code = ta.value; st.ranEdited = edited(); st.phase = 'running'; st.t0 = Date.now();
		st.ctl = new AbortController(); pageCtl.signal.addEventListener('abort', () => st.ctl.abort(), { once: true });
		paint(); tick(); st.timer = setInterval(tick, 250);
		try {
			const r = await fetch('/api/book/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: st.code }), signal: st.ctl.signal });
			const data = await r.json().catch(() => null);
			st.result = data && typeof data.state === 'string' && (r.ok || r.status === 429) ? data : { state: 'fail' };
		} catch { if (st.ctl.signal.aborted) { clearInterval(st.timer); return; } st.result = { state: 'fail' }; }
		clearInterval(st.timer);
		if (!slot.isConnected) return;
		st.phase = 'done'; paint(); relabel();
	};
	const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); run(); } };
	ta.addEventListener('keydown', onKey); gta.addEventListener('keydown', onKey);
	ta.addEventListener('input', () => { fit(ta); paintBar(); });
	gta.addEventListener('input', () => { fit(gta); st.guess = gta.value; });
	go.onclick = go2.onclick = run;
	reveal.onclick = () => { if (st.phase === 'running') return; st.guess = gta.value; st.phase = 'revealed'; paint(); relabel(); };
	reset.onclick = () => { if (st.phase === 'running') return; ta.value = orig; st.code = orig; fit(ta); st.phase = 'veiled'; paint(); ta.focus(); };
	paint(); fit(ta);
	if (exp) { exp.replaceChildren(veil); fit(gta); }
};

const enhance = (root) => {
	bound = []; pageCtl.abort(); pageCtl = new AbortController();
	for (const slot of root.querySelectorAll('.runslot')) makeRunner(slot, root.querySelector(`.expectslot[data-run="${slot.dataset.run}"]`));
};

let seq = 0;
const open = async () => {
	const mine = ++seq;
	toc(); labels();
	if (!current) { $('chapter').innerHTML = `<p class="quiet">${t('empty')}</p>`; $('pager').replaceChildren(); return; }
	localStorage.setItem('book-last', `${current.book}/${current.chapter}`);
	document.body.classList.remove('open');
	try {
		const r = await fetch(`/api/book/${current.book}/${current.chapter}`);
		if (!r.ok) throw new Error(r.status);
		const text = await r.text();
		if (mine !== seq) return; // a later navigation won
		$('chapter').innerHTML = renderMd(text, current.book); enhance($('chapter'));
		pager(); window.scrollTo(0, 0);
	} catch { if (mine === seq) { $('chapter').innerHTML = `<p class="quiet">${t('fail')}</p>`; $('pager').replaceChildren(); } }
};

const route = () => { current = pick(books, location.hash, localStorage.getItem('book-last')); return open(); };

$('menu').onclick = () => document.body.classList.toggle('open');
$('lang').onclick = () => { localStorage.setItem('drill-language', lang() === 'ko' ? 'en' : 'ko'); labels(); relabel(); if (current) { toc(); pager(); } };
window.addEventListener('hashchange', route);
labels();
try { books = (await (await fetch('/api/book')).json()).books; } catch { books = []; }
await route();
