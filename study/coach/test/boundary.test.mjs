import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runProvider, providers } from '../providers.mjs';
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
  const kept=parseReply('{"message":"질문","subproblem":{"title":"작은 문제","prompt":"왜?","solution":"def f = 1","path":"evil","verified":true}}','subproblem');
  assert.deepEqual(Object.keys(kept),['message','subproblem']);assert.deepEqual(Object.keys(kept.subproblem),['title','prompt','signature','setup','cases','solution']);assert.equal(kept.subproblem.path,undefined);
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
test('subproblem replies may carry a syntax fact instead of a smaller problem; the grading text reaches the prompt', async t => {
  const fact = (title, example) => JSON.stringify({ message: '문법', fact: { title, example, path: 'evil' } });
  assert.deepEqual(parseReply(fact('Pattern match', 'val a = 1 // 1'), 'subproblem'), { message: '문법', fact: { title: 'Pattern match', example: 'val a = 1 // 1' }, verification: 'unverified' });
  assert.throws(() => parseReply(fact('', 'x'), 'subproblem'), /Missing/);
  assert.throws(() => parseReply(fact('t', ' '), 'subproblem'), /Missing/);
  assert.throws(() => parseReply(fact('t'.repeat(201), 'x'), 'subproblem'), /Missing/);
  assert.throws(() => parseReply(fact('t', 'x'.repeat(8001)), 'subproblem'), /Missing/);
  assert.throws(() => parseReply('{"message":"m"}', 'subproblem'), /Missing/);
  assert.equal(parseReply('{"message":"m","fact":{"title":"t","example":"e"}}', 'chat').fact, undefined);
  const both = parseReply('{"message":"m","subproblem":{"title":"s","prompt":"p"},"fact":{"title":"t","example":"e"}}', 'subproblem');
  assert.deepEqual(Object.keys(both).sort(), ['message', 'subproblem']);
  const path = await fixture(t, `let prompt='';process.stdin.on('data',x=>prompt+=x);process.stdin.on('end',()=>{const data=JSON.parse(prompt.slice(prompt.indexOf('LEARNER DATA:\\n')+14));if(data.grading!=='Executed tests: pass (1/1)'||!prompt.includes('"fact"'))process.exit(2);console.log(JSON.stringify({message:'ok'}));});`);
  const result = await askCoach({ problem: 'p', draft: 'd', action: 'feedback', grading: 'Executed tests: pass (1/1)' }, { executables: { claude: path } });
  assert.deepEqual(result, { provider: 'claude', message: 'ok' });
  assert.deepEqual(parseReply('{"message":"m","assessment":[],"nextProblem":{"title":"t"}}', 'feedback'), { message: 'm' });
  await assert.rejects(askCoach({ problem: 'p', draft: 'd', action: 'feedback', grading: 7 }, { executables: { claude: path } }), /Invalid coach context/);
});

// The argv each CLI receives. The fake prints its own arguments, so the isolation flags are checked together with the choice.
const echo = `let s='';process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>{const args=process.argv.slice(2).map(a=>a.startsWith('--print=')?'--print=<prompt>':a);const reply=JSON.stringify({message:JSON.stringify(args)});if(process.argv.includes('-o'))require('fs').writeFileSync('response.txt',reply);else if(process.argv.some(a=>a.startsWith('--print=')))console.log(JSON.stringify({status:'SUCCESS',response:reply}));else console.log(reply);});`;
const argvOf = async (path, provider, options) => JSON.parse(JSON.parse(await runProvider(provider, 'p', { executables: { [provider]: path }, ...options })).message);
test('a chosen model and effort become the CLI\'s own flags beside its isolation flags; the CLI default adds none', async t => {
  const path = await fixture(t, echo), base = provider => providers[provider].args.map(a => a.startsWith('--print=') ? '--print=<prompt>' : a);
  for (const provider of ['codex', 'claude', 'qwen', 'agy']) assert.deepEqual(await argvOf(path, provider, {}), provider === 'agy' ? [...base(provider), '--print=<prompt>'] : base(provider));
  assert.deepEqual(await argvOf(path, 'codex', { model: 'gpt-6.2-sol', effort: 'xhigh' }), [...base('codex').slice(0, -1), '-m', 'gpt-6.2-sol', '-c', 'model_reasoning_effort="xhigh"', '-']);
  assert.deepEqual(await argvOf(path, 'codex', { effort: 'low' }), [...base('codex').slice(0, -1), '-c', 'model_reasoning_effort="low"', '-']);
  assert.deepEqual(await argvOf(path, 'claude', { model: 'opus', effort: 'max' }), [...base('claude'), '--model', 'opus', '--effort', 'max']);
  assert.deepEqual(await argvOf(path, 'qwen', { model: 'qwen3.5-plus' }), [...base('qwen'), '-m', 'qwen3.5-plus']);
  assert.deepEqual(await argvOf(path, 'agy', { model: 'gemini-4-neon-high' }), [...base('agy').filter(a => a !== '--print=<prompt>'), '--model', 'gemini-4-neon-high', '--print=<prompt>']);
  assert.ok(base('codex').includes('--ignore-user-config') && base('claude').includes('--setting-sources'));
});
test('runProvider refuses a model or effort that is not a plain id, whatever the caller validated; the process never starts', async t => {
  const path = await fixture(t, 'process.exit(0)');
  for (const model of ['-x', '--effort', 'a b', 'x;rm', '$(id)', 'a'.repeat(81), 'ü', '\n', 7, null]) await assert.rejects(runProvider('claude', 'p', { executables: { claude: path }, model }), /Invalid coach model/, String(model));
  for (const effort of ['turbo', 'High', ' low', '--model', 3, null]) await assert.rejects(runProvider('claude', 'p', { executables: { claude: path }, model: 'opus', effort }), /Invalid coach effort/, String(effort));
  for (const provider of ['qwen', 'agy']) await assert.rejects(runProvider(provider, 'p', { executables: { [provider]: path }, effort: 'low' }), /no effort control/);
  await assert.rejects(runProvider('claude', 'p', { executables: { claude: path }, model: 'a'.repeat(80) + 'b' }), /Invalid coach model/);
  await assert.rejects(runProvider('nobody', 'p', { model: 'opus' }), /Unknown coach provider/);
});
test('askCoach passes the choice to the process and returns it only when set', async t => {
  const path = await fixture(t, echo);
  const chosen = await askCoach({ problem: 'p', message: 'm', model: 'opus', effort: 'high' }, { executables: { claude: path } });
  assert.deepEqual([chosen.provider, chosen.model, chosen.effort], ['claude', 'opus', 'high']);
  assert.ok(JSON.parse(chosen.message).join(' ').endsWith('--model opus --effort high'));
  const plain = await askCoach({ problem: 'p', message: 'm' }, { executables: { claude: path } });
  assert.deepEqual(Object.keys(plain), ['provider', 'message']);
  await assert.rejects(askCoach({ problem: 'p', message: 'm', model: '../x' }, { executables: { claude: path } }), /Invalid coach model/);
});
