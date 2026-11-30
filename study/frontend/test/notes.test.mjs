import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,appendFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {startDrill} from '../../drill/index.mjs';
import {createCoachHandler} from '../../coach/http.mjs';
import {agents} from '../../coach/test/agents-fixture.mjs';

test('rendered Markdown and automatic note/Notion flow preserve sources and reject active content',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'study-render-notes-'));mkdirSync(join(dir,'sample'));
 const md='---\nid: p001\n---\n# Shared title\n\n## English\nA **claim** with `code` and $x^2$.\n\n## Cases\n- First\n- Second\n\n```scala\nval x = 1 // $not_math$\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>window.pwned=true</script>\n\n[bad](javascript:alert(1))\n\n![external](https://example.invalid/tracker.png)\n\n## 한국어\n**명제**와 `코드`.\n\n## 경우\n- 첫째\n- 둘째\n';
 writeFileSync(join(dir,'sample/p001.md'),md);writeFileSync(join(dir,'log.jsonl'),'');writeFileSync(join(dir,'.env.local'),'NOTION_TOKEN=test\nNOTION_PARENT_PAGE_ID=test');
 let synced='';let syncs=0;
 const handler=createCoachHandler(dir,{agents,ask:async()=>({message:'Review this draft',markdown:'## 물은 것\n- **미해결 질문**은 무엇인가?'}),notes:{sync:{syncNote:async(_path,content)=>{synced=content;syncs++;return {url:'https://www.notion.so/test-note'};}}}});
 const server=await startDrill({sets:[],logPath:join(dir,'log.jsonl'),answersDir:join(dir,'recall'),port:0,extraRoute:handler});const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.url+'/learn');await page.locator('#coach-problem option[value="sample/p001.md"]').waitFor({state:'attached'});await page.locator('#coach-problem').selectOption('sample/p001.md');
  const body=page.locator('.coach-editor > .markdown-body');await body.locator('strong').waitFor();
  assert.equal(await body.locator('h2').textContent(),'Cases');assert.equal(await body.locator('li').count(),2);assert.equal(await body.locator('table').count(),1);assert.equal(await body.locator('.katex').count(),1);
  assert.equal(await body.locator('pre code').textContent(),'val x = 1 // $not_math$\n');
  assert.equal(await body.locator('script,img,a[href^="javascript:"]').count(),0);assert.equal(await page.evaluate(()=>window.pwned),undefined);
  await page.locator('#coach-draft').fill('answer draft');await page.getByRole('button',{name:'한국어',exact:true}).click();assert.equal(await body.locator('strong').textContent(),'명제');assert.equal(await body.locator('h2').textContent(),'경우');assert.equal(await page.locator('#coach-draft').inputValue(),'answer draft');
  await page.getByRole('button',{name:'English',exact:true}).click();assert.equal(await body.locator('strong').textContent(),'claim');
  assert.equal(await page.locator('#note-generate,#note-reviewed,#note-sync').count(),0);
  await page.locator('#coach-question').fill('What does the claim mean?');await page.locator('#coach-send').click();
  await page.waitForFunction(()=>document.querySelector('#coach-dialogue').textContent.includes('Review this draft'));
  await page.locator('#coach-finish').click();
  await page.getByRole('link',{name:'Open in Notion',exact:true}).waitFor();
  assert.ok(synced.includes('- 진행 중 · Shared title')&&!synced.includes('What does the claim mean?'));const section=synced.indexOf('## 코치 설명 · Coach notes');assert.ok(section>synced.indexOf('진행 중'));assert.ok(synced.indexOf('미해결 질문')>section);assert.equal(syncs,1);
  await page.waitForFunction(()=>document.querySelector('#note-pending').textContent.includes('미해결 질문'));
  assert.ok(!(await page.locator('#note-preview').textContent()).includes('study:auto-note'));
  const saved=await page.locator('#note-draft').inputValue();
  await page.getByText('Edit saved note (optional)',{exact:true}).click();
  const noteBox=page.locator('#note-draft');await noteBox.scrollIntoViewIfNeeded();const size=await noteBox.boundingBox();
  await page.mouse.move(size.x+size.width-3,size.y+size.height-3);await page.mouse.down();await page.mouse.move(size.x+size.width-103,size.y+size.height-3,{steps:8});await page.mouse.up();
  assert.ok((await noteBox.boundingBox()).width<size.width-80);
  await page.locator('#note-draft').fill(saved+'\nMy correction');assert.equal(await page.locator('#note-save').isDisabled(),false);
  await page.locator('#coach-question').fill('unfinished question');
  await page.evaluate(()=>{window.answerNode=document.querySelector('#coach-draft');window.questionNode=document.querySelector('#coach-question');window.noteNode=document.querySelector('#note-draft');});
  // A terminal agent writes a real learning event while the learner edits in the browser.
  appendFileSync(join(dir,'log.jsonl'),JSON.stringify({at:new Date().toISOString(),field:'sample',id:null,set:'core/a',event:'drilled',asked:2,missed:1})+'\n');
  await handler.poll();
  await page.waitForFunction(()=>document.querySelector('#note-pending').textContent.split('미해결 질문').length>2);
  assert.equal(await page.locator('#note-draft').inputValue(),saved+'\nMy correction');
  assert.equal(await page.evaluate(()=>window.answerNode===document.querySelector('#coach-draft')&&window.questionNode===document.querySelector('#coach-question')&&window.noteNode===document.querySelector('#note-draft')),true);
  assert.equal(await page.locator('#coach-question').inputValue(),'unfinished question');
  await page.locator('#note-save').click();await page.waitForFunction(()=>document.querySelector('#coach-notice').textContent.includes('Note changed'));
  assert.ok((await noteBox.boundingBox()).width<size.width-80);
  assert.equal(await page.locator('#note-draft').inputValue(),saved+'\nMy correction');
  page.once('dialog',d=>d.accept());await page.locator('#note-discard').click();
  await page.waitForFunction(()=>document.querySelector('#note-draft').value.includes('sample/core/a'));
  const latest=await page.locator('#note-draft').inputValue();
  // Optional editing remains available after a version conflict.
  await page.locator('#note-draft').evaluate(a=>a.closest('details').open=true);
  await page.locator('#note-draft').fill(latest+'\nFinal correction');await page.locator('#note-save').click();
  await page.waitForFunction(()=>document.querySelector('#coach-notice').textContent.includes('Note saved'));
  await handler.poll();assert.ok(synced.includes('Final correction'));
  assert.equal(readFileSync(join(dir,'sample/p001.md'),'utf8'),md);assert.equal(await page.locator('#coach-draft').inputValue(),'answer draft');
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();rmSync(dir,{recursive:true,force:true});}
});
