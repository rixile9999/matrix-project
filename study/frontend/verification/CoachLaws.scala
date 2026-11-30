package study
import Coach.*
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
  def noteReplyPreservesProblem(m: Model, ticket: BigInt, note: Note, message: String): Boolean = {
    require(valid(m))
    val result=update(m,NoteCompleted(ticket,note,message)).model
    result.frame==m.frame && result.parents==m.parents
  }.ensuring((r: Boolean)=>r)
  def observationPreservesWorkspace(m: Model, ticket: BigInt, note: Note): Boolean = {
    require(valid(m))
    val result=update(m,ObservedNote(ticket,note)).model
    result.frame==m.frame && result.parents==m.parents && result.pending==m.pending && result.serial==m.serial
  }.ensuring((r: Boolean)=>r)
  def observationPreservesEdits(m: Model, ticket: BigInt, note: Note): Boolean = {
    require(valid(m) && m.note.markdown!=m.note.saved)
    val result=update(m,ObservedNote(ticket,note)).model.note
    result.markdown==m.note.markdown && result.saved==m.note.saved && result.version==m.note.version
  }.ensuring((r: Boolean)=>r)
  def staleObservation(m: Model, ticket: BigInt, note: Note): Boolean = {
    require(valid(m) && ticket!=m.serial)
    update(m,ObservedNote(ticket,note))==Transition(m,None())
  }.ensuring((r: Boolean)=>r)
  def saveEditsExistingNote(m: Model): Boolean = {
    require(valid(m))
    update(m,Start(SaveNote(),"" )).effect match {
      case Request(w)=>w.note.path!="" && w.note.saved!="" && w.note.markdown!="" && w.note.markdown!=w.note.saved
      case _=>true
    }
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
      case w:Waiting=>next.frame==m.frame.copy(saved=w.frame.draft) && next.parents==m.parents
      case _=>false
    }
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
