// Proof sensitivity checks on isolated copies. Never edits runtime source or browser artifacts.
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const files=['shared/Core.scala','shared/Tea.scala','shared/Coach.scala','verification/CoachLaws.scala','verification/project.scala','verification/Laws.scala','verification/TeaLaws.scala','stainless.conf'];
const source=Object.fromEntries(files.map(p=>[p,readFileSync(join(root,p),'utf8')]));
const mutants=[
  {name:'working-clock-frozen',file:'shared/Coach.scala',edits:[['case Working()=>c.copy(work=c.work+delta,last=next)','case Working()=>c.copy(last=next)']]},
  {name:'coach-wait-charges-solving-time',file:'shared/Coach.scala',edits:[['case Coaching()=>c.copy(coach=c.coach+delta,last=next)','case Coaching()=>c.copy(work=c.work+delta,coach=c.coach+delta,last=next)']]},
  {name:'stuck-remains-chat',file:'shared/Coach.scala',edits:[['if(stuck(text))Coach.Child()else Coach.Chat()','Coach.Chat()']]},
  {name:'submission-remains-dirty',file:'shared/Coach.scala',edits:[['case Submit()=>Transition(base.copy(frame=f.copy(saved=w.frame.draft)),None())','case Submit()=>Transition(base,None())']]},
  {name:'proposal-blocked-submit',file:'shared/Coach.scala',edits:[['case Submit()=>m.frame.path!="" && m.frame.draft!=""','case Submit()=>m.frame.path!="" && m.frame.draft!="" && !m.frame.proposal']]},
  {name:'note-overwrite-edits',file:'shared/Coach.scala',edits:[['val next=if(m.note.markdown==m.note.saved)note else m.note.copy(status=note.status,error=note.error,pending=note.pending)','val next=note']]},
  {name:'note-stale-observation',file:'shared/Coach.scala',edits:[['if ticket==m.serial && ready(m)=>','if ready(m)=>']]},
  {name:'coach-stale-reply',file:'shared/Coach.scala',edits:[['case Completed(ticket,result,message) if accepts(m,ticket)=>','case Completed(ticket,result,message)=>']]},
  {name:'coach-parent-draft',file:'shared/Coach.scala',edits:[['frame=parent,parents=tail','frame=f,parents=tail']]},
  {name:'stale-ui',edits:[['if(!accepts(m,msg))idle(m)else msg match','msg match'],['if(epoch!=m.epoch || revision!=m.revision)idle(m)else act(m,action,at)','act(m,action,at)']]},
  {name:'wrong-correction-target',edits:[['Correct(before.serial,true))','Correct(before.serial+1,true))']]},
  {name:'changed-retry-payload',edits:[['case data: SaveData => data','case data: SaveData => data.copy(ended=data.ended+1)']]},
  {name:'duplicate-save-effect',edits:[['if(next==r.state)idle(m)','if(false)idle(m)']]}
];
const results=[];
mkdirSync(join(root,'.build'),{recursive:true});
for(const mutant of mutants){
 const dir=mkdtempSync(join(tmpdir(),'study-tea-proof-'));
 try{
  for(const p of files){mkdirSync(dirname(join(dir,p)),{recursive:true});writeFileSync(join(dir,p),source[p]);}
  const target=mutant.file??'shared/Tea.scala';
  let changed=source[target];
  for(const [before,after] of mutant.edits){
   if(changed.split(before).length!==2)throw Error(`Mutation anchor ambiguous: ${mutant.name}`);
   changed=changed.replace(before,after);
  }
  writeFileSync(join(dir,target),changed);
  const r=spawnSync('scala',['--power','compile','verification/project.scala','shared/Core.scala','shared/Tea.scala','shared/Coach.scala','verification/CoachLaws.scala','verification/Laws.scala','verification/TeaLaws.scala','--server=false'],{cwd:dir,encoding:'utf8',timeout:180000,maxBuffer:30*1024*1024});
  const log=(r.stdout??'')+(r.stderr??'');
  writeFileSync(join(root,'.build',`mutation-${mutant.name}.log`),log);
  const clean=log.replace(/\x1b\[[0-9;]*m/g,'');
  const summary=[...clean.matchAll(/total:\s*(\d+)\s+valid:\s*(\d+).*?invalid:\s*(\d+)\s+unknown:\s*(\d+)/g)].at(-1);
  if(r.error || !summary || +summary[3]===0)throw Error(`${mutant.name}: no proved counterexample; inspect .build/mutation-${mutant.name}.log`);
  const result={name:mutant.name,invalid:+summary[3],unknown:+summary[4]};results.push(result);
  console.log(`${mutant.name}: rejected with ${result.invalid} invalid condition(s)`);
 }finally{rmSync(dir,{recursive:true,force:true});}
}
const hash=createHash('sha256').update(files.map(p=>p+'\0'+source[p]).join('\0')).digest('hex');
writeFileSync(join(root,'.build/mutations.json'),JSON.stringify({sourceHash:hash,checkedAt:new Date().toISOString(),results},null,2)+'\n');
