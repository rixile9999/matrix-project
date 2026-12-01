import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,appendFileSync,existsSync,readdirSync,unlinkSync} from 'node:fs';
import {join,basename} from 'node:path';
import {createAutoNotes} from '../auto-notes.mjs';
import {lessonsFileText} from '../note-lessons.mjs';
import {writeBook} from '../book.mjs';
import {safeReader} from '../lessons.mjs';
import {at,fakeRun,folder,replyOf} from './lessons-fixture.mjs';
// What each event adds to a day's note is the verified `noteEntry` rule, whether lessons are queued and started is `lessonsDue` and `lessonsStart`,
// what is uploaded is `uploadDue` and what the screen shows is `shown`; these tests cover the worker around them: state migration, day close
// writing and idempotency, frozen snapshots, retries, ordering, baseline-then-change uploads with a settle time, deferral while the learner is
// served, local saves when Notion fails, and the books.
const DAY='2026-11-30',NEXT='2026-12-01T12:00:00.000Z';
const question=n=>({at,field:'scala',id:'p001',parent:null,event:'asked',question:'Question '+n,provider:'qwen'});
const drill=set=>({at,event:'drilled',field:'scala',set,asked:3,missed:1});
const progress='- 진행 중 · Operations';
function fixture(t,{fail=()=>'',generate,settleMs=0}={}){
 const f=folder(t);
 const calls=[],sent=[],requests=[];
 const clock={time:new Date(at)},flags={busy:false};
 const options={now:()=>clock.time,run:fakeRun,settleMs,busy:()=>flags.busy,
  generate:generate??(async r=>{requests.push(r);return r.action==='lessons'?replyOf():{message:'unused'};}),
  sync:{syncNote:async(path,md)=>{calls.push({path,md});const reason=fail(path);if(reason)throw Error(reason);if(!/NOTES\.md$/.test(path))sent.push(md);return {url:'https://www.notion.so/'+basename(path)};}}};
 return {...f,calls,sent,requests,clock,flags,options,note:(day=DAY)=>readFileSync(join(f.root,'notes',day+'.md'),'utf8')};
}
const wait=(clock,ms)=>{clock.time=new Date(clock.time.getTime()+ms);};
const keysOf=rows=>{let previous='';return rows.map(row=>previous=createHash('sha256').update(previous+'\0'+JSON.stringify(row)).digest('hex'));};

