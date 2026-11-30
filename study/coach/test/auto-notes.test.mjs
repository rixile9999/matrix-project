import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,appendFileSync,existsSync,readdirSync} from 'node:fs';
import {join,basename} from 'node:path';
import {createAutoNotes} from '../auto-notes.mjs';
import {createNoteService} from '../notes.mjs';
import {lessonsFileText} from '../note-lessons.mjs';
import {writeBook} from '../book.mjs';
import {safeReader} from '../lessons.mjs';
import {at,fakeRun,folder,replyOf} from './lessons-fixture.mjs';
// What each event adds to a day's note is the verified `noteEntry` rule and whether lessons are queued is `lessonsDue`; these tests cover the
// worker around them: idempotency, frozen snapshots, retries, ordering, the unverified section, local saves when Notion fails, and the books.
const DAY='2026-11-30';
const question=n=>({at,field:'scala',id:'p001',parent:null,event:'asked',question:'Question '+n,provider:'qwen'});
const ended={at,event:'session-ended'};
const progress='- 진행 중 · Operations';
function fixture(t,{fail=()=>'',generate}={}){
 const f=folder(t);
 const calls=[],sent=[],requests=[];
 const clock={time:new Date(at)};
 const options={now:()=>clock.time,run:fakeRun,
  generate:generate??(async r=>{requests.push(r);return r.action==='lessons'?replyOf():{markdown:'## Unverified\nPotential example'};}),
  sync:{syncNote:async(path,md)=>{calls.push({path,md});const reason=fail(path);if(reason)throw Error(reason);if(!/NOTES\.md$/.test(path))sent.push(md);return {url:'https://www.notion.so/'+basename(path)};}}};
 return {...f,calls,sent,requests,clock,options,note:()=>readFileSync(join(f.root,'notes',DAY+'.md'),'utf8')};
}
const wait=(clock,ms)=>{clock.time=new Date(clock.time.getTime()+ms);};

