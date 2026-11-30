// node drill/cli.mjs <set file|folder|id=path>... --log <file> [--answers <dir>] [--port n] [--grader cmd] [--grade-timeout ms] [--now YYYY-MM-DD]
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDrill } from './index.mjs';

const USAGE = 'usage: node drill/cli.mjs <set file|folder|id=path>... --log <file> [--answers <dir>] [--port n] [--grader cmd] [--grade-timeout ms] [--now YYYY-MM-DD]';
const VALUED = ['log', 'answers', 'port', 'grader', 'grade-timeout', 'now'];
const argv = process.argv.slice(2), opts = {}, items = [];
for (let i = 0; i < argv.length; i++) {
	const m = /^--(.+)$/.exec(argv[i]);
	if (!m) items.push(argv[i]);
	else if (VALUED.includes(m[1])) opts[m[1]] = argv[++i];
	else { console.error(`unknown option ${argv[i]}\n${USAGE}`); process.exit(2); }
}
if (!opts.log || !items.length) { console.error(USAGE); process.exit(2); }

const setsOf = (item) => {
	const eq = existsSync(item) ? null : /^([^=]+)=(.+)$/.exec(item);
	if (eq) return [{ id: eq[1], path: resolve(eq[2]) }];
	const p = resolve(item);
	return statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.md')).sort().map((f) => ({ path: join(p, f) })) : [{ path: p }];
};
const logPath = resolve(opts.log);
const now = opts.now ? () => new Date(`${opts.now}T12:00:00`) : undefined;
const { url } = await startDrill({
	sets: items.flatMap(setsOf), logPath, answersDir: resolve(opts.answers ?? dirname(logPath)), port: Number(opts.port ?? 4610),
	grader: { cmd: opts.grader ?? 'claude', timeoutMs: Number(opts['grade-timeout'] ?? 15000), promptPath: join(dirname(fileURLToPath(import.meta.url)), 'grader.md') },
	...(now ? { now } : {})
});
console.log(url);
