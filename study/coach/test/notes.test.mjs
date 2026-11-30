import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNotionSync,markdownToNotion} from '../../sync-notion.mjs';
import {escapeMarkdown} from '../note-entries.mjs';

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

test('text escaped for Markdown comes out of the Notion conversion unchanged, in a quote, heading, list item, table cell and paragraph',()=>{
 const plain=rich=>rich.map(part=>{assert.equal(part.annotations,undefined,'nothing in the sample is markup');assert.equal(part.text.link,undefined);return part.text.content;}).join('');
 const samples=['def pure[A](a: A)','C:\\dir\\new \\\\ end','*x* and **y** and _z_','snake_case_name','use `code` and ``more`` here','a | b || c','<br> <b>x</b> a<br/>b','1. a - b','# not a heading','- not a list','![img](http://x.example/a.png) [link](http://y.example)','{a} ~ & $5 !x','[A, B, C] and \\[A\\] and \\\\|'];
 for(const sample of samples){
  const text=escapeMarkdown(sample),{blocks}=markdownToNotion('> '+text+'\n\n### '+text+'\n\n- '+text+'\n\n| h |\n|---|\n| '+text+' |\n\n'+text+'\n','t');
  assert.deepEqual(blocks.map(b=>b.type),['callout','heading_3','bulleted_list_item','table','paragraph'],sample);
  assert.equal(plain(blocks[0].callout.rich_text),sample);assert.equal(plain(blocks[1].heading_3.rich_text),sample);assert.equal(plain(blocks[2].bulleted_list_item.rich_text),sample);
  assert.equal(plain(blocks[3].table.children[1].table_row.cells[0]),sample);assert.equal(plain(blocks[4].paragraph.rich_text),sample);
 }
 // markup that is not escaped still works, and a backslash inside a code span stays a backslash
 const mixed=markdownToNotion('**b** `a\\b` *i* \\*lit\\*','t').blocks[0].paragraph.rich_text;
 assert.deepEqual(mixed.map(part=>[part.text.content,Object.keys(part.annotations??{})[0]??'']),[['b','bold'],[' ',''],['a\\b','code'],[' ',''],['i','italic'],[' *lit*','']]);
});
test('a code fence closes only on a line of as many backticks, so quoted fences stay in the block; list items keep nested fences',()=>{
 const {blocks}=markdownToNotion('````text\none\n```\ntwo\n````\n\n```\nplain\n```\n\n- item\n  ```scala\n  val x = 1\n  ```\n','t');
 assert.deepEqual(blocks.map(b=>b.type),['code','code','bulleted_list_item']);
 assert.deepEqual([blocks[0].code.rich_text[0].text.content,blocks[1].code.rich_text[0].text.content],['one\n```\ntwo','plain']);
 assert.equal(blocks[2].bulleted_list_item.children[0].code.rich_text[0].text.content,'val x = 1');
});