test('a day holds what a session end leaves unfinished, not each question; existing MD is preserved, generated material is quarantined, scans do not duplicate',async t=>{
 const f=fixture(t);mkdirSync(join(f.root,'notes'));writeFileSync(join(f.root,'notes',DAY+'.md'),'# '+DAY+'\nMy hand-written note\n');
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());f.append(question(1),question(2),question(3),question(4));await w.poll();assert.equal(f.sent.length,0);assert.equal(f.requests.length,0);
 f.append(ended);await w.poll();const note=w.read();assert.equal(note.status,'synced');assert.ok(note.saved.includes('My hand-written note')&&note.saved.includes(progress));assert.ok(!note.saved.includes('Question')&&!note.saved.includes('Potential example'));assert.ok(note.pending.includes('Potential example'));
 assert.ok(f.sent[0].startsWith(note.saved.trimEnd()));assert.ok(f.sent[0].indexOf('## 코치 설명 · Coach notes')>f.sent[0].indexOf(progress));assert.ok(f.sent[0].includes('Potential example'));assert.ok(!note.saved.includes('코치 설명 · Coach notes'));assert.equal(f.requests[0].provider,'qwen');assert.ok(f.requests[0].problem.includes('# Operations'));
 await w.poll();assert.equal(f.sent.length,1);assert.equal(w.read().saved,note.saved);
});
test('first enable does not backfill; a session end, a drill and a recall flush new records; a child pass alone neither flushes nor queues lessons',async t=>{
 const f=fixture(t);f.append({at,field:'scala',set:'core/old',event:'drilled',asked:1,missed:0});const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 f.append(question('new'),{at,event:'reviewed',field:'scala',id:'p001.1',parent:'p001',verdict:'pass',judge:'tests',answer:'scala/p001.1.answer.md'});await w.poll();assert.equal(f.sent.length,0);assert.equal(w.status().jobs.length,0);
 f.append(ended);await w.poll();assert.equal(f.sent.length,1);assert.ok(!f.note().includes('core/old')&&f.note().includes(progress));
 f.append({at,event:'drilled',field:'scala',set:'core/new',asked:3,missed:1});await w.poll();assert.equal(f.sent.length,2);assert.ok(f.note().includes('### 오늘 · scala/core/new\n암기 기록 · 질문 3개 · 놓친 항목 1개'));
 f.append({at,event:'recalled',field:null,id:null,note:'2026-11-28',asked:2,missed:0});await w.poll();assert.equal(f.sent.length,3);assert.ok(f.note().includes('### 오늘 · 2026-11-28\n노트 복습 기록'));
});
test('failed Notion writes retry frozen snapshots across restart; newer manual edits then sync in order without duplicate facts',async t=>{
 let down=true;const f=fixture(t,{fail:()=>down?'offline':''});const attempts=f.sent;
 let w=createAutoNotes(f.root,f.options);f.append(question(1),ended);await w.poll();assert.equal(w.read().status,'retrying');const first=w.read().saved;await w.close();
 appendFileSync(join(f.root,'notes',DAY+'.md'),'\nTerminal correction\n');down=false;w=createAutoNotes(f.root,f.options);t.after(()=>w.close());wait(f.clock,60000);await w.retry();
 const frozen=f.calls.filter(c=>!/NOTES/.test(c.path)).map(c=>c.md);
 assert.equal(frozen[1],frozen[0]);assert.ok(frozen[1].startsWith(first.trimEnd())&&frozen[1].includes('## 코치 설명 · Coach notes'));await w.poll();assert.ok(attempts.at(-1).includes('Terminal correction\n')&&attempts.at(-1).indexOf('Terminal correction')<attempts.at(-1).indexOf('## 코치 설명 · Coach notes'));assert.equal((w.read().saved.match(/진행 중/g)||[]).length,1);
 // Simulate a crash after MD rename but before the job's committed flag persisted.
 await w.close();const file=join(f.root,'.coach-notes/state.json'),state=JSON.parse(readFileSync(file,'utf8'));state.jobs[0].committed=false;state.jobs[0].sync='pending';state.jobs[0].next=0;writeFileSync(file,JSON.stringify(state));
 const recovered=createAutoNotes(f.root,f.options);t.after(()=>recovered.close());await recovered.poll();assert.equal((recovered.read().saved.match(/진행 중/g)||[]).length,1);assert.ok(recovered.read().saved.includes('Terminal correction'));
});
test('partial log lines are deferred, rewritten history pauses processing, generation failure still saves and syncs recorded facts',async t=>{
 const f=fixture(t,{generate:async()=>{throw Error('provider unavailable');}});const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 appendFileSync(join(f.root,'log.jsonl'),JSON.stringify(question(1)));await w.poll();assert.equal(w.status().cursor,0);
 appendFileSync(join(f.root,'log.jsonl'),'\n');f.append(ended);await w.poll();assert.equal(f.sent.length,1);assert.equal(w.read().status,'retrying');assert.ok(w.read().saved.includes(progress));assert.equal(w.read().pending,'');
 writeFileSync(join(f.root,'log.jsonl'),JSON.stringify(question('replaced'))+'\n'+JSON.stringify(ended)+'\n');await w.poll();assert.equal(w.read().status,'error');assert.equal(f.sent.length,1);
});
test('automatic notes need no review; optional corrections reject stale versions and removed manual creation endpoints',async t=>{
 const f=fixture(t),service=createNoteService(f.root,f.options);t.after(()=>service.close());
 await assert.rejects(service.perform('generate',{}),/Unknown/);await assert.rejects(service.perform('sync',{}),/Unknown/);
 f.append(question(1),ended);await service.poll();const original=service.read();
 const saved=await service.perform('save',{note:{...original,markdown:'# '+DAY+'\nCorrected terminology'}});assert.ok(saved.note.saved.includes('Corrected terminology'));assert.ok(saved.note.saved.includes('<!-- study:auto-note'));
 await assert.rejects(service.perform('save',{note:original}),/changed on disk/);await service.poll();assert.ok(f.sent.at(-1).includes('Corrected terminology'));
 writeFileSync(join(f.root,original.path),original.saved);await service.poll();assert.ok(f.sent.at(-1).startsWith(original.saved.trimEnd()));
});
test('missing Notion settings retain MD and restart resumes pending records until the next flush',async t=>{
 const f=fixture(t);const options={...f.options,sync:undefined};let w=createAutoNotes(f.root,options);f.append(question(1));await w.poll();await w.close();
 w=createAutoNotes(f.root,options);t.after(()=>w.close());f.append(ended);await w.poll();assert.equal(w.read().status,'unconfigured');assert.ok(existsSync(join(f.root,w.read().path)));
 f.append(question(2),{at,event:'drilled',field:'scala',set:'core/b',asked:2,missed:0});await w.poll();assert.ok(w.read().saved.includes('scala/core/b'));
 assert.equal(w.status().jobs.length,2);
});
test('proposal records and example archives never become entries; the draft is still made from the proposal Markdown',async t=>{
 const f=fixture(t);f.put('p001.1.proposal.md','# Actual proposal');f.put('p001.1.md','# Different published problem');f.put('p001.1.proposal.answer.md','Submitted proposal answer');
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 const base={at,field:'scala',id:'p001.1',parent:'p001',depth:1,proposal:true,source:'scala/p001.1.proposal.md'};
 f.append({...base,event:'answered'},{...base,event:'example',path:'scala/p001.1.proposal.example.md',verified:false},ended);
 await w.poll();assert.ok(f.requests[0].problem.includes('# Actual proposal'));assert.ok(f.requests[0].problem.includes('Submitted proposal answer'));assert.ok(!f.requests[0].problem.includes('# Different published problem'));
 assert.ok(w.read().saved.includes(progress));assert.ok(!w.read().saved.includes('proposal')&&!w.read().saved.includes('검증 대기'));assert.ok(!w.read().saved.includes('Potential example'));
});
test('a draft that appears after the first sync syncs the day again; the canonical file is untouched and no fact is repeated',async t=>{
 let ready=false;const f=fixture(t,{generate:async()=>{if(!ready)throw Error('provider unavailable');return {markdown:'## 오늘\nlate draft'};}});const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 f.append(question(1),ended);await w.poll();assert.equal(f.sent.length,1);assert.ok(!f.sent[0].includes('코치 설명 · Coach notes'));
 const canonicalBefore=f.note();ready=true;wait(f.clock,60000);await w.retry();await w.poll();
 assert.equal(f.sent.length,2);assert.ok(f.sent[1].startsWith(canonicalBefore.trimEnd()));assert.ok(f.sent[1].includes('## 코치 설명 · Coach notes')&&f.sent[1].includes('late draft'));assert.equal((f.sent[1].match(/진행 중/g)||[]).length,1);
 assert.equal(f.note(),canonicalBefore);await w.poll();assert.equal(f.sent.length,2);
});
test('a day synced before the unverified section existed is brought up to date on the next run; a day without drafts is not synced again',async t=>{
 const f=fixture(t);let w=createAutoNotes(f.root,f.options);f.append(question(1),ended);await w.poll();await w.close();
 const file=join(f.root,'.coach-notes/state.json'),state=JSON.parse(readFileSync(file,'utf8')),canonicalBefore=f.note();
 for(const job of state.jobs){delete job.pageVersion;delete job.pageBase;}writeFileSync(file,JSON.stringify(state));
 w=createAutoNotes(f.root,f.options);t.after(()=>w.close());await w.poll();
 assert.equal(f.sent.length,2);assert.ok(f.sent[1].includes('## 코치 설명 · Coach notes')&&f.sent[1].startsWith(canonicalBefore.trimEnd()));assert.equal(f.note(),canonicalBefore);
 const quiet=fixture(t,{generate:async()=>{throw Error('none');}}),q=createAutoNotes(quiet.root,quiet.options);t.after(()=>q.close());
 quiet.append(question(1),ended);await q.poll();const qfile=join(quiet.root,'.coach-notes/state.json'),qs=JSON.parse(readFileSync(qfile,'utf8'));await q.close();for(const job of qs.jobs){delete job.pageVersion;delete job.pageBase;job.draft='ready';}writeFileSync(qfile,JSON.stringify(qs));
 const again=createAutoNotes(quiet.root,quiet.options);t.after(()=>again.close());await again.poll();assert.equal(quiet.sent.length,1);
});
test('submissions, verdicts, questions and examples leave no entry of their own; nothing is executed for them; a day with nothing unfinished has no note',async t=>{
 const f=fixture(t);const ran=[];const w=createAutoNotes(f.root,{...f.options,run:async(...args)=>{ran.push(args);return fakeRun(...args);}});t.after(()=>w.close());
 f.append(question(1),{at,field:'scala',id:'p001',depth:0,event:'answered',attempt:1,workMs:61000,limitMs:300000,overLimit:true,help:'ai'},{at,field:'scala',id:'p001',event:'reviewed',verdict:'fail',cause:'unknown',gap:null,judge:'tests',answer:'scala/p001.answer.md',passed:0,total:1},{at,field:'scala',id:'p001',event:'example',path:'scala/p001.example.md',kind:'fact'},ended);
 await w.poll();const saved=w.read().saved;assert.equal(saved,'# '+DAY+'\n\n'+progress+'\n'+saved.slice(saved.indexOf('<!--')));
 for(const word of ['Question','FAIL','help','1m01s','p001.example','예제','틀린 것','판정'])assert.ok(!saved.includes(word),word);assert.equal(ran.length,0);
 // a problem that passed before leaves nothing to list: the day has no note, no page and no explanation request
 const g=fixture(t);g.append({at,field:'scala',id:'p001',event:'reviewed',verdict:'pass',cause:'none',gap:null,judge:'tests',answer:'scala/p001.answer2.md',passed:1,total:1});
 const x=createAutoNotes(g.root,g.options);t.after(()=>x.close());g.append(question(1),ended);await x.poll();
 assert.equal(existsSync(join(g.root,'notes',DAY+'.md')),false);assert.equal(g.sent.length,0);assert.equal(g.requests.length,0);assert.equal(x.status().jobs.length,1);
});

