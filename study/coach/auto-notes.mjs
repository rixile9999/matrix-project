import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readdirSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {askCoach} from './index.mjs';
import {createNotionSync,notionConfigured} from '../sync-notion.mjs';
import {spawnRun} from './grade.mjs';
import {createEntryBuilder,composePage,prepareDraft} from './note-entries.mjs';
import {dateOf,previousDay,problemTitle} from './note-text.mjs';
import {bookPage,bookVersion,isField} from './book.mjs';
import {isPass,lessonsPath,produceLessons,providerOf} from './lessons.mjs';
import {fieldProvider,mergeFacts,produceMerge} from './merge.mjs';
import {dayBlock,parseLessonsFile} from './note-lessons.mjs';
import {lessonsAreDue,lessonsMayStart,mergeIsDue,noteStatus,uploadIsDue} from './verified.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
// What each event adds to the note is the verified `noteEntry` rule; the lessons of a passed root problem are a job of their own (the verified
// `lessonsDue` rule decides whether one is queued). A drill or a recall is one compact line at once; a day that is over gets its `진행 중` lines.
// Whether lessons start, whether a local file is uploaded and what the note line shows are verified rules too (`lessonsMayStart`, `uploadIsDue`,
// `noteStatus`); this file reads the facts for them and does the writing and the sending. The merge of a field's book once its goal is
// complete (`mergeIsDue`, coach/merge.mjs) is a step of its own with its own state and wait; its failure holds nothing else back.
const FIELD=/^[-a-zA-Z0-9_]+$/;
const backoff=(attempts,retryMs)=>Math.min(300000,retryMs*2**Math.min(Math.max(attempts-1,0),6));
export function createAutoNotes(root,{generate=askCoach,sync,afterSave=async()=>{},now=()=>new Date(),retryMs=5000,settleMs=10000,busy=()=>false,run:runner=spawnRun,executables}={}){
 const notes=join(root,'notes'),cache=join(root,'.coach-notes');
 for(const p of [notes,cache]){if(existsSync(p)&&lstatSync(p).isSymbolicLink())throw Error('Symlink note directory');mkdirSync(p,{recursive:true});}
 const safeRead=p=>{if(existsSync(p)&&lstatSync(p).isSymbolicLink())throw Error('Symlink note file');return existsSync(p)?readFileSync(p,'utf8'):'';};
 const atomic=(p,text)=>{safeRead(p);const temp=p+'.'+randomUUID()+'.tmp';try{writeFileSync(temp,text,{flag:'wx',mode:0o600});renameSync(temp,p);}finally{if(existsSync(temp))unlinkSync(temp);}};
 const log=()=>{const text=safeRead(join(root,'log.jsonl'));let previous='';return text.split('\n').slice(0,-1).filter(Boolean).map(raw=>{const row=JSON.parse(raw);if(!row||typeof row!=='object')throw Error('Invalid learning event');previous=hash(previous+'\0'+raw);return {key:previous,row};});};
 const today=()=>dateOf(now());
 const statePath=join(cache,'state.json');let state;
 if(existsSync(statePath))state=JSON.parse(safeRead(statePath));
 else {const rows=log();state={cursor:rows.length,anchor:rows.at(-1)?.key??'',jobs:[],books:{},days:{},closedThrough:previousDay(today()),error:''};atomic(statePath,JSON.stringify(state));}
 state.books??={};state.jobs??=[];state.days??={};state.merges??={};
 let running=null,timer=null,closed=false,controller=null;
 const persist=()=>atomic(statePath,JSON.stringify(state));
 // A state file written before days were closed by the clock holds undelivered rows of an open session in `pending`. Days from the one before
 // the earliest of them are closed from now on, and the old list goes. Unfinished jobs stay; a job that waited for a coach draft has none.
 if(typeof state.closedThrough!=='string'){const dates=(state.pending??[]).map(p=>p.date).filter(Boolean).sort();state.closedThrough=previousDay(dates[0]??today());delete state.pending;persist();}
 const canonical=date=>join(notes,date+'.md');
 // The lessons of the problem a pass row names, as the dated note's block ('' when none were kept).
 const lessonsBlock=row=>{const text=safeRead(lessonsPath(root,row.field,row.id));if(!text)return '';
   return dayBlock(problemTitle(safeRead(join(root,row.field,row.id+'.md')),row.field+'/'+row.id),parseLessonsFile(text).items);};
 const builder=rows=>createEntryBuilder({root,safeRead,rows,lessonsBlock});
 // The page for a day: the canonical note, then that day's pending drafts in a separately titled section. Local notes never contain it.
 // A day with drafts but no canonical note still has a page; a day with neither has none ('').
 const pageOf=(date,text,rows)=>{const files=state.jobs.filter(j=>j.date===date&&j.draftPath);
   const names=files.length?builder(rows).unsolved(rows.filter(r=>dateOf(new Date(r.at))===date)):new Set();
   const drafts=files.map(j=>prepareDraft(safeRead(join(notes,j.draftPath)),names));
   const base=text||(drafts.some(Boolean)?`# ${date}\n`:'');return base?composePage(base,drafts):'';};
 const configured=()=>Boolean(sync)||notionConfigured(join(root,'.env.local'));
 const client=()=>sync??createNotionSync({configPath:join(root,'.env.local'),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(120000)])});
 // A job is finished once its text is written and its page is uploaded. An old job that still waited for a coach draft is finished all the same.
 const finished=j=>j.committed&&j.sync==='synced'&&(j.kind!=='lessons'||j.lessons==='done');
 const newJob=(id,date,records,extra={})=>({id,date,records,committed:false,sync:'pending',status:'queued',attempts:0,next:0,...extra});
 // Per day: the page last uploaded (`sent`) and the page last seen on disk with the time it was first seen (`seen`, `seenAt`). A day that never
 // had a job starts with what is on disk as its baseline: nothing is uploaded until the file changes.
 const freshDay=h=>({sent:'',seen:h,seenAt:now().getTime(),attempts:0,next:0,status:'synced',error:'',url:''});
 const markSent=(date,h,url)=>{const d=state.days[date]??=freshDay(h);d.sent=h;d.attempts=0;d.next=0;d.status='synced';d.error='';if(url)d.url=url;};
 // What the screen shows: the verified rule decides the status from facts read over every unfinished job, book and day.
 const view=()=>{
   const ok=configured(),open=state.jobs.filter(j=>!finished(j)),waiting=Object.values(state.books).filter(b=>b.sync!=='synced'),days=Object.values(state.days);
   const changed=days.filter(d=>d.sent!==d.seen),failing=[...open,...waiting,...days,...Object.values(state.merges)].filter(x=>x.status==='retrying');
   const unwritten=j=>!j.committed||(j.kind==='lessons'&&j.lessons!=='done');
   const status=noteStatus({paused:Boolean(state.error),writing:open.some(j=>unwritten(j)&&j.status!=='retrying'),
     uploading:[...open.filter(j=>j.committed&&j.sync!=='synced'),...waiting,...changed].some(x=>x.status==='syncing'||(ok&&x.status!=='retrying')),
     failed:failing.length>0,unconfigured:!ok&&(open.some(j=>j.sync!=='synced')||waiting.length>0||changed.length>0)});
   const t=today(),error=status==='error'?state.error:status==='retrying'?failing[0].error??'':'';
   return {note:{status,error,url:state.days[t]?.url||state.jobs.filter(j=>j.date===t).at(-1)?.url||''},
     books:Object.fromEntries(Object.entries(state.books).filter(([,b])=>b.url).map(([field,b])=>[field,b.url]))};
 };
 function queue(rows){
   if(state.cursor>rows.length||(state.cursor>0&&rows[state.cursor-1]?.key!==state.anchor))throw Error('Learning log changed before the saved cursor; automatic notes paused.');
   const incoming=rows.slice(state.cursor).map(item=>{const date=dateOf(new Date(item.row.at));if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Invalid event date');return {...item,date};});const lines=new Map();
   for(const item of incoming){const e=item.row;
     // A drill or a recall is written at once, one job per day.
     if(e.event==='drilled'||e.event==='recalled')lines.set(item.date,[...(lines.get(item.date)??[]),item]);
     // The first executed pass of a root problem queues its lessons, unless it has them or a job already waits on it.
     if(isPass(e)){
       const isRoot=!e.parent&&e.proposal!==true&&FIELD.test(e.field??'')&&/^p\d+$/.test(e.id??'');
       const has=isRoot&&(existsSync(lessonsPath(root,e.field,e.id))||state.jobs.some(j=>j.kind==='lessons'&&j.field===e.field&&j.problem===e.id));
       if(lessonsAreDue({passed:true,root:isRoot,hasLessons:has}))state.jobs.push(newJob(hash('lessons:'+e.field+'/'+e.id),item.date,[item],{kind:'lessons',field:e.field,problem:e.id,lessons:'pending'}));
     }
   }
   for(const [date,batch] of lines){const id=hash(batch.map(p=>p.key).join('\n'));if(!state.jobs.some(j=>j.id===id))state.jobs.push(newJob(id,date,batch));}
   state.cursor=rows.length;state.anchor=rows.at(-1)?.key??'';state.error='';persist();
 }
 // Every day before today that has log rows and is not closed yet gets one job: the `진행 중` lines of the problems left unfinished on it.
 // Today is never closed; a fresh state starts at yesterday, so history is not backfilled.
 function closeDays(rows){
   const end=previousDay(today());if(state.closedThrough>=end)return;
   for(const date of [...new Set(rows.map(x=>dateOf(new Date(x.row.at))))].sort())if(date>state.closedThrough&&date<=end){
     const key=hash('close:'+date);
     if(!state.jobs.some(j=>j.id===key))state.jobs.push(newJob(key,date,[{key,date,row:{event:'day-closed',day:date}}],{kind:'close'}));
   }
   state.closedThrough=end;persist();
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
   job.lessons='done';persist();
 }
 async function processJob(job,allowSync=true){
   job.status='generating';job.error='';persist();
   if(job.kind==='lessons'&&job.lessons!=='done'){
     try{await lessonsPhase(job);}
     catch(e){if(controller.signal.aborted)throw e;job.attempts++;job.status='retrying';job.error='Lessons: '+e.message;job.next=now().getTime()+backoff(job.attempts,retryMs);persist();return;}
   }
   if(!job.committed){
     const path=canonical(job.date),known=safeRead(path),rows=log().map(x=>x.row),entries=builder(rows),texts=[],had=new Set(known.split('\n'));
     for(const item of job.records){const marker=`<!-- study:auto-note ${item.key} -->`;
       let text=known.includes(marker)?'':await entries.entry(item.row,{today:today(),...(job.kind==='lessons'?{kind:'lessons'}:{})});
       // A line the day's note already holds is not added again.
       if(job.kind==='close')text=text.split('\n').filter(line=>!had.has(line)).join('\n');
       texts.push([marker,text]);}
     controller.signal.throwIfAborted();
     const before=safeRead(path);let next=before;
     for(const [marker,text] of texts)if(text&&!next.includes(marker))next=(next||`# ${job.date}\n`)+'\n'+text+'\n'+marker+'\n';
     if(safeRead(path)!==before)throw Error('Note changed during update; retrying without overwriting.');
     if(next!==before)atomic(path,next);
     atomic(join(cache,job.id+'.md'),next);job.version=hash(next);delete job.pageVersion;job.committed=true;job.status='saved';persist();
     try{await afterSave();}catch{job.error='Markdown saved; STATS refresh failed.';}
   }
   // The canonical note holds facts and lessons that were executed. Other generated material stays in the pending drafts of lessons jobs.
   if(job.sync!=='synced'){
     const ok=configured();
     if(!allowSync){job.status='saved';job.error='Markdown saved; waiting for an earlier Notion update.';}
     else if(!ok){job.status='unconfigured';job.error=job.error||'Notion is not configured; Markdown is saved.';}
     else try{
       job.status='syncing';persist();const snapshot=safeRead(join(cache,job.id+'.md'));if(hash(snapshot)!==job.version)throw Error('Saved sync snapshot changed');
       // The page is frozen at the first attempt, so a retry sends exactly what the first one did.
       const pagePath=join(cache,job.id+'.page.md');let page=existsSync(pagePath)?safeRead(pagePath):'';
       if(!page||job.pageBase!==job.version||hash(page)!==job.pageVersion){page=pageOf(job.date,snapshot,log().map(x=>x.row));atomic(pagePath,page);job.pageBase=job.version;job.pageVersion=hash(page);persist();}
       if(page){const h=hash(page);
         if(uploadIsDue({configured:ok,content:h,sent:state.days[job.date]?.sent??'',settled:true,waitOver:job.next<=now().getTime()})){const result=await client().syncNote(canonical(job.date),page);job.url=result.url;markSent(job.date,h,result.url);}
         else markSent(job.date,h);}
       job.sync='synced';job.status='synced';
     }catch(e){job.sync='failed';job.status='retrying';job.error='Notion: '+e.message;}
   }else job.status='synced';
   job.attempts++;job.next=now().getTime()+backoff(job.attempts,retryMs);persist();
 }
 // A day's page is uploaded when it differs from the last upload and has stayed the same for the settle time: a direct edit, a new pending
 // draft, an example executed since. The first sight of a day that never had a job records its page as the baseline and uploads nothing.
 async function watchDays(rows){
   const names=readdirSync(notes).map(name=>/^(\d{4}-\d{2}-\d{2})\.md$/.exec(name)?.[1]).filter(Boolean);
   for(const date of new Set([...names,...state.jobs.map(j=>j.date)])){
     if(closed)break;
     const jobs=state.jobs.filter(j=>j.date===date);if(!jobs.every(finished))continue;
     let page;try{page=pageOf(date,safeRead(canonical(date)),rows);}catch{continue;}
     if(!page)continue;
     const h=hash(page),t=now().getTime();let d=state.days[date];
     if(!d){const last=jobs.at(-1);d=state.days[date]=freshDay(h);d.sent=last?(last.pageVersion??last.version??h):h;d.url=last?.url??'';persist();}
     else if(d.seen!==h){d.seen=h;d.seenAt=t;persist();}
     const ok=configured();
     if(!uploadIsDue({configured:ok,content:h,sent:d.sent,settled:t-d.seenAt>=settleMs,waitOver:d.next<=t})){
       if(h===d.sent&&d.status!=='synced'){d.status='synced';d.error='';d.attempts=0;d.next=0;persist();}
       else if(h!==d.sent&&!ok&&d.status!=='unconfigured'){d.status='unconfigured';d.error='Notion is not configured; Markdown is saved.';persist();}
       continue;}
     try{d.status='syncing';persist();const result=await client().syncNote(canonical(date),page);markSent(date,h,result.url);}
     catch(e){d.attempts++;d.status='retrying';d.error='Notion: '+e.message;d.next=now().getTime()+backoff(d.attempts,retryMs);}
     persist();
   }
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
         book=state.books[field]={version:bookVersion(text),pageVersion:hash(page),sync:'pending',status:'queued',attempts:0,next:0,error:'',url:book?.url??'',seenAt:now().getTime()};persist();}
       const t=now().getTime(),ok=configured();
       if(!uploadIsDue({configured:ok,content:book.version,sent:book.sync==='synced'?book.version:'',settled:t-(book.seenAt??0)>=settleMs,waitOver:book.next<=t})){
         if(book.sync!=='synced'&&!ok){book.status='unconfigured';book.error='Notion is not configured; the book is saved.';persist();}
         continue;}
       try{
         const page=safeRead(snapshotPath);if(hash(page)!==book.pageVersion)throw Error('Saved book snapshot changed');
         book.status='syncing';persist();
         const result=await client().syncNote(join(root,field,'NOTES.md'),page);book.sync='synced';book.status='synced';book.url=result.url;book.error='';
       }catch(e){book.sync='failed';book.status='retrying';book.error='Notion: '+e.message;}
       book.attempts++;book.next=book.sync==='synced'?0:now().getTime()+backoff(book.attempts,retryMs);persist();
     }catch(e){if(state.books[field]){state.books[field].error=e.message;persist();}}
   }
 }
 // The merge of a field's book (coach/merge.mjs): the verified `mergeIsDue` decides from facts read here, the coach call writes nothing but the merge
 // file and the regenerated book, and a failure waits with the same backoff as the lessons without touching any job, day or book upload.
 const mergeFields=()=>readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()&&isField(d.name)&&existsSync(join(root,d.name,'GOAL.md'))).map(d=>d.name);
 async function mergeBooks(rows){
   for(const field of mergeFields()){
     if(closed)break;
     try{
       const m=state.merges[field];
       if(!mergeIsDue({...mergeFacts({root,field,rows,safeRead}),busy:busy(),waitOver:(m?.next??0)<=now().getTime()}))continue;
       const own=state.merges[field]??={attempts:0,next:0,status:'merging',error:''};own.status='merging';own.error='';persist();
       try{await produceMerge({root,field,generate,signal:controller.signal,now,provider:fieldProvider(rows,field),safeRead});own.status='done';own.attempts=0;own.next=0;}
       catch(e){if(controller.signal.aborted)return;own.attempts++;own.status='retrying';own.error='Merge: '+e.message;own.next=now().getTime()+backoff(own.attempts,retryMs);}
       persist();
     }catch{}
   }
 }
 async function run(){
   try{
     const keyed=log();queue(keyed);closeDays(keyed);
     const failedDates=new Set();
     for(const job of state.jobs){
       if(closed)break;if(finished(job))continue;
       // A lessons job also waits while the learner is served; that costs it no attempt.
       const t=now().getTime(),lessons=job.kind==='lessons'&&job.lessons!=='done';
       if(lessons?!lessonsMayStart({due:true,busy:busy(),waitOver:job.next<=t}):job.next>t){if(job.sync!=='synced')failedDates.add(job.date);continue;}
       try{await processJob(job,!failedDates.has(job.date));}catch(e){job.status='retrying';job.error=e.message;job.next=now().getTime()+retryMs;persist();}
       if(job.sync!=='synced')failedDates.add(job.date);
     }
     await mergeBooks(keyed.map(x=>x.row));
     await watchDays(keyed.map(x=>x.row));
     await syncBooks();
   }catch(e){state.error=e.message;persist();}
 }
 const poll=()=>{if(closed)return Promise.resolve();if(running)return running;controller=new AbortController();running=run().finally(()=>{running=null;});return running;};
 return {
   poll, configured, view,
   status:()=>state,
   start:()=>{if(!timer){void poll();timer=setInterval(()=>void poll(),2000);timer.unref();}},
   close:async()=>{closed=true;clearInterval(timer);controller?.abort();await running;},
 };
}
