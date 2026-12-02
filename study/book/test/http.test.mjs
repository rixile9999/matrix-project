import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chapterIds, firstHeading, isBook, route, validBook, validChapter, validFigure } from '../http.mjs';
import { createBookHandler } from '../http.mjs';

test('pure decisions', () => {
	const rows = [
		[chapterIds(['ch10.md', 'epilogue.md', 'ch02.md', 'prologue.md', 'OUTLINE.md', 'BIBLE.md', 'figures']), ['prologue', 'ch02', 'ch10', 'epilogue']],
		[isBook(['OUTLINE.md']), false], [isBook(['ch01.md']), true],
		[firstHeading('x\n# 1장. A\n# B', 'd'), '1장. A'], [firstHeading('none', 'd'), 'd'],
		[validBook('fp'), true], [validBook('../x'), false], [validBook('FP'), false],
		[validChapter('ch01'), true], [validChapter('BIBLE'), false], [validChapter('ch1'), false], [validChapter('ch01.md'), false],
		[validFigure('a-1.svg'), true], [validFigure('../a.svg'), false], [validFigure('a.png'), false],
		[route('/book'), { kind: 'page' }], [route('/book/'), { kind: 'page' }], [route('/book/reader.js'), { kind: 'asset', name: 'reader.js' }],
		[route('/book/x.js'), null], [route('/api/book/fp/ch01'), { kind: 'chapter', book: 'fp', chapter: 'ch01' }],
		[route('/api/book/fp/BIBLE'), null], [route('/api/book/../x'), null], [route('/book/fp/figures/../ch01.md'), null],
		[route('/book/fp/figures/a.svg'), { kind: 'figure', book: 'fp', name: 'a.svg' }]
	];
	for (const [got, want] of rows) assert.deepEqual(got, want);
});

test('handler over HTTP', async () => {
	const study = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
	const handler = createBookHandler(study);
	const server = createServer(async (req, res) => { if (!(await handler(req, res))) { res.writeHead(418); res.end(); } });
	await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
	const base = `http://127.0.0.1:${server.address().port}`;
	try {
		const list = await (await fetch(`${base}/api/book`)).json();
		const fp = list.books.find((b) => b.id === 'fp');
		assert.ok(fp.title && fp.chapters[0].id === 'prologue' && fp.chapters.at(-1).id === 'epilogue' && fp.chapters.some((c) => c.id === 'ch01'));
		const ch = await fetch(`${base}/api/book/fp/ch01`);
		assert.match(ch.headers.get('content-type'), /^text\/markdown; charset=utf-8/);
		assert.match(await ch.text(), /^# 1장/);
		const fig = await fetch(`${base}/book/fp/figures/ch01-copy.svg`);
		assert.equal(fig.status, 200); assert.match(fig.headers.get('content-type'), /^image\/svg\+xml/);
		assert.equal((await fetch(`${base}/book`)).status, 200);
		for (const p of ['/api/book/fp/BIBLE', '/api/book/%2e%2e/x', '/api/book/../x', '/book/fp/figures/..%2fch01.md', '/book/fp/figures/../ch01.md', '/book/fp/figures/nope.svg'])
			assert.notEqual((await fetch(`${base}${p}`)).status, 200, p);
		assert.equal((await fetch(`${base}/api/book/fp/BIBLE`)).status, 404);
		assert.equal((await fetch(`${base}/other`)).status, 418);
		const status = await new Promise((ok) => request({ port: server.address().port, host: '127.0.0.1', path: '/api/book', headers: { host: 'evil.example' } }, (r) => { r.resume(); ok(r.statusCode); }).end());
		assert.equal(status, 403);
	} finally { server.close(); server.closeAllConnections?.(); }
});
