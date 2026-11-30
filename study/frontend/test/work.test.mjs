import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {startDrill} from '../../drill/index.mjs';
import {createCoachHandler} from '../../coach/http.mjs';
import {agents} from '../../coach/test/agents-fixture.mjs';
import {createWorkStore} from '../../coach/work.mjs';

// The generated smaller problem is verified by a simulated toolchain: the stub fails, the reference passes, any other answer is not gradable.
const SOLUTION='def empty(o: Option[Int]): Int = o match { case Some(x) => x; case None => 0 }';
const SUB={title:'Empty case',prompt:'Write empty.',signature:'def empty(o: Option[Int]): Int',setup:'',cases:[{call:'empty(Some(5))',expect:'5'},{call:'empty(None)',expect:'0'}],solution:SOLUTION};
const run=async(command,args,options)=>{
 const answer=readFileSync(join(options.cwd,'answer.scala'),'utf8');
 if(answer.includes('???'))return {code:0,output:'FAIL  a\nFAIL  b\n0/2\n'};
 if(answer.trim()===SOLUTION)return {code:0,output:'PASS  a\nPASS  b\n2/2\n'};
 throw Object.assign(Error('spawn scala-cli ENOENT'),{code:'ENOENT'});
};

test('editing history recovers offline work, gates stuck requests, separates coach time and records measured submissions',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'work-browser-'));mkdirSync(join(dir,'sample'));writeFileSync(join(dir,'sample/p001.md'),'---\nlimit: 0.5s\n---\n# Explain Option');writeFileSync(join(dir,'sample/p001.tests.scala'),'// root tests');writeFileSync(join(dir,'log.jsonl'),'');
 const calls=[];const handler=createCoachHandler(dir,{agents,ask:async request=>{calls.push(request);await new Promise(r=>setTimeout(r,1200));return {message:'You removed the empty case. What should it return?',subproblem:SUB};},grader:{run}});
 const server=await startDrill({sets:[],logPath:join(dir,'log.jsonl'),answersDir:join(dir,'recall'),port:0,extraRoute:handler});
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));let offline=false;
  await page.route('**/api/coach/work',route=>offline?route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'simulated offline'})}):route.continue());
  const select=async()=>{await page.locator('#coach-problem option[value="sample/p001.md"]').waitFor({state:'attached'});await page.locator('#coach-problem').selectOption('sample/p001.md');await page.locator('#coach-draft').waitFor();};
  await page.goto(server.url+'/learn');await select();await page.waitForFunction(()=>document.querySelector('#coach-work-status').textContent.includes('history saved'));
  assert.equal(await page.locator('#coach-work-status').isVisible(),false);
  offline=true;await page.locator('#coach-draft').fill('Some(x)\nNone');await page.locator('#coach-draft').fill('Some(x)');
  await page.locator('#coach-draft').evaluate(a=>{a.value='Some(x) // pasted';a.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertFromPaste'}));});
  await page.locator('#coach-question').fill('모르겠다');await page.locator('#coach-send').click();await page.waitForFunction(()=>document.querySelector('#coach-notice').textContent.includes('simulated offline'));assert.equal(calls.length,0);
  page.once('dialog',d=>d.accept());await page.reload();await select();assert.equal(await page.locator('#coach-draft').inputValue(),'Some(x) // pasted');
  offline=false;await page.locator('#coach-question').fill('모르겠다');await page.locator('#coach-send').click();
  await page.waitForFunction(()=>document.querySelector('#coach-problem').value==='sample/p001.1.md');
  assert.equal(calls.length,1);assert.equal(calls[0].action,'subproblem');assert.ok(calls[0].workHistory.includes('None'));assert.ok(calls[0].workHistory.includes('insertFromPaste'));assert.equal(calls[0].draft,'Some(x) // pasted');
  const store=createWorkStore({safe:p=>join(dir,p)});
  // The child can render before the parent's asynchronous final time record is acknowledged.
  for(let n=0;n<100&&!store.read('sample/p001.md').rows.some(r=>r.coachMs>=1000);n++)await new Promise(r=>setTimeout(r,50));
  const parent=store.read('sample/p001.md');
  assert.ok(parent.rows.some(r=>r.coachMs>=1000));assert.equal(new Set(parent.rows.map(r=>r.session+':'+r.seq)).size,parent.rows.length);
  await page.locator('#coach-draft').fill('No value');await page.locator('#coach-submit').click();await page.waitForFunction(()=>document.querySelector('#coach-notice').textContent.includes('Submitted'));
  await page.locator('#coach-back').click();assert.equal(await page.locator('#coach-draft').inputValue(),'Some(x) // pasted');assert.equal(await page.locator('#coach-question').inputValue(),'');
  let firstSubmission='';let originalReference;
  await page.route('**/api/coach/submit',async route=>{originalReference=route.request().postDataJSON().work;await route.fetch();firstSubmission=readFileSync(join(dir,'sample/p001.answer.md'),'utf8');await route.abort();},{times:1});
  await page.locator('#coach-submit').click();await page.waitForFunction(()=>document.querySelector('#coach-notice').textContent.includes('Failed to fetch'));
  const retryRequest=page.waitForRequest(r=>r.url().endsWith('/api/coach/submit'));
  await page.locator('#coach-submit').click();assert.deepEqual((await retryRequest).postDataJSON().work,originalReference);
  await page.waitForFunction(()=>document.querySelector('#coach-notice').textContent.includes('Submitted'));
  assert.equal(readFileSync(join(dir,'sample/p001.answer.md'),'utf8'),firstSubmission);
  const answer=readFileSync(join(dir,'sample/p001.answer.md'),'utf8');assert.ok(!answer.includes('time: unknown'));assert.ok(answer.includes('workSession:'));assert.ok(answer.includes('coachMs:'));assert.ok(answer.includes('overLimit: true'));
  assert.equal(readFileSync(join(dir,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse).filter(e=>e.event==='reviewed').length,0);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();rmSync(dir,{recursive:true,force:true});}
});
