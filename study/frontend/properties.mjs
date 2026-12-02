// Session rules checked on generated sessions: `node properties.mjs [--walks N] [--seed S] [--only I] [--mutants]`.
// Compiles shared/Core.scala and shared/Tea.scala with the generator on the plain JVM (no Stainless), so their
// require/ensuring run as assertions. Properties live in properties/SpecProperties.scala and are not edited here.
import {cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir,availableParallelism} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import mutants from './properties/mutants.mjs';
const root=dirname(fileURLToPath(import.meta.url));
const sources=['properties/project.scala','shared/Core.scala','shared/Tea.scala','shared/Wire.scala','browser/ProgressRules.scala','properties/Walk.scala','properties/Observe.scala','properties/Dump.scala','properties/Run.scala','properties/SpecProperties.scala'];
const argv=process.argv.slice(2);
// The runner works inside frontend/ (or a temporary copy): file arguments are made absolute against where the command was given.
const pass=argv.filter(a=>a!=='--mutants'&&a!=='--list').map((a,i,all)=>['--trace','--wire'].includes(all[i-1])?resolve(a):a);
const run=(dir,args)=>{
 const r=spawnSync('scala',['--power','run',...sources,'--main-class','study.Properties','--server=false','--',...args],{cwd:dir,encoding:'utf8',maxBuffer:64*1024*1024});
 return {status:r.status,out:(r.stdout??'')+(r.stderr??'')};
};
if(!argv.includes('--mutants')){
 const r=run(root,pass);
 process.stdout.write(r.out.replace(/\x1b\[[0-9;]*m/g,''));
 process.exit(r.status??1);
}
// `--mutants --list` only checks that every edit's anchor matches exactly once; nothing is compiled.
if(argv.includes('--list')){
 let broken=0;
 for(const m of mutants){
  let text=readFileSync(join(root,m.file),'utf8');
  for(const [from,to] of m.edits){
   if(text.split(from).length!==2){broken++;console.log(`${m.name}: anchor does not match exactly once: ${from.slice(0,70)}`);}
   else text=text.replace(from,to);
  }
 }
 console.log(broken?`${broken} anchor(s) broken`:`${mutants.length} mutants, every anchor matches once`);
 process.exit(broken?1:0);
}
// Mutants compile in separate directories, a few at a time.
const check=m=>new Promise(done=>{
 const dir=mkdtempSync(join(tmpdir(),'study-properties-'));
 try{
  for(const p of sources){mkdirSync(dirname(join(dir,p)),{recursive:true});cpSync(join(root,p),join(dir,p));}
  let text=readFileSync(join(dir,m.file),'utf8');
  for(const [from,to] of m.edits){
   if(text.split(from).length!==2)throw Error(`Mutant anchor ambiguous: ${m.name}`);
   text=text.replace(from,to);
  }
  writeFileSync(join(dir,m.file),text);
 }catch(e){rmSync(dir,{recursive:true,force:true});return done({m,error:e.message});}
 const child=spawn('scala',['--power','run',...sources,'--main-class','study.Properties','--server=false','--',...pass],{cwd:dir});
 let out='';for(const s of [child.stdout,child.stderr]){s.setEncoding('utf8');s.on('data',c=>{out+=c;});}
 child.on('close',status=>{rmSync(dir,{recursive:true,force:true});done({m,status,out:out.replace(/\x1b\[[0-9;]*m/g,'')});});
});
const jobs=Math.max(1,Math.min(4,Math.floor(availableParallelism()/2))),queue=[...mutants],results=[];
await Promise.all(Array.from({length:jobs},async()=>{for(let m;(m=queue.shift());)results.push(await check(m));}));
let bad=0;
for(const {m,status,out,error} of mutants.map(m=>results.find(r=>r.m===m))){
 if(error){bad++;console.log(`${m.name}: ${error}`);continue;}
 if(out.split('\n').includes(`violated: ${m.property}`)){
  const threw=out.split('\n').some(l=>l.startsWith(`VIOLATED: ${m.property} (threw`));
  const updated=out.includes('UPDATE THREW');
  console.log(`${m.name}: caught by ${m.property}${threw?' (the property itself threw)':''}${updated?' (update also threw on a reachable state)':''}`);
 }else{bad++;console.log(`${m.name}: NOT caught (exit ${status}); ${m.property} was not reported violated\n${out.split('\n').slice(-25).join('\n')}`);}
}
if(bad){console.error(`${bad} mutant(s) not caught`);process.exit(1);}
