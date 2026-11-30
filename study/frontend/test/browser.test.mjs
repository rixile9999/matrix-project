// Integration tests for the unverified boundary: DOM, HTTP, JSON, timers and file persistence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { startDrill } from '../../drill/index.mjs';
import { studyCardStates } from '../../memorization.mjs';

const fixture = async () => {
  const dir=mkdtempSync(join(tmpdir(),'scala-drill-browser-'));
  const log=join(dir,'log.jsonl');writeFileSync(log,'');
  const path=join(dir,'cards.md');
  writeFileSync(path,'---\nchunk: c\nlang: Scala 3\n---\n### 1 First\n> Write the program.\n```scala\nval a = 1\n```\n### 2 Second\n> Write the program.\n```scala\nval b = 2\n```\n');
  const server=await startDrill({sets:[{id:'f/c',path}],logPath:log,answersDir:join(dir,'answers'),port:0,grader:{cmd:'/nonexistent/test-grader'},schedule:studyCardStates,scheduleLabel:'FSRS'});
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome',headless:true});
  return {dir,log,server,browser,close:async()=>{await browser.close();await server.close();rmSync(dir,{recursive:true,force:true});}};
};
const wait=async(page,check)=>{await page.waitForFunction(check);};

test('Scala.js UI: selection, FSRS status, bilingual draft, automatic grade, correction, exactly-once retry', async () => {
  const f=await fixture();
  try {
    const page=await f.browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    let payload,posts=0;
    await page.route('**/api/session?*',async route=>{
      const r=await route.fetch(),data=await r.json();data.cards=data.cards.slice(0,1).map(c=>({...c,kind:'review'}));await route.fulfill({json:data});
    });
    await page.route('**/api/session',async route=>{
      if(route.request().method()!=='POST')return route.continue();
      posts++;payload=route.request().postDataJSON();
      const r=await route.fetch();
      // The server committed, but the first response was lost.
      if(posts===1)return route.abort('failed');
      await route.fulfill({response:r});
    });
    await page.route('**/api/grade',route=>route.fulfill({json:{ok:false,reason:'Missing entry point'}}));
    await page.goto(f.server.url);
    await page.getByRole('heading',{name:/FSRS/}).waitFor();
    await page.getByRole('button',{name:'Clear',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Start',exact:true}).isDisabled(),true);
    await page.locator('input[type=checkbox]').check();
    await page.getByRole('button',{name:'Start',exact:true}).click();
    await page.locator('textarea').fill('draft');
    await page.getByRole('button',{name:'한국어',exact:true}).click();
    assert.equal(await page.locator('textarea').inputValue(),'draft');
    await page.getByRole('button',{name:'English',exact:true}).click();
    await page.getByRole('button',{name:'Submit',exact:true}).click();
    await page.locator('article pre').waitFor();
    assert.equal(await page.getByRole('button',{name:'Correct',exact:true}).count(),0);
    await page.getByRole('button',{name:'Change to correct',exact:true}).click();
    await page.getByRole('button',{name:'Save now',exact:true}).click();
    await page.getByRole('button',{name:'Retry save',exact:true}).click();
    await page.getByRole('button',{name:'Choose cards',exact:true}).waitFor();
    const rows=readFileSync(f.log,'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(posts,2);assert.equal(rows.length,1);
    assert.deepEqual(rows[0].results,{'1':[1]});assert.equal(rows[0].attempts[0].judge,'self');
    assert.equal(payload.attempts[0].answer,'draft');
    assert.equal(rows[0].sessionId,payload.sessionId);
    const conflict=await fetch(f.server.url+'/api/session',{method:'POST',body:JSON.stringify({...payload,attempts:[{...payload.attempts[0],ok:0}]})});
    assert.equal(conflict.status,409);
    await page.getByRole('button',{name:'Choose cards',exact:true}).click();
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
  }finally{await f.close();}
});

test('Scala.js boundary: normalized grading success, unavailable grader, invalid JSON and three-recall learning', async () => {
  const f=await fixture();
  try {
    for(const mode of ['unavailable','learn','malformed']){
      writeFileSync(f.log,'');
      const context=await f.browser.newContext();const page=await context.newPage();
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/api/session?*',async route=>{
        const r=await route.fetch(),data=await r.json();
        data.cards=data.cards.slice(0,1).map(c=>({...c,kind:mode==='learn'?'new':'review'}));
        if(mode==='malformed')data.cards[0].kind='invalid';
        await route.fulfill({json:data});
      });
      if(mode==='unavailable')await page.route('**/api/grade',route=>route.fulfill({status:503,json:{error:'grader'}}));
      await page.goto(f.server.url);await page.getByRole('button',{name:'Start',exact:true}).click();
      if(mode==='malformed'){
        await page.getByText('Invalid session data',{exact:true}).waitFor();assert.equal(readFileSync(f.log,'utf8'),'');
      }else if(mode==='unavailable'){
        await page.locator('textarea').fill('not exact');await page.getByRole('button',{name:'Submit',exact:true}).click();
        await page.getByRole('button',{name:'Correct',exact:true}).click();await page.getByRole('button',{name:'Save now',exact:true}).click();
        await page.getByRole('button',{name:'Choose cards',exact:true}).waitFor();
        assert.equal(JSON.parse(readFileSync(f.log,'utf8').trim()).attempts[0].judge,'self');
      }else{
        await page.getByRole('button',{name:'Continue',exact:true}).click();
        for(let i=0;i<3;i++){
          await page.locator('textarea').fill(i===0?'  val  a = 1 // comment\n':'val a = 1');await page.getByRole('button',{name:'Submit',exact:true}).click();
        }
        // Completion also saves without any mandatory confirmation.
        await page.getByRole('button',{name:'Choose cards',exact:true}).waitFor();
        const row=JSON.parse(readFileSync(f.log,'utf8').trim());
        assert.deepEqual(row.results,{'1':[1,1,1]});assert.equal(row.attempts[0].judge,'auto');
      }
      assert.deepEqual(errors,[]);await context.close();
    }
  }finally{await f.close();}
});

test('correction is tied to the previous attempt; duplicate/stale clicks cannot toggle or discard the next draft', async () => {
  const f=await fixture();
  try {
    const page=await f.browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/session?*',async route=>{
      const r=await route.fetch(),data=await r.json();data.cards=data.cards.map(c=>({...c,kind:'review'}));await route.fulfill({json:data});
    });
    await page.goto(f.server.url);await page.getByRole('button',{name:'Start',exact:true}).click();
    const title=await page.locator('article h1').textContent();
    const answer=title==='First'?'val a = 1':'val b = 2';
    await page.locator('textarea').fill(answer);await page.getByRole('button',{name:'Submit',exact:true}).click();
    await page.locator('#decision').waitFor();
    assert.equal(await page.locator('#decision pre').textContent(),answer);
    assert.equal(await page.getByRole('button',{name:'Change to correct',exact:true}).isDisabled(),true);
    // Replay the same DOM handler twice, even after its original node was detached.
    await page.getByRole('button',{name:'Change to incorrect',exact:true}).evaluate(b=>{window.oldCorrection=b;b.click();b.click();});
    assert.equal(await page.locator('article h1').textContent(),title);
    assert.equal(await page.getByRole('button',{name:'Change to incorrect',exact:true}).isDisabled(),true);
    await page.getByRole('button',{name:'Change to correct',exact:true}).click();
    const nextTitle=await page.locator('article h1').textContent();assert.notEqual(nextTitle,title);
    await page.locator('textarea').fill('unfinished next answer');
    await page.locator('textarea').evaluate(a=>window.editNode=a);
    await page.locator('textarea').pressSequentially(' x');
    assert.equal(await page.locator('textarea').evaluate(a=>a===window.editNode),true);
    assert.equal(await page.locator('#decision').count(),0);
    await page.evaluate(()=>window.oldCorrection.click());
    assert.equal(await page.locator('textarea').inputValue(),'unfinished next answer x');
    assert.equal(await page.locator('article h1').textContent(),nextTitle);
    await page.getByRole('button',{name:'한국어',exact:true}).click();
    await page.getByRole('button',{name:'English',exact:true}).click();
    assert.equal(await page.locator('textarea').inputValue(),'unfinished next answer x');
    // A newly graded attempt must also reject the stale previous-attempt callback.
    await page.locator('textarea').fill(nextTitle==='First'?'val a = 1':'val b = 2');
    await page.getByRole('button',{name:'Submit',exact:true}).click();
    await page.getByRole('button',{name:'Save now',exact:true}).waitFor();
    await page.evaluate(()=>window.oldCorrection.click());
    assert.equal(await page.getByRole('button',{name:'Save now',exact:true}).count(),1);
    await page.getByRole('button',{name:'Save now',exact:true}).click();
    await page.getByRole('button',{name:'Choose cards',exact:true}).waitFor();
    const row=JSON.parse(readFileSync(f.log,'utf8').trim());
    assert.deepEqual(row.results,{'1':[1],'2':[1]});assert.equal(row.attempts.length,2);
    assert.equal(row.attempts[0].judge,'self');assert.equal(row.attempts[1].judge,'auto');
    assert.deepEqual(errors,[]);
  }finally{await f.close();}
});

