import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const kinds=new Set(['open','edit','checkpoint','pause','resume','coach','tick','submitted','continue']);
export function limitMillis(problem){
 const header=problem.startsWith('---\n')?problem.split('\n---')[0]:'';
 const value=/^limit:\s*(\d+(?:\.\d+)?)\s*([sm])\s*(?:#.*)?$/m.exec(header);
 const ms=value?Number(value[1])*(value[2]==='m'?60000:1000):0;
 return Number.isSafeInteger(ms)&&ms>0&&ms<=86400000?ms:0;
}
export function createWorkStore({safe}){
 const location=path=>safe(path.replace(/\.md$/,'.work.md'));
 function read(path){
  const file=location(path);if(!existsSync(file))return {rows:[],sessions:new Map(),latest:null};
  const raw=readFileSync(file,'utf8');if(Buffer.byteLength(raw)>32*1024*1024)fail(413,'Work history exceeds 32 MB; archive it before continuing');
  const rows=[],sessions=new Map();let latest=null;
  const blocks=[...raw.matchAll(/^```study-work\n([^\n]+)\n```$/gm)];
  if((raw.match(/^```study-work$/gm)||[]).length!==blocks.length)fail(409,'Incomplete work record; preserve the file and repair its last entry');
  for(const block of blocks){
   let row;try{row=JSON.parse(block[1]);}catch{fail(409,'Invalid work record');}
   const previous=sessions.get(row.session),text=previous?.text??'';
   if(row.seq!==(previous?.seq??0)+1||row.before!==hash(text)||!row.change||!Number.isInteger(row.change.from)||row.change.from<0||row.change.from>text.length||typeof row.change.removed!=='string'||typeof row.change.inserted!=='string')fail(409,'Work history chain changed');
   const {from,removed,inserted}=row.change;if(text.slice(from,from+removed.length)!==removed)fail(409,'Work history edit mismatch');
   const next=text.slice(0,from)+inserted+text.slice(from+removed.length);if(row.after!==hash(next))fail(409,'Work history checksum mismatch');
   const reconstructed={...row,text:next};rows.push(row);sessions.set(row.session,reconstructed);latest=reconstructed;
  }
  return {rows,sessions,latest};
 }
 function append(path,problem,batch){
  if(!Array.isArray(batch)||!batch.length||batch.length>200)fail(400,'Invalid work batch');
  const state=read(path),appended=[];
  for(const e of batch){
   if(!e||!/^[-a-zA-Z0-9]{16,80}$/.test(e.session??'')||!Number.isSafeInteger(e.seq)||e.seq<1||!kinds.has(e.kind)||typeof e.text!=='string'||e.text.length>32000||typeof e.inputType!=='string'||e.inputType.length>80||typeof e.at!=='string'||e.at.length>40||!Number.isFinite(Date.parse(e.at))||!Number.isSafeInteger(e.attempt)||e.attempt<1)fail(400,'Invalid work event');
   for(const name of ['workMs','coachMs','awayMs'])if(!Number.isSafeInteger(e[name])||e[name]<0||e[name]>31536000000)fail(400,'Invalid measured time');
   // Fingerprints use a fixed field order, independent of incoming JSON property ordering.
   const identity=hash(JSON.stringify([e.session,e.seq,e.kind,e.text,e.inputType,e.at,e.attempt,e.workMs,e.coachMs,e.awayMs,hash(problem)]));
   const duplicate=state.rows.find(r=>r.session===e.session&&r.seq===e.seq);
   if(duplicate){if(duplicate.identity!==identity)fail(409,'Work event identity conflict');continue;}
   const previous=state.sessions.get(e.session),text=previous?.text??'';
   if(e.seq!==(previous?.seq??0)+1)fail(409,'Work records must arrive in sequence');
   if(previous&&(e.attempt<previous.attempt||e.attempt>previous.attempt+1||e.attempt===previous.attempt&&['workMs','coachMs','awayMs'].some(k=>e[k]<previous[k])))fail(409,'Work clock moved backwards');
   let from=0;while(from<text.length&&from<e.text.length&&text[from]===e.text[from])from++;
   let suffix=0;while(suffix<text.length-from&&suffix<e.text.length-from&&text[text.length-1-suffix]===e.text[e.text.length-1-suffix])suffix++;
   const row={session:e.session,seq:e.seq,attempt:e.attempt,kind:e.kind,inputType:e.inputType,at:e.at,receivedAt:new Date().toISOString(),problemHash:hash(problem),workMs:e.workMs,coachMs:e.coachMs,awayMs:e.awayMs,identity,before:hash(text),after:hash(e.text),change:{from,removed:text.slice(from,text.length-suffix),inserted:e.text.slice(from,e.text.length-suffix)}};
   const reconstructed={...row,text:e.text};state.rows.push(row);state.sessions.set(e.session,reconstructed);appended.push(row);
  }
  if(appended.length){const file=location(path);const prefix=existsSync(file)?'':`# Answer work history / 답안 작성 이력\n\nSource / 문제: ${path}\n\n`;
   writeFileSync(file,prefix+appended.map(e=>`## ${e.at} · ${e.session} / ${e.seq} · ${e.kind}\n\n\`\`\`study-work\n${JSON.stringify(e)}\n\`\`\`\n\n`).join(''),{flag:'a',mode:0o600});}
  const last=batch.at(-1);return {session:last.session,seq:last.seq};
 }
 function context(path,reference,draft,problem){
  if(!reference)return null;
  const {rows}=read(path);const end=rows.findIndex(r=>r.session===reference.session&&r.seq===reference.seq);
  if(end<0||rows[end].after!==hash(draft)||(problem&&rows[end].problemHash!==hash(problem)))fail(409,'Saved work history does not match the requested answer');
  const last=rows[end],selected=rows.slice(0,end+1).filter(r=>r.session===reference.session&&r.attempt===last.attempt&&r.problemHash===last.problemHash);
  // The full source stays on disk; the agent gets bounded recent evidence and the exact checkpoint.
  let evidence='';let included=0;
  for(const r of selected.slice().reverse()){
   const line=JSON.stringify({seq:r.seq,at:r.at,kind:r.kind,inputType:r.inputType,workMs:r.workMs,coachMs:r.coachMs,awayMs:r.awayMs,change:r.change});
   if(evidence.length+line.length>14000)break;evidence=line+'\n'+evidence;included++;
  }
  return {session:last.session,seq:last.seq,attempt:last.attempt,workMs:last.workMs,coachMs:last.coachMs,awayMs:last.awayMs,
   evidence:`Saved edit history: ${path.replace(/\.md$/,'.work.md')}\nRecent records ${included}/${selected.length}; older/oversized changes omitted when needed. Time values are browser observations, not proof of intent.\n${evidence}`};
 }
 return {read,append,context};
}
