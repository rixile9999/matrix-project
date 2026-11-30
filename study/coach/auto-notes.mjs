import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readdirSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {askCoach} from './index.mjs';
import {createNotionSync,notionConfigured} from '../sync-notion.mjs';
import {spawnRun} from './grade.mjs';
import {createEntryBuilder,composePage,prepareDraft} from './note-entries.mjs';
import {dateOf,problemTitle} from './note-text.mjs';
import {bookPage,bookVersion,isField} from './book.mjs';
import {isPass,lessonsPath,produceLessons,providerOf} from './lessons.mjs';
import {dayBlock,parseLessonsFile} from './note-lessons.mjs';
import {lessonsAreDue} from './verified.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
// Records kept as context for the day's unverified draft. What each adds to the note is the verified `noteEntry` rule; the lessons of a
// passed root problem are a job of their own (the verified `lessonsDue` rule decides whether one is queued).
const relevant=e=>['asked','answered','reviewed','drilled','recalled','example','session-ended'].includes(e.event);
const FIELD=/^[-a-zA-Z0-9_]+$/;
const backoff=(attempts,retryMs)=>Math.min(300000,retryMs*2**Math.min(Math.max(attempts-1,0),6));
export function createAutoNotes(root,{generate=askCoach,sync,afterSave=async()=>{},now=()=>new Date(),retryMs=5000,run:runner=spawnRun,executables}={}){
 const notes=join(root,'notes'),cache=join(root,'.coach-notes');
 for(const p of [notes,cache]){if(existsSync(p)&&lstatSync(p).isSymbolicLink())throw Error('Symlink note directory');mkdirSync(p,{recursive:true});}
 const safeRead=p=>{if(existsSync(p)&&lstatSync(p).isSymbolicLink())throw Error('Symlink note file');return existsSync(p)?readFileSync(p,'utf8'):'';};
 const atomic=(p,text)=>{safeRead(p);const temp=p+'.'+randomUUID()+'.tmp';try{writeFileSync(temp,text,{flag:'wx',mode:0o600});renameSync(temp,p);}finally{if(existsSync(temp))unlinkSync(temp);}};
 const log=()=>{const text=safeRead(join(root,'log.jsonl'));let previous='';return text.split('\n').slice(0,-1).filter(Boolean).map(raw=>{const row=JSON.parse(raw);if(!row||typeof row!=='object')throw Error('Invalid learning event');previous=hash(previous+'\0'+raw);return {key:previous,row};});};
 const statePath=join(cache,'state.json');let state;
 if(existsSync(statePath))state=JSON.parse(safeRead(statePath));
 else {const rows=log();state={cursor:rows.length,anchor:rows.at(-1)?.key??'',pending:[],jobs:[],books:{},error:''};atomic(statePath,JSON.stringify(state));}
 state.books??={};
 let running=null,timer=null,closed=false,controller=null;
 const persist=()=>atomic(statePath,JSON.stringify(state));
 const canonical=date=>join(notes,date+'.md');
 // The lessons of the problem a pass row names, as the dated note's block ('' when none were kept).
 const lessonsBlock=row=>{const text=safeRead(lessonsPath(root,row.field,row.id));if(!text)return '';
   return dayBlock(problemTitle(safeRead(join(root,row.field,row.id+'.md')),row.field+'/'+row.id),parseLessonsFile(text).items);};
 const builder=rows=>createEntryBuilder({root,safeRead,rows,lessonsBlock});
 // The page for a day: the canonical note, then that day's pending drafts in a separately titled section. Local notes never contain it.
 // A day with drafts but no canonical note still has a page; a day with neither has none ('').
 const pageOf=(date,text,rows)=>{const names=builder(rows).unsolved(rows.filter(r=>dateOf(new Date(r.at))===date));
   const drafts=state.jobs.filter(j=>j.date===date&&j.draftPath).map(j=>prepareDraft(safeRead(join(notes,j.draftPath)),names));
   const base=text||(drafts.some(Boolean)?`# ${date}\n`:'');return base?composePage(base,drafts):'';};
 const configured=()=>Boolean(sync)||notionConfigured(join(root,'.env.local'));
 const note=date=>{const saved=safeRead(canonical(date));const jobs=state.jobs.filter(j=>j.date===date);const last=jobs.at(-1);
   const waiting=jobs.find(j=>j.sync!=='synced'||j.draft==='failed');
   const drafts=jobs.filter(j=>j.draftPath).map(j=>safeRead(join(notes,j.draftPath))).join('\n\n');
   const status=state.error?'error':waiting?(waiting.status??'queued'):last?'synced':'idle';
   return {path:`notes/${date}.md`,markdown:saved,saved,version:hash(saved),url:last?.url??'',status,error:state.error||waiting?.error||'',pending:drafts};};
 const newJob=(id,date,records,extra={})=>({id,date,records,committed:false,draft:'pending',sync:'pending',status:'queued',attempts:0,next:0,...extra});
 function queue(rows){
   if(state.cursor>rows.length||(state.cursor>0&&rows[state.cursor-1]?.key!==state.anchor))throw Error('Learning log changed before the saved cursor; automatic notes paused.');
   const incoming=rows.slice(state.cursor).map(item=>{const date=dateOf(new Date(item.row.at));if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Invalid event date');return {...item,date};});let finish=false;
   for(const item of incoming){const e=item.row;
     if(relevant(e))state.pending.push({...item});
     if(e.event==='session-ended'||e.event==='drilled'||e.event==='recalled')finish=true;
     // The first executed pass of a root problem queues its lessons, unless it has them or a job already waits on it.
     if(isPass(e)){
       const isRoot=!e.parent&&e.proposal!==true&&FIELD.test(e.field??'')&&/^p\d+$/.test(e.id??'');
       const has=isRoot&&(existsSync(lessonsPath(root,e.field,e.id))||state.jobs.some(j=>j.kind==='lessons'&&j.field===e.field&&j.problem===e.id));
       if(lessonsAreDue({passed:true,root:isRoot,hasLessons:has}))state.jobs.push(newJob(hash('lessons:'+e.field+'/'+e.id),item.date,[item],{kind:'lessons',field:e.field,problem:e.id,lessons:'pending'}));
     }
   }
   if(finish)for(const date of new Set(state.pending.map(p=>p.date))){
     const batch=state.pending.filter(p=>p.date===date),id=hash(batch.map(p=>p.key).join('\n'));
     if(!state.jobs.some(j=>j.id===id))state.jobs.push(newJob(id,date,batch,{records:batch}));
     state.pending=state.pending.filter(p=>p.date!==date);
   }
   state.cursor=rows.length;state.anchor=rows.at(-1)?.key??'';state.error='';persist();
 }
 // Writes the problem's lessons once. Nothing is written if the coach or the verifier is unavailable; the job is retried with backoff.
 async function lessonsPhase(job){
   if(!existsSync(lessonsPath(root,job.field,job.problem))){
     const rows=log().map(x=>x.row);
     const result=await produceLessons({root,field:job.field,id:job.problem,generate,run:runner,executables,signal:controller.signal,now,provider:providerOf(rows,job.field,job.problem),safeRead});
     // The block belongs to the day the lessons are written.
     job.date=dateOf(now());
     if(result.draft){job.draftPath=`${job.date}.pending-${job.id.slice(0,16)}.md`;atomic(join(notes,job.draftPath),result.draft);}
     job.bookError=result.bookError??'';
   }
   job.draft='ready';job.lessons='done';persist();
 }
 async function processJob(job,allowSync=true){
   job.status='generating';job.error='';persist();
   if(job.kind==='lessons'&&job.lessons!=='done'){
     try{await lessonsPhase(job);}
     catch(e){if(controller.signal.aborted)throw e;job.attempts++;job.status='retrying';job.error='Lessons: '+e.message;job.next=now().getTime()+backoff(job.attempts,retryMs);persist();return;}
   }
   if(!job.committed){
     const path=canonical(job.date),known=safeRead(path),keyed=log(),rows=keyed.map(x=>x.row),entries=builder(rows),texts=[];
     for(const item of job.records){const marker=`<!-- study:auto-note ${item.key} -->`;
       const upto=keyed.findIndex(x=>x.key===item.key)+1;
       texts.push([marker,known.includes(marker)?'':await entries.entry(item.row,{upto:upto||undefined,...(job.kind==='lessons'?{kind:'lessons'}:{})})]);}
     controller.signal.throwIfAborted();
     const before=safeRead(path);let next=before;
     for(const [marker,text] of texts)if(text&&!next.includes(marker))next=(next||`# ${job.date}\n`)+'\n'+text+'\n'+marker+'\n';
     if(safeRead(path)!==before)throw Error('Note changed during update; retrying without overwriting.');
     if(next!==before)atomic(path,next);
     atomic(join(cache,job.id+'.md'),next);job.version=hash(next);delete job.pageVersion;job.committed=true;job.status='saved';persist();
     try{await afterSave();}catch{job.error='Markdown saved; STATS refresh failed.';}
   }
   // The canonical note holds facts and lessons that were executed. Other generated material stays in the pending drafts.
   // A day with no canonical note has nothing for an explanation to sit beside.
   if(job.draft==='pending'||job.draft==='failed'){
     if(!safeRead(canonical(job.date)))job.draft='ready';
     else try{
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
       job.status='syncing';persist();const snapshot=safeRead(join(cache,job.id+'.md'));if(hash(snapshot)!==job.version)throw Error('Saved sync snapshot changed');
       // The page is frozen at the first attempt, so a retry sends exactly what the first one did.
       const pagePath=join(cache,job.id+'.page.md');let page=existsSync(pagePath)?safeRead(pagePath):'';
       if(!page||job.pageBase!==job.version||hash(page)!==job.pageVersion){page=pageOf(job.date,snapshot,log().map(x=>x.row));atomic(pagePath,page);job.pageBase=job.version;job.pageVersion=hash(page);persist();}
       if(page){const client=sync??createNotionSync({configPath:join(root,'.env.local'),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(120000)])});
         const result=await client.syncNote(canonical(job.date),page);job.url=result.url;}
       job.sync='synced';job.status=job.draft==='ready'?'synced':'retrying';
     }catch(e){job.sync='failed';job.status='retrying';job.error='Notion: '+e.message;}
   }else job.status=job.draft==='ready'?'synced':'retrying';
   job.attempts++;job.next=now().getTime()+backoff(job.attempts,retryMs);persist();
 }
 // The field books are mirrored apart from the dated notes: each has its own snapshot, retries and backoff, and neither blocks the other.
 const bookFields=()=>readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()&&isField(d.name)&&existsSync(join(root,d.name,'NOTES.md'))).map(d=>d.name);
 async function syncBooks(){
   for(const field of bookFields()){
     if(closed)break;
     try{
       const text=safeRead(join(root,field,'NOTES.md'));if(!text)continue;
       const snapshotPath=join(cache,'book-'+field+'.md');let book=state.books[field];
       if(!book||book.version!==bookVersion(text)){const page=bookPage(text,field);atomic(snapshotPath,page);
         book=state.books[field]={version:bookVersion(text),pageVersion:hash(page),sync:'pending',status:'queued',attempts:0,next:0,error:'',url:book?.url??''};persist();}
       if(book.sync==='synced'||book.next>now().getTime())continue;
       if(!configured()){book.status='unconfigured';book.error='Notion is not configured; the book is saved.';persist();continue;}
       try{
         const page=safeRead(snapshotPath);if(hash(page)!==book.pageVersion)throw Error('Saved book snapshot changed');
         book.status='syncing';persist();
         const client=sync??createNotionSync({configPath:join(root,'.env.local'),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(120000)])});
         const result=await client.syncNote(join(root,field,'NOTES.md'),page);book.sync='synced';book.status='synced';book.url=result.url;book.error='';
       }catch(e){book.sync='failed';book.status='retrying';book.error='Notion: '+e.message;}
       book.attempts++;book.next=book.sync==='synced'?0:now().getTime()+backoff(book.attempts,retryMs);persist();
     }catch(e){if(state.books[field]){state.books[field].error=e.message;persist();}}
   }
 }
 async function run(){
   try{
     const rows=log();queue(rows);
     // Once managed, direct terminal edits to a canonical note are also mirrored, as a new snapshot.
     for(const date of new Set(state.jobs.map(j=>j.date))){const jobs=state.jobs.filter(j=>j.date===date),last=jobs.at(-1);
       if(jobs.every(j=>j.committed&&j.sync==='synced')){const saved=safeRead(canonical(date)),page=pageOf(date,saved,rows.map(x=>x.row));
         if(page){const version=hash(page),id=hash('page:'+last.id+version);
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
     await syncBooks();
   }catch(e){state.error=e.message;persist();}
 }
 const poll=()=>{if(closed)return Promise.resolve();if(running)return running;controller=new AbortController();running=run().finally(()=>{running=null;});return running;};
 return {
   poll, configured, read:()=>note(dateOf(now())),
   status:()=>state,
   retry:()=>{for(const j of state.jobs)j.next=0;for(const b of Object.values(state.books))b.next=0;persist();return poll();},
   start:()=>{if(!timer){void poll();timer=setInterval(()=>void poll(),2000);timer.unref();}},
   close:async()=>{closed=true;clearInterval(timer);controller?.abort();await running;},
 };
}
