import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {startDrill} from '../../drill/index.mjs';
import {createCoachHandler} from '../../coach/http.mjs';
import {agents} from '../../coach/test/agents-fixture.mjs';

// Server-side grading, fact replies and review counts are simulated here by rewriting /api/coach/* responses,
// so these checks exercise only the browser half of the contract (verdict/grade, same-path Child, review nudge).
async function withWorkspace(run){
 const dir=mkdtempSync(join(tmpdir(),'study-grading-'));mkdirSync(join(dir,'monad'));
 for(const name of ['p001.md'])writeFileSync(join(dir,'monad',name),readFileSync(new URL('../../monad/'+name,import.meta.url)));
 writeFileSync(join(dir,'monad/p001.1.proposal.md'),'---\nid: p001.1\n---\n# Child\nExplain None.');
 writeFileSync(join(dir,'log.jsonl'),'');
 const calls=[];
 const handler=createCoachHandler(dir,{agents,ask:async request=>{
  if(request.action==='note')return {message:'Saved records',markdown:'Recorded.'};
  calls.push(request);
  return {message:'**Next step:** check the `None` case.'};
 }});
 const server=await startDrill({sets:[],logPath:join(dir,'log.jsonl'),answersDir:join(dir,'recall'),port:0,extraRoute:handler});
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await run({page,server,dir,calls});
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();rmSync(dir,{recursive:true,force:true});}
}
const open=async page=>{await page.locator('#coach-problem option[value="monad/p001.md"]').waitFor({state:'attached'});await page.locator('#coach-problem').selectOption('monad/p001.md');await page.locator('#coach-draft').waitFor();};
const idle=page=>page.waitForFunction(()=>{const b=document.querySelector('#coach-submit');return b&&!b.disabled;});

test('submit shows the executed result beside the answer; reload, language switch and feedback keep it',async()=>{
 await withWorkspace(async({page,server})=>{
  let state={verdict:'',grade:''};
  await page.route('**/api/coach/submit',async route=>{const r=await route.fetch();const json=await r.json();json.frame.verdict=state.verdict;json.frame.grade=state.grade;await route.fulfill({response:r,json});});
  // Reopen derives the same grading for a stored submission; feedback carries none, which must not erase it.
  await page.route('**/api/coach/open',async route=>{const r=await route.fetch();const json=await r.json();if(json.frame.submission){json.frame.verdict=state.verdict;json.frame.grade=state.grade;}await route.fulfill({response:r,json});});
  await page.route('**/api/coach/feedback',async route=>{const r=await route.fetch();const json=await r.json();json.frame.verdict='';json.frame.grade='';await route.fulfill({response:r,json});});
  await page.goto(server.url+'/learn');await open(page);
  assert.equal(await page.locator('#coach-verdict,#coach-grade').count(),0);
  const caption=await page.locator('#stage').textContent();assert.equal(caption.includes('Test-based grading is separate'),false);
  const draft=page.locator('#coach-draft');
  const states=[
   {verdict:'fail',grade:'PASS identity\nFAIL none: expected Some(1) got None\n1/2',en:'Fail',ko:'미통과'},
   {verdict:'unavailable',grade:'scala-cli not found',en:'Ungraded',ko:'미채점'},
   {verdict:'pass',grade:'',en:'Pass',ko:'통과'},
   {verdict:'partial',grade:'1/2',en:'Partial',ko:'부분'},
   {verdict:'unknown',grade:'',en:'Unclear',ko:'미확인'},
   {verdict:'',grade:'',en:null,ko:null}
  ];
  let n=0;
  for(const s of states){
   state=s;await draft.fill('a => f('+(n++)+')');const sent=page.waitForResponse('**/api/coach/submit');await page.locator('#coach-submit').click();await sent;
   await idle(page);
   const mark=page.locator('#coach-verdict');
   if(s.en===null){assert.equal(await mark.count(),0);assert.equal(await page.locator('#coach-grade').count(),0);continue;}
   assert.equal((await mark.textContent()).trim(),s.en);
   if(s.grade)assert.equal(await page.locator('#coach-grade').textContent(),s.grade);else assert.equal(await page.locator('#coach-grade').count(),0);
  }
  // Fail with output: monospace, bounded height, scrollable; survives language changes, feedback and a reload.
  state=states[0];await draft.fill('a => None');await page.locator('#coach-submit').click();await page.waitForFunction(()=>document.querySelector('#coach-verdict')?.textContent==='Fail');await idle(page);
  const grade=page.locator('#coach-grade');
  assert.equal(await grade.evaluate(n=>{const c=getComputedStyle(n);return [/mono/i.test(c.fontFamily),parseFloat(c.maxHeight)<=200,c.overflowY];}).then(x=>x.join()),'true,true,auto');
  const layout=await page.locator('#coach-submit').boundingBox(),markBox=await page.locator('#coach-verdict').boundingBox();
  assert.ok(Math.abs((markBox.y+markBox.height/2)-(layout.y+layout.height/2))<30,'verdict mark sits beside the answer actions');
  await draft.fill('a => g(a)');
  await page.getByRole('button',{name:'한국어',exact:true}).click();
  assert.equal((await page.locator('#coach-verdict').textContent()).trim(),'미통과');assert.equal(await grade.textContent(),states[0].grade);assert.equal(await draft.inputValue(),'a => g(a)');
  await page.getByRole('button',{name:'English',exact:true}).click();
  assert.equal((await page.locator('#coach-verdict').textContent()).trim(),'Fail');assert.equal(await grade.textContent(),states[0].grade);assert.equal(await draft.inputValue(),'a => g(a)');
  page.once('dialog',d=>d.accept());await page.reload();await open(page);
  assert.equal((await page.locator('#coach-verdict').textContent()).trim(),'Fail');assert.equal(await page.locator('#coach-grade').textContent(),states[0].grade);
 });
});

