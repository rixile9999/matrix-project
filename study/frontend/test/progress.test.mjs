import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {startDrill} from '../../drill/index.mjs';
import {createCoachHandler} from '../../coach/http.mjs';
import {agents} from '../../coach/test/agents-fixture.mjs';

// The coach and the toolchain are fakes that wait until the test lets them go, so every stage can be looked at.
const SOLUTION='def unwrap(o: Option[Int]): Int = o match { case Some(x) => x; case None => 0 }';
const SUB={title:'Unwrap',prompt:'Write unwrap.',signature:'def unwrap(o: Option[Int]): Int',setup:'',cases:[{call:'unwrap(Some(5))',expect:'5'},{call:'unwrap(None)',expect:'0'}],solution:SOLUTION};
const point=()=>{let enter,release;const entered=new Promise(r=>enter=r),released=new Promise(r=>release=r);return {entered,release,aborted:0,hold(signal){enter();return new Promise((resolve,reject)=>{released.then(resolve);signal?.addEventListener('abort',()=>{this.aborted++;reject(Error('cancelled'));},{once:true});});}};};

test('a waiting request shows the real stage as an animated word, in order, without disturbing the editors; Cancel works mid-wait',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'coach-progress-'));mkdirSync(join(dir,'scala'));
 writeFileSync(join(dir,'scala/p001.md'),'# Sample\nWrite unwrap.');writeFileSync(join(dir,'scala/p001.tests.scala'),'// tests');writeFileSync(join(dir,'log.jsonl'),'');
 const gates={};
 const handler=createCoachHandler(dir,{agents,
  ask:async(request,{signal})=>{await gates.ask?.hold(signal);signal.throwIfAborted();return request.action==='subproblem'?{message:'Start with the empty case.',subproblem:SUB}:{message:'**Next step:** check None.'};},
  grader:{run:async(command,args,options)=>{
   const {readFileSync}=await import('node:fs');const answer=readFileSync(join(options.cwd,'answer.scala'),'utf8');await gates.run?.hold();
   return answer.includes('???')?{code:0,output:'FAIL  a\nFAIL  b\n0/2\n'}:{code:0,output:'PASS  a\nPASS  b\n2/2\n'};
  }}});
 const server=await startDrill({sets:[],logPath:join(dir,'log.jsonl'),answersDir:join(dir,'recall'),port:0,extraRoute:handler});
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // the order of stages the page showed, whatever the language
  await page.addInitScript(()=>{window.__stages=[];new MutationObserver(()=>{const n=document.querySelector('#coach-progress');const v=n?n.getAttribute('data-stage'):'';if(v&&window.__stages.at(-1)!==v)window.__stages.push(v);}).observe(document,{subtree:true,childList:true,attributes:true});});
  await page.goto(server.url+'/learn');await page.locator('#coach-problem option[value="scala/p001.md"]').waitFor({state:'attached'});
  await page.locator('#coach-problem').selectOption('scala/p001.md');
  const label=async()=>(await page.locator('#coach-progress .coach-progress-label').textContent());
  const shows=(text)=>page.waitForFunction(t=>document.querySelector('#coach-progress .coach-progress-label')?.textContent===t,text);
  const stages=()=>page.evaluate(()=>window.__stages);
  const resetStages=()=>page.evaluate(()=>{window.__stages=[];});
  // put the caret and scroll of the answer editor somewhere specific, then read them back
  const place=()=>page.evaluate(()=>{const a=document.querySelector('#coach-draft');a.focus();a.setSelectionRange(10,12);a.scrollTop=150;});
  const editor=()=>page.evaluate(()=>{const a=document.activeElement;return {id:a.id,start:a.selectionStart,end:a.selectionEnd,top:a.scrollTop};});
  const untouched={id:'coach-draft',start:10,end:12,top:150};
  const language=async name=>page.getByRole('button',{name,exact:true}).click();
  const draft=page.locator('#coach-draft');await draft.fill(Array.from({length:60},(_,i)=>'val line'+i+' = '+i).join('\n'));

  // submit: saving -> grading by the submit button; the editor keeps focus, caret and scroll while the stage changes
  gates.run=point();await resetStages();
  await page.locator('#coach-submit').click();await place();
  await shows('Grading');
  assert.deepEqual(await editor(),untouched);
  assert.equal(await page.locator('.coach-actions:has(#coach-submit) #coach-progress').count(),1);
  assert.equal(await page.locator('#coach-progress').getAttribute('role'),'status');
  assert.notEqual(await page.locator('#coach-progress i').first().evaluate(n=>getComputedStyle(n).animationName),'none');
  await language('한국어');await shows('채점 중');await language('English');await shows('Grading');
  gates.ask=point();gates.run.release();
  await shows('Thinking');
  assert.equal(await page.locator('#coach-dialogue #coach-progress').count(),1);
  assert.equal(await page.locator('#coach-progress .coach-progress-agent').textContent(),'Codex · GPT Test A · medium');
  assert.deepEqual(await stages(),['saving','grading','coach']);

  // Cancel in the middle of the coach wait: the indicator goes, the request is aborted, the server is free again
  await page.getByRole('button',{name:'Cancel request'}).click();
  await page.waitForFunction(()=>!document.querySelector('#coach-progress'));
  await page.waitForFunction(()=>document.querySelector('#coach-submit').disabled===false);
  for(let i=0;i<100&&gates.ask.aborted<1;i++)await new Promise(r=>setTimeout(r,20));
  assert.equal(gates.ask.aborted,1);
  for(let i=0;i<100&&(await(await fetch(server.url+'/api/coach/progress')).json()).stage!=='';i++)await new Promise(r=>setTimeout(r,20));
  assert.deepEqual(await(await fetch(server.url+'/api/coach/progress')).json(),{stage:''});

  // a reply lands: the indicator is gone and the reply is there
  gates.ask=point();await page.locator('#coach-feedback').click();await shows('Thinking');gates.ask.release();
  await page.locator('#coach-dialogue strong').waitFor();assert.equal(await page.locator('#coach-progress').count(),0);

  // smaller problem: coach -> checking in the reply box; no motion under reduced-motion; the language switch keeps it live
  await page.emulateMedia({reducedMotion:'reduce'});
  gates.ask=point();gates.run=point();await resetStages();
  await page.locator('#coach-child').click();await shows('Thinking');
  assert.equal(await page.locator('#coach-progress i').first().evaluate(n=>getComputedStyle(n).animationName),'none');
  await place();gates.ask.release();await shows('Checking');
  assert.deepEqual(await editor(),untouched);
  assert.equal(await page.locator('#coach-dialogue #coach-progress').count(),1);
  await language('한국어');await shows('검증 중');await language('English');await shows('Checking');
  gates.run.release();await page.waitForFunction(()=>document.querySelector('#coach-problem').value==='scala/p001.1.md');
  assert.equal(await page.locator('#coach-progress').count(),0);
  assert.deepEqual(await stages(),['coach','checking']);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();rmSync(dir,{recursive:true,force:true});}
});
