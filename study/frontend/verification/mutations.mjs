// Proof sensitivity checks on isolated copies. Never edits runtime source or browser artifacts.
import {cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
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
  {name:'note-stale-observation',file:'shared/Coach.scala',edits:[['case ObservedNote(ticket,note) if ticket==m.serial=>','case ObservedNote(ticket,note) if true=>']]},
  {name:'note-observation-is-dropped',file:'shared/Coach.scala',edits:[['case ObservedNote(ticket,note) if ticket==m.serial=>Transition(m.copy(note=note),None())','case ObservedNote(ticket,note) if ticket==m.serial=>Transition(m,None())']]},
  {name:'note-observation-restores-the-frame',file:'shared/Coach.scala',edits:[['Transition(m.copy(note=note),None())','Transition(m.copy(note=note,frame=empty),None())']]},
  {name:'note-observation-ends-the-request',file:'shared/Coach.scala',edits:[['Transition(m.copy(note=note),None())','Transition(m.copy(note=note,pending=Idle()),None())']]},
  {name:'note-link-prefers-the-day-page',file:'shared/Coach.scala',edits:[['if(book!="")book else n.url','if(n.url!="")n.url else book']]},
  {name:'note-link-takes-another-fields-book',file:'shared/Coach.scala',edits:[['case MoreBooks(f,u,tail)=>if(f==field)u else bookFor(tail,field)','case MoreBooks(f,u,tail)=>u']]},
  {name:'note-link-lost-without-a-book',file:'shared/Coach.scala',edits:[['if(book!="")book else n.url','book']]},
  {name:'note-link-matches-the-empty-field',file:'shared/Coach.scala',edits:[['val book=if(field=="")"" else bookFor(n.books,field)','val book=bookFor(n.books,field)']]},
  {name:'note-status-speaks-when-idle',file:'shared/Coach.scala',edits:[['status=="uploading" || status=="retrying" || status=="unconfigured" || status=="error")status else ""','status=="uploading" || status=="retrying" || status=="unconfigured" || status=="error")status else "idle"']]},
  {name:'note-status-working-is-not-writing',file:'shared/Coach.scala',edits:[['if(status=="working")"writing" else','if(status=="working")"uploading" else']]},
  {name:'note-status-moves-when-retrying',file:'shared/Coach.scala',edits:[['def noteBusy(status: String): Boolean = status=="working" || status=="uploading"','def noteBusy(status: String): Boolean = status=="working" || status=="uploading" || status=="retrying"']]},
  {name:'note-error-text-shown-for-any-status',file:'shared/Coach.scala',edits:[['if(status=="retrying" || status=="error")error else ""','error']]},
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
  {name:'feedback-forgets-the-chosen-model',file:'shared/Coach.scala',edits:[['Waiting(m.serial+1,Feedback(),next.frame,m.provider,m.model,m.effort,"","")','Waiting(m.serial+1,Feedback(),next.frame,m.provider,"",m.effort,"","")']]},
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
  {name:'stage-reaches-a-request-that-reports-none',file:'shared/Coach.scala',edits:[['case w:Waiting if stageKind(w.kind)=>Transition(m.copy(pending=w.copy(stage=stage)),None())','case w:Waiting=>Transition(m.copy(pending=w.copy(stage=stage)),None())']]},
  {name:'failure-keeps-the-request-and-its-stage',file:'shared/Coach.scala',edits:[['case Failed(ticket,message) if accepts(m,ticket)=>Transition(m.copy(pending=Idle(),notice=message),None())','case Failed(ticket,message) if accepts(m,ticket)=>Transition(m.copy(notice=message),None())']]},
  {name:'feedback-inherits-the-submit-stage',file:'shared/Coach.scala',edits:[['Waiting(m.serial+1,Feedback(),next.frame,m.provider,m.model,m.effort,"","")','Waiting(m.serial+1,Feedback(),next.frame,m.provider,m.model,m.effort,"",w.stage)']]},
  {name:'request-starts-with-a-stage',file:'shared/Coach.scala',edits:[['Waiting(m.serial+1,k,f,m.provider,m.model,m.effort,target,"")','Waiting(m.serial+1,k,f,m.provider,m.model,m.effort,target,"coach")']]},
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
  {name:'entry-session-end-adds-progress',file:'shared/Server.scala',edits:[['case DayClosed()=>ProgressLines()','case SessionEnded()=>ProgressLines()\n    case DayClosed()=>ProgressLines()']]},
  {name:'entry-loses-the-day-close',file:'shared/Server.scala',edits:[['case DayClosed()=>ProgressLines()','case DayClosed()=>NoEntry()']]},
  {name:'entry-loses-written-lessons',file:'shared/Server.scala',edits:[['case LessonsWritten()=>LessonsBlock()','case LessonsWritten()=>NoEntry()']]},
  {name:'progress-closes-today',file:'shared/Server.scala',edits:[['day<today && worked','day<=today && worked']]},
  {name:'progress-lists-a-problem-passed-that-day',file:'shared/Server.scala',edits:[['!(hasPass && passDay<=day)','!(hasPass && passDay<day)']]},
  {name:'progress-hides-a-problem-passed-later',file:'shared/Server.scala',edits:[['!(hasPass && passDay<=day)','!hasPass']]},
  {name:'progress-lists-an-untouched-problem',file:'shared/Server.scala',edits:[['day<today && worked &&','day<today &&']]},
  {name:'progress-hides-an-unsolved-problem',file:'shared/Server.scala',edits:[['day<today && worked &&','day<today && worked && !worked &&']]},
  // Whether a lessons job starts (Server.lessonsStart), what is uploaded (Server.uploadDue) and what the note line shows (Server.shown).
  {name:'lessons-start-while-the-learner-is-served',file:'shared/Server.scala',edits:[['due && !busy && waitOver','due && waitOver']]},
  {name:'lessons-start-when-not-due',file:'shared/Server.scala',edits:[['due && !busy && waitOver','!busy && waitOver']]},
  {name:'lessons-never-start',file:'shared/Server.scala',edits:[['due && !busy && waitOver','due && !busy && waitOver && !due']]},
  {name:'lessons-start-during-the-backoff',file:'shared/Server.scala',edits:[['due && !busy && waitOver','due && !busy']]},
  {name:'upload-repeats-identical-content',file:'shared/Server.scala',edits:[['configured && content!=sent && settled','configured && settled']]},
  {name:'upload-while-unconfigured',file:'shared/Server.scala',edits:[['configured && content!=sent && settled && waitOver','content!=sent && settled && waitOver']]},
  {name:'upload-is-never-due',file:'shared/Server.scala',edits:[['configured && content!=sent && settled && waitOver','configured && content!=sent && settled && waitOver && !configured']]},
  {name:'upload-before-the-content-settles',file:'shared/Server.scala',edits:[['content!=sent && settled && waitOver','content!=sent && waitOver']]},
  {name:'upload-during-the-wait-after-a-failure',file:'shared/Server.scala',edits:[['content!=sent && settled && waitOver','content!=sent && settled']]},
  {name:'status-hides-a-paused-error',file:'shared/Server.scala',edits:[['if(f.paused)Paused()\n    else if(f.writing)Working()','if(f.writing)Working()\n    else if(f.paused)Paused()']]},
  {name:'status-never-shows-writing',file:'shared/Server.scala',edits:[['else if(f.writing)Working()','else if(f.writing && f.uploading)Working()']]},
  {name:'status-never-shows-an-upload',file:'shared/Server.scala',edits:[['else if(f.uploading)Uploading()','else if(f.uploading && f.failed)Uploading()']]},
  {name:'status-never-shows-a-failure',file:'shared/Server.scala',edits:[['else if(f.failed)Retrying()','else if(f.failed && f.unconfigured)Retrying()']]},
  {name:'status-never-shows-unconfigured',file:'shared/Server.scala',edits:[['else if(f.unconfigured)Unconfigured()','else if(f.unconfigured && f.paused)Unconfigured()']]},
  {name:'status-of-nothing-unfinished-is-working',file:'shared/Server.scala',edits:[['else if(f.unconfigured)Unconfigured()\n    else Idle()','else if(f.unconfigured)Unconfigured()\n    else Working()']]},
  {name:'status-idle-with-an-unfinished-item',file:'shared/Server.scala',edits:[['else if(f.unconfigured)Unconfigured()\n    else Idle()','else Idle()']]},
  // Merging the items of a field book that state the same rule: which groups the coach proposed are accepted (Server.groupOk, accepted), which items are left out
  // (Server.leftOut, keeps), when the merge runs (Server.mergeDue) and whether the coach is asked at all (Server.worthAsking).
  {name:'merge-accepts-a-keeper-outside-the-book',file:'shared/Server.scala',edits:[['keep>=1 && keep<=count && within','keep>=1 && within']]},
  {name:'merge-accepts-a-drop-outside-the-book',file:'shared/Server.scala',edits:[['keep<=count && within(drops,count) && !has(drops,keep)','keep<=count && !has(drops,keep)']]},
  {name:'merge-accepts-a-keeper-among-its-drops',file:'shared/Server.scala',edits:[['within(drops,count) && !has(drops,keep) && !repeats(drops)','within(drops,count) && !repeats(drops)']]},
  {name:'merge-accepts-a-repeated-drop',file:'shared/Server.scala',edits:[['!has(drops,keep) && !repeats(drops) && !has(used,keep)','!has(drops,keep) && !has(used,keep)']]},
  {name:'merge-accepts-a-taken-keeper',file:'shared/Server.scala',edits:[['!repeats(drops) && !has(used,keep) && !meets(drops,used)','!repeats(drops) && !meets(drops,used)']]},
  {name:'merge-accepts-a-taken-drop',file:'shared/Server.scala',edits:[['!has(used,keep) && !meets(drops,used)','!has(used,keep)']]},
  {name:'merge-accepts-a-group-without-a-drop',file:'shared/Server.scala',edits:[['drops!=NoIds() && keep>=1','keep>=1']]},
  {name:'merge-rejected-group-takes-its-items',file:'shared/Server.scala',edits:[['if(groupOk(count,used,keep,drops))Id(keep,join(drops,used)) else used','Id(keep,join(drops,used))']]},
  {name:'merge-accepted-group-forgets-its-drops',file:'shared/Server.scala',edits:[['if(groupOk(count,used,keep,drops))Id(keep,join(drops,used))','if(groupOk(count,used,keep,drops))Id(keep,used)']]},
  {name:'merge-accepted-group-forgets-its-keeper',file:'shared/Server.scala',edits:[['if(groupOk(count,used,keep,drops))Id(keep,join(drops,used))','if(groupOk(count,used,keep,drops))join(drops,used)']]},
  {name:'merge-leaves-out-an-item-without-its-keeper',file:'shared/Server.scala',edits:[['def leftOut(s: Stand): Boolean = s.drop && !s.keeper && s.keeperHere && !s.keeperDropped','def leftOut(s: Stand): Boolean = s.drop && !s.keeper && !s.keeperDropped']]},
  {name:'merge-leaves-out-an-item-whose-keeper-is-dropped',file:'shared/Server.scala',edits:[['def leftOut(s: Stand): Boolean = s.drop && !s.keeper && s.keeperHere && !s.keeperDropped','def leftOut(s: Stand): Boolean = s.drop && !s.keeper && s.keeperHere']]},
  {name:'merge-leaves-out-a-keeper',file:'shared/Server.scala',edits:[['def leftOut(s: Stand): Boolean = s.drop && !s.keeper && s.keeperHere && !s.keeperDropped','def leftOut(s: Stand): Boolean = s.drop && s.keeperHere && !s.keeperDropped']]},
  {name:'merge-leaves-out-an-item-outside-every-group',file:'shared/Server.scala',edits:[['def leftOut(s: Stand): Boolean = s.drop && !s.keeper && s.keeperHere && !s.keeperDropped','def leftOut(s: Stand): Boolean = !s.keeper && s.keeperHere && !s.keeperDropped']]},
  {name:'merge-never-leaves-out',file:'shared/Server.scala',edits:[['def leftOut(s: Stand): Boolean = s.drop && !s.keeper && s.keeperHere && !s.keeperDropped','def leftOut(s: Stand): Boolean = s.drop && !s.keeper && s.keeperHere && !s.keeperDropped && !s.drop']]},
  {name:'merge-section-gains-an-item',file:'shared/Server.scala',edits:[['def keeps(s: Shelf): Flags = s match {\n    case NoStands()=>NoFlags()','def keeps(s: Shelf): Flags = s match {\n    case NoStands()=>Flag(true,NoFlags())']]},
  {name:'merge-changes-a-section-without-groups',file:'shared/Server.scala',edits:[['Flag(!leftOut(h),keeps(t))','Flag(!leftOut(h) && t!=NoStands(),keeps(t))']]},
  {name:'merge-due-before-the-goal-is-met',file:'shared/Server.scala',edits:[['met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver','met!=End() && allMet(lessons) && !hasMerge && !busy && waitOver']]},
  {name:'merge-due-without-a-goal',file:'shared/Server.scala',edits:[['met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver','allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver']]},
  {name:'merge-due-before-every-lessons-file-exists',file:'shared/Server.scala',edits:[['met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver','met!=End() && allMet(met) && !hasMerge && !busy && waitOver']]},
  {name:'merge-due-twice',file:'shared/Server.scala',edits:[['met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver','met!=End() && allMet(met) && allMet(lessons) && !busy && waitOver']]},
  {name:'merge-starts-while-the-learner-is-served',file:'shared/Server.scala',edits:[['met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver','met!=End() && allMet(met) && allMet(lessons) && !hasMerge && waitOver']]},
  {name:'merge-starts-during-the-backoff',file:'shared/Server.scala',edits:[['met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver','met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy']]},
  {name:'merge-is-never-due',file:'shared/Server.scala',edits:[['met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver','met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver && !waitOver']]},
  {name:'merge-asks-a-book-of-single-items',file:'shared/Server.scala',edits:[['def askable(count: BigInt): Boolean = count>=2','def askable(count: BigInt): Boolean = count>=1']]},
  {name:'merge-never-asks-a-section-of-two',file:'shared/Server.scala',edits:[['def askable(count: BigInt): Boolean = count>=2','def askable(count: BigInt): Boolean = count>=3']]}
];
// A mutant was rejected because some condition failed. That condition belongs to a definition that reads the mutated one, and it is
// built only from the definitions that one reads in turn. So a recorded rejection stays valid until one of those definitions, the
// mutant itself or the toolchain settings change; edits elsewhere in the same file do not rerun it. Independent mutants run side by
// side, each in its own temporary copy.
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
// The members of the objects in a file: every definition that starts at the two-space level, with the lines up to the next one.
// References are found by name, so they are over-counted (a field or parameter of the same name counts, same-named members count
// together), never missed. Only lines that are wholly comment are left out of the search; the text that is hashed keeps them.
const HEAD=/^  (?:(?:private|final|inline)\s+)*(?:sealed\s+abstract\s+class|abstract\s+class|case\s+class|case\s+object|class|def|val)\s+(\w+)/;
const members=(p,text)=>{
 const found=[];let current=null,loose='';
 for(const line of text.split('\n')){
  const head=HEAD.exec(line);
  if(head){current={file:p,name:head[1],text:line};found.push(current);}
  else if(/^\S/.test(line)||/^  import\b/.test(line)){current=null;loose+=line+'\n';}
  else if(/^  \S/.test(line)&&!/^  (?:[})\]]|\/\/|\/\*|\*)/.test(line))throw Error(`${p}: a member this script cannot read: "${line.trim().slice(0,60)}"; teach HEAD in mutations.mjs`);
  else if(current)current.text+='\n'+line;else loose+=line+'\n';
 }
 return {found,loose};
};
const names=text=>{
 const found=new Set();let block=false;
 for(const line of text.split('\n')){
  // A line inside a block comment, or one that only opens a comment, names nothing; anything after a closing mark is read as code.
  const start=block||/^\s*\/\*/.test(line),end=line.lastIndexOf('*/');
  if(start){block=end<0;if(block)continue;}
  else if(/^\s*\/\//.test(line))continue;
  for(const m of (start?line.slice(end+2):line).matchAll(/[A-Za-z_]\w*/g))found.add(m[0]);
 }
 return found;
};
const analysis=new Map();
const analyse=target=>{
 if(analysis.has(target))return analysis.get(target);
 const byName=new Map(),uses=new Map();let loose='';
 for(const p of groups[target]){const m=members(p,source[p]);loose+=p+'\0'+m.loose;for(const d of m.found){if(!byName.has(d.name))byName.set(d.name,[]);byName.get(d.name).push(d);}}
 for(const [name,list] of byName)uses.set(name,new Set(list.flatMap(d=>[...names(d.text)]).filter(n=>byName.has(n))));
 // A sealed parent is read together with its cases: a new case changes every condition over the parent.
 for(const [name,list] of byName)for(const d of list)for(const m of d.text.matchAll(/\bextends\s+(\w+)/g))uses.get(m[1])?.add(name);
 const result={byName,uses,loose};analysis.set(target,result);return result;
};
// What a mutant's rejection rests on: the members that read a mutated member, and everything those read.
const footing=(target,changed)=>{
 const {byName,uses,loose}=analyse(target),text=list=>(list??[]).map(d=>d.file+'\0'+d.text).join('\0');
 const after=new Map();for(const d of members(target,changed).found)after.set(d.name,[...(after.get(d.name)??[]),d]);
 const own=list=>(list??[]).filter(d=>d.file===target);
 const mutated=[...new Set([...byName.keys(),...after.keys()])].filter(n=>text(own(byName.get(n)))!==text(after.get(n)));
 if(!mutated.length)return null;
 const readers=new Set(mutated);
 for(let grew=true;grew;){grew=false;for(const [name,read] of uses)if(!readers.has(name)&&[...read].some(n=>readers.has(n))){readers.add(name);grew=true;}}
 const reach=new Set(readers);
 for(const pending=[...readers];pending.length;){for(const n of uses.get(pending.pop())??[])if(!reach.has(n)){reach.add(n);pending.push(n);}}
 return [[...reach].sort().map(n=>[n,text(byName.get(n))]),loose];
};
const argv=process.argv.slice(2),all=argv.includes('--all'),list=argv.includes('--list'),at=argv.indexOf('--jobs');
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
 // A mutation outside every member (none today) falls back to the whole group.
 const key=sha(JSON.stringify([mutant.name,target,mutant.edits,footing(target,changed)??groups[target].map(p=>[p,source[p]]),common.map(p=>[p,source[p]])]));
 return {name:mutant.name,target,changed,key};
});
if(new Set(prepared.map(m=>m.name)).size!==prepared.length)throw Error('Duplicate mutant name');
mkdirSync(join(root,'.build'),{recursive:true});
const recordPath=join(root,'.build/mutations.json');
let previous=[];
try{previous=JSON.parse(readFileSync(recordPath,'utf8')).results??[];}catch{}
const kept=new Map(all?[]:previous.filter(r=>r.key&&r.invalid>0).map(r=>[r.name+'\0'+r.key,r]));
const CACHE='verification/.stainless-cache';
const sources=['verification/project.scala','shared/Core.scala','shared/Tea.scala','shared/Coach.scala','shared/Server.scala','verification/CoachLaws.scala','verification/ServerLaws.scala','verification/Laws.scala','verification/TeaLaws.scala'];
const check=mutant=>new Promise(done=>{
 const dir=mkdtempSync(join(tmpdir(),'study-tea-proof-'));
 for(const p of files){mkdirSync(dirname(join(dir,p)),{recursive:true});writeFileSync(join(dir,p),p===mutant.target?mutant.changed:source[p]);}
 // Conditions the mutation leaves as they are were proved by the last build; its cache spares solving them again.
 if(existsSync(join(root,CACHE)))cpSync(join(root,CACHE),join(dir,CACHE),{recursive:true});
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
if(list){console.log(queue.length?`${queue.length} of ${prepared.length} mutants would run:\n`+queue.map(m=>'  '+m.name).join('\n'):`All ${prepared.length} mutants are unchanged since their recorded rejection.`);process.exit(0);}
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
