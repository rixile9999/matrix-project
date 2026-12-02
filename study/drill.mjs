// node study/drill.mjs [--port 4610] [--dir <study dir>] [--now YYYY-MM-DD] [--grader <cmd>] [--grade-timeout <ms>]  →  http://127.0.0.1:4610 (tailnet: frontend/README.md)
// Study-specific wiring of the drill module: activated chunks become sets, STATS.md refreshes after each session.
import { existsSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBookHandler } from './book/http.mjs';
import { createCoachHandler } from './coach/http.mjs';
import { defaultPolicy, startDrill } from './drill/index.mjs';
import { loadSets, readEvents } from './drill/shell/files.mjs';
import { ymd } from './drill/shell/time.mjs';
import { dueNoteSets, noteSetOf, recalledLine, reviewDue, studyCardStates, withNotes } from './memorization.mjs';

const here = dirname(fileURLToPath(import.meta.url));
execFileSync(process.execPath, [join(here, 'frontend/build.mjs'), '--if-needed'], { stdio: 'inherit' });
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const dir = resolve(opt('dir') ?? here), nowOpt = opt('now');
const logPath = join(dir, 'log.jsonl');

// Activated chunks in activation order -> { id: "<field>/<chunk>", path }
const activatedSets = () => {
	const seen = new Set();
	return readEvents(logPath).filter((e) => e.event === 'activated' && e.chunk).flatMap((e) => {
		const id = `${e.field}/${e.chunk}`, path = join(dir, e.field, 'core', `${e.chunk}.md`);
		if (seen.has(id) || !existsSync(path)) return [];
		seen.add(id);
		return [{ id, path }];
	});
};

const today = () => nowOpt ?? ymd(new Date());
// Due notes are asked as card sets of their own (notes/<date>); `sets` is re-read on every request
const allSets = () => [...loadSets(activatedSets()), ...dueNoteSets({ dir, events: readEvents(logPath), today: today() }).map((x) => x.set)];

const refreshStats = () => new Promise((done, fail) => execFile(process.execPath,
  [join(here, 'stats.mjs'), logPath, join(dir, 'STATS.md'), ...(nowOpt ? [nowOpt] : [])],
  {timeout:15000}, error => error ? fail(error) : done()));

// Review-first nudge for /learn: how much is due today. Read fresh on every request; the coach handler falls back to zeros on error.
const review = () => reviewDue({ sets: loadSets(activatedSets()), events: readEvents(logPath), notesDir: join(dir, 'notes'), today: nowOpt ?? ymd(new Date()) });
// The tailnet name `tailscale serve` forwards as Host (README: Tailscale). Read once; no Tailscale means loopback only.
const tailnetName = (() => {
	try { return JSON.parse(execFileSync('tailscale', ['status', '--json'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })).Self?.DNSName?.replace(/\.$/, '') || null; }
	catch { return null; }
})();
const coach = createCoachHandler(dir, {notes:{afterSave:refreshStats}, review, hosts: tailnetName ? [tailnetName] : []});
const book = createBookHandler(dir, {hosts: tailnetName ? [tailnetName] : []});
const extraRoute = Object.assign(async (req, res) => (await book(req, res)) || coach(req, res), {start: coach.start, close: coach.close, poll: coach.poll});
const { url } = await startDrill({
	extraRoute,
	sets: allSets, // a function: re-read on every request, so a new `activated` line shows up without a restart
	logPath, answersDir: join(dir, 'recall'), port: Number(opt('port') ?? 4610), policy: defaultPolicy,
	schedule: withNotes(studyCardStates, dir, today), scheduleLabel: 'FSRS',
	grader: { cmd: opt('grader') ?? 'claude', timeoutMs: Number(opt('grade-timeout') ?? 15000), promptPath: join(here, 'drill', 'grader.md') },
	...(nowOpt ? { now: () => new Date(`${nowOpt}T12:00:00`) } : {}),
	stamp: (setId) => ({ field: setId.split('/')[0], id: null, parent: null, depth: null }),
	eventOf: (line) => recalledLine(line, (date) => noteSetOf({ dir, events: readEvents(logPath), date })?.cards.length ?? 0),
	onSessionEnd: async () => { await refreshStats(); void coach.poll(); }
});
console.log(url);
if (tailnetName) console.log(`https://${tailnetName}:${new URL(url).port}  (tailscale serve)`);
