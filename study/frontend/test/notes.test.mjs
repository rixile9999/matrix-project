import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {startDrill} from '../../drill/index.mjs';
import {createCoachHandler} from '../../coach/http.mjs';
import {agents} from '../../coach/test/agents-fixture.mjs';

const BOOK='https://www.notion.so/book-sample',DAY='https://www.notion.so/day';

test('rendered Markdown stays inert, and the notes line shows the link and each status in both languages without any note control',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'study-render-notes-'));mkdirSync(join(dir,'sample'));
 const md='---\nid: p001\n---\n# Shared title\n\n## English\nA **claim** with `code` and $x^2$.\n\n## Cases\n- First\n- Second\n\n```scala\nval x = 1 // $not_math$\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>window.pwned=true</script>\n\n[bad](javascript:alert(1))\n\n![external](https://example.invalid/tracker.png)\n\n## 한국어\n**명제**와 `코드`.\n\n## 경우\n- 첫째\n- 둘째\n';
 writeFileSync(join(dir,'sample/p001.md'),md);writeFileSync(join(dir,'log.jsonl'),'');
 const handler=createCoachHandler(dir,{agents,ask:async()=>({message:'Review this draft',markdown:'## 물은 것\n- **미해결 질문**은 무엇인가?'})});
 const server=await startDrill({sets:[],logPath:join(dir,'log.jsonl'),answersDir:join(dir,'recall'),port:0,extraRoute:handler});const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
 try{
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const leaving=[];page.on('request',r=>{if(/session-ended|notes-(read|save|retry)/.test(r.url()))leaving.push(r.url());});
  // the server's note worker is not under test: the status the page polls is whatever the test says
  let status={note:{status:'idle',error:'',url:''},books:{}};let broken=false;
  await page.route('**/api/coach/notes-status',route=>broken?route.fulfill({status:500,contentType:'application/json',body:'{"error":"x"}'}):route.fulfill({contentType:'application/json',body:JSON.stringify(status)}));
  await page.goto(server.url+'/learn');await page.locator('#coach-problem option[value="sample/p001.md"]').waitFor({state:'attached'});await page.locator('#coach-problem').selectOption('sample/p001.md');
  const body=page.locator('.coach-editor > .markdown-body');await body.locator('strong').waitFor();
  assert.equal(await body.locator('h2').textContent(),'Cases');assert.equal(await body.locator('li').count(),2);assert.equal(await body.locator('table').count(),1);assert.equal(await body.locator('.katex').count(),1);
  assert.equal(await body.locator('pre code').textContent(),'val x = 1 // $not_math$\n');
  assert.equal(await body.locator('script,img,a[href^="javascript:"]').count(),0);assert.equal(await page.evaluate(()=>window.pwned),undefined);
  await page.locator('#coach-draft').fill('answer draft');await page.getByRole('button',{name:'한국어',exact:true}).click();assert.equal(await body.locator('strong').textContent(),'명제');assert.equal(await body.locator('h2').textContent(),'경우');assert.equal(await page.locator('#coach-draft').inputValue(),'answer draft');
  await page.getByRole('button',{name:'English',exact:true}).click();assert.equal(await body.locator('strong').textContent(),'claim');

  // the removed panel is gone, in both languages
  const gone='#coach-finish,#note-save,#note-read,#note-discard,#note-retry,#note-draft,#note-preview,#note-pending,#note-pending-panel,#note-editor,#note-path,.coach-notes';
  const line=page.locator('#coach-notes.coach-notes-line'),link=page.locator('#note-notion'),mark=page.locator('#note-status');
  assert.equal(await page.locator(gone).count(),0);assert.equal(await line.count(),1);
  assert.deepEqual(await line.evaluate(n=>[...n.children].map(c=>c.id)),['note-notion','note-status']);
  assert.equal(await mark.getAttribute('role'),'status');
  const shown=(text,href)=>page.waitForFunction(([t,h])=>{const a=document.querySelector('#note-notion'),s=document.querySelector('#note-status');return s.textContent.trim()===t&&(h===''?getComputedStyle(a).display==='none':a.href===h&&getComputedStyle(a).display!=='none');},[text,href]);
  const language=name=>page.getByRole('button',{name,exact:true}).click();
  const visible=async()=>(await line.textContent()).replace(/\s+/g,' ').trim();

  // idle, no book and no day page: the link is hidden and nothing is written
  await shown('','');assert.equal(await link.isVisible(),false);
  // the day page is the fallback; the book of the open problem's field wins
  status={note:{status:'idle',error:'',url:DAY},books:{other:'https://www.notion.so/book-other'}};await shown('',DAY);
  assert.equal(await link.textContent(),'Notes');assert.equal(await link.getAttribute('target'),'_blank');assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
  assert.equal(await visible(),'Notes');
  await language('한국어');assert.equal(await link.textContent(),'노트');assert.equal(await link.getAttribute('href'),DAY);await language('English');
  status={note:{status:'idle',error:'',url:DAY},books:{other:'https://www.notion.so/book-other',sample:BOOK}};await shown('',BOOK);
  // links that are not https are never offered
  status={note:{status:'idle',error:'',url:'http://example.com/day'},books:{sample:'javascript:alert(1)'}};await shown('','');
  // an old server without books or without a note still works
  status={note:{status:'idle',error:'',url:DAY}};await shown('',DAY);
  status={books:{sample:BOOK}};await shown('',BOOK);
  status={note:{status:'idle',error:'',url:DAY},books:{sample:BOOK}};await shown('',BOOK);

  const words={working:['Writing','정리 중',true],uploading:['Uploading','올리는 중',true],retrying:['Retrying','다시 시도 중',false],unconfigured:['Notion not connected','Notion 연결 안 됨',false],error:['Notes error','노트 오류',false]};
  for(const [name,[en,ko,busy]] of Object.entries(words)){
   status={note:{status:name,error:name==='retrying'||name==='error'?'Notion said no':'',url:DAY},books:{sample:BOOK}};await shown(en,BOOK);
   assert.equal(await visible(),'Notes'+en);
   assert.equal(await mark.getAttribute('title'),name==='retrying'||name==='error'?'Notion said no':null);
   assert.equal(await mark.locator('i').first().isVisible(),busy);
   if(busy)assert.notEqual(await mark.locator('i').first().evaluate(n=>getComputedStyle(n).animationName),'none');
   await language('한국어');await shown(ko,BOOK);assert.equal(await link.textContent(),'노트');
   assert.equal(await mark.evaluate(n=>getComputedStyle(n).letterSpacing),'0.26px');
   assert.equal(await mark.getAttribute('title'),name==='retrying'||name==='error'?'Notion said no':null);
   await language('English');await shown(en,BOOK);
  }
  // the server's error text is not in the visible words
  assert.ok(!(await visible()).includes('Notion said no'));
  // reduced motion stops the mark
  status={note:{status:'working',error:'',url:DAY},books:{}};await shown('Writing',DAY);
  await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await mark.locator('i').first().evaluate(n=>getComputedStyle(n).animationName),'none');await page.emulateMedia({reducedMotion:'no-preference'});
  // a failed poll changes nothing; the next good poll is shown
  broken=true;await new Promise(r=>setTimeout(r,2600));assert.equal(await mark.textContent(),'Writing');
  broken=false;status={note:{status:'idle',error:'',url:DAY},books:{}};await shown('',DAY);

  // leaving the page reports nothing; the editors and the work are untouched
  await page.locator('#coach-question').fill('What does the claim mean?');await page.locator('#coach-send').click();
  await page.waitForFunction(()=>document.querySelector('#coach-dialogue').textContent.includes('Review this draft'));
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await new Promise(r=>setTimeout(r,300));
  assert.deepEqual(leaving,[]);
  // unsaved edits, and only they, make the browser ask before leaving
  assert.equal(await page.evaluate(()=>{const e=new Event('beforeunload',{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;}),true);
  assert.equal(readFileSync(join(dir,'sample/p001.md'),'utf8'),md);assert.equal(await page.locator('#coach-draft').inputValue(),'answer draft');
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
 }finally{await browser.close();await server.close();rmSync(dir,{recursive:true,force:true});}
});
