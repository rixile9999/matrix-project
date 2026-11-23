// Checks a concept track: schema, prerequisite order, and every machine-checkable claim in the items.
//  - expr: the model answer grades as right (5 random draws), each listed mistake gets exactly its own
//    message, and a banned form does not match the answer
//  - num: listed wrong values are not the answer and grade as wrong; the answer grades as right
//  - choice: no duplicate options
// Usage: node scripts/verify-track.ts [track]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gradeExpr } from '../src/lib/core/matexpr.ts';
import { ITEM_TYPES, answerText, gradeItem, validConcept, validItem, type Concept, type TrackMeta } from '../src/lib/core/track.ts';

const [track = 'ml'] = process.argv.slice(2);
const dir = resolve(process.env.TRACKS_DIR ?? 'tracks', track);
const problems: string[] = [];
const bad = (where: string, what: string) => problems.push(`${where}: ${what}`);
const read = <T>(file: string): T => JSON.parse(readFileSync(join(dir, file), 'utf8')) as T;

if (!existsSync(join(dir, '_track.json'))) {
	console.error(`no track at ${dir}`);
	process.exit(1);
}
const meta = read<TrackMeta>('_track.json');
if (meta.id !== track) bad('_track.json', `id is ${meta.id}`);
for (const k of ['title', 'subtitle'] as const) if (!meta[k]) bad('_track.json', `missing ${k}`);
if (!meta.goal?.caption || !meta.goal.lines?.length) bad('_track.json', 'missing goal');
if (!meta.layers?.length) bad('_track.json', 'no layers');
if (new Set(meta.order).size !== meta.order.length) bad('_track.json', 'duplicate id in order');

const files = new Set(readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => f.slice(0, -5)));
for (const f of files) if (!meta.order.includes(f)) bad(`${f}.json`, 'not listed in _track.json order');

const seen = new Set<string>();
let lastLayer = 0;
let items = 0;
for (const id of meta.order) {
	if (!files.has(id)) {
		bad(id, 'listed in order but the file is missing');
		continue;
	}
	let c: Concept;
	try {
		c = read<Concept>(`${id}.json`);
	} catch (e) {
		bad(id, `unreadable: ${e instanceof Error ? e.message : e}`);
		continue;
	}
	if (!validConcept(c, id)) {
		bad(id, `invalid concept${Array.isArray(c.items) ? ` (items failing: ${c.items.flatMap((it, i) => (validItem(it) ? [] : i + 1)).join(', ') || 'none'})` : ''}`);
		continue;
	}
	if (c.layer >= meta.layers.length) bad(id, `layer ${c.layer} has no name`);
	if (c.layer < lastLayer) bad(id, `layer ${c.layer} comes after layer ${lastLayer} in order`);
	lastLayer = Math.max(lastLayer, c.layer);
	for (const n of c.need) if (!seen.has(n)) bad(id, `prerequisite ${n} is unknown or comes later`);
	seen.add(id);
	if (c.say.length < 2 || c.say.length > 3) bad(id, `say has ${c.say.length} sentences (2–3)`);
	if (c.items.length < 2) bad(id, 'fewer than 2 items');

	c.items.forEach((it, i) => {
		items++;
		const at = `${id}#${i + 1}`;
		if (!ITEM_TYPES.includes(it.t)) return bad(at, `bad type ${it.t}`);
		for (const text of [it.q, it.note, it.card, it.h ?? '']) if (/<\/?[a-z]/i.test(text)) bad(at, 'HTML tag in text (use backticks)');
		if (it.t === 'expr') {
			try {
				for (let k = 0; k < 5; k++) {
					const r = gradeExpr(it.a, it);
					if (!r.ok) {
						bad(at, `model answer does not pass: ${r.msg}`);
						break;
					}
				}
				for (const [w, msg] of it.wrongs ?? []) {
					const r = gradeExpr(w, it);
					if (r.ok) bad(at, `listed mistake "${w}" is graded as right`);
					else if (r.msg !== msg) bad(at, `listed mistake "${w}" gets "${r.msg}"`);
				}
			} catch (e) {
				bad(at, `model answer does not evaluate: ${e instanceof Error ? e.message : e}`);
			}
		} else if (it.t === 'num') {
			if (!gradeItem(it, String(it.a)).ok) bad(at, 'the answer itself is graded as wrong');
			for (const k of Object.keys(it.wrong ?? {})) {
				if (!Number.isFinite(Number(k)) || String(Number(k)) !== k) bad(at, `wrong key "${k}" is not a canonical number`);
				else if (gradeItem(it, k).ok) bad(at, `listed wrong value ${k} is graded as right`);
			}
		} else if (it.t === 'shape') {
			if (!gradeItem(it, answerText(it)).ok) bad(at, 'the answer itself is graded as wrong');
		} else if (it.t === 'choice') {
			if (new Set(it.o).size !== it.o.length) bad(at, 'duplicate options');
		} else if (it.t === 'line') {
			if (it.lines[it.a].trim() === it.fixed.trim()) bad(at, 'fixed line equals the buggy line');
		}
	});
}

if (problems.length) {
	for (const p of problems) console.error(p);
	console.error(`\n${problems.length} problem(s) in track ${track}`);
	process.exit(1);
}
console.log(`track ${track}: ${seen.size} concepts, ${items} items, ${meta.layers.length} layers — ok`);
