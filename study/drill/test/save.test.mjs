import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {saveOnce} from '../shell/save.mjs';

test('file boundary: retry after partial commit repairs answers without duplicating log',()=>{
  const dir=mkdtempSync(join(tmpdir(),'drill-save-'));
  try{
    const args={sessionId:'c0e4b517-0118-46e6-aa25-d7bdab4ba010',body:{attempts:[{ok:1}]},
      rec:{lines:[{event:'drilled',set:'f/a',results:{1:[1]}}],answers:'original answer\n'},
      logPath:join(dir,'log.jsonl'),answersDir:join(dir,'answers'),date:'2026-11-29'};
    writeFileSync(args.answersDir,'blocks directory creation');
    assert.throws(()=>saveOnce(args));
    const committed=readFileSync(args.logPath,'utf8');
    assert.equal(committed.trim().split('\n').length,1);
    rmSync(args.answersDir);mkdirSync(args.answersDir);
    assert.equal(saveOnce(args),true);
    assert.equal(readFileSync(args.logPath,'utf8'),committed);
    assert.equal(saveOnce(args),false);
    assert.equal(readFileSync(join(args.answersDir,'2026-11-29.drill.md'),'utf8').split('original answer').length,2);
    assert.throws(()=>saveOnce({...args,body:{attempts:[{ok:0}]}}),{code:409});
    assert.throws(()=>saveOnce({...args,sessionId:'../outside'}),{bad:true});
    assert.throws(()=>saveOnce({...args,sessionId:123}),{bad:true});
  }finally{rmSync(dir,{recursive:true,force:true});}
});
