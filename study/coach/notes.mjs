import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {createAutoNotes} from './auto-notes.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
export function createNoteService(root,options={}) {
 const worker=createAutoNotes(root,options);
 return {
  ...worker,
  async perform(kind,b) {
   if(kind==='read')return {note:worker.read(),message:''};
   if(kind==='retry'){void worker.retry();return {note:worker.read(),message:'Automatic processing resumed / 자동 처리 재시도 중'};}
   if(kind!=='save')fail(404,'Unknown note operation');
   const existing=worker.read();
   if(b.note?.path!==existing.path)fail(400,'Only today’s existing note can be edited');
   if(!existing.saved)fail(400,'No automatic note to edit yet');
   if(existing.version!==b.note.version)fail(409,'Note changed on disk; copy your edits and reload.');
   const text=b.note.markdown;
   if(typeof text!=='string'||!text.trim()||text.length>100000)fail(400,'Invalid note');
   // Internal event receipts survive user corrections so a crash/replay cannot append them twice.
   const markers=existing.saved.match(/^<!-- study:auto-note [a-f0-9]{64} -->$/gm)??[];
   const missing=markers.filter(m=>!text.includes(m));
   const next=text+(missing.length?'\n'+missing.join('\n')+'\n':'');
   const path=join(root,existing.path),temporary=path+'.'+randomUUID()+'.tmp';
   if(lstatSync(path).isSymbolicLink()||hash(readFileSync(path,'utf8'))!==existing.version)fail(409,'Note changed on disk');
   try{writeFileSync(temporary,next,{flag:'wx',mode:0o600});renameSync(temporary,path);}finally{if(existsSync(temporary))unlinkSync(temporary);}
   let message='Note saved / Markdown 노트 저장됨';
   try{await options.afterSave?.();}catch{message+=' (STATS refresh failed / 통계 갱신 실패)';}
   void worker.poll();return {note:worker.read(),message};
  }
 };
}
