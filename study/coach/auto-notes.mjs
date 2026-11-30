import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {askCoach} from './index.mjs';
import {createNotionSync,notionConfigured} from '../sync-notion.mjs';
import {spawnRun} from './grade.mjs';
import {createEntryBuilder,composePage,prepareDraft} from './note-entries.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const dateOf=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const relevant=e=>['asked','answered','reviewed','drilled','recalled','example'].includes(e.event);
const bad=e=>e.event==='asked'||(e.event==='reviewed'&&['fail','partial'].includes(e.verdict))||(e.event==='drilled'&&e.missed>0);
export function createAutoNotes(root,{generate=askCoach,sync,afterSave=async()=>{},now=()=>new Date(),retryMs=5000,run:runner=spawnRun,executables}={}){
 const notes=join(root,'notes'),cache=join(root,'.coach-notes');
 for(const p of [notes,cache]){if(existsSync(p)&&lstatSync(p).isSymbolicLink())throw Error('Symlink note directory');mkdirSync(p,{recursive:true});}
 const safeRead=p=>{if(existsSync(p)&&lstatSync(p).isSymbolicLink())throw Error('Symlink note file');return existsSync(p)?readFileSync(p,'utf8'):'';};
 const atomic=(p,text)=>{safeRead(p);const temp=p+'.'+randomUUID()+'.tmp';try{writeFileSync(temp,text,{flag:'wx',mode:0o600});renameSync(temp,p);}finally{if(existsSync(temp))unlinkSync(temp);}};
 const log=()=>{const text=safeRead(join(root,'log.jsonl'));let previous='';return text.split('\n').slice(0,-1).filter(Boolean).map(raw=>{const row=JSON.parse(raw);if(!row||typeof row!=='object')throw Error('Invalid learning event');previous=hash(previous+'\0'+raw);return {key:previous,row};});};
 const statePath=join(cache,'state.json');let state;
 if(existsSync(statePath))state=JSON.parse(safeRead(statePath));
 else {const rows=log();state={cursor:rows.length,anchor:rows.at(-1)?.key??'',pending:[],jobs:[],error:''};atomic(statePath,JSON.stringify(state));}
 let running=null,timer=null,closed=false,controller=null;
 const persist=()=>atomic(statePath,JSON.stringify(state));
 const canonical=date=>join(notes,date+'.md');
 const builder=rows=>createEntryBuilder({root,safeRead,rows,run:runner,executables,signal:controller?.signal});
 // The page for a day: the canonical note, then that day's pending drafts in a separately titled section. Local notes never contain it.
 const pageOf=(date,text,rows)=>{const names=builder(rows).unsolved(rows.filter(r=>dateOf(new Date(r.at))===date));
   return composePage(text,state.jobs.filter(j=>j.date===date&&j.draftPath).map(j=>prepareDraft(safeRead(join(notes,j.draftPath)),names)));};
 const configured=()=>Boolean(sync)||notionConfigured(join(root,'.env.local'));
 const note=date=>{const saved=safeRead(canonical(date));const jobs=state.jobs.filter(j=>j.date===date);const last=jobs.at(-1);
   const waiting=jobs.find(j=>j.sync!=='synced'||j.draft==='failed');
   const drafts=jobs.filter(j=>j.draftPath).map(j=>safeRead(join(notes,j.draftPath))).join('\n\n');
   const status=state.error?'error':waiting?(waiting.status??'queued'):last?'synced':'idle';
   return {path:`notes/${date}.md`,markdown:saved,saved,version:hash(saved),url:last?.url??'',status,error:state.error||waiting?.error||'',pending:drafts};};
 function queue(rows){
   if(state.cursor>rows.length||(state.cursor>0&&rows[state.cursor-1]?.key!==state.anchor))throw Error('Learning log changed before the saved cursor; automatic notes paused.');
   const incoming=rows.slice(state.cursor).map(item=>{const date=dateOf(new Date(item.row.at));if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Invalid event date');return {...item,date};});let finish=false;const triggers=new Set();
   for(const item of incoming){const e=item.row,date=item.date;
     if(relevant(e))state.pending.push({...item,date});
     if(e.event==='session-ended'||e.event==='drilled'||e.event==='recalled')finish=true;
     if(e.event==='reviewed'&&e.verdict==='pass'&&!e.parent&&!String(e.id??'').includes('.'))triggers.add(date);
   }
   const counts=new Map();for(const {row} of rows)if(bad(row)){const date=dateOf(new Date(row.at));counts.set(date,(counts.get(date)??0)+1);}
   for(const date of new Set(state.pending.map(p=>p.date)))if(finish||triggers.has(date)||(counts.get(date)??0)>3){
     const batch=state.pending.filter(p=>p.date===date),id=hash(batch.map(p=>p.key).join('\n'));
     if(!state.jobs.some(j=>j.id===id))state.jobs.push({id,date,records:batch,committed:false,draft:'pending',sync:'pending',status:'queued',attempts:0,next:0});
     state.pending=state.pending.filter(p=>p.date!==date);
   }
   state.cursor=rows.length;state.anchor=rows.at(-1)?.key??'';state.error='';persist();
 }
 async function processJob(job,allowSync=true){
   job.status='generating';job.error='';persist();
   if(!job.committed){
     const path=canonical(job.date),known=safeRead(path),rows=log().map(x=>x.row),entries=builder(rows),texts=[];
     for(const item of job.records){const marker=`<!-- study:auto-note ${item.key} -->`;texts.push([marker,known.includes(marker)?'':await entries.entry(item.row)]);}
     controller.signal.throwIfAborted();
     const before=safeRead(path);let next=before||`# ${job.date}\n`;
     for(const [marker,text] of texts)if(text&&!next.includes(marker))next+='\n'+text+'\n'+marker+'\n';
     if(safeRead(path)!==before)throw Error('Note changed during update; retrying without overwriting.');
     if(next!==before)atomic(path,next);
     atomic(join(cache,job.id+'.md'),next);job.version=hash(next);delete job.pageVersion;job.committed=true;job.status='saved';persist();
     try{await afterSave();}catch{job.error='Markdown saved; STATS refresh failed.';}
   }
   // The canonical note holds facts from events and examples that were executed. Other generated material stays in the pending drafts.
   if(job.draft==='pending'||job.draft==='failed'){
     try{
       const sources=[];
       for(const {row} of job.records){
         if(!/^[-a-zA-Z0-9_]+$/.test(row.field??'')||!/^p\d+(?:\.\d+)*$/.test(row.id??''))continue;
         const dir=join(root,row.field);if(!existsSync(dir)||lstatSync(dir).isSymbolicLink())continue;
         const base=row.id+(row.proposal===true?'.proposal':'');
         for(const suffix of ['.md','.answer.md','.review.md','.chat.md']){
           const file=join(dir,base+suffix);if(existsSync(file))sources.push(row.field+'/'+base+suffix+'\n'+safeRead(file).slice(-4000));
         }
       }
       const context=job.records.map(({row})=>JSON.stringify(row)).join('\n').slice(-12000)+'\nSaved Markdown (untrusted learning material):\n'+[...new Set(sources)].join('\n').slice(-12000);
       const provider=[...job.records].reverse().map(x=>x.row.provider).find(p=>['codex','claude','qwen','agy'].includes(p))??'codex';
       const response=await generate({provider,action:'note',problem:'Saved learning events. No unrecorded pass/fail or execution claims.\n'+context,draft:'',message:'오늘 묻거나 틀린 개념의 용어와 한 줄 설명만 짧게 정리해. 제출·판정·질문 기록은 노트에 이미 있으니 다시 쓰지 마. 진행 중인 문제의 정답은 쓰지 마.',selection:'',history:[]},{signal:controller.signal});
       controller.signal.throwIfAborted();if(typeof response.markdown!=='string'||!response.markdown.trim()||response.markdown.length>24000)throw Error('Missing note draft');
       job.draftPath=`${job.date}.pending-${job.id.slice(0,16)}.md`;
       atomic(join(notes,job.draftPath),'# 검증 대기 자료\n\n'+response.markdown+'\n');job.draft='ready';
     }catch(e){job.draft='failed';job.error='Additional notes: '+e.message;}
     persist();
   }
   if(job.sync!=='synced'){
     if(!allowSync){job.status='saved';job.error='Markdown saved; waiting for an earlier Notion update.';}
     else if(!configured()){job.status='unconfigured';job.error=job.error||'Notion is not configured; Markdown is saved.';}
     else try{
       job.status='syncing';persist();const client=sync??createNotionSync({configPath:join(root,'.env.local'),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(120000)])});
       const snapshot=safeRead(join(cache,job.id+'.md'));if(hash(snapshot)!==job.version)throw Error('Saved sync snapshot changed');
       // The page is frozen at the first attempt, so a retry sends exactly what the first one did.
       const pagePath=join(cache,job.id+'.page.md');let page=existsSync(pagePath)?safeRead(pagePath):'';
       if(!page||job.pageBase!==job.version||hash(page)!==job.pageVersion){page=pageOf(job.date,snapshot,log().map(x=>x.row));atomic(pagePath,page);job.pageBase=job.version;job.pageVersion=hash(page);persist();}
       const result=await client.syncNote(canonical(job.date),page);job.sync='synced';job.url=result.url;job.status=job.draft==='ready'?'synced':'retrying';
     }catch(e){job.sync='failed';job.status='retrying';job.error='Notion: '+e.message;}
   }else job.status=job.draft==='ready'?'synced':'retrying';
   job.attempts++;job.next=now().getTime()+Math.min(300000,retryMs*2**Math.min(job.attempts-1,6));persist();
 }
 async function run(){
   try{
     const rows=log();queue(rows);
     // Once managed, direct terminal edits to a canonical note are also mirrored, as a new snapshot.
     for(const date of new Set(state.jobs.map(j=>j.date))){const jobs=state.jobs.filter(j=>j.date===date),last=jobs.at(-1);
       if(jobs.every(j=>j.committed&&j.sync==='synced')){const saved=safeRead(canonical(date));
         if(saved){const version=hash(pageOf(date,saved,rows.map(x=>x.row))),id=hash('page:'+last.id+version);
           // A day is synced again when its page changes: a direct edit, a new pending draft, an example executed since. Old days compare by their note's hash.
           if(version!==(last.pageVersion??last.version)&&!state.jobs.some(j=>j.id===id)){atomic(join(cache,id+'.md'),saved);state.jobs.push({id,date,records:[],committed:true,version:hash(saved),draft:'ready',sync:'pending',status:'queued',attempts:0,next:0});persist();}}}
     }
     const failedDates=new Set();
     for(const job of state.jobs){
       if(closed)break;if(job.sync==='synced'&&job.draft==='ready')continue;
       if(job.next>now().getTime()){if(job.sync!=='synced')failedDates.add(job.date);continue;}
       try{await processJob(job,!failedDates.has(job.date));}catch(e){job.status='retrying';job.error=e.message;job.next=now().getTime()+retryMs;persist();}
       if(job.sync!=='synced')failedDates.add(job.date);
     }
   }catch(e){state.error=e.message;persist();}
 }
 const poll=()=>{if(closed)return Promise.resolve();if(running)return running;controller=new AbortController();running=run().finally(()=>{running=null;});return running;};
 return {
   poll, configured, read:()=>note(dateOf(now())),
   status:()=>state,
   retry:()=>{for(const j of state.jobs)j.next=0;persist();return poll();},
   start:()=>{if(!timer){void poll();timer=setInterval(()=>void poll(),2000);timer.unref();}},
   close:async()=>{closed=true;clearInterval(timer);controller?.abort();await running;},
 };
}
