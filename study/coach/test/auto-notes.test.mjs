import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,appendFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAutoNotes} from '../auto-notes.mjs';
import {createNoteService} from '../notes.mjs';
const at='2026-11-30T03:00:00Z';
const question=n=>({at,field:'scala',id:'p001',parent:null,event:'asked',question:'Question '+n,provider:'qwen'});
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),'auto-notes-'));mkdirSync(join(root,'scala'));writeFileSync(join(root,'scala/p001.md'),'# Saved problem');writeFileSync(join(root,'log.jsonl'),'');
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const append=(...rows)=>appendFileSync(join(root,'log.jsonl'),rows.map(JSON.stringify).join('\n')+'\n');
 const sent=[],requests=[];const options={now:()=>new Date(at),generate:async r=>{requests.push(r);return {markdown:'## Unverified\nPotential example'};},sync:{syncNote:async(path,md)=>{sent.push(md);return {url:'https://www.notion.so/test'};}}};
 return {root,append,sent,requests,options};
}
test('terminal records trigger after fourth question; existing MD preserved, generated material quarantined, repeated scans do not duplicate',async t=>{
 const f=fixture(t);mkdirSync(join(f.root,'notes'));writeFileSync(join(f.root,'notes/2026-11-30.md'),'# 2026-11-30\nMy hand-written note\n');
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());f.append(question(1),question(2),question(3));await w.poll();assert.equal(f.sent.length,0);
 f.append(question(4));await w.poll();const note=w.read();assert.equal(note.status,'synced');assert.ok(note.saved.includes('My hand-written note'));assert.ok(note.saved.includes('Question 4'));assert.ok(!note.saved.includes('Potential example'));assert.ok(note.pending.includes('Potential example'));
 assert.ok(f.sent[0].startsWith(note.saved.trimEnd()));assert.ok(f.sent[0].indexOf('## 코치 설명 · Coach notes')>f.sent[0].indexOf('Question 4'));assert.ok(f.sent[0].includes('Potential example'));assert.ok(!note.saved.includes('코치 설명 · Coach notes'));assert.equal(f.requests[0].provider,'qwen');assert.ok(f.requests[0].problem.includes('# Saved problem'));
 await w.poll();assert.equal(f.sent.length,1);assert.equal(w.read().saved,note.saved);
});
test('first enable does not backfill; session end, root pass and recall flush new records, child pass alone does not',async t=>{
 const f=fixture(t);f.append(question('historical'));const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 f.append(question('new'),{at,event:'reviewed',field:'scala',id:'p001.1',parent:'p001',verdict:'pass'});await w.poll();assert.equal(f.sent.length,0);
 f.append({at,event:'session-ended'});await w.poll();assert.equal(f.sent.length,1);assert.ok(!w.read().saved.includes('historical'));assert.ok(w.read().saved.includes('Question new'));
 f.append({at,event:'reviewed',field:'scala',id:'p001',parent:null,verdict:'pass'});await w.poll();assert.equal(f.sent.length,2);
 f.append({at,event:'drilled',field:'scala',set:'core',asked:3,missed:1});await w.poll();assert.equal(f.sent.length,3);
});
test('failed Notion writes retry frozen snapshots across restart; newer manual edits then sync in order without duplicate facts',async t=>{
 const f=fixture(t);let fail=true;const attempts=[];const options={...f.options,sync:{syncNote:async(_path,md)=>{attempts.push(md);if(fail)throw Error('offline');return {url:'https://www.notion.so/test'};}}};
 let w=createAutoNotes(f.root,options);f.append(question(1),{at,event:'session-ended'});await w.poll();assert.equal(w.read().status,'retrying');const first=w.read().saved;await w.close();
 appendFileSync(join(f.root,'notes/2026-11-30.md'),'\nTerminal correction\n');fail=false;w=createAutoNotes(f.root,options);t.after(()=>w.close());await w.retry();assert.equal(attempts[1],attempts[0]);assert.ok(attempts[1].startsWith(first.trimEnd())&&attempts[1].includes('## 코치 설명 · Coach notes'));await w.poll();assert.ok(attempts[2].includes('Terminal correction\n')&&attempts[2].indexOf('Terminal correction')<attempts[2].indexOf('## 코치 설명 · Coach notes'));assert.equal((w.read().saved.match(/Question 1/g)||[]).length,1);
 // Simulate a crash after MD rename but before the job's committed flag persisted.
 await w.close();const file=join(f.root,'.coach-notes/state.json'),state=JSON.parse(readFileSync(file,'utf8'));state.jobs[0].committed=false;state.jobs[0].sync='pending';state.jobs[0].next=0;writeFileSync(file,JSON.stringify(state));
 const recovered=createAutoNotes(f.root,options);t.after(()=>recovered.close());await recovered.poll();assert.equal((recovered.read().saved.match(/Question 1/g)||[]).length,1);assert.ok(recovered.read().saved.includes('Terminal correction'));
});
test('partial log lines are deferred, rewritten history pauses processing, generation failure still saves and syncs recorded facts',async t=>{
 const f=fixture(t);const w=createAutoNotes(f.root,{...f.options,generate:async()=>{throw Error('provider unavailable');}});t.after(()=>w.close());
 appendFileSync(join(f.root,'log.jsonl'),JSON.stringify(question(1)));await w.poll();assert.equal(w.status().cursor,0);
 appendFileSync(join(f.root,'log.jsonl'),'\n');f.append({at,event:'session-ended'});await w.poll();assert.equal(f.sent.length,1);assert.equal(w.read().status,'retrying');assert.ok(w.read().saved.includes('Question 1'));assert.equal(w.read().pending,'');
 writeFileSync(join(f.root,'log.jsonl'),JSON.stringify(question('replaced'))+'\n'+JSON.stringify({at,event:'session-ended'})+'\n');await w.poll();assert.equal(w.read().status,'error');assert.equal(f.sent.length,1);
});
test('automatic notes need no review; optional corrections reject stale versions and removed manual creation endpoints',async t=>{
 const f=fixture(t),service=createNoteService(f.root,f.options);t.after(()=>service.close());
 await assert.rejects(service.perform('generate',{}),/Unknown/);await assert.rejects(service.perform('sync',{}),/Unknown/);
 f.append(question(1),{at,event:'session-ended'});await service.poll();const original=service.read();
 const saved=await service.perform('save',{note:{...original,markdown:'# 2026-11-30\nCorrected terminology'}});assert.ok(saved.note.saved.includes('Corrected terminology'));assert.ok(saved.note.saved.includes('<!-- study:auto-note'));
 await assert.rejects(service.perform('save',{note:original}),/changed on disk/);await service.poll();assert.ok(f.sent.at(-1).includes('Corrected terminology'));
 writeFileSync(join(f.root,original.path),original.saved);await service.poll();assert.ok(f.sent.at(-1).startsWith(original.saved.trimEnd()));
});
test('missing Notion settings retain MD and restart resumes pending records below threshold',async t=>{
 const f=fixture(t);const options={...f.options,sync:undefined};let w=createAutoNotes(f.root,options);f.append(question(1));await w.poll();await w.close();
 w=createAutoNotes(f.root,options);t.after(()=>w.close());f.append({at,event:'session-ended'});await w.poll();assert.equal(w.read().status,'unconfigured');assert.ok(existsSync(join(f.root,w.read().path)));
 f.append(question(2),{at,event:'session-ended'});await w.poll();assert.ok(w.read().saved.includes('Question 2'));
 assert.equal(w.status().jobs.length,2);
});

