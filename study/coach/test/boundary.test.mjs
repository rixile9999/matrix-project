import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runProvider } from '../providers.mjs';
import { askCoach, parseReply } from '../index.mjs';

async function fixture(t, source) {
  const dir = await mkdtemp(join(tmpdir(), 'coach-test-'));
  t.after(() => rm(dir, { recursive:true, force:true }));
  const path = join(dir, 'agent');
  await writeFile(path, '#!'+process.execPath+'\n'+source, {mode:0o700});
  return path;
}
test('provider transports preserve prompts; Codex reads its final output file', async t => {
  const path = await fixture(t, `let s='';process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>{const arg=process.argv.find(a=>a.startsWith('--print='));const reply=JSON.stringify({message:arg?arg.slice(8):s});if(process.argv.includes('-o')){require('fs').writeFileSync('response.txt',reply);console.log('diagnostic');}else console.log(arg?JSON.stringify({status:'SUCCESS',response:reply}):reply);});`);
  for(const provider of ['codex','claude','qwen','agy']) {
    const text = await runProvider(provider, 'literal $(not-shell) 日本語', {executables:{[provider]:path}});
    assert.deepEqual(JSON.parse(text),{message:'literal $(not-shell) 日本語'});
  }
});
test('chat rejects agent-supplied file writes and subproblem requires a question', async t => {
  const path=await fixture(t, `let prompt='';process.stdin.on('data',x=>prompt+=x);process.stdin.on('end',()=>{if(!prompt.includes('recorded edit evidence'))process.exit(2);console.log(JSON.stringify({message:'질문',write:{path:'../log.jsonl'},subproblem:{title:'bad',prompt:'bad'}}));});`);
  const result=await askCoach({problem:'test',message:'why?',workHistory:'recorded edit evidence'},{executables:{claude:path}});
  assert.deepEqual(result,{provider:'claude',message:'질문'});
  assert.throws(()=>parseReply('{"message":"hello"}','subproblem'),/Missing/);
  assert.deepEqual(parseReply('{"message":"질문","subproblem":{"title":"작은 문제","prompt":"왜?","path":"evil","verified":true}}','subproblem'),{message:'질문',subproblem:{title:'작은 문제',prompt:'왜?'},verification:'unverified'});
});
test('nonzero exit, timeout, cancellation and oversized output fail closed', async t => {
  const fail=await fixture(t,'process.exit(3)');
  await assert.rejects(runProvider('claude','x',{executables:{claude:fail}}),/status 3/);
  const wait=await fixture(t,'setInterval(()=>{},1000)');
  await assert.rejects(runProvider('claude','x',{executables:{claude:wait},timeoutMs:100}),/timed out/);
  const controller=new AbortController();
  const p=runProvider('claude','x',{executables:{claude:wait},signal:controller.signal});
  setTimeout(()=>controller.abort(),100);
  await assert.rejects(p,/cancelled/);
  const big=await fixture(t,"console.log('x'.repeat(4096))");
  await assert.rejects(runProvider('claude','x',{executables:{claude:big},maxBytes:1024}),/too large/);
});
