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
 assert.equal(f.sent[0],note.saved);assert.equal(f.requests[0].provider,'qwen');assert.ok(f.requests[0].problem.includes('# Saved problem'));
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
 appendFileSync(join(f.root,'notes/2026-11-30.md'),'\nTerminal correction\n');fail=false;w=createAutoNotes(f.root,options);t.after(()=>w.close());await w.retry();assert.equal(attempts[1],first);await w.poll();assert.ok(attempts[2].endsWith('Terminal correction\n'));assert.equal((w.read().saved.match(/Question 1/g)||[]).length,1);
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
 writeFileSync(join(f.root,original.path),original.saved);await service.poll();assert.equal(f.sent.at(-1),original.saved);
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
