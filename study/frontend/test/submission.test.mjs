import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {startDrill} from '../../drill/index.mjs';
import {createCoachHandler} from '../../coach/http.mjs';
import {agents} from '../../coach/test/agents-fixture.mjs';

// The toolchain is simulated: an answer containing FIX passes, a stub fails, everything else fails. Providers are simulated too.
const SOLUTION='def unwrap(o: Option[Int]): Int = o match { case Some(x) => x; case None => 0 }';
const SUB={title:'Unwrap',prompt:'Write unwrap.',signature:'def unwrap(o: Option[Int]): Int',setup:'',cases:[{call:'unwrap(Some(5))',expect:'5'},{call:'unwrap(None)',expect:'0'}],solution:SOLUTION};
const run=async(command,args,options)=>{
 const answer=readFileSync(join(options.cwd,'answer.scala'),'utf8');
 return answer.trim()===SOLUTION||answer.includes('FIX')?{code:0,output:'PASS  a\nPASS  b\n2/2\n'}:{code:0,output:'FAIL  a\nPASS  b\n1/2\n'};
};
async function workspace(ask,use){
 const dir=mkdtempSync(join(tmpdir(),'study-submit-'));mkdirSync(join(dir,'monad'));
 writeFileSync(join(dir,'monad/p001.md'),readFileSync(new URL('../../monad/p001.md',import.meta.url)));
 for(const name of ['p001.tests.scala','p002.tests.scala'])writeFileSync(join(dir,'monad',name),'// tests');
 writeFileSync(join(dir,'monad/p002.md'),'# Second');
 writeFileSync(join(dir,'monad/GOAL.md'),'# Goal\n\n```study-goal\n'+JSON.stringify({title:'Two',criteria:[{id:'first',problem:'p001.md',description:'One.'},{id:'second',problem:'p002.md',description:'Two.'}]})+'\n```\n');
 writeFileSync(join(dir,'log.jsonl'),'');
 const handler=createCoachHandler(dir,{agents,ask:async request=>request.action==='note'?{message:'Saved records',markdown:'Submission recorded.'}:ask(request),grader:{run}});
 const server=await startDrill({sets:[],logPath:join(dir,'log.jsonl'),answersDir:join(dir,'recall'),port:0,extraRoute:handler});
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.url+'/learn');await page.locator('#coach-problem option[value="monad/p001.md"]').waitFor({state:'attached'});
  await page.locator('#coach-problem').selectOption('monad/p001.md');
  await use({page,dir});
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();rmSync(dir,{recursive:true,force:true});}
}

