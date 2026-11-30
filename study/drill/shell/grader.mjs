// Spawn the grader CLI (no shell, no stdin). Resolves { ok, reason }; rejects on spawn error, non-zero exit, timeout, bad output.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { gradeArgv, gradeMessage, parseGraderOutput } from '../core/grade.mjs';

export const runGrader = ({ cmd, timeoutMs }, systemPrompt, card, answer) => new Promise((done, no) => {
	let out = '', settled = false;
	const end = (f, v) => { if (settled) return; settled = true; clearTimeout(timer); f(v); };
	const child = spawn(cmd, gradeArgv(systemPrompt, gradeMessage(card, answer)), { stdio: ['ignore', 'pipe', 'ignore'], cwd: tmpdir() });
	const timer = setTimeout(() => { child.kill('SIGKILL'); end(no, new Error('timeout')); }, timeoutMs);
	child.stdout.on('data', (d) => { out += d; });
	child.on('error', (e) => end(no, e));
	child.on('close', (code) => {
		if (code !== 0) return end(no, new Error(`exit ${code}`));
		const r = parseGraderOutput(out);
		return r ? end(done, r) : end(no, new Error('format'));
	});
});
