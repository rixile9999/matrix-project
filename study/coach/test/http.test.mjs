import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,readdirSync,rmSync,symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { createCoachHandler } from '../http.mjs';
async function fixture(t,ask){
 const dir=mkdtempSync(join(tmpdir(),'coach-http-'));mkdirSync(join(dir,'scala'));writeFileSync(join(dir,'scala/p001.md'),'# Example\nA problem');writeFileSync(join(dir,'log.jsonl'),'');
 const handler=createCoachHandler(dir,{ask});const server=createServer(async(req,res)=>{if(!await handler(req,res)){res.writeHead(404);res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await handler.close();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});});const url=`http://127.0.0.1:${server.address().port}`;
 const config=await(await fetch(url+'/api/coach/problems')).json();
 const post=(path,b,headers={})=>fetch(url+'/api/coach/'+path,{method:'POST',headers:{'content-type':'application/json','x-study-coach':config.token,...headers},body:JSON.stringify(b)});
 const open=await(await post('open',{path:'scala/p001.md'})).json();return {dir,url,post,handler,frame:open.frame};
}
test('Markdown source, disk conflict, append-only submissions and retry identity',async t=>{
 const f=await fixture(t);const b={...f.frame,draft:'first draft',requestId:'12345678-abcd-1234-abcd-123456789000'};
 assert.equal((await f.post('save',b)).status,200);writeFileSync(join(f.dir,'scala/p001.draft.md'),'terminal edit');
 assert.equal((await f.post('save',b)).status,409);assert.equal(readFileSync(join(f.dir,'scala/p001.draft.md'),'utf8'),'terminal edit');
 assert.equal((await f.post('submit',b)).status,200);assert.equal((await f.post('submit',b)).status,200);
 assert.equal((await f.post('submit',{...b,draft:'changed'})).status,409);
 assert.equal(readdirSync(join(f.dir,'scala')).filter(n=>n.includes('.answer')).length,1);
 assert.equal(readFileSync(join(f.dir,'log.jsonl'),'utf8').trim().split('\n').length,1);
 assert.ok(readFileSync(join(f.dir,'scala/p001.answer.md'),'utf8').endsWith('first draft'));
});
test('real HTTP coach projection: messages and nested proposals persist in Markdown, no invented grading events',async t=>{
 let received;const f=await fixture(t,async request=>{received=request;return {message:'A question',subproblem:{title:'Smaller',prompt:'Why?'}};});
 const b={...f.frame,draft:'parent draft',provider:'codex',action:'chat',message:'Why?',selection:'parent'};
 const chat=await(await f.post('ask',b)).json();assert.ok(chat.frame.dialogue.includes('A question'));assert.equal(received.selection,'parent');
 const child=await(await f.post('ask',{...b,action:'subproblem'})).json();assert.equal(child.frame.path,'scala/p001.1.proposal.md');assert.equal(child.frame.proposal,true);
 const grandchild=await(await f.post('ask',{...b,...child.frame,action:'subproblem'})).json();assert.equal(grandchild.frame.path,'scala/p001.1.1.proposal.md');
 const submission={...b,...child.frame,draft:'answer',requestId:'12345678901234567'};
 assert.equal((await f.post('submit',submission)).status,200);
 assert.equal((await f.post('submit',submission)).status,200);
 assert.equal((await f.post('submit',{...submission,draft:'changed'})).status,409);
 assert.equal((await f.post('submit',{...submission,draft:'second answer',requestId:'22345678901234567'})).status,200);
 assert.ok(readFileSync(join(f.dir,'scala/p001.1.proposal.answer.md'),'utf8').endsWith('answer'));
 assert.ok(readFileSync(join(f.dir,'scala/p001.1.proposal.answer2.md'),'utf8').endsWith('second answer'));
 const rows=readFileSync(join(f.dir,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.deepEqual(rows.filter(e=>e.event==='answered').map(e=>[e.id,e.parent,e.depth,e.proposal,e.source]),[
  ['p001.1','p001',1,true,'scala/p001.1.proposal.md'],['p001.1','p001',1,true,'scala/p001.1.proposal.md']
 ]);
 assert.deepEqual(readFileSync(join(f.dir,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse).map(e=>e.event),['asked','answered','answered']);
});
test('untrusted origins, request token, traversal and symlink paths are rejected',async t=>{
 const f=await fixture(t);assert.equal((await f.post('ask',{}, {origin:'https://evil.example'})).status,403);
 assert.equal((await f.post('ask',{}, {'x-study-coach':'bad'})).status,403);
 assert.equal((await f.post('open',{path:'../README.md'})).status,400);
 symlinkSync(join(f.dir,'log.jsonl'),join(f.dir,'scala/p002.md'));
 assert.equal((await f.post('open',{path:'scala/p002.md'})).status,400);
});
test('concurrent requests are refused; disconnected CLI work is cancelled without writing replies',async t=>{
 let enter;const entered=new Promise(r=>enter=r);let stopped;const cancelled=new Promise(r=>stopped=r);
 const f=await fixture(t,(_request,{signal})=>new Promise((_,reject)=>{enter();signal.addEventListener('abort',()=>{stopped();reject(new Error('cancelled'));},{once:true});}));
 const controller=new AbortController();const config=await(await fetch(f.url+'/api/coach/problems')).json();
 const pending=fetch(f.url+'/api/coach/ask',{method:'POST',signal:controller.signal,headers:{'x-study-coach':config.token},body:JSON.stringify({...f.frame,draft:'',provider:'codex',action:'chat',message:'x'})}).catch(()=>{});
 await entered;assert.equal((await f.post('save',{...f.frame,draft:'x'})).status,409);controller.abort();await cancelled;await pending;
 assert.equal(readdirSync(join(f.dir,'scala')).length,1);
});

test('session end is idempotent and starts automatic notes without a selected problem or manual generation',async t=>{
 const f=await fixture(t,async()=>({message:'hint',markdown:'unverified material'}));
 const b={...f.frame,provider:'codex',action:'chat',message:'Why?'};
 await f.post('ask',b);
 assert.equal((await f.post('session-ended',{})).status,200);
 assert.equal((await f.post('session-ended',{})).status,200);
 await f.handler.poll();
 const events=readFileSync(join(f.dir,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(events.filter(e=>e.event==='session-ended').length,1);
 const status=await(await fetch(f.url+'/api/coach/notes-status')).json();assert.ok(status.note.saved.includes('Why?'));assert.ok(!status.note.saved.includes('unverified material'));
 assert.equal((await f.post('notes-generate',{})).status,404);
 assert.equal((await f.post('session-ended',{}, {'x-study-coach':'bad'})).status,403);
});

test('examples persist beside canonical and proposed problems, retain earlier versions and record provenance without a verdict',async t=>{
 let n=0;const f=await fixture(t,async()=>({message:'```scala\nval value = '+(++n)+'\n```'}));
 const b={...f.frame,provider:'qwen',action:'example',message:'An example'};
 const first=await(await f.post('ask',b)).json();assert.ok(first.message.includes('scala/p001.example.md'));assert.ok(first.frame.dialogue.includes('Example file / 예제 파일: `scala/p001.example.md`'));
 const original=readFileSync(join(f.dir,'scala/p001.example.md'),'utf8');assert.ok(original.includes('val value = 1'));assert.ok(original.includes('verified: false'));assert.ok(original.includes('source: scala/p001.md'));assert.ok(original.includes('provider: "qwen"'));
 await f.post('ask',b);assert.equal(readFileSync(join(f.dir,'scala/p001.example.md'),'utf8'),original);assert.ok(readFileSync(join(f.dir,'scala/p001.example2.md'),'utf8').includes('val value = 2'));
 writeFileSync(join(f.dir,'scala/p001.1.proposal.md'),'# smaller');const frame=(await(await f.post('open',{path:'scala/p001.1.proposal.md'})).json()).frame;
 assert.equal((await f.post('ask',{...b,...frame})).status,200);assert.ok(readFileSync(join(f.dir,'scala/p001.1.proposal.example.md'),'utf8').includes('val value = 3'));
 const rows=readFileSync(join(f.dir,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.deepEqual(rows.map(e=>e.event),['example','example','example']);assert.equal(rows[2].parent,'p001');assert.equal(rows[2].depth,1);assert.equal(rows[2].verified,false);assert.equal(rows[2].path,'scala/p001.1.proposal.example.md');
 assert.equal(readdirSync(join(f.dir,'scala')).filter(p=>p.includes('.answer')).length,0);
 writeFileSync(join(f.dir,'log.jsonl'),'malformed\n');assert.equal((await f.post('ask',b)).status,502);assert.equal(readdirSync(join(f.dir,'scala')).filter(p=>p.includes('.example')).length,3);
});

test('saved work checkpoint drives subproblems and measured submissions; missing or mismatched revisions never reach the agent',async t=>{
 const calls=[];const f=await fixture(t,async request=>{calls.push(request);return {message:'Look at the removed branch.',subproblem:{title:'One branch',prompt:'What is the empty case?'}};});
 writeFileSync(join(f.dir,'scala/p001.md'),'---\nlimit: 2s\n---\n# Example');const frame=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;
 const event=(seq,text)=>({session:'work-session-123456',seq,attempt:1,text,at:new Date().toISOString(),kind:'edit',inputType:seq===2?'deleteContentBackward':'insertText',workMs:seq*2000,coachMs:seq*1000,awayMs:0});
 const events=[event(1,'Some(x)\nNone'),event(2,'Some(x)'),event(3,'Some(x) // later')];
 assert.equal((await f.post('work',{...frame,events})).status,200);
 const request={...frame,draft:'Some(x)',provider:'codex',action:'subproblem',message:'모르겠다',work:{session:events[0].session,seq:2}};
 assert.equal((await f.post('ask',{...request,work:{session:events[0].session,seq:999}})).status,409);assert.equal(calls.length,0);
 assert.equal((await f.post('ask',{...request,draft:'not saved'})).status,409);assert.equal(calls.length,0);
 const child=(await(await f.post('ask',request)).json()).frame;assert.ok(calls[0].workHistory.includes('None'));assert.ok(!calls[0].workHistory.includes('// later'));assert.equal(child.limitMs,2000);
 const submission={...request,requestId:'work-submit-123456'};assert.equal((await f.post('submit',submission)).status,200);
 const answer=readFileSync(join(f.dir,'scala/p001.answer.md'),'utf8');assert.ok(answer.includes('time: 4.000s'));assert.ok(answer.includes('coachMs: 2000'));assert.ok(answer.includes('overLimit: true'));
 assert.equal((await f.post('submit',submission)).status,200);assert.equal(readFileSync(join(f.dir,'scala/p001.answer.md'),'utf8'),answer);
 const rows=readFileSync(join(f.dir,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse);assert.equal(rows.filter(e=>e.event==='answered').length,1);assert.equal(rows.find(e=>e.event==='answered').time,'4.000s');assert.ok(!rows.some(e=>e.event==='reviewed'));
});
