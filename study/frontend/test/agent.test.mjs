import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {startDrill} from '../../drill/index.mjs';
import {createCoachHandler} from '../../coach/http.mjs';
import {agents} from '../../coach/test/agents-fixture.mjs';

test('coach agent: recommended pair preselected, provider change resets it, the request carries the choice, reload and language keep it',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'coach-agent-'));mkdirSync(join(dir,'scala'));writeFileSync(join(dir,'scala/p001.md'),'# Sample\nExplain a claim.');writeFileSync(join(dir,'log.jsonl'),'');
 const calls=[];
 const handler=createCoachHandler(dir,{agents,ask:async request=>{calls.push(request);return {message:'Consider the empty input.'};}});
 const server=await startDrill({sets:[],logPath:join(dir,'log.jsonl'),answersDir:join(dir,'recall'),port:0,extraRoute:handler});
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const open=async()=>{await page.goto(server.url+'/learn');await page.locator('#coach-problem option[value="scala/p001.md"]').waitFor({state:'attached'});await page.locator('#coach-problem').selectOption('scala/p001.md');await page.locator('#coach-model').waitFor();};
  const texts=selector=>page.locator(selector+' option').allTextContents();
  const chosen=async()=>({provider:await page.locator('#coach-provider').inputValue(),model:await page.locator('#coach-model').inputValue(),effort:await page.locator('#coach-effort').count()?await page.locator('#coach-effort').inputValue():null});
  await open();
  // first visit: Codex with its recommended pair, marked
  assert.deepEqual(await chosen(),{provider:'codex',model:'gpt-test-a',effort:'medium'});
  assert.deepEqual(await texts('#coach-model'),['CLI default','GPT Test A · recommended','GPT Test B','GPT Test C']);
  assert.deepEqual(await texts('#coach-effort'),['default','low','medium · recommended','high']);
  // the effort follows the model: kept when supported, absent when the model has none, no recommendation leaks to another model
  await page.locator('#coach-effort').selectOption('high');
  await page.locator('#coach-model').selectOption('gpt-test-b');assert.deepEqual(await chosen(),{provider:'codex',model:'gpt-test-b',effort:''});
  assert.deepEqual(await texts('#coach-effort'),['default','medium','ultra']);
  await page.locator('#coach-effort').selectOption('ultra');await page.locator('#coach-model').selectOption('gpt-test-c');assert.deepEqual(await chosen(),{provider:'codex',model:'gpt-test-c',effort:null});
  await page.locator('#coach-model').selectOption('gpt-test-a');assert.deepEqual(await chosen(),{provider:'codex',model:'gpt-test-a',effort:''});
  // a supported effort is kept; an unsupported one gives way to the recommended effort only on the recommended model
  await page.locator('#coach-effort').selectOption('medium');await page.locator('#coach-model').selectOption('gpt-test-b');assert.deepEqual(await chosen(),{provider:'codex',model:'gpt-test-b',effort:'medium'});
  await page.locator('#coach-effort').selectOption('ultra');await page.locator('#coach-model').selectOption('gpt-test-a');assert.deepEqual(await chosen(),{provider:'codex',model:'gpt-test-a',effort:'medium'});
  // a provider change selects that provider's recommended pair; the default is marked where nothing is recommended
  await page.locator('#coach-provider').selectOption('claude');assert.deepEqual(await chosen(),{provider:'claude',model:'sonnet',effort:'medium'});
  await page.locator('#coach-provider').selectOption('agy');assert.deepEqual(await chosen(),{provider:'agy',model:'',effort:null});
  assert.deepEqual(await texts('#coach-model'),['CLI default · recommended','Agy Test (High)']);
  // the request carries the choice
  await page.locator('#coach-provider').selectOption('claude');await page.locator('#coach-model').selectOption('opus');await page.locator('#coach-effort').selectOption('high');
  await page.locator('#coach-question').fill('Why this?');await page.locator('#coach-send').click();await page.waitForFunction(()=>document.querySelector('#coach-dialogue').textContent.includes('Consider'));
  assert.deepEqual([calls[0].provider,calls[0].model,calls[0].effort],['claude','opus','high']);
  // English -> Korean -> English keeps the choice and translates the labels
  await page.getByRole('button',{name:'한국어',exact:true}).click();
  assert.deepEqual(await chosen(),{provider:'claude',model:'opus',effort:'high'});
  assert.deepEqual(await texts('#coach-model'),['CLI 기본값','Sonnet · 권장','Opus','Haiku','Fable']);assert.deepEqual(await texts('#coach-effort'),['기본값','low','medium','high','xhigh','max']);
  assert.equal(await page.locator('#coach-model').getAttribute('aria-label'),'코치 모델');
  await page.getByRole('button',{name:'English',exact:true}).click();assert.deepEqual(await chosen(),{provider:'claude',model:'opus',effort:'high'});
  assert.equal(await page.locator('#coach-effort').getAttribute('aria-label'),'Reasoning effort');
  // a reload keeps it; a stored choice the catalogue no longer lists falls back to the recommended pair
  await open();assert.deepEqual(await chosen(),{provider:'claude',model:'opus',effort:'high'});
  await page.evaluate(()=>localStorage.setItem('study-coach-agent',JSON.stringify({provider:'codex',codex:{model:'retired',effort:'high'}})));
  await open();assert.deepEqual(await chosen(),{provider:'codex',model:'gpt-test-a',effort:'medium'});
  await page.evaluate(()=>localStorage.setItem('study-coach-agent','not json'));
  await open();assert.deepEqual(await chosen(),{provider:'codex',model:'gpt-test-a',effort:'medium'});
  assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();rmSync(dir,{recursive:true,force:true});}
});
