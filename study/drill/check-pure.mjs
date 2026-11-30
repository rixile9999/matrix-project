// node drill/check-pure.mjs  — fails when drill/core/ reaches for the outside world.
// core/ must stay pure: no I/O, no clock, no randomness, no globals of a host. Effects live in shell/ and web/.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const core = join(dirname(fileURLToPath(import.meta.url)), 'core');
const banned = [
	[/from\s+['"]node:/, 'node built-in import'], [/\brequire\s*\(/, 'require'], [/\bimport\s*\(/, 'dynamic import'],
	[/\bDate\.now\b/, 'Date.now'], [/new\s+Date\s*\(\s*\)/, 'new Date() without an argument'], [/\bIntl\./, 'Intl (locale/timezone dependent)'],
	[/\.toLocale\w*\(/, 'toLocale*'], [/\.getTimezoneOffset\(/, 'getTimezoneOffset'], [/\bMath\.random\b/, 'Math.random'],
	[/\bfetch\s*\(/, 'fetch'], [/\bprocess\./, 'process'], [/\b(document|window|navigator|localStorage|globalThis)\b/, 'host global'],
	[/\bset(Timeout|Interval)\s*\(/, 'timer'], [/\bconsole\./, 'console'], [/\bperformance\./, 'performance'],
	[/from\s+['"]\.\.\//, 'import from outside core/']
];
const hits = [];
for (const f of readdirSync(core).filter((f) => f.endsWith('.mjs'))) {
	readFileSync(join(core, f), 'utf8').split('\n').forEach((line, i) => {
		const code = line.replace(/\/\/.*$/, ''); // comments may mention anything
		for (const [re, what] of banned) if (re.test(code)) hits.push(`core/${f}:${i + 1}  ${what}`);
	});
}
if (hits.length) { console.error(hits.join('\n')); process.exit(1); }
console.log(`core/ is pure (${readdirSync(core).filter((f) => f.endsWith('.mjs')).length} files)`);
