// node study/book/check.mjs [file.md ...]   (default: every chapter of study/book/fp)
// Checks each chapter against BIBLE.md §3–§6: every `@main` Scala block runs and its following plain ``` block equals stdout;
// (a crash shown in a following ```text block is intended); figures exist and are well-formed; the end-of-chapter problem link resolves; the chapter defines none of its problem's forbidden names.
import { readFileSync, readdirSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const book = join(dirname(fileURLToPath(import.meta.url)), 'fp');
const files = process.argv.slice(2).length ? process.argv.slice(2).map(f => resolve(f))
  : readdirSync(book).filter(f => /^(ch\d\d|prologue|epilogue)\.md$/.test(f)).sort().map(f => join(book, f));

const run = (cmd, args, opts = {}) => new Promise(done => execFile(cmd, args, { maxBuffer: 1 << 24, timeout: 300000, ...opts },
  (error, stdout, stderr) => done({ code: error ? (error.code ?? 1) : 0, stdout, stderr })));

// Fenced blocks in order: { info, body }
const blocks = text => [...text.matchAll(/^```([^\n`]*)\n([\s\S]*?)^```[ \t]*$/gm)].map(m => ({ info: m[1].trim(), body: m[2] }));

// "### N장 …" section of the bible → forbidden names from its "금지 이름:" line
const bible = readFileSync(join(book, 'BIBLE.md'), 'utf8');
function forbidden(chapter) {
  const section = bible.split(/^### /m).find(s => s.startsWith(`${chapter}장.`));
  const line = (section?.match(/금지 이름:([^\n]*)/)?.[1] ?? '').replace(/\([^)]*\)/g, ''); // parentheses name the chapter's own stand-ins
  return [...line.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map(m => m[1]);
}

async function pool(items, size, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

let failures = 0;
const fail = (file, msg) => { failures++; console.log(`FAIL  ${basename(file)}: ${msg}`); };

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  const bs = blocks(text);
  const runnable = bs.flatMap((b, i) => b.info === 'scala' && /@main/.test(b.body) && !/import stainless/.test(b.body)
    ? [{ index: i, body: b.body, expected: bs[i + 1]?.info === '' ? bs[i + 1].body : null, shown: bs[i + 1]?.info === 'text' }] : []);
  const results = await pool(runnable, 4, async r => {
    const dir = mkdtempSync(join(tmpdir(), 'book-check-'));
    writeFileSync(join(dir, 'm.scala'), r.body);
    const res = await run('scala-cli', ['run', '--scala', '3.3.8', 'm.scala'], { cwd: dir });
    rmSync(dir, { recursive: true, force: true });
    return { ...r, res };
  });
  // Stainless blocks: must verify, unless the following ```text block shows the failure (contains "invalid")
  const proofs = bs.flatMap((b, i) => b.info === 'scala' && /import stainless/.test(b.body)
    ? [{ index: i, body: b.body, failing: bs[i + 1]?.info === 'text' && /invalid/i.test(bs[i + 1].body) }] : []);
  const verifier = join(dirname(book), '..', 'stainless', 'verify.sh');
  const proved = await pool(proofs, 2, async r => {
    const dir = mkdtempSync(join(tmpdir(), 'book-proof-'));
    writeFileSync(join(dir, 'Proof.scala'), r.body);
    const res = await run(verifier, [join(dir, 'Proof.scala')], { cwd: dir });
    rmSync(dir, { recursive: true, force: true });
    return { ...r, res };
  });
  for (const r of proved) {
    if (!r.failing && r.res.code !== 0) fail(file, `proof block ${r.index} does not verify\n${(r.res.stdout + r.res.stderr).split('\n').filter(l => /error|invalid|unknown/i.test(l)).slice(0, 8).join('\n')}`);
    if (r.failing && r.res.code === 0) fail(file, `proof block ${r.index} is shown failing but verifies`);
  }
  let matched = 0;
  for (const r of results) {
    const got = r.res.stdout.replace(/\s+$/, ''), want = r.expected?.replace(/\s+$/, '');
    if (r.expected === null) { if (r.res.code !== 0 && !r.shown) fail(file, `block ${r.index} exits ${r.res.code}`); else matched++; }
    else if (got !== want) fail(file, `block ${r.index} output differs\n--- expected\n${want}\n--- actual\n${got}\n${r.res.code ? r.res.stderr.split('\n').slice(-8).join('\n') : ''}`);
    else matched++;
  }
  // figures
  const figs = [...text.matchAll(/!\[[^\]]*\]\((figures\/[^)]+\.svg)\)/g)].map(m => m[1]);
  for (const f of figs) {
    const p = join(dirname(file), f);
    if (!existsSync(p)) { fail(file, `missing figure ${f}`); continue; }
    const x = await run('xmllint', ['--noout', p]);
    if (x.code) fail(file, `malformed figure ${f}: ${x.stderr.trim()}`);
  }
  // problem link and forbidden names
  const n = basename(file).match(/^ch(\d\d)\.md$/)?.[1];
  if (n) {
    const link = `../../fp/p0${n}.md`;
    if (!text.includes(`](${link})`)) fail(file, `no link to ${link}`);
    else if (!existsSync(join(dirname(file), link))) fail(file, `${link} does not exist`);
    const code = bs.filter(b => b.info === 'scala').map(b => b.body).join('\n');
    // own problem: every name; other chapters' problems: their type names (capitalized), which a reader would confuse
    const others = Array.from({ length: 20 }, (_, i) => i + 1).filter(c => c !== Number(n)).flatMap(c => forbidden(c).filter(x => /^[A-Z]/.test(x)));
    for (const name of new Set([...forbidden(Number(n)), ...others])) {
      if (new RegExp(`\\b(def|val|var|given|enum|class|trait|object|type)\\s+${name}\\b|\\bcase\\s+(class\\s+)?${name}\\b`).test(code))
        fail(file, `defines the problem's name \`${name}\``);
    }
  }
  console.log(`${basename(file)}: ${matched}/${runnable.length} runnable blocks match, ${proofs.length} proof blocks, ${figs.length} figures, ${[...text].length} chars`);
}
console.log(failures ? `${failures} failure(s)` : 'all checks passed');
process.exit(failures ? 1 : 0);
