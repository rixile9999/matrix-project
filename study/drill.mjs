// node study/drill.mjs [--port 4610] [--dir <study dir>] [--now YYYY-MM-DD] [--grader <cmd>] [--grade-timeout <ms>]  →  http://127.0.0.1:4610
// Study-specific wiring of the drill module: activated chunks become sets, STATS.md refreshes after each session.
import { existsSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultPolicy, startDrill } from './drill/index.mjs';
import { loadSets, readEvents } from './drill/shell/files.mjs';
import { ymd } from './drill/shell/time.mjs';
import { reviewDue, studyCardStates } from './memorization.mjs';

const here = dirname(fileURLToPath(import.meta.url));
execFileSync(process.execPath, [join(here, 'frontend/build.mjs'), '--if-needed'], { stdio: 'inherit' });
// The coach module imports the generated, verified server rules (coach/verified.mjs), so it loads only after the build above.
const { createCoachHandler } = await import('./coach/http.mjs');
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

const refreshStats = () => new Promise((done, fail) => execFile(process.execPath,
  [join(here, 'stats.mjs'), logPath, join(dir, 'STATS.md'), ...(nowOpt ? [nowOpt] : [])],
  {timeout:15000}, error => error ? fail(error) : done()));

// Review-first nudge for /learn: how much is due today. Read fresh on every request; the coach handler falls back to zeros on error.
const review = () => reviewDue({ sets: loadSets(activatedSets()), events: readEvents(logPath), notesDir: join(dir, 'notes'), today: nowOpt ?? ymd(new Date()) });
const coach = createCoachHandler(dir, {notes:{afterSave:refreshStats}, review});
const { url } = await startDrill({
	extraRoute: coach,
	sets: activatedSets, // a function: re-read on every request, so a new `activated` line shows up without a restart
	logPath, answersDir: join(dir, 'recall'), port: Number(opt('port') ?? 4610), policy: defaultPolicy,
	schedule: studyCardStates, scheduleLabel: 'FSRS',
	grader: { cmd: opt('grader') ?? 'claude', timeoutMs: Number(opt('grade-timeout') ?? 15000), promptPath: join(here, 'drill', 'grader.md') },
	...(nowOpt ? { now: () => new Date(`${nowOpt}T12:00:00`) } : {}),
	stamp: (setId) => ({ field: setId.split('/')[0], id: null, parent: null, depth: null }),
	onSessionEnd: async () => { await refreshStats(); void coach.poll(); }
});
console.log(url);
