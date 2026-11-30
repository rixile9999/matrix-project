import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNotionSync} from '../../sync-notion.mjs';

test('Notion upsert converts saved MD; append succeeds before old blocks are archived; append failure preserves old blocks',async()=>{
 const calls=[];let failAppend=false;
 const client=createNotionSync({configPath:'/nonexistent/env',config:{NOTION_TOKEN:'test',NOTION_PARENT_PAGE_ID:'parent'},fetch:async(url,options)=>{
  const path=new URL(url).pathname;calls.push({path,method:options.method,body:options.body?JSON.parse(options.body):null});
  let data={};let ok=true;
  if(path==='/v1/blocks/parent/children')data={results:[{type:'child_page',id:'page',child_page:{title:'2026-11-30'}}],has_more:false};
  if(path==='/v1/blocks/page/children'&&options.method==='GET')data={results:[{id:'old'}],has_more:false};
  if(options.method==='PATCH'&&failAppend){ok=false;data={message:'simulated failure'};}
  if(path==='/v1/pages/page')data={url:'https://www.notion.so/page'};
  return {ok,status:ok?200:500,json:async()=>data};
 }});
 const result=await client.syncNote('/nonexistent/2026-11-30.md','# Edited heading\n\n## 물은 것\n- **질문**과 `코드`');
 assert.equal(result.title,'2026-11-30');assert.equal(calls.filter(c=>c.method==='POST').length,0);assert.equal(result.url,'https://www.notion.so/page');const patch=calls.findIndex(c=>c.method==='PATCH'),del=calls.findIndex(c=>c.method==='DELETE');assert.ok(patch>=0&&del>patch);
 assert.equal(calls[patch].body.children[0].type,'heading_2');assert.equal(calls[patch].body.children[1].type,'bulleted_list_item');
 calls.length=0;failAppend=true;await assert.rejects(client.syncNote('/nonexistent/2026-11-30.md','# 2026-11-30\n\nNew note'),/simulated failure/);assert.equal(calls.filter(c=>c.method==='DELETE').length,0);
});