test('monad submission visibly progresses to feedback; failed feedback retries the saved answer while preserving new edits; a pass shows Next, the last one Goal met',async()=>{
 const calls=[];let failure=true;
 await workspace(async request=>{
  calls.push(request);await new Promise(r=>setTimeout(r,400));
  if(failure)throw Error('simulated coach outage');
  return {message:'**Next step:** check the `None` case.'};
 },async({page,dir})=>{
  const draft=page.locator('#coach-draft');await draft.fill('a => None');
  await page.locator('#coach-submit').click();
  await page.waitForFunction(()=>document.querySelector('#coach-dialogue').textContent.includes('Your coach is reviewing'));
  assert.equal(await page.locator('#coach-submit').isDisabled(),true);
  await draft.fill('a => f(a)');
  await page.waitForFunction(()=>document.querySelector('#coach-notice').textContent.includes('Answer saved. Feedback failed'));
  const notice=page.locator('#coach-notice');await notice.scrollIntoViewIfNeeded();assert.ok(await notice.isVisible());
  assert.equal(await draft.inputValue(),'a => f(a)');assert.equal(calls[0].draft,'a => None');
  const submitted=readFileSync(join(dir,'monad/p001.answer.md'),'utf8');assert.ok(submitted.endsWith('a => None'));
  failure=false;await page.locator('#coach-feedback').click();
  await page.locator('#coach-dialogue strong').waitFor();
  assert.equal(await page.locator('#coach-dialogue strong').textContent(),'Next step:');
  assert.equal(calls[1].draft,'a => None');assert.equal(await draft.inputValue(),'a => f(a)');
  assert.equal(await page.locator('#coach-dirty').textContent(),'Unsubmitted changes');
  assert.equal(await page.locator('#coach-next,.coach-mastery').count(),0);
  assert.ok(await page.locator('#coach-dialogue').evaluate(n=>{const r=n.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0;}));
  assert.equal(readFileSync(join(dir,'monad/p001.answer.md'),'utf8'),submitted);
  assert.equal(readdirSync(join(dir,'monad')).filter(n=>n.includes('.answer')).length,1);
  // a passing run shows where to go at once, even though its feedback fails
  failure=true;await draft.fill('FIX one');await page.locator('#coach-submit').click();
  await page.waitForFunction(()=>document.querySelector('#coach-notice').textContent.includes('Answer saved. Feedback failed'));
  const next=page.locator('#coach-next');assert.equal((await next.textContent()).trim(),'Next');assert.equal(await next.isDisabled(),false);
  await page.getByRole('button',{name:'한국어',exact:true}).click();assert.equal((await page.locator('#coach-next').textContent()).trim(),'다음');
  await page.getByRole('button',{name:'English',exact:true}).click();
  await page.locator('#coach-next').click();await page.waitForFunction(()=>document.querySelector('#coach-problem').value==='monad/p002.md');
  assert.equal(await page.locator('#coach-draft').inputValue(),'');assert.equal(await page.locator('#coach-next,.coach-mastery').count(),0);
  failure=false;await page.locator('#coach-draft').fill('FIX two');await page.locator('#coach-submit').click();
  await page.locator('.coach-mastery').waitFor();assert.equal((await page.locator('.coach-mastery').textContent()).trim(),'Goal met');assert.equal(await page.locator('#coach-next').count(),0);
  await page.getByRole('button',{name:'한국어',exact:true}).click();assert.equal((await page.locator('.coach-mastery').textContent()).trim(),'목표 달성');
  assert.deepEqual(readFileSync(join(dir,'log.jsonl'),'utf8').trim().split('\n').map(JSON.parse).map(e=>e.event),['answered','reviewed','answered','reviewed','answered','reviewed']);
  assert.equal(readdirSync(join(dir,'monad')).some(n=>n.includes('proposal')||n.includes('progress')),false);
 });
});

test('a smaller problem is graded; passing it returns to the parent exactly as it was left',async()=>{
 await workspace(async()=>({message:'Start with the empty case.',subproblem:SUB}),async({page,dir})=>{
  const draft=page.locator('#coach-draft');await draft.fill('my unsubmitted attempt');
  await page.locator('#coach-child').click();await page.waitForFunction(()=>document.querySelector('#coach-problem').value==='monad/p001.1.md');
  assert.deepEqual(readdirSync(join(dir,'monad')).filter(n=>n.startsWith('p001.1')&&!n.includes('.work.')).sort(),['p001.1.md','p001.1.tests.scala']);
  assert.equal(await page.locator('#coach-next').count(),0);assert.equal(await page.locator('#coach-back').count(),1);
  await draft.fill('FIX child');await page.locator('#coach-submit').click();
  await page.locator('#coach-next').waitFor();assert.equal((await page.locator('#coach-verdict').textContent()).trim(),'Pass');
  assert.equal(await page.locator('#coach-next').isDisabled(),false);
  await page.locator('#coach-next').click();await page.waitForFunction(()=>document.querySelector('#coach-problem').value==='monad/p001.md');
  assert.equal(await draft.inputValue(),'my unsubmitted attempt');assert.equal(await page.locator('#coach-back').count(),0);assert.equal(await page.locator('#coach-next').count(),0);
  assert.equal(readFileSync(join(dir,'monad/p001.1.answer.md'),'utf8').endsWith('FIX child'),true);
 });
});