// ---- lessons of a passed problem ----
test('the first executed pass of a root problem writes its lessons once, adds one block to that day, mirrors the book on its own page and is never processed again',async t=>{
 const f=fixture(t,{generate:async r=>{f.requests.push(r);return r.action==='lessons'?replyOf({lessons:[...replyOf().lessons,{title:'A wrong claim',example:'val wrong = 1 // 2',line:''}]}):{markdown:'## unused'};}});
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 f.append(f.asked,...f.rows);await w.poll();
 assert.equal(f.requests.filter(r=>r.action==='lessons').length,1);
 assert.ok(existsSync(join(f.root,'scala/p001.lessons.md'))&&existsSync(join(f.root,'scala/NOTES.md')));
 const noted=readFileSync(join(f.root,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse).filter(e=>e.event==='noted');assert.deepEqual(noted.map(e=>[e.id,e.lessons,e.errors,e.terms]),[['p001',1,1,1]]);
 const day=f.note();assert.ok(day.startsWith('# '+DAY+'\n\n### Operations\n\n**A size is counted**\n```scala\nval sizeOf = List(1, 2, 3).size // 3\n```\nOne line.\n\n**자주 만나는 오류**\n\n**`Required: B`**'));
 assert.ok(day.includes('- **타입 매개변수 (type parameter)** — A name for a type.')&&!day.includes('A wrong claim')&&!day.includes('진행 중'));
 for(const word of ['Question','FAIL','help','attempt','판정','p001'])assert.ok(!day.includes(word),word);
 // dated page: block plus the unverified section holding what no execution confirmed; book page apart
 const dated=f.calls.find(c=>/2026-11-30\.md$/.test(c.path)),book=f.calls.find(c=>/NOTES\.md$/.test(c.path));
 assert.ok(dated.md.startsWith(day.trimEnd())&&dated.md.includes('## 코치 설명 · Coach notes')&&dated.md.indexOf('A wrong claim')>dated.md.indexOf('## 코치 설명'));
 assert.ok(book.md.startsWith('# scala · 노트\n\n## Operations\n')&&!book.md.includes('Generated from')&&!book.md.includes('A wrong claim'));
 assert.equal(w.status().books.scala.sync,'synced');
 // a replay and a later pass of the same problem do nothing more
 const calls=f.calls.length;await w.poll();f.append(f.passRow);await w.poll();
 assert.equal(f.requests.filter(r=>r.action==='lessons').length,1);assert.equal(f.calls.length,calls);assert.equal(w.status().jobs.filter(j=>j.kind==='lessons').length,1);assert.equal((f.note().match(/### Operations/g)||[]).length,1);
});
test('a coach or verifier that is unavailable writes nothing and retries with growing waits; a failed lesson set still ends the job when nothing survives',async t=>{
 let mode='down';const f=fixture(t,{generate:async r=>{f.requests.push(r);if(mode==='down')throw Error('coach down');return replyOf(mode==='gone'?{lessons:[{title:'T',example:'val missing = 1 // 1',line:''}]}:{});}});
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 f.append(f.asked,...f.rows);await w.poll();
 const job=()=>w.status().jobs.find(j=>j.kind==='lessons');
 assert.deepEqual([job().status,job().error,job().next-f.clock.time.getTime()],['retrying','Lessons: coach down',5000]);
 assert.equal(existsSync(join(f.root,'scala/p001.lessons.md')),false);assert.equal(f.sent.length,0);
 await w.poll();assert.equal(f.requests.length,1);
 wait(f.clock,5001);mode='gone';await w.poll();assert.equal(f.requests.length,2);assert.match(job().error,/Verifier unavailable/);assert.equal(job().next-f.clock.time.getTime(),10000);assert.equal(existsSync(join(f.root,'scala/p001.lessons.md')),false);
 wait(f.clock,10001);mode='ok';await w.poll();assert.equal(f.requests.length,3);assert.ok(existsSync(join(f.root,'scala/p001.lessons.md')));assert.equal(job().lessons,'done');
 // nothing survives: the file holds empty lists, so the problem is not retried; the unverified item still has its page, the day no canonical block
 const g=fixture(t,{generate:async r=>{g.requests.push(r);return replyOf({lessons:[{title:'Only a claim',example:'val wrong = 1 // 2',line:''}],errors:[],terms:[]});}});
 const x=createAutoNotes(g.root,g.options);t.after(()=>x.close());g.append(g.asked,...g.rows);await x.poll();
 assert.ok(readFileSync(join(g.root,'scala/p001.lessons.md'),'utf8').includes('"lessons": []'));assert.equal(existsSync(join(g.root,'scala/NOTES.md')),false);assert.equal(existsSync(join(g.root,'notes',DAY+'.md')),false);
 assert.equal(g.sent.length,1);assert.ok(g.sent[0].startsWith('# '+DAY+'\n')&&g.sent[0].includes('Only a claim'));await x.poll();assert.equal(g.requests.length,1);
});
test('the book page is synced apart from the dated notes: each fails and retries alone, a retry sends the same snapshot, a changed book is sent again',async t=>{
 let bookDown=true,dayDown=false;
 const f=fixture(t,{fail:path=>/NOTES\.md$/.test(path)?(bookDown?'book offline':''):(dayDown?'day offline':'')});
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 f.append(f.asked,...f.rows);await w.poll();
 const book=()=>w.status().books.scala,dated=()=>w.status().jobs.find(j=>j.kind==='lessons');
 assert.deepEqual([book().sync,book().status,dated().sync],['failed','retrying','synced']);assert.match(book().error,/book offline/);
 const firstBook=f.calls.filter(c=>/NOTES/.test(c.path));assert.equal(firstBook.length,1);
 await w.poll();assert.equal(f.calls.filter(c=>/NOTES/.test(c.path)).length,1);
 wait(f.clock,5001);bookDown=false;await w.poll();
 const books=f.calls.filter(c=>/NOTES/.test(c.path));assert.equal(books.length,2);assert.equal(books[1].md,books[0].md);assert.equal(book().sync,'synced');
 // the book changes (a lessons file arrives from the backfill command): sent again, while the dated page is down and does not matter
 dayDown=true;
 const dir=join(f.root,'scala');writeFileSync(join(dir,'p009.md'),'# Later problem\n');
 writeFileSync(join(dir,'p009.lessons.md'),lessonsFileText({problem:'scala/p009',title:'Later problem',provider:'codex',createdAt:at,items:{lessons:[{title:'Later rule',example:'val z = 1 // 1',line:''}],errors:[],terms:[]}}));
 writeBook({root:f.root,field:'scala',safeRead:safeReader()});await w.poll();
 const after=f.calls.filter(c=>/NOTES/.test(c.path));assert.equal(after.length,3);assert.ok(after[2].md.includes('Later rule')&&after[2].md.startsWith('# scala · 노트'));
 // the dated side is independent too: its failure left the book synced, and it recovers alone
 f.append({at,event:'drilled',field:'scala',set:'core/z',asked:1,missed:0});await w.poll();
 const day=w.status().jobs.at(-1);assert.equal(day.sync,'failed');assert.equal(book().sync,'synced');dayDown=false;wait(f.clock,60000);await w.poll();assert.equal(w.status().jobs.at(-1).sync,'synced');assert.equal(f.calls.filter(c=>/NOTES/.test(c.path)).length,3);
});
test('without Notion settings the book and the lessons stay local and the book is not marked synced',async t=>{
 const f=fixture(t);const w=createAutoNotes(f.root,{...f.options,sync:undefined});t.after(()=>w.close());
 f.append(f.asked,...f.rows);await w.poll();
 assert.ok(existsSync(join(f.root,'scala/NOTES.md'))&&existsSync(join(f.root,'scala/p001.lessons.md')));
 assert.deepEqual([w.status().books.scala.sync,w.status().books.scala.status],['pending','unconfigured']);assert.ok(readdirSync(join(f.root,'notes')).includes(DAY+'.md'));
});