test('a same-problem reply to "I don\'t know" is not a descent; another problem still descends',async()=>{
 await withWorkspace(async({page,server,dir})=>{
  let reply='same';
  await page.route('**/api/coach/ask',async route=>{
   const req=route.request().postDataJSON();if(req.action!=='subproblem')return route.continue();
   const other=reply==='other';const path=other?'monad/p001.1.proposal.md':req.path;
   const problem=other?readFileSync(join(dir,path),'utf8'):req.problem;
   const dialogue='## 2026-11-30T00:00:00.000Z · codex · subproblem\n### Coach\n'+(other?'Smaller problem':'**Syntax fact** `xs.map(f)`');
   await route.fulfill({json:{message:other?'Created':'Syntax example saved / 문법 예제 저장됨',frame:{path,problem,draft:'',saved:'',version:'v',dialogue,question:'',selection:'',proposal:other,submission:'',nextProblem:'',learningStatus:'',verdict:'',grade:''}}});
  });
  await page.goto(server.url+'/learn');await open(page);
  const draft=page.locator('#coach-draft'),question=page.locator('#coach-question');
  await draft.fill('my unsaved answer');await question.fill('what is map?');
  await page.locator('#coach-child').click();
  await page.waitForFunction(()=>document.querySelector('#coach-notice').textContent.includes('Syntax example saved'));
  assert.equal(await page.locator('#coach-problem').inputValue(),'monad/p001.md');
  assert.equal(await page.locator('#coach-back').count(),0);
  assert.equal(await draft.inputValue(),'my unsaved answer');assert.equal(await question.inputValue(),'');
  assert.equal(await page.locator('#coach-dirty').textContent(),'Unsubmitted changes');
  assert.ok((await page.locator('#coach-dialogue').textContent()).includes('Syntax fact'));
  await page.getByRole('button',{name:'한국어',exact:true}).click();await page.getByRole('button',{name:'English',exact:true}).click();assert.equal(await draft.inputValue(),'my unsaved answer');
  reply='other';await page.locator('#coach-child').click();
  await page.waitForFunction(()=>document.querySelector('#coach-problem').value==='monad/p001.1.proposal.md');
  assert.equal(await page.locator('#coach-back').count(),1);
  await page.locator('#coach-back').click();assert.equal(await page.locator('#coach-problem').inputValue(),'monad/p001.md');assert.equal(await page.locator('#coach-draft').inputValue(),'my unsaved answer');
 });
});

test('review nudge: shown on /learn while no problem is open; hidden once one opens; absent without due items',async()=>{
 await withWorkspace(async({page,server})=>{
  let review={cards:12,notes:['2026-11-28','2026-11-29']};
  await page.route('**/api/coach/problems',async route=>{const r=await route.fetch();const json=await r.json();if(review===undefined)delete json.review;else json.review=review;await route.fulfill({response:r,json});});
  const link=page.locator('#coach-review-link');
  await page.goto(server.url+'/learn');await link.waitFor();
  assert.equal((await link.textContent()).trim(),'Review · 12');assert.equal(await link.getAttribute('href'),'/');
  assert.equal((await page.locator('#coach-review-notes').textContent()).trim(),'Notes · 2026-11-28 · 2026-11-29');
  assert.equal(await page.locator('#coach-problem').isDisabled(),false);
  await page.getByRole('button',{name:'한국어',exact:true}).click();
  assert.equal((await link.textContent()).trim(),'복습 · 12');assert.equal((await page.locator('#coach-review-notes').textContent()).trim(),'노트 · 2026-11-28 · 2026-11-29');
  await page.getByRole('button',{name:'English',exact:true}).click();
  await open(page);assert.equal(await page.locator('#coach-review').count(),0);
  for(const [value,expected] of [[{cards:0,notes:['2026-11-28']},'Review'],[{cards:3,notes:[]},'Review · 3']]){
   review=value;await page.goto(server.url+'/learn');await link.waitFor();assert.equal((await link.textContent()).trim(),expected);
   assert.equal(await page.locator('#coach-review-notes').count(),value.notes.length?1:0);
  }
  for(const value of [{cards:0,notes:[]},undefined,{cards:'x',notes:'y'}]){
   review=value;await page.goto(server.url+'/learn');await page.locator('#coach-problem option[value="monad/p001.md"]').waitFor({state:'attached'});
   assert.equal(await page.locator('#coach-review').count(),0);
  }
 });
});
