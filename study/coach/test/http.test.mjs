import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,mkdirSync,writeFileSync,appendFileSync,readFileSync,readdirSync,rmSync,symlinkSync,existsSync,realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createCoachHandler } from '../http.mjs';
import { agents, CATALOGUE } from './agents-fixture.mjs';
async function fixture(t,ask,options={}){
 const dir=mkdtempSync(join(tmpdir(),'coach-http-'));mkdirSync(join(dir,'scala'));writeFileSync(join(dir,'scala/p001.md'),'# Example\nA problem');writeFileSync(join(dir,'log.jsonl'),'');
 const handler=createCoachHandler(dir,{ask,agents,...options});const server=createServer(async(req,res)=>{if(!await handler(req,res)){res.writeHead(404);res.end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await handler.close();await new Promise(r=>server.close(r));rmSync(dir,{recursive:true,force:true});});const url=`http://127.0.0.1:${server.address().port}`;
 const config=await(await fetch(url+'/api/coach/problems')).json();
 const post=(path,b,headers={})=>fetch(url+'/api/coach/'+path,{method:'POST',headers:{'content-type':'application/json','x-study-coach':config.token,...headers},body:JSON.stringify(b)});
 const open=await(await post('open',{path:'scala/p001.md'})).json();return {dir,url,post,handler,frame:open.frame};
}
// A generated smaller problem and a runner that plays the toolchain: the stub fails, the reference solution passes, any other code is not gradable.
const SECRET='secretReference42';
const SOLUTION='def unwrap(o: Option[Int]): Int = o match { case Some(x) => x; case None => 0 } // '+SECRET;
const SUB={title:'Unwrap',prompt:'Write unwrap.',signature:'def unwrap(o: Option[Int]): Int',setup:'',cases:[{call:'unwrap(Some(5))',expect:'5'},{call:'unwrap(None)',expect:'0'}],solution:SOLUTION};
const childRun=(seen=[],outcome={})=>async(command,args,options)=>{
 const answer=readFileSync(join(options.cwd,'answer.scala'),'utf8');seen.push({args,answer,tests:readFileSync(join(options.cwd,args.at(-1)),'utf8')});
 if(answer.includes('???'))return {code:outcome.stubCode??0,output:outcome.stub??'FAIL  unwrap(Some(5)) == 5\nFAIL  unwrap(None) == 0\n0/2\n'};
 if(answer.trim()===SOLUTION)return {code:0,output:outcome.solution??'PASS  unwrap(Some(5)) == 5\nPASS  unwrap(None) == 0\n2/2\n'};
 throw Object.assign(Error('spawn scala-cli ENOENT'),{code:'ENOENT'});
};
test('submission feedback uses immutable saved answer, survives provider failure and replays once without another submission or verdict',async t=>{
 const calls=[];let fail=true;
 const f=await fixture(t,async request=>{calls.push(request);if(fail)throw Error('provider unavailable');return {message:'**Next step:** explain the empty case.'};});
 const b={...f.frame,provider:'codex',draft:'submitted answer',requestId:'feedback-submit-12345'};
 const saved=await(await f.post('submit',b)).json();assert.equal(saved.frame.submission,'scala/p001.answer.md');
 const source=readFileSync(join(f.dir,saved.frame.submission),'utf8');
 const request={...b,answer:saved.frame.submission,draft:'later unsaved edit',language:'ko'};
 assert.equal((await f.post('feedback',request)).status,502);assert.equal(readFileSync(join(f.dir,saved.frame.submission),'utf8'),source);
 fail=false;const result=await(await f.post('feedback',request)).json();assert.ok(result.frame.dialogue.includes('**Next step:**'));assert.equal(calls[1].draft,'submitted answer');assert.equal(calls[1].action,'feedback');assert.ok(calls[1].message.includes('한국어'));
 assert.equal((await f.post('feedback',request)).status,200);assert.equal(calls.length,2);
 assert.equal(readFileSync(join(f.dir,'scala/p001.chat.md'),'utf8').split(' · feedback').length-1,1);
 assert.ok(readFileSync(join(f.dir,'scala/p001.feedback.md'),'utf8').includes('verified: false'));
 assert.equal(readdirSync(join(f.dir,'scala')).filter(n=>n.includes('.answer')).length,1);
 assert.deepEqual(readFileSync(join(f.dir,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse).map(e=>e.event),['answered']);
 assert.equal((await f.post('feedback',{...request,answer:'scala/p001.1.answer.md'})).status,400);
 writeFileSync(join(f.dir,'scala/p001.md'),'# Changed problem');
 assert.equal((await f.post('feedback',{...request,problem:'# Changed problem'})).status,409);
});
test('feedback disconnect preserves the submission and leaves no completed feedback cache',async t=>{
 let entered,stopped;const started=new Promise(r=>entered=r),cancelled=new Promise(r=>stopped=r);
 const f=await fixture(t,(_request,{signal})=>new Promise((_,reject)=>{entered();signal.addEventListener('abort',()=>{stopped();reject(Error('cancelled'));},{once:true});}));
 const b={...f.frame,provider:'codex',draft:'saved before feedback',requestId:'feedback-cancel-1234'};
 const saved=await(await f.post('submit',b)).json();const controller=new AbortController();
 const config=await(await fetch(f.url+'/api/coach/problems')).json();
 const pending=fetch(f.url+'/api/coach/feedback',{method:'POST',signal:controller.signal,headers:{'x-study-coach':config.token},body:JSON.stringify({...b,answer:saved.frame.submission})}).catch(()=>{});
 await started;controller.abort();await cancelled;await pending;
 assert.ok(readFileSync(join(f.dir,saved.frame.submission),'utf8').endsWith('saved before feedback'));
 assert.equal(readdirSync(join(f.dir,'scala')).filter(n=>n.includes('.feedback')).length,0);
});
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
test('real HTTP coach projection: chat persists in Markdown; an existing proposal stays answerable and never gets a child',async t=>{
 const f=await fixture(t,async()=>({message:'A question',subproblem:{title:'Smaller',prompt:'Why?'}}));
 const b={...f.frame,draft:'parent draft',provider:'codex',action:'chat',message:'Why?',selection:'parent'};
 const chat=await(await f.post('ask',b)).json();assert.ok(chat.frame.dialogue.includes('A question'));
 writeFileSync(join(f.dir,'scala/p001.1.proposal.md'),'---\nparent: scala/p001.md\nverified: false\n---\n# Smaller\nWhy?');
 const child=(await(await f.post('open',{path:'scala/p001.1.proposal.md'})).json()).frame;assert.equal(child.proposal,true);
 const hint=await(await f.post('ask',{...b,...child,action:'subproblem'})).json();assert.equal(hint.frame.path,'scala/p001.1.proposal.md');assert.equal(hint.message,'Hint only / 힌트만');
 const submission={...b,...child,draft:'answer',requestId:'12345678901234567'};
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
 assert.deepEqual(rows.map(e=>e.event),['asked','answered','answered']);
 assert.deepEqual(readdirSync(join(f.dir,'scala')).filter(n=>/^p001\.\d+(?:\.\d+)*(?:\.proposal)?\.md$/.test(n)),['p001.1.proposal.md']);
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

test('the removed note endpoints answer 404, the note status has one shape, and lessons wait while a coach request is in flight',async t=>{
 let release,entered;const held=new Promise(r=>release=r),inside=new Promise(r=>entered=r),actions=[];
 const f=await fixture(t,async request=>{actions.push(request.action);if(request.action==='chat'){entered();await held;}return {message:'ok'};});
 for(const name of ['session-ended','notes-read','notes-save','notes-retry','notes-generate'])assert.equal((await f.post(name,{})).status,404,name);
 assert.equal((await f.post('session-ended',{},{'x-study-coach':'bad'})).status,404);
 assert.deepEqual(await(await fetch(f.url+'/api/coach/notes-status')).json(),{note:{status:'idle',error:'',url:''},books:{}});
 const pending=f.post('ask',{...f.frame,provider:'codex',action:'chat',message:'Why?',draft:''});await inside;
 appendFileSync(join(f.dir,'log.jsonl'),JSON.stringify({at:new Date().toISOString(),field:'scala',id:'p001',parent:null,depth:0,event:'reviewed',verdict:'pass',cause:'none',gap:null,judge:'tests',answer:'scala/p001.answer.md',passed:1,total:1})+'\n');
 await f.handler.poll();assert.ok(!actions.includes('lessons'));
 assert.equal((await(await fetch(f.url+'/api/coach/notes-status')).json()).note.status,'working');
 release();assert.equal((await pending).status,200);
 assert.ok(!readFileSync(join(f.dir,'log.jsonl'),'utf8').includes('session-ended'));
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
 const calls=[];const f=await fixture(t,async request=>{calls.push(request);return {message:'Look at the removed branch.',subproblem:SUB};},{grader:{run:childRun()}});
 writeFileSync(join(f.dir,'scala/p001.md'),'---\nlimit: 2s\n---\n# Example');writeFileSync(join(f.dir,'scala/p001.tests.scala'),'// root tests');const frame=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;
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

// ---- executed-test grading, identical resubmit, fact route, review nudge ----
const events=f=>{const text=readFileSync(join(f.dir,'log.jsonl'),'utf8').trim();return text?text.split('\n').map(JSON.parse):[];};
const names=(f,part)=>readdirSync(join(f.dir,'scala')).filter(n=>n.includes(part));
const PASS7={code:0,output:'Compiling project (Scala 3.3.8, JVM (21))\nPASS  one\nPASS  two\n2/2\n'};
async function graded(t,{run,tests=['scala'],problem,ask,project=false}={}){
 const calls=[];
 const runner=async(command,args,options)=>{calls.push({command,args,cwd:options.cwd,files:readdirSync(options.cwd).sort(),answer:existsSync(join(options.cwd,'answer.scala'))?readFileSync(join(options.cwd,'answer.scala'),'utf8'):existsSync(join(options.cwd,'answer.md'))?readFileSync(join(options.cwd,'answer.md'),'utf8'):''});return typeof f.run==='function'?f.run(command,args,options):PASS7;};
 const f=await fixture(t,ask,{grader:{run:runner}});f.run=run;f.calls=calls;
 for(const kind of tests)writeFileSync(join(f.dir,'scala/p001.tests.'+kind),kind==='scala'?'// tests':'# tests');
 if(project)writeFileSync(join(f.dir,'scala/project.scala'),'//> using scala 3.3.8');
 if(problem){writeFileSync(join(f.dir,'scala/p001.md'),problem);f.frame=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;}
 f.submit=async(draft,id,frame=f.frame)=>(await f.post('submit',{...frame,draft,provider:'codex',requestId:id})).json();
 return f;
}
test('a passing run is recorded once as review file and reviewed line; retry and reload show the same result',async t=>{
 const f=await graded(t,{project:true});
 const first=await f.submit('```scala\ndef x = 1\n```\nprose','pass-request-123456');
 assert.equal(first.frame.verdict,'pass');assert.ok(first.frame.grade.includes('PASS  one')&&first.frame.grade.includes('2/2')&&!first.frame.grade.includes('Compiling'));
 assert.deepEqual(f.calls[0].args,['run','project.scala','answer.scala','p001.tests.scala']);assert.equal(f.calls[0].command,'scala-cli');
 assert.deepEqual(f.calls[0].files,['answer.scala','p001.tests.scala','project.scala']);assert.equal(f.calls[0].answer,'def x = 1');
 assert.equal(existsSync(f.calls[0].cwd),false);
 const review=readFileSync(join(f.dir,'scala/p001.review.md'),'utf8'),keys=review.split('\n---\n')[0].split('\n').slice(1).map(l=>l.split(': ')[0]);
 assert.deepEqual(keys,['verdict','cause','gap','judge','answer','answerHash','tests','testsHash','passed','total','graded_at']);
 assert.ok(review.includes('verdict: pass\ncause: none\ngap: null\njudge: tests\nanswer: scala/p001.answer.md\n')&&review.includes('passed: 2\ntotal: 2\n'));
 const again=await f.submit('```scala\ndef x = 1\n```\nprose','pass-request-123456');
 assert.equal(again.frame.verdict,'pass');assert.equal(again.frame.grade,first.frame.grade);assert.equal(f.calls.length,1);
 const reopened=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;assert.equal(reopened.verdict,'pass');assert.equal(reopened.grade,first.frame.grade);
 const rows=events(f);assert.deepEqual(rows.map(e=>e.event),['answered','reviewed']);
 const {at,...row}=rows[1];assert.ok(at);assert.deepEqual(row,{field:'scala',id:'p001',parent:null,depth:0,source:'scala/p001.md',proposal:false,event:'reviewed',verdict:'pass',cause:'none',gap:null,judge:'tests',answer:'scala/p001.answer.md',passed:2,total:2});
 // a crash between the review file and its log line is repaired by the retry, without a second grading run
 writeFileSync(join(f.dir,'log.jsonl'),JSON.stringify(rows[0])+'\n');
 await f.submit('```scala\ndef x = 1\n```\nprose','pass-request-123456');assert.equal(events(f).filter(e=>e.event==='reviewed').length,1);assert.equal(f.calls.length,1);
});
test('a failing case or short summary is a recorded fail with cause unknown; output with backticks cannot break the review fence',async t=>{
 const f=await graded(t,{run:async()=>({code:0,output:'PASS  a\nFAIL  b ```\n```` odd\n1/2\n'})});
 const result=await f.submit('code','fail-request-123456');
 assert.equal(result.frame.verdict,'fail');assert.ok(result.frame.grade.includes('FAIL  b ```')&&result.frame.grade.includes('```` odd'));
 const review=readFileSync(join(f.dir,'scala/p001.review.md'),'utf8');assert.ok(review.includes('verdict: fail\ncause: unknown\ngap: null\njudge: tests'));assert.ok(review.includes('passed: 1\ntotal: 2\n'));
 await f.submit('code','fail-request-123456');
 assert.equal((await(await f.post('open',{path:'scala/p001.md'})).json()).frame.grade,result.frame.grade);
 assert.deepEqual(events(f).map(e=>[e.event,e.verdict,e.cause,e.passed,e.total,'requestId' in e]),[['answered',undefined,undefined,undefined,undefined,true],['reviewed','fail','unknown',1,2,false]]);
});
test('a runner that cannot run records nothing and reports unavailable while the answer stays saved; a retry is graded',async t=>{
 let missing=true;
 const f=await graded(t,{run:async()=>{if(missing)throw Object.assign(Error('spawn scala-cli ENOENT'),{code:'ENOENT'});return PASS7;}});
 const r=await f.submit('code missing','unavailable-missing-1234567');
 assert.equal(r.frame.verdict,'unavailable');assert.ok(r.frame.grade.includes('scala-cli not found'),r.frame.grade);assert.ok(r.frame.submission.startsWith('scala/p001.answer'));
 assert.equal(names(f,'.review').length,0);assert.equal(events(f).filter(e=>e.event==='reviewed').length,0);assert.equal(events(f).filter(e=>e.event==='answered').length,1);
 assert.equal((await(await f.post('open',{path:'scala/p001.md'})).json()).frame.verdict,'');
 // nothing was recorded, so the same request retried later is graded
 missing=false;const retry=await f.submit('code missing','unavailable-missing-1234567');assert.equal(retry.frame.verdict,'pass');assert.equal(names(f,'.review').length,1);
});
test('a compile error naming answer.scala is a recorded fail; one naming only the tests file is not',async t=>{
 let output='\u001b[90mCompiling project\u001b[0m\n[\u001b[31merror\u001b[0m] ./answer.scala:2:17\n[\u001b[31merror\u001b[0m] expression expected\nCompilation failed\n';
 const f=await graded(t,{run:async()=>({code:1,output})});
 const bad=await f.submit('def broken','compile-request-12345');
 assert.equal(bad.frame.verdict,'fail');assert.ok(bad.frame.grade.includes('[error] ./answer.scala:2:17')&&!bad.frame.grade.includes('\u001b'));
 assert.ok(readFileSync(join(f.dir,'scala/p001.review.md'),'utf8').includes('passed: null\ntotal: null\n'));
 const logged=readFileSync(join(f.dir,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse).find(e=>e.event==='reviewed');assert.equal(logged.passed,null);assert.equal(logged.total,null);
 output='[error] ./p001.tests.scala:13:51\n[error] Not found: compose\n';
 const other=await f.submit('def other = 1','compile-request-67890');
 assert.equal(other.frame.verdict,'unavailable');assert.equal(names(f,'.review').length,1);
 // the problem's `verified: true` front matter reaches the verdict rule: the same output is now the learner's interface error
 writeFileSync(join(f.dir,'scala/p001.md'),'---\nverified: true\n---\n# Example');
 const verified=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;
 assert.equal((await f.submit('def other = 1','compile-request-13579',verified)).frame.verdict,'fail');assert.equal(names(f,'.review').length,2);
});
test('an existing review file is never overwritten or regraded; its verdict is shown without executed output',async t=>{
 const f=await graded(t);const hand='---\nverdict: partial\ncause: gap\ngap: null\n---\nHand-written analysis';
 writeFileSync(join(f.dir,'scala/p001.review.md'),hand);
 const result=await f.submit('code','review-request-123456');
 assert.equal(f.calls.length,0);assert.equal(result.frame.verdict,'partial');assert.equal(result.frame.grade,'');
 assert.equal(readFileSync(join(f.dir,'scala/p001.review.md'),'utf8'),hand);assert.deepEqual(events(f).map(e=>e.event),['answered']);
 // a tests-judged review of different answer text is not ours either
 writeFileSync(join(f.dir,'scala/p001.review2.md'),'---\nverdict: pass\ncause: none\ngap: null\njudge: tests\nanswerHash: stale\n---\n```text\nPASS  old\n```\n');
 const second=await f.submit('other code','review-request-654321');assert.equal(f.calls.length,0);assert.equal(second.frame.verdict,'pass');assert.equal(second.frame.grade,'');
});
test('proposals, problems without tests and ambiguous tests are not graded; a tests: key picks one',async t=>{
 const f=await graded(t,{tests:[]});
 await f.submit('code','plain-request-1234567');
 writeFileSync(join(f.dir,'scala/p001.1.proposal.md'),'# smaller');writeFileSync(join(f.dir,'scala/p001.1.proposal.tests.scala'),'// tests');
 const child=(await(await f.post('open',{path:'scala/p001.1.proposal.md'})).json()).frame;
 const proposal=await f.submit('code','proposal-request-12345',child);assert.equal(proposal.frame.verdict,'');assert.equal(f.calls.length,0);
 writeFileSync(join(f.dir,'scala/p001.tests.scala'),'// tests');writeFileSync(join(f.dir,'scala/p001.tests.py'),'# tests');
 await f.submit('second','both-request-12345678');
 writeFileSync(join(f.dir,'scala/p001.md'),'---\ntests: p001.tests.py\n---\n# Example');
 const frame=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;
 const chosen=await f.submit('---\nnot front matter in answer\n---\ntext','chosen-request-123456',frame);
 assert.equal(chosen.frame.verdict,'pass');assert.equal(f.calls.length,1);assert.equal(f.calls[0].command,'python3');
 assert.deepEqual(f.calls[0].args.slice(0,2),['-I',join(realpathSync(f.dir),'scala/p001.tests.py')]);assert.equal(f.calls[0].args[2],join(f.calls[0].cwd,'answer.md'));
 assert.equal(f.calls[0].answer,'---\nnot front matter in answer\n---\ntext');
});
test('an identical resubmit is the same submission; A, B, A is three; a changed problem makes it new',async t=>{
 const f=await graded(t);
 const a=await f.submit('answer A','identical-a-1234567890');
 const dup=await(await f.post('submit',{...f.frame,draft:'answer A',provider:'codex',requestId:'identical-a-other-123'})).json();
 assert.equal(dup.frame.submission,a.frame.submission);assert.equal(dup.frame.verdict,'pass');assert.equal(dup.frame.grade,a.frame.grade);assert.ok(dup.message.includes('Already submitted / 이미 제출한 답'));
 assert.equal(names(f,'.answer').length,1);assert.equal(events(f).filter(e=>e.event==='answered').length,1);assert.equal(f.calls.length,1);
 await f.submit('answer B','identical-b-1234567890');assert.equal((await f.submit('answer A','identical-a-third-1234')).frame.submission,'scala/p001.answer3.md');
 assert.equal(names(f,'.answer').length,3);assert.equal(events(f).filter(e=>e.event==='answered').length,3);
 // same text again is a duplicate of answer3; after the problem changes it is a new submission
 assert.equal((await f.submit('answer A','identical-a-fourth-123')).frame.submission,'scala/p001.answer3.md');
 writeFileSync(join(f.dir,'scala/p001.md'),'# Example\nA changed problem');
 const frame=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;
 assert.equal((await f.submit('answer A','identical-a-fifth-123',frame)).frame.submission,'scala/p001.answer4.md');
});
test('feedback receives the executed grading and gets none for a hand-written review',async t=>{
 const asked=[];const ask=async request=>{if(request.action==='feedback')asked.push(request);return {message:'Feedback'};};const f=await graded(t,{ask});
 const saved=await f.submit('code','grading-feedback-12345');
 assert.equal((await f.post('feedback',{...f.frame,provider:'codex',draft:'x',answer:saved.frame.submission})).status,200);
 assert.ok(asked[0].grading.startsWith('Executed tests: pass (2/2)\n')&&asked[0].grading.includes('PASS  one'));
 const plain=await fixture(t,ask);
 const second=await(await plain.post('submit',{...plain.frame,draft:'code',provider:'codex',requestId:'grading-plain-1234567'})).json();
 writeFileSync(join(plain.dir,'scala/p001.review.md'),'---\nverdict: pass\ncause: none\ngap: null\n---\nHand-written');
 await plain.post('feedback',{...plain.frame,provider:'codex',draft:'x',answer:second.frame.submission});assert.equal(asked[1].grading,'');assert.equal(second.frame.verdict,'');assert.equal(second.frame.grade,'');
});
test('subproblem with a fact reply archives a syntax example instead of creating a child',async t=>{
 let reply={message:'A syntax gap',fact:{title:'Pattern `match`',example:'val s = 1 match { case 1 => "one" } // "one"\n```'}};
 const f=await fixture(t,async()=>reply);
 const request={...f.frame,draft:'x',provider:'codex',action:'subproblem',message:'모르겠다'};
 const result=await(await f.post('ask',request)).json();
 assert.equal(result.frame.path,'scala/p001.md');assert.ok(result.message.includes('Syntax example saved / 문법 예제 저장됨'));assert.ok(result.message.includes('scala/p001.example.md'));
 assert.equal(names(f,'.proposal').length,0);
 const file=readFileSync(join(f.dir,'scala/p001.example.md'),'utf8');assert.ok(file.includes('verified: false\nkind: fact\ngap: "Pattern `match`"\n'));assert.ok(file.includes('````\nval s = 1 match'));
 assert.ok(result.frame.dialogue.includes('A syntax gap')&&result.frame.dialogue.includes('val s = 1 match')&&result.frame.dialogue.includes('Example file / 예제 파일: `scala/p001.example.md`'));
 assert.equal(events(f).length,1);const row=events(f)[0];assert.equal(row.event,'example');assert.equal(row.kind,'fact');assert.equal(row.verified,false);assert.equal(row.gap,'Pattern `match`');assert.equal(row.path,'scala/p001.example.md');assert.equal(row.provider,'codex');
 await f.post('ask',request);assert.ok(names(f,'.example2').length===1);
 const before=readFileSync(join(f.dir,'scala/p001.chat.md'),'utf8');
 reply={message:'bad fact',fact:{title:'',example:'x'}};assert.equal((await f.post('ask',request)).status,502);assert.equal(names(f,'.proposal').length,0);assert.equal(readFileSync(join(f.dir,'scala/p001.chat.md'),'utf8'),before);
});
test('the problems list carries the review nudge and survives a throwing review function',async t=>{
 const ok=await fixture(t,undefined,{review:()=>({cards:4,notes:['2026-11-28']})});
 assert.deepEqual((await(await fetch(ok.url+'/api/coach/problems')).json()).review,{cards:4,notes:['2026-11-28']});
 const broken=await fixture(t,undefined,{review:()=>{throw Error('log unreadable');}});
 const body=await(await fetch(broken.url+'/api/coach/problems')).json();assert.deepEqual(body.review,{cards:0,notes:[]});assert.deepEqual(body.problems,['scala/p001.md']);
 assert.deepEqual((await(await fetch((await fixture(t)).url+'/api/coach/problems')).json()).review,{cards:0,notes:[]});
});

// ---- smaller problems, goals and what comes next ----
const allFiles=dir=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath??e.path,e.name));
const scalaNames=f=>readdirSync(join(f.dir,'scala')).sort();
const stuck=f=>({...f.frame,provider:'codex',action:'subproblem',message:'모르겠다',draft:'x'});
test('a smaller problem is published as a regular problem only after its generated tests accept the solution and reject the stub; the solution is never stored or sent',async t=>{
 const seen=[];const f=await fixture(t,async()=>({message:'Start with the empty case.',subproblem:SUB}),{grader:{run:childRun(seen)}});
 writeFileSync(join(f.dir,'scala/p001.md'),'---\nlimit: 3m\n---\n# Example');writeFileSync(join(f.dir,'scala/p001.tests.scala'),'// root tests');
 const frame=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;
 const response=await f.post('ask',{...stuck(f),...frame});const text=await response.text(),result=JSON.parse(text);
 assert.equal(result.frame.path,'scala/p001.1.md');assert.equal(result.frame.proposal,false);assert.equal(result.message,'Smaller problem / 하위 문제');assert.equal(result.frame.limitMs,120000);
 assert.deepEqual(scalaNames(f).filter(n=>n.startsWith('p001.1')),['p001.1.md','p001.1.tests.scala']);
 // one run for the reference solution and one for the body-less stub, both against the generated tests file
 assert.equal(seen.length,2);assert.ok(seen.every(run=>run.args.at(-1)==='p001.1.tests.scala'));assert.deepEqual(seen.map(run=>run.answer.includes('???')).sort(),[false,true]);
 const tests=readFileSync(join(f.dir,'scala/p001.1.tests.scala'),'utf8');assert.equal(tests,seen[0].tests);
 assert.ok(tests.includes('"unwrap(None) == 0" -> (() => (unwrap(None)) == (0))')&&tests.includes('case e: Throwable => false')&&tests.includes('println(s"${cases.size - failed}/${cases.size}")'));
 const problem=readFileSync(join(f.dir,'scala/p001.1.md'),'utf8'),head=problem.split('\n---\n')[0].split('\n').slice(1).map(l=>l.split(': ')[0]);
 assert.deepEqual(head,['id','field','parent','depth','limit','source','provider','verified','created_at']);
 assert.ok(problem.includes('id: p001.1\nfield: scala\nparent: p001\ndepth: 1\nlimit: 120s\nsource: coach\nprovider: codex\nverified: true\n'));
 assert.ok(problem.includes('# Unwrap\n\nWrite unwrap.\n\n```scala\ndef unwrap(o: Option[Int]): Int\n```\n'));
 const rows=events(f);assert.deepEqual(rows.map(e=>e.event),['posed']);const {at,...posed}=rows[0];assert.ok(at);
 assert.deepEqual(posed,{field:'scala',id:'p001.1',parent:'p001',depth:1,source:'scala/p001.1.md',proposal:false,event:'posed',provider:'codex',generated:true});
 // it is a regular problem: graded like any other, and the next child of the same parent gets the next number
 const second=await(await f.post('ask',{...stuck(f),...frame})).json();assert.equal(second.frame.path,'scala/p001.2.md');
 for(const file of allFiles(f.dir))assert.ok(!readFileSync(file,'utf8').includes(SECRET),file);assert.ok(!text.includes(SECRET));
});
test('a reply that cannot be verified, screened or placed publishes nothing: hint only, one chat turn, no other file, no log line',async t=>{
 const asks=[
  ['the stub passes its cases',{...SUB},{grader:{run:childRun([],{stub:'PASS  a\nPASS  b\n2/2\n'})}},2],
  ['the solution fails its cases',{...SUB},{grader:{run:childRun([],{solution:'PASS  a\nFAIL  b\n1/2\n'})}},2],
  ['the stub does not compile',{...SUB},{grader:{run:childRun([],{stubCode:1,stub:'[error] ./answer.scala:1:1\n[error] x\n'})}},2],
  ['a forbidden token',{...SUB,solution:SOLUTION.replace('def ','import scala.io.Source\ndef ')},{grader:{run:childRun()}},0],
  ['one case only',{...SUB,cases:SUB.cases.slice(0,1)},{grader:{run:childRun()}},0],
  ['a signature with a body',{...SUB,signature:'def unwrap(o: Option[Int]): Int = 0'},{grader:{run:childRun()}},0],
  ['no tests file for the field',{...SUB},{grader:{run:childRun()}},0,true]
 ];
 for(const [label,sub,options,runs,withoutTests] of asks){
  const seen=[];const f=await fixture(t,async()=>({message:'Think about the empty case.',subproblem:sub}),{grader:{...options.grader,run:async(...args)=>{seen.push(1);return options.grader.run(...args);}}});
  if(!withoutTests)writeFileSync(join(f.dir,'scala/p001.tests.scala'),'// root tests');
  const result=await(await f.post('ask',stuck(f))).json();
  assert.equal(result.frame.path,'scala/p001.md',label);assert.equal(result.message,'Hint only / 힌트만',label);assert.ok(result.frame.dialogue.includes('Think about the empty case.'),label);
  assert.equal(seen.length,runs,label);assert.deepEqual(scalaNames(f).filter(n=>n!=='p001.tests.scala'),['p001.chat.md','p001.md'],label);assert.deepEqual(events(f),[],label);
 }
 // a reply that quotes its own solution is refused before anything is written
 const f=await fixture(t,async()=>({message:'Here: '+SOLUTION,subproblem:SUB}),{grader:{run:childRun()}});writeFileSync(join(f.dir,'scala/p001.tests.scala'),'// root tests');
 assert.equal((await f.post('ask',stuck(f))).status,502);assert.deepEqual(scalaNames(f),['p001.md','p001.tests.scala']);
});
test('feedback creates no problem and carries no goal fields; an old feedback file with extra keys is still served',async t=>{
 const calls=[];const f=await fixture(t,async request=>{calls.push(request);return {message:'Case two fails.',assessment:[{id:'x',status:'demonstrated',evidence:'x',reason:'old'}],nextProblem:{target:'x',title:'Old',prompt:'Explain.'}};});
 const b={...f.frame,provider:'codex',draft:'first',requestId:'plain-feedback-123456'};
 const saved=await(await f.post('submit',b)).json();const done=await(await f.post('feedback',{...b,answer:saved.frame.submission})).json();
 assert.equal(done.frame.nextProblem,'');assert.equal(done.frame.learningStatus,'');assert.deepEqual(scalaNames(f).filter(n=>/proposal|progress|goal/.test(n)),[]);
 assert.ok(calls[0].message.startsWith('Give short feedback')&&!('learning' in calls[0]));
 const feedback=readFileSync(join(f.dir,'scala/p001.feedback.md'),'utf8');assert.deepEqual(feedback.split('\n---\n')[0].split('\n').slice(1).map(l=>l.split(': ')[0]),['answer','answerHash','problemHash','provider','created_at','verified']);
 // legacy: a file written by the removed assessment flow, beside its old goal and progress files
 const sha=text=>createHash('sha256').update(text).digest('hex');
 const second=await(await f.post('submit',{...b,draft:'second',requestId:'plain-feedback-654321'})).json();
 writeFileSync(join(f.dir,'scala/p001.feedback2.md'),'---\nanswer: scala/p001.answer2.md\nanswerHash: '+sha(readFileSync(join(f.dir,second.frame.submission),'utf8'))+'\nproblemHash: '+sha(f.frame.problem)+'\nprovider: codex\ncreated_at: 2026-11-30T00:00:00.000Z\ngoalHash: stale\nnextProblem: scala/p001.1.proposal.md\nlearning: {"status":"in_progress"}\nverified: false\n---\nOld feedback');
 writeFileSync(join(f.dir,'scala/p001.goal.md'),'```study-goal\n{"criteria":[{"id":"a","description":"Explain."}]}\n```\n');writeFileSync(join(f.dir,'scala/p001.progress.md'),'```study-assessment\n{"broken\n```\n');
 const old=await f.post('feedback',{...b,answer:second.frame.submission});assert.equal(old.status,200);assert.equal(calls.length,1);
 const reopened=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;assert.deepEqual([reopened.nextProblem,reopened.learningStatus],['','']);
});
test('a goal binds criteria to tested problems: standing follows executed passes in the log; a passed child returns to its parent; proposals stay',async t=>{
 const sub=SUB;const f=await fixture(t,async()=>({message:'Smaller.',subproblem:sub}),{grader:{run:async(command,args,options)=>{
  const answer=readFileSync(join(options.cwd,'answer.scala'),'utf8');
  if(answer.includes('???'))return {code:0,output:'FAIL  a\nFAIL  b\n0/2\n'};
  return {code:0,output:answer.includes('WRONG')?'PASS  a\nFAIL  b\n1/2\n':'PASS  a\nPASS  b\n2/2\n'};
 }}});
 for(const name of ['p001','p002'])writeFileSync(join(f.dir,'scala/'+name+'.tests.scala'),'// tests');writeFileSync(join(f.dir,'scala/p002.md'),'# Second');
 writeFileSync(join(f.dir,'scala/GOAL.md'),'# Goal\n\nFree text.\n\n```study-goal\n'+JSON.stringify({title:'Two',criteria:[{id:'first',problem:'p001.md',description:'One.'},{id:'second',problem:'p002.md',description:'Two.'}]})+'\n```\n');
 const open=async path=>(await(await f.post('open',{path})).json()).frame;
 const submit=async(frame,draft,id)=>(await(await f.post('submit',{...frame,provider:'codex',draft,requestId:id})).json()).frame;
 const standing=frame=>[frame.learningStatus,frame.nextProblem];
 const first=await open('scala/p001.md');assert.deepEqual(standing(first),['in_progress','']);
 assert.deepEqual(standing(await submit(first,'WRONG try','goal-request-0000001')),['in_progress','']);
 const passed=await submit(first,'right answer','goal-request-0000002');assert.deepEqual(standing(passed),['in_progress','scala/p002.md']);
 assert.deepEqual(standing(await open('scala/p001.md')),['in_progress','scala/p002.md']);
 // a child asked for in p002 is graded like any problem; passing it sends the learner back to p002, not on to a criterion
 const second=await open('scala/p002.md');assert.deepEqual(standing(second),['in_progress','']);
 const child=(await(await f.post('ask',{...stuck(f),...second})).json()).frame;assert.equal(child.path,'scala/p002.1.md');assert.deepEqual(standing(child),['in_progress','']);
 assert.deepEqual(standing(await submit(child,'WRONG child','goal-request-0000003')),['in_progress','']);
 assert.deepEqual(standing(await submit(child,'right child','goal-request-0000004')),['in_progress','scala/p002.md']);
 // the last unmet criterion passes: the goal is met and nothing is left to advance to
 assert.deepEqual(standing(await submit(second,'right second','goal-request-0000005')),['mastered','']);
 assert.deepEqual(standing(await open('scala/p001.md')),['mastered','']);assert.deepEqual(standing(await open('scala/p002.1.md')),['mastered','scala/p002.md']);
 writeFileSync(join(f.dir,'scala/p001.2.proposal.md'),'# proposal');assert.deepEqual(standing(await open('scala/p001.2.proposal.md')),['mastered','']);
 // only executed passes count: a hand-written pass review for another problem or a reviewed line from another judge is not a pass
 const stamp={at:'2026-11-30T00:00:00.000Z',field:'scala',parent:null,depth:0,event:'reviewed',verdict:'pass',cause:'none',gap:null};
 writeFileSync(join(f.dir,'log.jsonl'),[{...stamp,id:'p001'},{...stamp,id:'p002',judge:'coach'}].map(e=>JSON.stringify(e)).join('\n')+'\n');
 assert.deepEqual(standing(await open('scala/p001.md')),['in_progress','']);
});
test('a goal that breaks its rules fails loudly; a folder without one, with old goal files, still opens',async t=>{
 const f=await fixture(t);writeFileSync(join(f.dir,'scala/p001.tests.scala'),'// tests');writeFileSync(join(f.dir,'scala/p002.md'),'# Two');writeFileSync(join(f.dir,'scala/p002.tests.scala'),'// tests');writeFileSync(join(f.dir,'scala/p003.md'),'# Three');
 const good=[{id:'first',problem:'p001.md',description:'One.'},{id:'second',problem:'p002.md',description:'Two.'}];
 const block=value=>'# Goal\n\n```study-goal\n'+(typeof value==='string'?value:JSON.stringify(value))+'\n```\n';
 const broken=[
  ['# Goal without a block\n',/exactly one study-goal block/],[block('{not json'),/not valid JSON/],[block({criteria:[]}),/1 to 20/],[block({criteria:Array.from({length:21},(_,n)=>({id:'c'+n,problem:'p001.md',description:'x'}))}),/1 to 20/],
  [block({criteria:[{...good[0],id:'Bad_Id'}]}),/id must match/],[block({criteria:[good[0],{...good[1],id:'first'}]}),/duplicate id first/],
  [block({criteria:[good[0],{...good[1],problem:'p001.md'}]}),/bound twice/],[block({criteria:[{...good[0],problem:'p001.1.md'}]}),/root problem file/],
  [block({criteria:[{...good[0],problem:'p009.md'}]}),/does not exist/],[block({criteria:[{...good[0],problem:'p003.md'}]}),/no usable tests/],[block({criteria:[{...good[0],description:'  '}]}),/description/],
  [block({criteria:good})+block({criteria:good}),/exactly one/]
 ];
 for(const [text,message] of broken){
  writeFileSync(join(f.dir,'scala/GOAL.md'),text);
  const response=await f.post('open',{path:'scala/p001.md'}),{error}=await response.json();assert.equal(response.status,409,text);assert.match(error,message);assert.match(error,/^scala\/GOAL\.md: /);
 }
 writeFileSync(join(f.dir,'scala/GOAL.md'),block({criteria:good}));assert.equal((await f.post('open',{path:'scala/p001.md'})).status,200);
 // no GOAL.md, only the removed per-problem goal file: nothing to show, nothing thrown
 rmSync(join(f.dir,'scala/GOAL.md'));writeFileSync(join(f.dir,'scala/p001.goal.md'),block({criteria:[{id:'old',description:'Explain.'}]}));
 const legacy=await f.post('open',{path:'scala/p001.md'});assert.equal(legacy.status,200);const frame=(await legacy.json()).frame;assert.deepEqual([frame.learningStatus,frame.nextProblem],['','']);
});

// ---- the coach's model and effort ----
test('the problems list carries the catalogue of models and efforts; a failing catalogue degrades to the CLI default only',async t=>{
 const f=await fixture(t);const body=await(await fetch(f.url+'/api/coach/problems')).json();
 assert.deepEqual(body.providers,['codex','claude','qwen','agy']);assert.deepEqual(body.agents,CATALOGUE);
 const broken=await fixture(t,undefined,{agents:async()=>{throw Error('discovery failed');}});
 const degraded=await(await fetch(broken.url+'/api/coach/problems')).json();
 assert.deepEqual(degraded.agents.map(a=>[a.id,a.models.length,a.recommended]),[['codex',0,{model:'',effort:''}],['claude',0,{model:'',effort:''}],['qwen',0,{model:'',effort:''}],['agy',0,{model:'',effort:''}]]);
 assert.equal((await broken.post('ask',{...broken.frame,draft:'',provider:'codex',action:'chat',message:'x',model:'gpt-test-a'})).status,400);
});
test('a model or effort the catalogue does not list gets 400 and starts no provider process',async t=>{
 const calls=[];const f=await fixture(t,async request=>{calls.push(request);return {message:'ok'};});
 const base={...f.frame,draft:'',provider:'codex',action:'chat',message:'Why?'};
 const refused=[{model:'unlisted'},{model:'gpt-test-a',effort:'ultra'},{effort:'medium'},{model:'gpt-test-c',effort:'low'},{model:'qwen-test'},{provider:'nobody'},{provider:'qwen',model:'qwen-test',effort:'low'},{model:7},{model:'gpt-test-a',effort:{}},{provider:undefined},{model:'x'.repeat(200)}];
 for(const change of refused)assert.equal((await f.post('ask',{...base,...change})).status,400,JSON.stringify(change));
 assert.equal((await f.post('feedback',{...base,model:'unlisted',answer:'scala/p001.answer.md'})).status,400);
 assert.equal(calls.length,0);assert.deepEqual(events(f),[]);assert.deepEqual(readdirSync(join(f.dir,'scala')),['p001.md']);
 for(const ok of [{},{model:'gpt-test-a'},{model:'gpt-test-b',effort:'ultra'},{provider:'agy'},{provider:'claude',model:'fable',effort:'max'}])assert.equal((await f.post('ask',{...base,...ok})).status,200,JSON.stringify(ok));
 assert.deepEqual(calls.map(c=>[c.provider,c.model,c.effort]),[['codex','',''],['codex','gpt-test-a',''],['codex','gpt-test-b','ultra'],['agy','',''],['claude','fable','max']]);
});
test('an accepted choice reaches the provider and every record that names the provider; the chat header and cached feedback do not change',async t=>{
 const calls=[];const f=await fixture(t,async request=>{calls.push(request);return {message:'Think.'};});
 const pick={provider:'codex',model:'gpt-test-a',effort:'high'};
 await f.post('ask',{...f.frame,...pick,draft:'',action:'chat',message:'Why?'});
 await f.post('ask',{...f.frame,...pick,draft:'',action:'example',message:'An example'});
 const submitted=await(await f.post('submit',{...f.frame,...pick,draft:'my answer',requestId:'agent-submit-123456'})).json();
 const feedback={...f.frame,...pick,draft:'x',answer:submitted.frame.submission};
 assert.equal((await f.post('feedback',feedback)).status,200);
 assert.deepEqual(calls.map(c=>[c.action,c.model,c.effort]),[['chat','gpt-test-a','high'],['example','gpt-test-a','high'],['feedback','gpt-test-a','high']]);
 const rows=events(f);assert.deepEqual(rows.map(e=>[e.event,e.provider,e.model,e.effort]),[['asked','codex','gpt-test-a','high'],['example','codex','gpt-test-a','high'],['answered','codex','gpt-test-a','high']]);
 assert.ok(readFileSync(join(f.dir,'scala/p001.example.md'),'utf8').includes('provider: "codex"\nmodel: "gpt-test-a"\neffort: "high"\ncreated_at: '));
 assert.ok(readFileSync(join(f.dir,'scala/p001.feedback.md'),'utf8').includes('provider: codex\nmodel: gpt-test-a\neffort: high\ncreated_at: '));
 const chat=readFileSync(join(f.dir,'scala/p001.chat.md'),'utf8');assert.ok(/\n## \S+ · codex · chat\n/.test(chat)&&/\n## \S+ · codex · feedback\n/.test(chat)&&!chat.includes('gpt-test-a'));
 // the cached feedback is served whatever is selected now; a record of the default carries neither field
 const before=calls.length;assert.equal((await f.post('feedback',{...feedback,model:'gpt-test-b',effort:'medium'})).status,200);assert.equal(calls.length,before);
 await f.post('ask',{...f.frame,provider:'qwen',draft:'',action:'chat',message:'Again?'});
 assert.deepEqual(Object.keys(events(f).at(-1)).filter(k=>['model','effort'].includes(k)),[]);
 // a submission records only a choice the catalogue accepts, and never refuses the answer over one
 const odd=await f.post('submit',{...f.frame,provider:'codex',model:'gone',effort:'high',draft:'other answer',requestId:'agent-submit-654321'});
 assert.equal(odd.status,200);assert.deepEqual(Object.keys(events(f).at(-1)).filter(k=>['model','effort'].includes(k)),[]);
});
test('a generated smaller problem and its posed line carry the choice; without one the front matter is unchanged',async t=>{
 const f=await fixture(t,async()=>({message:'Start with the empty case.',subproblem:SUB}),{grader:{run:childRun()}});writeFileSync(join(f.dir,'scala/p001.tests.scala'),'// root tests');
 const frame=(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;
 const child=await(await f.post('ask',{...stuck(f),...frame,model:'gpt-test-b',effort:'medium'})).json();
 assert.equal(child.frame.path,'scala/p001.1.md');
 assert.ok(readFileSync(join(f.dir,'scala/p001.1.md'),'utf8').includes('source: coach\nprovider: codex\nmodel: gpt-test-b\neffort: medium\nverified: true\n'));
 assert.deepEqual([events(f)[0].event,events(f)[0].model,events(f)[0].effort],['posed','gpt-test-b','medium']);
 await f.post('ask',{...stuck(f),...frame});assert.ok(readFileSync(join(f.dir,'scala/p001.2.md'),'utf8').includes('source: coach\nprovider: codex\nverified: true\n'));
});
test('the progress endpoint names the stage of the one operation in flight, only that, and is empty after success, failure and disconnect',async t=>{
 // A pause point: the fake enters it, the test looks, then releases it (or the client leaves and aborts it).
 const point=()=>{let enter,release;const entered=new Promise(r=>enter=r),released=new Promise(r=>release=r);return {entered,release,hold:signal=>{enter();return new Promise((resolve,reject)=>{released.then(resolve);signal?.addEventListener('abort',()=>reject(Error('cancelled')),{once:true});});}};};
 const gates={};let reply=()=>({message:'Because.'});
 const run=async(command,args,options)=>{
  const answer=readFileSync(join(options.cwd,'answer.scala'),'utf8');await gates.run?.hold();
  return answer.includes('???')?{code:0,output:'FAIL  a\nFAIL  b\n0/2\n'}:{code:0,output:'PASS  a\nPASS  b\n2/2\n'};
 };
 const f=await fixture(t,async(request,{signal})=>{await gates.ask?.hold(signal);if(reply instanceof Error)throw reply;return reply(request);},{grader:{run}});
 writeFileSync(join(f.dir,'scala/p001.tests.scala'),'// root tests');
 const progress=async()=>{const r=await fetch(f.url+'/api/coach/progress');assert.equal(r.status,200);return r.json();};
 const idle=async()=>{for(let i=0;i<200;i++){if((await progress()).stage==='')return;await new Promise(r=>setTimeout(r,10));}assert.fail('stage did not clear');};
 const reopen=async()=>(await(await f.post('open',{path:'scala/p001.md'})).json()).frame;
 assert.deepEqual(await progress(),{stage:''});
 const foreign=await fetch(f.url+'/api/coach/progress',{headers:{origin:'https://evil.example'}});assert.equal(foreign.status,403);assert.deepEqual(Object.keys(await foreign.json()),['error']);
 // grading: the tests are running; a second operation is refused without touching the stage
 gates.run=point();
 const submitting=f.post('submit',{...f.frame,draft:'answer',provider:'codex',requestId:'progress-submit-123456'});
 await gates.run.entered;assert.deepEqual(await progress(),{stage:'grading'});
 assert.equal((await f.post('ask',{...f.frame,provider:'codex',action:'chat',message:'Why?',draft:'answer'})).status,409);assert.deepEqual(await progress(),{stage:'grading'});
 gates.run.release();const saved=await(await submitting).json();assert.equal(saved.frame.verdict,'pass');assert.deepEqual(await progress(),{stage:''});
 // feedback: waiting for the coach
 gates.ask=point();
 const feedback=f.post('feedback',{...f.frame,provider:'codex',draft:'answer',answer:saved.frame.submission,language:'en'});
 await gates.ask.entered;assert.deepEqual(await progress(),{stage:'coach'});gates.ask.release();assert.equal((await feedback).status,200);assert.deepEqual(await progress(),{stage:''});
 // a smaller problem: the coach, then the generated reference and stub being executed
 reply=()=>({message:'Start with the empty case.',subproblem:SUB});
 gates.ask=point();gates.run=point();
 const smaller=f.post('ask',{...stuck(f),...await reopen()});
 await gates.ask.entered;assert.deepEqual(await progress(),{stage:'coach'});gates.ask.release();
 await gates.run.entered;assert.deepEqual(await progress(),{stage:'checking'});gates.run.release();
 const child=await(await smaller).json();assert.equal(child.frame.path,'scala/p001.1.md');assert.deepEqual(await progress(),{stage:''});
 // failure clears it
 reply=new Error('provider unavailable');gates.ask=point();gates.run=undefined;
 const failing=f.post('ask',{...await reopen(),provider:'codex',action:'chat',message:'Why?',draft:'answer'});
 await gates.ask.entered;assert.deepEqual(await progress(),{stage:'coach'});gates.ask.release();assert.equal((await failing).status,502);assert.deepEqual(await progress(),{stage:''});
 // so does a client that leaves; the slot is free again afterwards
 gates.ask=point();const config=await(await fetch(f.url+'/api/coach/problems')).json(),controller=new AbortController();
 const leaving=fetch(f.url+'/api/coach/ask',{method:'POST',signal:controller.signal,headers:{'content-type':'application/json','x-study-coach':config.token},body:JSON.stringify({...await reopen(),provider:'codex',action:'chat',message:'Why?',draft:'answer'})}).catch(()=>{});
 await gates.ask.entered;assert.deepEqual(await progress(),{stage:'coach'});controller.abort();await leaving;await idle();
 reply=()=>({message:'Because.'});gates.ask=undefined;
 assert.equal((await f.post('ask',{...await reopen(),provider:'codex',action:'chat',message:'Why?',draft:'answer'})).status,200);assert.deepEqual(await progress(),{stage:''});
});