test('a drill and a recall are each one compact line at once; questions, submissions, verdicts and examples add nothing and ask no coach; first enable does not backfill',async t=>{
 const f=fixture(t);f.append(drill('core/old'));const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 f.append(question('new'),{at,field:'scala',id:'p001',depth:0,event:'answered',attempt:1,workMs:61000,help:'ai'},{at,field:'scala',id:'p001',event:'reviewed',verdict:'fail',judge:'tests',answer:'scala/p001.answer.md',passed:0,total:1},{at,field:'scala',id:'p001',event:'example',path:'scala/p001.example.md'},
  {at,event:'reviewed',field:'scala',id:'p001.1',parent:'p001',verdict:'pass',judge:'tests',answer:'scala/p001.1.answer.md'},{at,event:'session-ended'});
 await w.poll();assert.equal(f.sent.length,0);assert.equal(w.status().jobs.length,0);assert.equal(f.requests.length,0);
 f.append(drill('core/new'));await w.poll();assert.equal(f.sent.length,1);assert.ok(!f.note().includes('core/old')&&!f.note().includes('Question'));assert.ok(f.note().includes('### 오늘 · scala/core/new\n암기 기록 · 질문 3개 · 놓친 항목 1개'));
 f.append({at,event:'recalled',field:null,id:null,note:'2026-11-28',asked:2,missed:0});await w.poll();assert.equal(f.sent.length,2);assert.ok(f.note().includes('### 오늘 · 2026-11-28\n노트 복습 기록'));
 for(const word of ['FAIL','help','1m01s','p001.example','진행 중'])assert.ok(!f.note().includes(word),word);assert.equal(f.requests.length,0);
});
test('a day that is over lists what it left unfinished once, through the job path; today is not closed; a day with nothing unfinished gets no file',async t=>{
 const f=fixture(t),ran=[];const w=createAutoNotes(f.root,{...f.options,run:async(...args)=>{ran.push(args);return fakeRun(...args);}});t.after(()=>w.close());
 f.append(question(1),{at,field:'scala',id:'p001',event:'answered'},{at,field:'scala',id:'p001',event:'reviewed',verdict:'fail',judge:'tests',answer:'scala/p001.answer.md',passed:0,total:1});await w.poll();
 assert.equal(existsSync(join(f.root,'notes',DAY+'.md')),false);assert.equal(w.status().jobs.length,0);assert.equal(w.status().closedThrough,'2026-11-29');
 wait(f.clock,24*3600000);await w.poll();
 const text=f.note();assert.match(text,/^# 2026-11-30\n\n- 진행 중 · Operations\n<!-- study:auto-note [a-f0-9]{64} -->\n$/);
 assert.equal(w.status().closedThrough,'2026-11-30');assert.equal(f.sent.length,1);assert.equal(f.sent[0],text);assert.equal(f.requests.length,0);assert.equal(ran.length,0);
 // a replay and a restart add nothing and send nothing more
 await w.poll();await w.close();const again=createAutoNotes(f.root,f.options);t.after(()=>again.close());await again.poll();
 assert.equal(f.note(),text);assert.equal(f.sent.length,1);assert.equal(again.status().jobs.length,1);
 // a day whose only problem passed before it ended has no note at all; a line the note already holds is not added again
 const g=fixture(t);g.append({at,field:'scala',id:'p001',event:'reviewed',verdict:'pass',cause:'none',gap:null,judge:'tests',answer:'scala/p001.answer2.md',passed:1,total:1});
 const x=createAutoNotes(g.root,g.options);t.after(()=>x.close());g.append({at,field:'scala',id:'p001',event:'answered'});wait(g.clock,24*3600000);await x.poll();
 assert.equal(existsSync(join(g.root,'notes',DAY+'.md')),false);assert.equal(g.sent.length,0);
 const h=fixture(t);mkdirSync(join(h.root,'notes'));writeFileSync(join(h.root,'notes',DAY+'.md'),'# '+DAY+'\nMine\n'+progress+'\n');
 const y=createAutoNotes(h.root,h.options);t.after(()=>y.close());h.append(question(1));wait(h.clock,24*3600000);await y.poll();assert.equal(h.note(),'# '+DAY+'\nMine\n'+progress+'\n');
});
test('a progress line and the lessons of the same problem never land on the same day, whichever day it passes',async t=>{
 // passed on the day it was worked on: the day lists nothing, the lessons are that day's block
 const f=fixture(t),w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 f.append(f.asked,...f.rows);await w.poll();assert.ok(f.note().includes('### Operations')&&!f.note().includes('진행 중'));
 wait(f.clock,24*3600000);await w.poll();assert.ok(!f.note().includes('진행 중'));assert.equal(readdirSync(join(f.root,'notes')).filter(n=>/^\d{4}-\d{2}-\d{2}\.md$/.test(n)).length,1);
 // worked on one day and passed the next: the first day lists it, the second holds its lessons
 const g=fixture(t),x=createAutoNotes(g.root,g.options);t.after(()=>x.close());
 g.append(question(1));wait(g.clock,24*3600000);await x.poll();assert.ok(g.note().includes(progress));
 g.append(...g.rows.map(row=>({...row,at:NEXT})));await x.poll();
 assert.ok(g.note('2026-12-01').includes('### Operations')&&!g.note('2026-12-01').includes('진행 중'));assert.ok(g.note().includes(progress)&&!g.note().includes('### Operations'));
});
test('a state file from before days were closed by the clock loads without loss: undelivered rows set where closing starts, coach drafts are dropped, unfinished jobs finish, finished ones are untouched',async t=>{
 const f=fixture(t),old='2026-11-28T12:00:00.000Z';
 const rows=[{at:old,field:'scala',id:'p001',parent:null,event:'asked',question:'Early',provider:'qwen'},{at,event:'drilled',field:'scala',set:'core/a',asked:2,missed:0},f.asked,...f.rows];
 f.append(...rows);const keys=keysOf(rows),item=i=>({key:keys[i],row:rows[i],date:i===0?'2026-11-28':DAY});
 const passAt=rows.length-1;
 const state={cursor:rows.length,anchor:keys.at(-1),pending:[item(0)],error:'',
  jobs:[
   {id:'old-finished',date:'2026-11-27',records:[],committed:true,draft:'failed',sync:'synced',status:'retrying',attempts:2,next:0,version:'v',pageVersion:'p',pageBase:'v',url:'https://www.notion.so/2026-11-27.md',error:'Additional notes: provider unavailable'},
   {id:'old-line',date:DAY,records:[item(1)],committed:false,draft:'pending',sync:'pending',status:'queued',attempts:0,next:0},
   {id:'old-lessons',date:DAY,records:[item(passAt)],committed:false,draft:'pending',sync:'pending',status:'queued',attempts:0,next:0,kind:'lessons',field:'scala',problem:'p001',lessons:'pending'}],
  books:{koka:{version:'b1',pageVersion:'bp',sync:'synced',status:'synced',attempts:1,next:0,error:'',url:'https://www.notion.so/NOTES.md'}}};
 mkdirSync(join(f.root,'.coach-notes'));writeFileSync(join(f.root,'.coach-notes/state.json'),JSON.stringify(state));
 wait(f.clock,24*3600000);const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());await w.poll();
 const now=w.status();assert.equal(now.pending,undefined);assert.equal(now.closedThrough,'2026-11-30');
 assert.deepEqual(now.jobs.find(j=>j.id==='old-finished'),state.jobs[0]);assert.deepEqual(now.books.koka,state.books.koka);assert.equal(w.view().books.koka,'https://www.notion.so/NOTES.md');
 for(const id of ['old-line','old-lessons'])assert.deepEqual([now.jobs.find(j=>j.id===id).committed,now.jobs.find(j=>j.id===id).sync],[true,'synced'],id);
 assert.equal(f.requests.filter(r=>r.action!=='lessons').length,0);
 // the early question's day is closed too: the problem passed later, so that day lists it and the lessons land on the day they were written
 assert.ok(f.note('2026-11-28').includes(progress));assert.ok(f.note(DAY).includes('암기 기록')&&!f.note(DAY).includes('진행 중'));assert.ok(f.note('2026-12-01').includes('### Operations'));
 // and nothing is closed twice
 const calls=f.sent.length;await w.poll();assert.equal(f.sent.length,calls);
 // a state with nothing undelivered starts closing at yesterday, and an empty one is created that way too
 const g=fixture(t);mkdirSync(join(g.root,'.coach-notes'));writeFileSync(join(g.root,'.coach-notes/state.json'),JSON.stringify({cursor:0,anchor:'',pending:[],jobs:[],books:{},error:''}));
 const x=createAutoNotes(g.root,g.options);t.after(()=>x.close());assert.equal(x.status().closedThrough,'2026-11-29');
 const h=fixture(t),z=createAutoNotes(h.root,h.options);t.after(()=>z.close());assert.deepEqual([z.status().closedThrough,z.status().jobs.length,z.status().days],['2026-11-29',0,{}]);
});
test('failed Notion writes retry frozen snapshots across restart; newer manual edits then sync in order without duplicate facts',async t=>{
 let down=true;const f=fixture(t,{fail:()=>down?'offline':''});
 let w=createAutoNotes(f.root,f.options);f.append(drill('core/a'));await w.poll();assert.equal(w.view().note.status,'retrying');assert.match(w.view().note.error,/offline/);const first=f.note();await w.close();
 appendFileSync(join(f.root,'notes',DAY+'.md'),'\nTerminal correction\n');down=false;w=createAutoNotes(f.root,f.options);t.after(()=>w.close());wait(f.clock,60000);await w.poll();
 const frozen=f.calls.map(c=>c.md);
 assert.equal(frozen[1],frozen[0]);assert.ok(frozen[1].startsWith(first.trimEnd())&&!frozen[1].includes('Terminal correction'));
 // the correction is the next upload, after the settle time, and the line is not repeated
 wait(f.clock,1000);await w.poll();assert.equal(f.sent.length,2);assert.ok(f.sent.at(-1).includes('Terminal correction\n')&&f.sent.at(-1).startsWith(first.trimEnd()));assert.equal((w.status().jobs.length),1);assert.equal((f.note().match(/core\/a/g)||[]).length,1);
 // Simulate a crash after MD rename but before the job's committed flag persisted.
 await w.close();const file=join(f.root,'.coach-notes/state.json'),state=JSON.parse(readFileSync(file,'utf8'));state.jobs[0].committed=false;state.jobs[0].sync='pending';state.jobs[0].next=0;writeFileSync(file,JSON.stringify(state));
 const recovered=createAutoNotes(f.root,f.options);t.after(()=>recovered.close());await recovered.poll();assert.equal((f.note().match(/core\/a/g)||[]).length,1);assert.ok(f.note().includes('Terminal correction'));
});
test('partial log lines are deferred and rewritten history pauses processing with an error status',async t=>{
 const f=fixture(t);const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 appendFileSync(join(f.root,'log.jsonl'),JSON.stringify(drill('core/a')));await w.poll();assert.equal(w.status().cursor,0);
 appendFileSync(join(f.root,'log.jsonl'),'\n');await w.poll();assert.equal(f.sent.length,1);assert.equal(w.view().note.status,'idle');
 writeFileSync(join(f.root,'log.jsonl'),JSON.stringify(drill('core/replaced'))+'\n'+JSON.stringify(drill('core/b'))+'\n');await w.poll();assert.deepEqual([w.view().note.status,w.view().note.error.startsWith('Learning log changed')],['error',true]);assert.equal(f.sent.length,1);
});
test('missing Notion settings retain MD, show the waiting state and resume once settings exist',async t=>{
 const f=fixture(t);const options={...f.options,sync:undefined};let w=createAutoNotes(f.root,options);f.append(drill('core/a'));await w.poll();
 assert.deepEqual([w.view().note.status,w.view().note.error],['unconfigured','']);assert.ok(f.note().includes('scala/core/a'));await w.close();
 w=createAutoNotes(f.root,options);t.after(()=>w.close());f.append(drill('core/b'));await w.poll();assert.ok(f.note().includes('scala/core/b'));assert.equal(w.status().jobs.length,2);assert.equal(f.sent.length,0);await w.close();
 const configured=createAutoNotes(f.root,f.options);t.after(()=>configured.close());wait(f.clock,60000);await configured.poll();assert.equal(f.sent.length,2);assert.equal(configured.view().note.status,'idle');
});
test('a note file that exists when first seen is the baseline and is not uploaded; a later change is uploaded once after it has settled; the same content again is not',async t=>{
 const f=fixture(t,{settleMs:10000,fail:()=>fail?'offline':''});let fail=false;mkdirSync(join(f.root,'notes'));
 const path=join(f.root,'notes',DAY+'.md');writeFileSync(path,'# '+DAY+'\nHand written\n');
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 await w.poll();wait(f.clock,60000);await w.poll();assert.equal(f.calls.length,0);assert.deepEqual(w.status().days[DAY].sent,w.status().days[DAY].seen);
 writeFileSync(path,'# '+DAY+'\nHand written\nEdit one\n');await w.poll();assert.equal(f.calls.length,0);
 wait(f.clock,6000);writeFileSync(path,'# '+DAY+'\nHand written\nEdit two\n');await w.poll();wait(f.clock,6000);await w.poll();assert.equal(f.calls.length,0);
 wait(f.clock,5000);await w.poll();assert.equal(f.calls.length,1);assert.equal(f.sent[0],'# '+DAY+'\nHand written\nEdit two\n');assert.equal(w.view().note.url,'https://www.notion.so/'+DAY+'.md');
 wait(f.clock,60000);await w.poll();assert.equal(f.calls.length,1);
 writeFileSync(path,'# '+DAY+'\nHand written\nEdit two\n');wait(f.clock,60000);await w.poll();assert.equal(f.calls.length,1);
 // a failed upload waits and grows its wait; no manual retry is needed
 fail=true;writeFileSync(path,'# '+DAY+'\nThree\n');await w.poll();wait(f.clock,11000);await w.poll();const day=()=>w.status().days[DAY];
 assert.deepEqual([f.calls.length,day().status,day().next-f.clock.time.getTime()],[2,'retrying',5000]);assert.equal(w.view().note.status,'retrying');
 await w.poll();assert.equal(f.calls.length,2);wait(f.clock,5001);await w.poll();assert.deepEqual([f.calls.length,day().next-f.clock.time.getTime()],[3,10000]);
 fail=false;wait(f.clock,10001);await w.poll();assert.deepEqual([f.calls.length,day().status,w.view().note.status],[4,'synced','idle']);assert.equal(f.sent.at(-1),'# '+DAY+'\nThree\n');
 // with Notion not configured a change waits and is shown as such; nothing is sent
 await w.close();const quiet=fixture(t,{settleMs:0});mkdirSync(join(quiet.root,'notes'));writeFileSync(join(quiet.root,'notes',DAY+'.md'),'# one\n');
 const q=createAutoNotes(quiet.root,{...quiet.options,sync:undefined});t.after(()=>q.close());await q.poll();writeFileSync(join(quiet.root,'notes',DAY+'.md'),'# two\n');await q.poll();
 assert.equal(q.view().note.status,'unconfigured');assert.equal(quiet.calls.length,0);
});
test('a lessons job does not start while the learner is served, costs no attempt, and starts on a later poll',async t=>{
 const f=fixture(t);const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 f.flags.busy=true;f.append(f.asked,...f.rows);await w.poll();
 const job=()=>w.status().jobs.find(j=>j.kind==='lessons');
 assert.equal(f.requests.length,0);assert.deepEqual([job().attempts,job().next,job().status,job().lessons],[0,0,'queued','pending']);assert.equal(w.view().note.status,'working');assert.equal(existsSync(join(f.root,'scala/p001.lessons.md')),false);
 await w.poll();assert.equal(f.requests.length,0);
 f.flags.busy=false;await w.poll();assert.equal(f.requests.length,1);assert.equal(job().lessons,'done');assert.ok(existsSync(join(f.root,'scala/p001.lessons.md')));assert.equal(w.view().note.status,'idle');
 // a drill line of the same day is not held back by it
 const g=fixture(t);const x=createAutoNotes(g.root,g.options);t.after(()=>x.close());g.flags.busy=true;g.append(drill('core/z'));await x.poll();assert.equal(g.sent.length,1);
});
test('the note line shows the books that were uploaded and the status of the unfinished items: working, retrying with its error, idle after recovery',async t=>{
 let down=false;const f=fixture(t,{fail:path=>down&&!/NOTES/.test(path)?'day offline':''});const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 assert.deepEqual(w.view(),{note:{status:'idle',error:'',url:''},books:{}});
 f.append(f.asked,...f.rows);down=true;await w.poll();
 const view=w.view();assert.deepEqual([view.note.status,view.note.error],['retrying','Notion: day offline']);assert.deepEqual(view.books,{scala:'https://www.notion.so/NOTES.md'});
 down=false;wait(f.clock,60000);await w.poll();assert.deepEqual(w.view(),{note:{status:'idle',error:'',url:'https://www.notion.so/'+DAY+'.md'},books:{scala:'https://www.notion.so/NOTES.md'}});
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

// ---- the merge of a field's book ----
// Whether it is due is the verified `mergeIsDue` and which groups are accepted is `acceptsMergeGroups` (coach/test/merge.test.mjs covers the
// merge itself); these tests cover the worker around them: the trigger over the log and the files, the shared busy gate and backoff, restarts, the mirror.
const MERGE='scala/NOTES.merge.md';
const goalOf=(...problems)=>'# Goal\n\n```study-goal\n'+JSON.stringify({title:'Scala',criteria:problems.map((problem,i)=>({id:'c'+i,problem:problem+'.md',description:'x'}))})+'\n```\n';
const two={lessons:[{title:'Rule one',example:'val a = 1 // 1',line:''},{title:'Rule two',example:'val b = 2 // 2',line:''}],errors:[{message:'Msg one',meaning:'m',example:'val e = 1 // 1'},{message:'Msg two',meaning:'m',example:'val e = 2 // 2'}],terms:[]};
const lessonsOf=(id,items)=>lessonsFileText({problem:'scala/'+id,title:'Problem '+id,provider:'codex',createdAt:at,items});
function merging(t,{goal=goalOf('p001'),items=two,reply=()=>({provider:'qwen',message:'ok',merge:[{keep:'E1',drop:['E2']}]})}={}){
 const asks=[],f=fixture(t,{generate:async r=>{asks.push(r);return reply(r);}});
 f.put('GOAL.md',goal);f.put('p001.lessons.md',lessonsOf('p001',items));f.append(f.asked,...f.rows);
 return {...f,asks,merged:()=>existsSync(join(f.root,MERGE))};
}
const pass2={at,field:'scala',id:'p002',parent:null,depth:0,proposal:false,event:'reviewed',verdict:'pass',judge:'tests',answer:'scala/p002.answer.md'};
test('the merge waits for the goal and for every lessons file, is deferred while the learner is served, then runs once; the regenerated book is mirrored; a restart repeats nothing',async t=>{
 const f=merging(t,{goal:goalOf('p001','p002')}),w=createAutoNotes(f.root,f.options);t.after(()=>w.close());
 await w.poll();assert.equal(f.asks.length,0);assert.equal(f.merged(),false);
 // the second problem passes and has its lessons, but the learner is being served: nothing is asked and no attempt is used
 f.put('p002.md','# Two\n');f.put('p002.lessons.md',lessonsOf('p002',{lessons:[{title:'Rule three',example:'val c = 3 // 3',line:''}],errors:[],terms:[]}));
 f.append(pass2);f.flags.busy=true;await w.poll();assert.equal(f.asks.length,0);assert.equal(w.status().merges.scala,undefined);
 f.flags.busy=false;await w.poll();
 assert.equal(f.asks.length,1);assert.deepEqual([f.asks[0].action,f.asks[0].provider],['merge','qwen']);assert.ok(f.asks[0].problem.startsWith('L1 Rule one\nL2 Rule two\nL3 Rule three\nE1 Msg one — m\nE2 Msg two — m'));
 assert.equal(f.merged(),true);assert.equal(w.status().merges.scala.status,'done');
 const noted=readFileSync(join(f.root,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse).filter(e=>e.event==='noted');assert.deepEqual(noted,[{at,field:'scala',id:null,parent:null,depth:null,event:'noted',provider:'qwen',merged:1}]);
 const book=readFileSync(join(f.root,'scala/NOTES.md'),'utf8');assert.ok(book.includes('Msg one')&&!book.includes('Msg two')&&book.includes('Rule three'));
 const sent=f.calls.filter(c=>/NOTES\.md$/.test(c.path));assert.equal(sent.length,1);assert.ok(sent[0].md.includes('Msg one')&&!sent[0].md.includes('Msg two'));
 await w.poll();await w.close();const again=createAutoNotes(f.root,f.options);t.after(()=>again.close());await again.poll();wait(f.clock,60000);await again.poll();
 assert.equal(f.asks.length,1);assert.equal(f.calls.filter(c=>/NOTES\.md$/.test(c.path)).length,1);assert.equal(readFileSync(join(f.root,'log.jsonl'),'utf8').split('\n').filter(l=>l.includes('"noted"')).length,1);
 // the file is the only record: deleting it makes the merge due again
 unlinkSync(join(f.root,MERGE));await again.poll();assert.equal(f.asks.length,2);
});
test('a coach that is unavailable leaves nothing written, retries with growing waits and holds nothing else back: a drill line is still written and sent',async t=>{
 let mode='down';const f=merging(t,{reply:()=>{if(mode==='down')throw Error('coach down');return {provider:'qwen',message:'ok',merge:[{keep:'L1',drop:['L2']}]};}});
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());await w.poll();
 const m=()=>w.status().merges.scala;
 assert.deepEqual([f.asks.length,m().status,m().error,m().next-f.clock.time.getTime()],[1,'retrying','Merge: coach down',5000]);assert.equal(f.merged(),false);assert.equal(w.view().note.status,'retrying');assert.match(w.view().note.error,/coach down/);
 f.append(drill('core/z'));await w.poll();assert.equal(f.sent.length,1);assert.ok(f.note().includes('scala/core/z'));assert.equal(f.asks.length,1);
 wait(f.clock,5001);await w.poll();assert.deepEqual([f.asks.length,m().next-f.clock.time.getTime()],[2,10000]);
 wait(f.clock,10001);mode='ok';await w.poll();assert.equal(f.asks.length,3);assert.deepEqual([m().status,m().attempts,m().error],['done',0,'']);assert.equal(f.merged(),true);
 assert.ok(!readFileSync(join(f.root,'scala/NOTES.md'),'utf8').includes('Rule two'));assert.equal(w.view().note.status,'idle');
});
test('a book with fewer than two items in every section gets its empty merge file without a coach call, and a field without a complete goal gets none',async t=>{
 const f=merging(t,{items:{lessons:[{title:'Only rule',example:'val a = 1 // 1',line:''}],errors:[],terms:[]}});
 const w=createAutoNotes(f.root,f.options);t.after(()=>w.close());await w.poll();
 assert.equal(f.asks.length,0);assert.match(readFileSync(join(f.root,MERGE),'utf8'),/"groups": \[\]/);
 const g=merging(t,{goal:'no goal block'}),x=createAutoNotes(g.root,g.options);t.after(()=>x.close());await x.poll();assert.equal(g.asks.length,0);assert.equal(g.merged(),false);
});