test('continuing after an incorrect verdict commits it; stale correction cannot rewind the shown card', async () => {
  const f=await fixture();
  try {
    const page=await f.browser.newPage();
    await page.route('**/api/session?*',async route=>{
      const r=await route.fetch(),data=await r.json();data.cards=data.cards.slice(0,1).map(c=>({...c,kind:'review'}));await route.fulfill({json:data});
    });
    await page.route('**/api/grade',route=>route.fulfill({json:{ok:false,reason:'Incorrect'}}));
    await page.goto(f.server.url);await page.getByRole('button',{name:'Start',exact:true}).click();
    await page.locator('textarea').fill('wrong');await page.getByRole('button',{name:'Submit',exact:true}).click();
    await page.getByRole('button',{name:'Change to correct',exact:true}).evaluate(b=>window.oldCorrection=b);
    await page.getByRole('button',{name:'Continue',exact:true}).click();
    await page.evaluate(()=>window.oldCorrection.click());
    assert.equal(await page.locator('#decision').count(),0);assert.equal(await page.locator('textarea').count(),1);
    await page.getByRole('button',{name:'End session',exact:true}).click();
    await page.getByRole('button',{name:'End session',exact:true}).click();
    await page.getByRole('button',{name:'Save now',exact:true}).click();
    await page.getByRole('button',{name:'Choose cards',exact:true}).waitFor();
    assert.deepEqual(JSON.parse(readFileSync(f.log,'utf8').trim()).results,{'1':[0]});
  }finally{await f.close();}
});
