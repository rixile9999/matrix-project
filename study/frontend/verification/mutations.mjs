// Proof sensitivity checks on isolated copies. Never edits runtime source or browser artifacts.
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir, availableParallelism} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const files=['shared/Core.scala','shared/Tea.scala','shared/Coach.scala','shared/Server.scala','verification/ServerLaws.scala','verification/CoachLaws.scala','verification/project.scala','verification/Laws.scala','verification/TeaLaws.scala','stainless.conf'];
const source=Object.fromEntries(files.map(p=>[p,readFileSync(join(root,p),'utf8')]));
const mutants=[
  {name:'working-clock-frozen',file:'shared/Coach.scala',edits:[['case Working()=>c.copy(work=c.work+delta,last=next)','case Working()=>c.copy(last=next)']]},
  {name:'coach-wait-charges-solving-time',file:'shared/Coach.scala',edits:[['case Coaching()=>c.copy(coach=c.coach+delta,last=next)','case Coaching()=>c.copy(work=c.work+delta,coach=c.coach+delta,last=next)']]},
  {name:'stuck-remains-chat',file:'shared/Coach.scala',edits:[['if(stuck(text))Coach.Child()else Coach.Chat()','Coach.Chat()']]},
  {name:'submission-remains-dirty',file:'shared/Coach.scala',edits:[['f.copy(saved=w.frame.draft,submission=result.submission,verdict=result.verdict,grade=result.grade,nextProblem=result.nextProblem,learningStatus=result.learningStatus)','f.copy(submission=result.submission,verdict=result.verdict,grade=result.grade,nextProblem=result.nextProblem,learningStatus=result.learningStatus)']]},
  {name:'submission-skips-feedback',file:'shared/Coach.scala',edits:[['if(result.submission=="")Transition(next,None())else','if(true)Transition(next,None())else']]},
  {name:'feedback-overwrites-edits',file:'shared/Coach.scala',edits:[['case Feedback()=>Transition(base.copy(frame=f.copy(dialogue=result.dialogue,nextProblem=result.nextProblem,learningStatus=result.learningStatus)),None())','case Feedback()=>Transition(base.copy(frame=result),None())']]},
  {name:'submission-drops-grading',file:'shared/Coach.scala',edits:[['submission=result.submission,verdict=result.verdict,grade=result.grade,nextProblem=result.nextProblem,learningStatus=result.learningStatus))\n','submission=result.submission,nextProblem=result.nextProblem,learningStatus=result.learningStatus))\n']]},
  {name:'fact-reply-descends',file:'shared/Coach.scala',edits:[['case Child() if result.path!=f.path=>','case Child()=>']]},
  {name:'proposal-blocked-submit',file:'shared/Coach.scala',edits:[['case Submit()=>m.frame.path!="" && m.frame.draft!=""','case Submit()=>m.frame.path!="" && m.frame.draft!="" && !m.frame.proposal']]},
  {name:'submission-drops-next',file:'shared/Coach.scala',edits:[['verdict=result.verdict,grade=result.grade,nextProblem=result.nextProblem,learningStatus=result.learningStatus))\n','verdict=result.verdict,grade=result.grade))\n']]},
  {name:'next-skips-the-parent',file:'shared/Coach.scala',edits:[['if(returnsToParent(m))Back() else Start','if(false)Back() else Start']]},
  {name:'note-overwrite-edits',file:'shared/Coach.scala',edits:[['val next=if(m.note.markdown==m.note.saved)note else m.note.copy(status=note.status,error=note.error,pending=note.pending)','val next=note']]},
  {name:'note-stale-observation',file:'shared/Coach.scala',edits:[['if ticket==m.serial && ready(m)=>','if ready(m)=>']]},
  {name:'coach-stale-reply',file:'shared/Coach.scala',edits:[['case Completed(ticket,result,message) if accepts(m,ticket)=>','case Completed(ticket,result,message)=>']]},
  {name:'coach-parent-draft',file:'shared/Coach.scala',edits:[['frame=parent,parents=tail','frame=f,parents=tail']]},
  {name:'stale-ui',edits:[['if(!accepts(m,msg))idle(m)else msg match','msg match'],['if(epoch!=m.epoch || revision!=m.revision)idle(m)else act(m,action,at)','act(m,action,at)']]},
  {name:'wrong-correction-target',edits:[['Correct(before.serial,true))','Correct(before.serial+1,true))']]},
  {name:'changed-retry-payload',edits:[['case data: SaveData => data','case data: SaveData => data.copy(ended=data.ended+1)']]},
  {name:'duplicate-save-effect',edits:[['if(next==r.state)idle(m)','if(false)idle(m)']]},
  // Server decision rules (shared/Server.scala): each is one plausible slip that the matching law in ServerLaws.scala must refute.
  {name:'verdict-fail-without-evidence',file:'shared/Server.scala',edits:[['def shortSummary(f: Facts): Boolean = f.hasSummary && f.passed<f.total','def shortSummary(f: Facts): Boolean = f.hasSummary && f.passed<=f.total']]},
  {name:'verdict-python-fails-on-compile-facts',file:'shared/Server.scala',edits:[['f.isScala && !f.exitZero && (f.errAnswer','!f.exitZero && (f.errAnswer']]},
  {name:'verdict-hides-failed-case',file:'shared/Server.scala',edits:[['def failedCase(f: Facts): Boolean = f.failLines>0','def failedCase(f: Facts): Boolean = f.failLines>1']]},
  {name:'verdict-passes-excess-summary',file:'shared/Server.scala',edits:[['(f.passed==f.total && f.total>0)','(f.passed>=f.total && f.total>0)']]},
  {name:'record-overwrites-foreign-review',file:'shared/Server.scala',edits:[['if(review!=NoReview())Record(false','if(review!=NoReview() && review!=Foreign())Record(false']]},
  {name:'record-logs-twice',file:'shared/Server.scala',edits:[['else if(graded(run))Record(true,!logged,ShowOutcome())','else if(graded(run))Record(true,true,ShowOutcome())']]},
  {name:'record-writes-unavailable',file:'shared/Server.scala',edits:[['else Record(false,false,ShowUnavailable())','else Record(true,false,ShowUnavailable())']]},
  {name:'record-logs-unrecognised-review',file:'shared/Server.scala',edits:[['review==OwnVerdict() && !logged','review!=Foreign() && !logged']]},
  {name:'tests-picks-on-ambiguous-key',file:'shared/Server.scala',edits:[['else if(keyPython)PythonTests() else NoTests())','else if(keyPython)PythonTests() else ScalaTests())']]},
  {name:'tests-grades-proposal',file:'shared/Server.scala',edits:[['    if(proposal)NoTests()\n','    if(false)NoTests()\n']]},
  {name:'submit-writes-on-repeat',file:'shared/Server.scala',edits:[['Proceed(false,false,true)','Proceed(true,false,true)']]},
  {name:'submit-retry-logs-again',file:'shared/Server.scala',edits:[['if(f.sameBody)Proceed(false,!f.logged,false)','if(f.sameBody)Proceed(false,true,false)']]},
  {name:'submit-conflict-overwrites',file:'shared/Server.scala',edits:[['else Conflict())','else Proceed(true,false,false))']]},
  {name:'route-fact-beats-subproblem',file:'shared/Server.scala',edits:[['if(hasSubproblem)Descend() else if(hasFact)FactReply() else Reject()','if(hasFact)FactReply() else if(hasSubproblem)Descend() else Reject()']]},
  {name:'goal-met-by-any-one-criterion',file:'shared/Server.scala',edits:[['case Item(m,t)=>m && allMet(t)','case Item(m,t)=>m || allMet(t)']]},
  {name:'goal-next-is-not-the-first-unmet',file:'shared/Server.scala',edits:[['if(m)1+firstUnmet(t) else BigInt(0)','if(m)BigInt(0) else 1+firstUnmet(t)']]},
  {name:'next-moves-without-an-executed-pass',file:'shared/Server.scala',edits:[['if(proposal || !passed)Stay()','if(proposal)Stay()']]},
  {name:'next-moves-a-proposal',file:'shared/Server.scala',edits:[['if(proposal || !passed)Stay()','if(!passed)Stay()']]},
  {name:'next-passed-child-does-not-return',file:'shared/Server.scala',edits:[['else if(child)Return()','else if(false)Return()']]},
  {name:'next-done-without-a-goal',file:'shared/Server.scala',edits:[['case NoGoal()=>Stay()','case NoGoal()=>Done()']]},
  {name:'publish-without-a-request',file:'shared/Server.scala',edits:[['requested && screened && solutionPassed && stubFailed','screened && solutionPassed && stubFailed']]},
  {name:'publish-unscreened-text',file:'shared/Server.scala',edits:[['requested && screened && solutionPassed && stubFailed','requested && solutionPassed && stubFailed']]},
  {name:'publish-without-a-passing-solution',file:'shared/Server.scala',edits:[['requested && screened && solutionPassed && stubFailed','requested && screened && stubFailed']]},
  {name:'publish-when-the-stub-passes',file:'shared/Server.scala',edits:[['requested && screened && solutionPassed && stubFailed','requested && screened && solutionPassed']]},
  // Which model and effort a coach request may run with (Server.acceptsAgent), and how the screen carries the choice (Coach.Agent, AgentChoice).
  {name:'agent-accepts-an-unknown-provider',file:'shared/Server.scala',edits:[['f.providerKnown && modelOk(f) && effortOk(f)','modelOk(f) && effortOk(f)']]},
  {name:'agent-accepts-an-unlisted-model',file:'shared/Server.scala',edits:[['def modelOk(f: AgentFacts): Boolean = !f.modelGiven || f.modelListed','def modelOk(f: AgentFacts): Boolean = true']]},
  {name:'agent-accepts-an-unsupported-effort',file:'shared/Server.scala',edits:[['(f.modelGiven && f.effortSupported)','f.modelGiven']]},
  {name:'agent-accepts-an-effort-without-a-model',file:'shared/Server.scala',edits:[['(f.modelGiven && f.effortSupported)','f.effortSupported']]},
  {name:'agent-refuses-the-cli-default',file:'shared/Server.scala',edits:[['f.providerKnown && modelOk(f) && effortOk(f)','f.providerKnown && f.modelGiven && modelOk(f) && effortOk(f)']]},
  {name:'agent-changes-while-a-request-is-waiting',file:'shared/Coach.scala',edits:[['case Agent(name,model,effort) if ready(m) && (','case Agent(name,model,effort) if (']]},
  {name:'agent-accepts-an-unknown-provider-name',file:'shared/Coach.scala',edits:[['case Agent(name,model,effort) if ready(m) && (name=="codex" || name=="claude" || name=="qwen" || name=="agy")=>','case Agent(name,model,effort) if ready(m)=>']]},
  {name:'agent-drops-the-chosen-model',file:'shared/Coach.scala',edits:[['m.copy(provider=name,model=model,effort=effort)','m.copy(provider=name,model="",effort=effort)']]},
  {name:'feedback-forgets-the-chosen-model',file:'shared/Coach.scala',edits:[['Waiting(m.serial+1,Feedback(),next.frame,m.provider,m.model,m.effort,"",m.note,"")','Waiting(m.serial+1,Feedback(),next.frame,m.provider,"",m.effort,"",m.note,"")']]},
  {name:'model-change-keeps-an-unsupported-effort',file:'shared/Coach.scala',edits:[['if(supported)KeepEffort() else','if(supported || !recommendedModel)KeepEffort() else']]},
  {name:'model-change-drops-a-supported-effort',file:'shared/Coach.scala',edits:[['if(supported)KeepEffort() else','if(supported && !recommendedModel)KeepEffort() else']]},
  {name:'recommended-effort-for-any-model',file:'shared/Coach.scala',edits:[['else if(recommendedModel)RecommendedEffort()','else if(true)RecommendedEffort()']]},
  // The stage the server reports for the request in flight (Coach.Stage): a polled observation that may change only that request's stage.
  {name:'stage-ignores-the-ticket',file:'shared/Coach.scala',edits:[['case Stage(ticket,stage) if accepts(m,ticket) && knownStage(stage)=>','case Stage(ticket,stage) if knownStage(stage)=>']]},
  {name:'stage-changes-the-request-kind',file:'shared/Coach.scala',edits:[['Transition(m.copy(pending=w.copy(stage=stage)),None())','Transition(m.copy(pending=w.copy(stage=stage,kind=Chat())),None())']]},
  {name:'stage-restores-the-requests-frame',file:'shared/Coach.scala',edits:[['Transition(m.copy(pending=w.copy(stage=stage)),None())','Transition(m.copy(frame=w.frame,pending=w.copy(stage=stage)),None())']]},
  {name:'stage-restarts-the-serial',file:'shared/Coach.scala',edits:[['Transition(m.copy(pending=w.copy(stage=stage)),None())','Transition(m.copy(serial=m.serial+1,pending=w.copy(stage=stage,ticket=m.serial+1)),None())']]},
  {name:'stage-is-dropped',file:'shared/Coach.scala',edits:[['Transition(m.copy(pending=w.copy(stage=stage)),None())','Transition(m,None())']]},
  {name:'stage-accepts-an-unknown-name',file:'shared/Coach.scala',edits:[['case Stage(ticket,stage) if accepts(m,ticket) && knownStage(stage)=>','case Stage(ticket,stage) if accepts(m,ticket)=>']]},
  {name:'stage-reaches-a-note-request',file:'shared/Coach.scala',edits:[['case w:Waiting if stageKind(w.kind)=>Transition(m.copy(pending=w.copy(stage=stage)),None())','case w:Waiting=>Transition(m.copy(pending=w.copy(stage=stage)),None())']]},
  {name:'failure-keeps-the-request-and-its-stage',file:'shared/Coach.scala',edits:[['case Failed(ticket,message) if accepts(m,ticket)=>Transition(m.copy(pending=Idle(),notice=message),None())','case Failed(ticket,message) if accepts(m,ticket)=>Transition(m.copy(notice=message),None())']]},
  {name:'feedback-inherits-the-submit-stage',file:'shared/Coach.scala',edits:[['Waiting(m.serial+1,Feedback(),next.frame,m.provider,m.model,m.effort,"",m.note,"")','Waiting(m.serial+1,Feedback(),next.frame,m.provider,m.model,m.effort,"",m.note,w.stage)']]},
  {name:'request-starts-with-a-stage',file:'shared/Coach.scala',edits:[['Waiting(m.serial+1,k,f,m.provider,m.model,m.effort,target,m.note,"")','Waiting(m.serial+1,k,f,m.provider,m.model,m.effort,target,m.note,"coach")']]},
  {name:'stage-hidden-by-the-first-step',file:'shared/Coach.scala',edits:[['def shownStage(w: Waiting): String = if(w.stage!="")w.stage else firstStage(w.kind)','def shownStage(w: Waiting): String = firstStage(w.kind)']]},
  {name:'submit-begins-at-the-coach',file:'shared/Coach.scala',edits:[['case Submit() | Save()=>"saving"','case Save()=>"saving"\n    case Submit()=>"coach"']]},
  // Where an item of the day's notes goes (Server.place): executed records and logged facts stay, generated material needs an execution.
  {name:'note-executed-record-leaves-the-canonical-note',file:'shared/Server.scala',edits:[['case Executed()=>Canonical()','case Executed()=>Pending()']]},
  {name:'note-logged-fact-leaves-the-canonical-note',file:'shared/Server.scala',edits:[['case Logged()=>Canonical()','case Logged()=>Pending()']]},
  {name:'note-publishes-an-unsolved-answer',file:'shared/Server.scala',edits:[['if(g.unsolvedAnswer)Nowhere() else','if(false)Nowhere() else']]},
  {name:'note-runs-an-unsolved-answer',file:'shared/Server.scala',edits:[['g.checked>0 && !g.unsolvedAnswer','g.checked>0']]},
  {name:'note-runs-unscreened-text',file:'shared/Server.scala',edits:[['g.code && g.screened && g.checked>0','g.code && g.checked>0']]},
  {name:'note-runs-prose',file:'shared/Server.scala',edits:[['g.code && g.screened && g.checked>0','g.screened && g.checked>0']]},
  {name:'note-promotes-an-unexecuted-example',file:'shared/Server.scala',edits:[['mayRun(g) && g.ran && g.compiled','mayRun(g) && g.compiled']]},
  {name:'note-promotes-an-uncompiled-example',file:'shared/Server.scala',edits:[['mayRun(g) && g.ran && g.compiled','mayRun(g) && g.ran']]},
  {name:'note-promotes-a-failed-check',file:'shared/Server.scala',edits:[['g.compiled && g.held==g.checked','g.compiled && g.held>0']]},
  {name:'note-promotes-an-unchecked-example',file:'shared/Server.scala',edits:[['g.checked>0 &&','g.checked>=0 &&']]},
  {name:'note-withholds-a-verified-example',file:'shared/Server.scala',edits:[['else if(verified(g))Canonical() else Pending()','else Pending()']]},
  {name:'note-loses-unverified-material',file:'shared/Server.scala',edits:[['verified(g))Canonical() else Pending()\n','verified(g))Canonical() else Nowhere()\n']]},
  // What a coach wrote from a passed problem (Server.place for Taught, Server.lessonsDue) and what an event adds to the day's note (Server.entryFor, progressLine).
  {name:'taught-keeps-a-required-name',file:'shared/Server.scala',edits:[['case t: Taught=>if(t.example.unsolvedAnswer)Nowhere() else','case t: Taught=>if(false)Nowhere() else']]},
  {name:'taught-keeps-an-unrecorded-error',file:'shared/Server.scala',edits:[['else if(!t.recorded)Nowhere() else','else if(false)Nowhere() else']]},
  {name:'taught-unverified-is-kept',file:'shared/Server.scala',edits:[['else if(verified(t.example))Canonical() else Pending()','else Canonical()']]},
  {name:'taught-withholds-a-verified-item',file:'shared/Server.scala',edits:[['else if(verified(t.example))Canonical() else Pending()','else Pending()']]},
  {name:'taught-loses-unverified-material',file:'shared/Server.scala',edits:[['verified(t.example))Canonical() else Pending()','verified(t.example))Canonical() else Nowhere()']]},
  {name:'taught-runs-an-unrecorded-item',file:'shared/Server.scala',edits:[['t.recorded && mayRun(t.example)','mayRun(t.example)']]},
  {name:'taught-runs-unscreened-text',file:'shared/Server.scala',edits:[['t.recorded && mayRun(t.example)','t.recorded && t.example.code && t.example.checked>0 && !t.example.unsolvedAnswer']]},
  {name:'taught-runs-a-required-name',file:'shared/Server.scala',edits:[['t.recorded && mayRun(t.example)','t.recorded && t.example.code && t.example.screened && t.example.checked>0']]},
  {name:'lessons-repeat-for-a-problem-that-has-them',file:'shared/Server.scala',edits:[['passed && root && !hasLessons','passed && root']]},
  {name:'lessons-for-an-unpassed-problem',file:'shared/Server.scala',edits:[['passed && root && !hasLessons','root && !hasLessons']]},
  {name:'lessons-for-a-child-or-proposal',file:'shared/Server.scala',edits:[['passed && root && !hasLessons','passed && !hasLessons']]},
  {name:'entry-for-a-submission',file:'shared/Server.scala',edits:[['    case Recalled()=>CompactLine()\n','    case Recalled()=>CompactLine()\n    case Submitted()=>CompactLine()\n']]},
  {name:'entry-for-a-verdict',file:'shared/Server.scala',edits:[['    case Recalled()=>CompactLine()\n','    case Recalled()=>CompactLine()\n    case Judged()=>CompactLine()\n']]},
  {name:'entry-for-a-question',file:'shared/Server.scala',edits:[['    case Recalled()=>CompactLine()\n','    case Recalled()=>CompactLine()\n    case Asked()=>CompactLine()\n']]},
  {name:'entry-for-a-saved-example',file:'shared/Server.scala',edits:[['    case Recalled()=>CompactLine()\n','    case Recalled()=>CompactLine()\n    case ExampleSaved()=>CompactLine()\n']]},
  {name:'entry-loses-a-drill',file:'shared/Server.scala',edits:[['case Drilled()=>CompactLine()','case Drilled()=>NoEntry()']]},
  {name:'entry-loses-a-recall',file:'shared/Server.scala',edits:[['case Recalled()=>CompactLine()','case Recalled()=>NoEntry()']]},
  {name:'entry-loses-the-session-end',file:'shared/Server.scala',edits:[['case SessionEnded()=>ProgressLines()','case SessionEnded()=>NoEntry()']]},
  {name:'entry-loses-written-lessons',file:'shared/Server.scala',edits:[['case LessonsWritten()=>LessonsBlock()','case LessonsWritten()=>NoEntry()']]},
  {name:'progress-lists-a-solved-problem',file:'shared/Server.scala',edits:[['worked && !passed','worked']]},
  {name:'progress-lists-an-untouched-problem',file:'shared/Server.scala',edits:[['worked && !passed','!passed']]},
  {name:'progress-hides-an-unsolved-problem',file:'shared/Server.scala',edits:[['worked && !passed','worked && !passed && !worked']]}
];
// A mutant's fate depends only on its target, the laws over that target and the toolchain settings, so a recorded rejection stays
// valid until one of those changes. Independent mutants run side by side, each in its own temporary copy.
const groups={
 'shared/Tea.scala':['shared/Core.scala','shared/Tea.scala','verification/Laws.scala','verification/TeaLaws.scala'],
 'shared/Coach.scala':['shared/Coach.scala','verification/CoachLaws.scala'],
 'shared/Server.scala':['shared/Server.scala','verification/ServerLaws.scala']
};
const common=['verification/project.scala','stainless.conf'];
const sha=text=>createHash('sha256').update(text).digest('hex');
// The grouping is only sound while no group reads another group's objects; a new cross-reference must be added to `groups` first.
const code=p=>source[p].replace(/\/\*[\s\S]*?\*\//g,'').replace(/\/\/.*$/gm,'');
const owner=new Map();
for(const p of files)if(p.endsWith('.scala'))for(const m of code(p).matchAll(/^\s*object\s+(\w+)/gm))owner.set(m[1],p);
for(const [target,members] of Object.entries(groups))for(const p of members)for(const [name,home] of owner)
 if(!members.includes(home)&&new RegExp(`\\b${name}\\b`).test(code(p)))throw Error(`${p} uses ${name} from ${home}: add it to the '${target}' group in mutations.mjs`);
const argv=process.argv.slice(2),all=argv.includes('--all'),at=argv.indexOf('--jobs');
const jobs=at<0?Math.max(1,Math.min(8,Math.floor(availableParallelism()/2))):Number(argv[at+1]);
if(!Number.isInteger(jobs)||jobs<1)throw Error('--jobs needs a positive integer');
const prepared=mutants.map(mutant=>{
 const target=mutant.file??'shared/Tea.scala';
 if(!groups[target])throw Error(`No dependency group for ${target}: ${mutant.name}`);
 let changed=source[target];
 for(const [before,after] of mutant.edits){
  if(changed.split(before).length!==2)throw Error(`Mutation anchor ambiguous: ${mutant.name}`);
  changed=changed.replace(before,after);
 }
 const key=sha(JSON.stringify([mutant.name,target,mutant.edits,[...groups[target],...common].map(p=>[p,source[p]])]));
 return {name:mutant.name,target,changed,key};
});
if(new Set(prepared.map(m=>m.name)).size!==prepared.length)throw Error('Duplicate mutant name');
mkdirSync(join(root,'.build'),{recursive:true});
const recordPath=join(root,'.build/mutations.json');
let previous=[];
try{previous=JSON.parse(readFileSync(recordPath,'utf8')).results??[];}catch{}
const kept=new Map(all?[]:previous.filter(r=>r.key&&r.invalid>0).map(r=>[r.name+'\0'+r.key,r]));
const sources=['verification/project.scala','shared/Core.scala','shared/Tea.scala','shared/Coach.scala','shared/Server.scala','verification/CoachLaws.scala','verification/ServerLaws.scala','verification/Laws.scala','verification/TeaLaws.scala'];
const check=mutant=>new Promise(done=>{
 const dir=mkdtempSync(join(tmpdir(),'study-tea-proof-'));
 for(const p of files){mkdirSync(dirname(join(dir,p)),{recursive:true});writeFileSync(join(dir,p),p===mutant.target?mutant.changed:source[p]);}
 const child=spawn('scala',['--power','compile',...sources,'--server=false'],{cwd:dir,stdio:['ignore','pipe','pipe']});
 let log='',failure='';
 const timer=setTimeout(()=>{failure='timed out';child.kill('SIGKILL');},300000);
 for(const stream of [child.stdout,child.stderr]){stream.setEncoding('utf8');stream.on('data',chunk=>{if(log.length<30*1024*1024)log+=chunk;});}
 child.on('error',error=>{failure=error.message;});
 child.on('close',()=>{
  clearTimeout(timer);rmSync(dir,{recursive:true,force:true});
  writeFileSync(join(root,'.build',`mutation-${mutant.name}.log`),log);
  const summary=[...log.replace(/\x1b\[[0-9;]*m/g,'').matchAll(/total:\s*(\d+)\s+valid:\s*(\d+).*?invalid:\s*(\d+)\s+unknown:\s*(\d+)/g)].at(-1);
  if(failure||!summary||+summary[3]===0)done({name:mutant.name,reason:failure||(summary?'no counterexample':'no verification summary')});
  else done({name:mutant.name,key:mutant.key,invalid:+summary[3],unknown:+summary[4]});
 });
});
const outcome=new Map(),queue=[];
for(const mutant of prepared){
 const old=kept.get(mutant.name+'\0'+mutant.key);
 if(old){outcome.set(mutant.name,{name:mutant.name,key:mutant.key,invalid:old.invalid,unknown:old.unknown});console.log(`${mutant.name}: unchanged since its recorded rejection`);}
 else queue.push(mutant);
}
if(queue.length)console.log(`Checking ${queue.length} of ${prepared.length} mutants, ${Math.min(jobs,queue.length)} at a time…`);
await Promise.all(Array.from({length:Math.min(jobs,queue.length)},async()=>{
 for(let mutant;(mutant=queue.shift());){
  const result=await check(mutant);outcome.set(mutant.name,result);
  console.log(result.reason?`${mutant.name}: NOT rejected (${result.reason}); inspect .build/mutation-${mutant.name}.log`:`${mutant.name}: rejected with ${result.invalid} invalid condition(s)`);
 }
}));
const ordered=prepared.map(m=>outcome.get(m.name)),failed=ordered.filter(r=>r.reason);
// Rejections are recorded even when another mutant survives, so the next run repeats only what is still open.
writeFileSync(recordPath,JSON.stringify({sourceHash:sha(files.map(p=>p+'\0'+source[p]).join('\0')),checkedAt:new Date().toISOString(),results:ordered.filter(r=>!r.reason),failed},null,2)+'\n');
if(failed.length){console.error(`${failed.length} mutant(s) survived: ${failed.map(r=>r.name).join(', ')}`);process.exit(1);}
