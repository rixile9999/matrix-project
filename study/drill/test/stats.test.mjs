// node --test drill/test/stats.test.mjs  (runs study/stats.mjs against a temp study dir)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const stats = fileURLToPath(new URL('../../stats.mjs', import.meta.url));
const answer = (request, body) => `---\nrequest: ${request}\nsource: alpha/p001.md\n---\n${body}`;
const row = (event, extra = {}) => JSON.stringify({ at: '2026-12-01T10:00:00+09:00', field: 'alpha', id: 'p001', parent: null, depth: 0, event, ...extra });

test('stats: resubmitting the same text is one attempt; a changed or returning text is a new one', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'study-stats-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	mkdirSync(join(dir, 'alpha'));
	const bodies = ['first', 'first', 'first', 'second', 'first'];
	bodies.forEach((body, i) => writeFileSync(join(dir, 'alpha', `p001.answer${i ? i + 1 : ''}.md`), answer(`request-${i}`, body)));
	writeFileSync(join(dir, 'log.jsonl'), [
		row('posed'),
		row('answered', { help: 'none' }), // terminal answer: no request id, always counted
		...bodies.map((_, i) => row('answered', { requestId: `request-${i}`, source: 'alpha/p001.md', help: 'ai' }))
	].join('\n') + '\n');
	execFileSync(process.execPath, [stats, join(dir, 'log.jsonl'), join(dir, 'STATS.md'), '2026-12-01']);
	const out = readFileSync(join(dir, 'STATS.md'), 'utf8');
	assert.match(out, /\| alpha\/p001 \| 0 \| 4 \| /); // terminal + first + second + first again
	assert.match(out, /\| ai \| 3 \|/);
	assert.match(out, /\| none \| 1 \|/);
});