test('proposal submissions use proposal Markdown context and example archives contribute only their recorded path to canonical notes',async t=>{
 const f=fixture(t);writeFileSync(join(f.root,'scala/p001.1.proposal.md'),'# Actual proposal');writeFileSync(join(f.root,'scala/p001.1.md'),'# Different published problem');
 writeFileSync(join(f.root,'scala/p001.1.proposal.answer.md'),'Submitted proposal answer');
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 const base={at,field:'scala',id:'p001.1',parent:'p001',depth:1,proposal:true,source:'scala/p001.1.proposal.md'};
 f.append({...base,event:'answered'},{...base,event:'example',path:'scala/p001.1.proposal.example.md',verified:false},{at,event:'session-ended'});
 await w.poll();assert.ok(f.requests[0].problem.includes('# Actual proposal'));assert.ok(f.requests[0].problem.includes('Submitted proposal answer'));assert.ok(!f.requests[0].problem.includes('# Different published problem'));
 assert.ok(w.read().saved.includes('p001.1.proposal.example.md'));assert.ok(!w.read().saved.includes('Potential example'));assert.ok(w.read().saved.includes('검증 대기'));
});

test('a draft that appears after the first sync syncs the day again; the canonical file is untouched and no fact is repeated',async t=>{
 const f=fixture(t);let ready=false;const w=createAutoNotes(f.root,{...f.options,generate:async()=>{if(!ready)throw Error('provider unavailable');return {markdown:'## 오늘\nlate draft'};}});t.after(()=>w.close());
 f.append(question(1),{at,event:'session-ended'});await w.poll();assert.equal(f.sent.length,1);assert.ok(!f.sent[0].includes('코치 설명 · Coach notes'));
 const canonicalBefore=readFileSync(join(f.root,w.read().path),'utf8');ready=true;await w.retry();await w.poll();
 assert.equal(f.sent.length,2);assert.ok(f.sent[1].startsWith(canonicalBefore.trimEnd()));assert.ok(f.sent[1].includes('## 코치 설명 · Coach notes')&&f.sent[1].includes('late draft'));assert.equal((f.sent[1].match(/Question 1/g)||[]).length,1);
 assert.equal(readFileSync(join(f.root,w.read().path),'utf8'),canonicalBefore);await w.poll();assert.equal(f.sent.length,2);
});
test('a day synced before the unverified section existed is brought up to date on the next run; a day without drafts is not synced again',async t=>{
 const f=fixture(t);let w=createAutoNotes(f.root,f.options);f.append(question(1),{at,event:'session-ended'});await w.poll();await w.close();
 const file=join(f.root,'.coach-notes/state.json'),state=JSON.parse(readFileSync(file,'utf8')),canonicalBefore=readFileSync(join(f.root,'notes/2026-11-30.md'),'utf8');
 for(const job of state.jobs){delete job.pageVersion;delete job.pageBase;}writeFileSync(file,JSON.stringify(state));
 w=createAutoNotes(f.root,f.options);t.after(()=>w.close());await w.poll();
 assert.equal(f.sent.length,2);assert.ok(f.sent[1].includes('## 코치 설명 · Coach notes')&&f.sent[1].startsWith(canonicalBefore.trimEnd()));assert.equal(readFileSync(join(f.root,'notes/2026-11-30.md'),'utf8'),canonicalBefore);
 const quiet=fixture(t),q=createAutoNotes(quiet.root,{...quiet.options,generate:async()=>{throw Error('none');}});t.after(()=>q.close());
 quiet.append(question(1),{at,event:'session-ended'});await q.poll();const qfile=join(quiet.root,'.coach-notes/state.json'),qs=JSON.parse(readFileSync(qfile,'utf8'));await q.close();for(const job of qs.jobs){delete job.pageVersion;delete job.pageBase;job.draft='ready';}writeFileSync(qfile,JSON.stringify(qs));
 const again=createAutoNotes(quiet.root,{...quiet.options,generate:async()=>{throw Error('none');}});t.after(()=>again.close());await again.poll();assert.equal(quiet.sent.length,1);
});
test('canonical entries carry the records of the day: executed grading, the question and only its executed example; Notion gets the unverified section apart',async t=>{
 const f=fixture(t);const dir=join(f.root,'scala');
 writeFileSync(join(dir,'p001.md'),'# P\n\n```scala\ndef pure[A](a: A): Option[A]\n```\n');
 writeFileSync(join(dir,'p001.review.md'),'---\nverdict: fail\ncause: unknown\ngap: null\njudge: tests\nanswer: scala/p001.answer.md\n---\n# 실행 채점\n\n```text\nFAIL  pure(3) == Some(3)\n0/1\n```\n');
 writeFileSync(join(dir,'p001.chat.md'),'\n## '+at+' · qwen · chat\n\n### Learner\nq\n\n### Coach\nHere.\n\n```scala\nval n = List(1, 2).size // 2\n```\n');
 const executed=[];const w=createAutoNotes(f.root,{...f.options,run:async(command,args,options)=>{executed.push(args);return {code:0,output:'PASS  n == 2\n1/1\n'};}});t.after(()=>w.close());
 f.append(question(1),{at,field:'scala',id:'p001',depth:0,event:'answered',attempt:1,workMs:61000,limitMs:300000,overLimit:false,help:'none'},{at,field:'scala',id:'p001',event:'reviewed',verdict:'fail',cause:'unknown',gap:null,judge:'tests',answer:'scala/p001.answer.md',passed:0,total:1},{at,event:'session-ended'});
 await w.poll();const saved=w.read().saved;
 assert.ok(saved.includes('### 물은 것 · scala/p001\n> Question 1\n\n실행 확인 · executed\n\n```scala\nval n = List(1, 2).size // 2\n```\n'));
 assert.ok(saved.includes('### 틀린 것 · scala/p001\nfail · 0/1 · 1m01s / 5m · help none\n\n```text\nFAIL  pure(3) == Some(3)\n```\n'));
 assert.ok(!saved.includes('답변·예문은 검증 전까지')&&!saved.includes('판정은 별도의 분석 기록')&&!saved.includes('답안 제출 기록'));
 assert.equal(executed.length,1);assert.ok(!saved.includes('Potential example')&&f.sent[0].includes('Potential example'));assert.ok(f.sent[0].indexOf('FAIL  pure')<f.sent[0].indexOf('코치 설명 · Coach notes'));
});
