package study
import Coach.*
import AgentChoice.*
object CoachLaws {
  def staleReply(m: Model, ticket: BigInt, frame: Frame, text: String): Boolean = {
    require(valid(m) && !accepts(m,ticket))
    update(m,Completed(ticket,frame,text))==Transition(m,None())
  }.ensuring((r: Boolean)=>r)
  def duplicateRequest(m: Model, kind: Kind, target: String): Boolean = {
    require(valid(m) && !ready(m))
    update(m,Start(kind,target))==Transition(m,None())
  }.ensuring((r: Boolean)=>r)
  def returnRestoresParent(m: Model, parent: Frame, tail: Stack): Boolean = {
    require(valid(m) && ready(m) && !dirty(m) && m.frame.question=="" && m.parents==Parent(parent,tail))
    update(m,Back()).model.frame==parent && update(m,Back()).model.parents==tail
  }.ensuring((r: Boolean)=>r)
  def chatNeverSubmits(m: Model, target: String): Boolean = {
    require(valid(m))
    update(m,Start(Chat(),target)).effect match {
      case Request(w)=>w.kind==Chat()
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def observationPreservesWorkspace(m: Model, ticket: BigInt, note: Note): Boolean = {
    require(valid(m))
    val result=update(m,ObservedNote(ticket,note)).model
    result.frame==m.frame && result.parents==m.parents && result.pending==m.pending && result.serial==m.serial
  }.ensuring((r: Boolean)=>r)
  def aCurrentObservationIsShown(m: Model, ticket: BigInt, note: Note): Boolean = {
    require(valid(m) && ticket==m.serial)
    update(m,ObservedNote(ticket,note)).model.note==note
  }.ensuring((r: Boolean)=>r)
  def staleObservation(m: Model, ticket: BigInt, note: Note): Boolean = {
    require(valid(m) && ticket!=m.serial)
    update(m,ObservedNote(ticket,note))==Transition(m,None())
  }.ensuring((r: Boolean)=>r)
  def proposalAllowsSubmission(m: Model): Boolean = {
    require(valid(m) && ready(m) && m.frame.path!="" && m.frame.draft!="" && m.frame.proposal)
    update(m,Start(Submit(),"")).effect match {
      case Request(w)=>w.kind==Submit() && w.frame==m.frame
      case _=>false
    }
  }.ensuring((r: Boolean)=>r)
  def submissionPreservesWorkspace(m: Model, ticket: BigInt, result: Frame, message: String): Boolean = {
    require(valid(m) && accepts(m,ticket) && (m.pending match {case w:Waiting=>w.kind==Submit();case _=>false}))
    val next=update(m,Completed(ticket,result,message)).model
    m.pending match {
      case w:Waiting=>next.frame==m.frame.copy(saved=w.frame.draft,submission=result.submission,verdict=result.verdict,grade=result.grade,nextProblem=result.nextProblem,learningStatus=result.learningStatus) && next.parents==m.parents
      case _=>false
    }
  }.ensuring((r: Boolean)=>r)
  def submissionRequestsFeedback(m: Model, ticket: BigInt, result: Frame, message: String): Boolean={
    require(valid(m) && accepts(m,ticket) && result.submission!="" && (m.pending match {case w:Waiting=>w.kind==Submit();case _=>false}))
    update(m,Completed(ticket,result,message)).effect match {
      case Request(w)=>w.kind==Feedback() && w.frame.submission==result.submission
      case _=>false
    }
  }.ensuring((r:Boolean)=>r)
  def feedbackPreservesEdits(m: Model, ticket: BigInt, result: Frame, message: String): Boolean={
    require(valid(m) && accepts(m,ticket) && (m.pending match {case w:Waiting=>w.kind==Feedback();case _=>false}))
    val next=update(m,Completed(ticket,result,message)).model
    next.frame==m.frame.copy(dialogue=result.dialogue,nextProblem=result.nextProblem,learningStatus=result.learningStatus) && next.parents==m.parents
  }.ensuring((r:Boolean)=>r)
  def sameProblemReplyIsNotDescent(m: Model, ticket: BigInt, result: Frame, message: String): Boolean={
    require(valid(m) && accepts(m,ticket) && result.path==m.frame.path && (m.pending match {case w:Waiting=>w.kind==Child();case _=>false}))
    val t=update(m,Completed(ticket,result,message))
    t.effect==None() && t.model.parents==m.parents && t.model.frame.path==m.frame.path && t.model.frame.draft==m.frame.draft &&
      t.model.frame.saved==m.frame.saved && t.model.frame.dialogue==result.dialogue
  }.ensuring((r:Boolean)=>r)
  def otherProblemReplyDescends(m: Model, ticket: BigInt, result: Frame, message: String): Boolean={
    require(valid(m) && accepts(m,ticket) && result.path!=m.frame.path && (m.pending match {case w:Waiting=>w.kind==Child();case _=>false}))
    val t=update(m,Completed(ticket,result,message))
    t.model.frame==result && (t.model.parents match {case Parent(_,tail)=>tail==m.parents;case _=>false})
  }.ensuring((r:Boolean)=>r)
  def nextReturnsToTheParentAsLeft(m: Model, parent: Frame, tail: Stack): Boolean = {
    require(valid(m) && m.parents==Parent(parent,tail) && returnsToParent(m) && nextEnabled(m))
    val t=update(m,nextMsg(m))
    t.model.frame==parent && t.model.parents==tail && t.effect==None()
  }.ensuring((r: Boolean)=>r)
  def nextLoadsAnotherProblem(m: Model): Boolean = {
    require(valid(m) && !returnsToParent(m) && nextEnabled(m))
    update(m,nextMsg(m)).effect match {
      case Request(w)=>w.kind==Load() && w.target==m.frame.nextProblem
      case _=>false
    }
  }.ensuring((r: Boolean)=>r)
  def agentChoiceIsKept(m: Model, name: String, model: String, effort: String): Boolean = {
    require(valid(m) && ready(m) && (name=="codex" || name=="claude" || name=="qwen" || name=="agy"))
    val t=update(m,Agent(name,model,effort))
    t.model==m.copy(provider=name,model=model,effort=effort) && t.effect==None()
  }.ensuring((r: Boolean)=>r)
  def agentChangesOnlyWhenIdle(m: Model, name: String, model: String, effort: String): Boolean = {
    require(valid(m) && !ready(m))
    update(m,Agent(name,model,effort))==Transition(m,None())
  }.ensuring((r: Boolean)=>r)
  def anUnknownAgentIsIgnored(m: Model, name: String, model: String, effort: String): Boolean = {
    require(valid(m) && name!="codex" && name!="claude" && name!="qwen" && name!="agy")
    update(m,Agent(name,model,effort))==Transition(m,None())
  }.ensuring((r: Boolean)=>r)
  def everyRequestCarriesTheChosenAgent(m: Model, kind: Kind, target: String): Boolean = {
    require(valid(m))
    update(m,Start(kind,target)).effect match {
      case Request(w)=>w.provider==m.provider && w.model==m.model && w.effort==m.effort
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def feedbackCarriesTheChosenAgent(m: Model, ticket: BigInt, result: Frame, message: String): Boolean={
    require(valid(m) && accepts(m,ticket) && result.submission!="" && (m.pending match {case w:Waiting=>w.kind==Submit();case _=>false}))
    update(m,Completed(ticket,result,message)).effect match {
      case Request(w)=>w.provider==m.provider && w.model==m.model && w.effort==m.effort
      case _=>false
    }
  }.ensuring((r:Boolean)=>r)
  def aSupportedEffortIsKept(recommendedModel: Boolean): Boolean = {
    afterModelChange(true,recommendedModel)==KeepEffort()
  }.ensuring((r: Boolean)=>r)
  def theRecommendedEffortFollowsOnlyTheRecommendedModel(supported: Boolean, recommendedModel: Boolean): Boolean = {
    afterModelChange(supported,recommendedModel) match {
      case RecommendedEffort()=>recommendedModel && !supported
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def anUnsupportedEffortOnAnotherModelFallsBackToTheDefault(): Boolean = {
    afterModelChange(false,false)==DefaultEffort()
  }.ensuring((r: Boolean)=>r)
  def aStaleOrIdleStageChangesNothing(m: Model, ticket: BigInt, stage: String): Boolean = {
    require(valid(m) && !accepts(m,ticket))
    update(m,Stage(ticket,stage))==Transition(m,None())
  }.ensuring((r: Boolean)=>r)
  def aStageNeverTouchesTheWorkspaceOrTheRequest(m: Model, ticket: BigInt, stage: String): Boolean = {
    require(valid(m))
    val t=update(m,Stage(ticket,stage))
    t.effect==None() && t.model.frame==m.frame && t.model.parents==m.parents && t.model.serial==m.serial && t.model.provider==m.provider &&
      t.model.model==m.model && t.model.effort==m.effort && t.model.notice==m.notice && t.model.note==m.note && (m.pending match {
        case w:Waiting=>t.model.pending match {
          case v:Waiting=>v.ticket==w.ticket && v.kind==w.kind && v.frame==w.frame && v.provider==w.provider && v.model==w.model && v.effort==w.effort && v.target==w.target
          case _=>false
        }
        case _=>t.model.pending==m.pending
      })
  }.ensuring((r: Boolean)=>r)
  def theNamedRequestShowsTheReportedStage(m: Model, ticket: BigInt, stage: String): Boolean = {
    require(valid(m) && accepts(m,ticket) && knownStage(stage) && (m.pending match {case w:Waiting=>stageKind(w.kind);case _=>false}))
    update(m,Stage(ticket,stage)).model.pending match {
      case w:Waiting=>w.stage==stage && shownStage(w)==stage
      case _=>false
    }
  }.ensuring((r: Boolean)=>r)
  def anUnknownStageIsIgnored(m: Model, ticket: BigInt, stage: String): Boolean = {
    require(valid(m) && !knownStage(stage))
    update(m,Stage(ticket,stage))==Transition(m,None())
  }.ensuring((r: Boolean)=>r)
  def aStageOnlyReachesRequestsThatReportOne(m: Model, ticket: BigInt, stage: String): Boolean = {
    require(valid(m) && accepts(m,ticket) && (m.pending match {case w:Waiting=> !stageKind(w.kind);case _=>false}))
    update(m,Stage(ticket,stage))==Transition(m,None())
  }.ensuring((r: Boolean)=>r)
  def aFinishedRequestLeavesNoStage(m: Model, msg: Msg): Boolean = {
    require(valid(m) && (msg match {case Completed(ticket,_,_)=>accepts(m,ticket);case Failed(ticket,_)=>accepts(m,ticket);case Cancel()=>true;case _=>false}))
    update(m,msg).model.pending match {
      case Idle()=>true
      case w:Waiting=>w.stage==""
    }
  }.ensuring((r: Boolean)=>r)
  def aNewRequestStartsWithoutAStage(m: Model, kind: Kind, target: String): Boolean = {
    require(valid(m) && ready(m))
    update(m,Start(kind,target)).model.pending match {
      case Idle()=>true
      case w:Waiting=>w.stage==""
    }
  }.ensuring((r: Boolean)=>r)
  def beforeAnyReportTheFirstStepIsShown(m: Model, kind: Kind, target: String): Boolean = {
    require(valid(m))
    update(m,Start(kind,target)).effect match {
      case Request(w)=>shownStage(w)==firstStage(kind) && (kind!=Submit() || shownStage(w)=="saving") && (!(kind==Chat() || kind==Child() || kind==Example() || kind==Feedback()) || shownStage(w)=="coach")
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def theBookOfTheFieldWins(n: Note, field: String): Boolean = {
    require(field!="" && bookFor(n.books,field)!="")
    noteLink(n,field)==bookFor(n.books,field)
  }.ensuring((r: Boolean)=>r)
  def withoutABookTheDayPageIsShown(n: Note, field: String): Boolean = {
    require(field=="" || bookFor(n.books,field)=="")
    noteLink(n,field)==n.url
  }.ensuring((r: Boolean)=>r)
  def withoutAnyLinkNothingIsShown(n: Note, field: String): Boolean = {
    require((field=="" || bookFor(n.books,field)=="") && n.url=="")
    noteLink(n,field)==""
  }.ensuring((r: Boolean)=>r)
  def aBookOfAnotherFieldIsNeverUsed(field: String, other: String, url: String, tail: Books, day: String, status: String, error: String): Boolean = {
    require(field!=other && bookFor(tail,field)=="")
    noteLink(Note(status,error,day,MoreBooks(other,url,tail)),field)==day
  }.ensuring((r: Boolean)=>r)
  def anIdleOrUnknownStatusIsSilent(status: String): Boolean = {
    require(status=="idle" || (status!="working" && status!="uploading" && status!="retrying" && status!="unconfigured" && status!="error"))
    noteWord(status)=="" && !noteBusy(status)
  }.ensuring((r: Boolean)=>r)
  def eachKnownStatusHasItsOwnWord(): Boolean = {
    noteWord("working")=="writing" && noteWord("uploading")=="uploading" && noteWord("retrying")=="retrying" && noteWord("unconfigured")=="unconfigured" && noteWord("error")=="error"
  }.ensuring((r: Boolean)=>r)
  def onlyWritingAndUploadingMove(status: String): Boolean = {
    noteBusy(status)==(status=="working" || status=="uploading")
  }.ensuring((r: Boolean)=>r)
  def theErrorTextStaysInTheTooltip(status: String, error: String): Boolean = {
    (!(status=="retrying" || status=="error") || noteHint(status,error)==error) && ((status=="retrying" || status=="error") || noteHint(status,error)=="")
  }.ensuring((r: Boolean)=>r)
  def waitingDoesNotConsumeSolvingTime(c: Work.Clock, now: BigInt): Boolean = {
    require(Work.valid(c) && now>=0 && c.mode!=Work.Working())
    Work.advance(c,now).work==c.work
  }.ensuring((r:Boolean)=>r)
  def stuckRequestsAQuestion(): Boolean = {
    Work.questionKind("모르겠다")==Child() && Work.questionKind("i don't know")==Child()
  }.ensuring((r:Boolean)=>r)
  def workingCountsElapsed(c: Work.Clock, now: BigInt): Boolean = {
    require(Work.valid(c) && now>=0 && c.mode==Work.Working())
    val next=Work.advance(c,now)
    next.work==c.work+(if(now>c.last)now-c.last else BigInt(0)) && next.coach==c.coach && next.away==c.away
  }.ensuring((r:Boolean)=>r)
}
