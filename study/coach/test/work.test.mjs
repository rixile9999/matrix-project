import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorkStore,limitMillis} from '../work.mjs';
function fixture(t){const root=mkdtempSync(join(tmpdir(),'study-work-'));t.after(()=>rmSync(root,{recursive:true,force:true}));return {root,store:createWorkStore({safe:p=>join(root,p)})};}
const source='---\nlimit: 2m\n---\n# Problem';
const event=(seq,text,extras={})=>({session:'12345678-1234-1234',seq,attempt:1,text,at:'2026-11-30T03:00:00.000Z',kind:'edit',inputType:'insertText',workMs:seq*1000,coachMs:0,awayMs:0,...extras});
test('Markdown history reconstructs insert/delete/paste/Unicode exactly, deduplicates retries and survives restart',t=>{
 const {root,store}=fixture(t),path='p001.md';
 const batch=[event(1,''),event(2,'Some(😀)'),event(3,'Some()',{inputType:'deleteContentBackward'}),event(4,'Some(x)\nNone',{inputType:'insertFromPaste'})];
 store.append(path,source,batch);const before=readFileSync(join(root,'p001.work.md'),'utf8');store.append(path,source,batch);assert.equal(readFileSync(join(root,'p001.work.md'),'utf8'),before);
 const recovered=createWorkStore({safe:p=>join(root,p)}).read(path);assert.equal(recovered.latest.text,'Some(x)\nNone');assert.equal(recovered.rows[2].change.removed,'😀');assert.equal(recovered.rows.length,4);
 assert.throws(()=>store.append(path,source,[event(4,'different')]),/identity conflict/);assert.throws(()=>store.append(path,source,[event(6,'gap')]),/sequence/);
 assert.equal(readFileSync(join(root,'p001.work.md'),'utf8'),before);
});
test('history context is frozen at the exact requested revision and does not include later edits or other sessions',t=>{
 const {store}=fixture(t);store.append('p001.md',source,[event(1,'first'),event(2,'checkpoint'),event(3,'later')]);
 store.append('p001.md',source,[event(1,'other tab',{session:'another-session-1234'})]);
 const context=store.context('p001.md',{session:'12345678-1234-1234',seq:2},'checkpoint',source);
 assert.equal(context.workMs,2000);assert.ok(context.evidence.includes('first'));assert.ok(!context.evidence.includes('later'));assert.ok(!context.evidence.includes('other tab'));
 assert.throws(()=>store.context('p001.md',{session:'12345678-1234-1234',seq:2},'wrong',source),/does not match/);
 assert.throws(()=>store.context('p001.md',{session:'12345678-1234-1234',seq:2},'checkpoint','changed source'),/does not match/);
});
test('invalid clocks, mixed invalid batches and corrupted or partial Markdown records fail without discarding history',t=>{
 const {root,store}=fixture(t);assert.throws(()=>store.append('p001.md',source,[event(1,'x'),event(3,'gap')]),/sequence/);assert.equal(existsSync(join(root,'p001.work.md')),false);
 store.append('p001.md',source,[event(1,'x')]);assert.throws(()=>store.append('p001.md',source,[event(2,'y',{workMs:0})]),/backwards/);
 store.append('p001.md',source,[event(2,'y',{attempt:2,workMs:0})]);
 const original=readFileSync(join(root,'p001.work.md'),'utf8');writeFileSync(join(root,'p001.work.md'),original+'```study-work\n{');assert.throws(()=>store.read('p001.md'),/Incomplete/);
 writeFileSync(join(root,'p001.work.md'),original.replace('"inserted":"x"','"inserted":"z"'));assert.throws(()=>store.read('p001.md'),/checksum/);
 assert.equal(limitMillis(source),120000);assert.equal(limitMillis('---\nlimit: 1.5m\n---'),90000);assert.equal(limitMillis('# Missing\nlimit: 3m'),0);
});
