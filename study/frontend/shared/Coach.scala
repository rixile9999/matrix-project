package study

/** The problem workspace owns a separate, pure TEA state; it never mutates recall state. */
object Coach {
  case class Frame(path: String, problem: String, draft: String, saved: String, version: String,
                   dialogue: String, question: String, selection: String, proposal: Boolean, submission: String,
                   nextProblem: String, learningStatus: String, verdict: String, grade: String)
  val empty = Frame("","","","","","","","",false,"","","","","")
  case class Note(path: String, markdown: String, saved: String, version: String, url: String, status: String, error: String, pending: String)
  val emptyNote=Note("","","","","","idle","","")
  sealed abstract class Stack
  case class Root() extends Stack
  case class Parent(frame: Frame, tail: Stack) extends Stack
  sealed abstract class Kind
  case class Chat() extends Kind
  case class Child() extends Kind
  case class Example() extends Kind
  case class Save() extends Kind
  case class Submit() extends Kind
  case class Feedback() extends Kind
  case class Load() extends Kind
  case class ReadNote() extends Kind
  case class FinishStudy() extends Kind
  case class SaveNote() extends Kind
  case class RetryNotes() extends Kind
  def noteKind(k: Kind): Boolean=k==ReadNote() || k==FinishStudy() || k==SaveNote() || k==RetryNotes()
  sealed abstract class Pending
  case class Idle() extends Pending
  case class Waiting(ticket: BigInt, kind: Kind, frame: Frame, provider: String, model: String, effort: String, target: String, note: Note, stage: String) extends Pending
  /** What the server reports it is doing for the one request in flight; "" until it has said. */
  def knownStage(s: String): Boolean = s=="saving" || s=="grading" || s=="coach" || s=="checking"
  def stageValid(s: String): Boolean = s=="" || knownStage(s)
  /** Only requests the learner waits on for a result report a stage. */
  def stageKind(k: Kind): Boolean = k==Submit() || k==Feedback() || k==Chat() || k==Child() || k==Example()
  /** The first step a request of this kind takes, shown before the server has reported one. */
  def firstStage(k: Kind): String = k match {
    case Submit() | Save()=>"saving"
    case Feedback() | Chat() | Child() | Example()=>"coach"
    case Load()=>"opening"
    case _=>"notes"
  }
  def shownStage(w: Waiting): String = if(w.stage!="")w.stage else firstStage(w.kind)
  case class Model(frame: Frame, parents: Stack, provider: String, model: String, effort: String, serial: BigInt, pending: Pending, notice: String, note: Note)
  def initial: Model = Model(empty,Root(),"codex","","",0,Idle(),"",emptyNote)
  def valid(m: Model): Boolean = m.serial>=0 && (m.pending match {
    case Idle()=>true
    case w: Waiting=>w.ticket==m.serial && w.frame.path==m.frame.path && stageValid(w.stage) && (w.stage=="" || stageKind(w.kind))
  })
  def dirty(m: Model): Boolean = m.frame.draft!=m.frame.saved
  def stackUnsaved(s: Stack): Boolean = s match {
    case Root()=>false
    case Parent(f,tail)=>f.draft!=f.saved || f.question!="" || stackUnsaved(tail)
  }
  def unsaved(m: Model): Boolean = dirty(m) || m.frame.question!="" || stackUnsaved(m.parents) || m.note.markdown!=m.note.saved
  def loading(m: Model): Boolean = m.pending match {case w:Waiting=>w.kind==Load();case _=>false}
  def ready(m: Model): Boolean = m.pending==Idle()
  def enabled(m: Model, k: Kind): Boolean = ready(m) && (k match {
    case ReadNote()=>m.note.markdown==m.note.saved
    case FinishStudy() | RetryNotes()=>m.note.markdown==m.note.saved
    case SaveNote()=>m.note.path!="" && m.note.markdown!="" && m.note.saved!="" && m.note.markdown!=m.note.saved
    case Load()=> !dirty(m) && m.frame.question==""
    case Chat()=>m.frame.path!="" && m.frame.question!=""
    case Submit()=>m.frame.path!="" && m.frame.draft!=""
    case Feedback()=>m.frame.path!="" && m.frame.submission!=""
    case _=>m.frame.path!=""
  })
  /** "Next" returns to the parent the learner came from as it was left; any other problem is loaded. */
  def returnsToParent(m: Model): Boolean = m.parents match {
    case Parent(p,_)=>p.path==m.frame.nextProblem
    case _=>false
  }
  def nextEnabled(m: Model): Boolean =
    if(returnsToParent(m))ready(m) && !dirty(m) && m.frame.question==""
    else enabled(m,Load()) && !stackUnsaved(m.parents)
  sealed abstract class Msg
  case class Edit(text: String) extends Msg
  case class Question(text: String) extends Msg
  case class Attach(text: String) extends Msg
  case class Agent(name: String, model: String, effort: String) extends Msg
  case class Start(kind: Kind, target: String) extends Msg
  case class Completed(ticket: BigInt, frame: Frame, message: String) extends Msg
  case class Failed(ticket: BigInt, message: String) extends Msg
  case class Cancel() extends Msg
  case class Back() extends Msg
  case class Reload() extends Msg
  case class EditNote(text: String) extends Msg
  case class ObservedNote(ticket: BigInt, note: Note) extends Msg
  case class Stage(ticket: BigInt, stage: String) extends Msg
  case class DiscardNote() extends Msg
  case class NoteCompleted(ticket: BigInt, note: Note, message: String) extends Msg
  def nextMsg(m: Model): Msg = if(returnsToParent(m))Back() else Start(Load(),m.frame.nextProblem)
  sealed abstract class Effect
  case class None() extends Effect
  case class Request(waiting: Waiting) extends Effect
  case class Abort() extends Effect
  case class Transition(model: Model, effect: Effect)
  def accepts(m: Model, ticket: BigInt): Boolean = m.pending match {
    case w: Waiting=>w.ticket==ticket
    case _=>false
  }
  def effectValid(t: Transition): Boolean = t.effect match {
    case Request(w)=>t.model.pending==w && w.ticket==t.model.serial && w.frame==t.model.frame && w.provider==t.model.provider && w.model==t.model.model && w.effort==t.model.effort && w.note==t.model.note
    case _=>true
  }
  def update(m: Model, msg: Msg): Transition = {
    require(valid(m))
    val f=m.frame
    msg match {
      case EditNote(text) if ready(m)=>Transition(m.copy(note=m.note.copy(markdown=text)),None())
      case ObservedNote(ticket,note) if ticket==m.serial && ready(m)=>
        val next=if(m.note.markdown==m.note.saved)note else m.note.copy(status=note.status,error=note.error,pending=note.pending)
        Transition(m.copy(note=next),None())
      case Stage(ticket,stage) if accepts(m,ticket) && knownStage(stage)=>m.pending match {
        case w:Waiting if stageKind(w.kind)=>Transition(m.copy(pending=w.copy(stage=stage)),None())
        case _=>Transition(m,None())
      }
      case DiscardNote() if ready(m)=>Transition(m.copy(note=m.note.copy(markdown=m.note.saved)),None())
      case NoteCompleted(ticket,note,message) if accepts(m,ticket)=>m.pending match {
        case w:Waiting if noteKind(w.kind)=>Transition(m.copy(pending=Idle(),note=note,notice=message),None())
        case _=>Transition(m,None())
      }
      case Edit(text) if !loading(m)=>Transition(m.copy(frame=f.copy(draft=text)),None())
      case Question(text) if !loading(m)=>Transition(m.copy(frame=f.copy(question=text)),None())
      case Attach(text)=>Transition(m.copy(frame=f.copy(selection=text)),None())
      case Agent(name,model,effort) if ready(m) && (name=="codex" || name=="claude" || name=="qwen" || name=="agy")=>Transition(m.copy(provider=name,model=model,effort=effort),None())
      case Reload() if ready(m) && f.path!=""=>
        val w=Waiting(m.serial+1,Load(),f,m.provider,m.model,m.effort,f.path,m.note,"")
        Transition(m.copy(serial=m.serial+1,pending=w,notice=""),Request(w))
      case Start(k,target) if enabled(m,k) && !(k==Load() && target!=f.path && stackUnsaved(m.parents))=>
        val w=Waiting(m.serial+1,k,f,m.provider,m.model,m.effort,target,m.note,"")
        Transition(m.copy(serial=m.serial+1,pending=w,notice=""),Request(w))
      case Completed(ticket,result,message) if accepts(m,ticket)=>m.pending match {
        case w: Waiting if !noteKind(w.kind)=>
          val base=m.copy(pending=Idle(),notice=message)
          w.kind match {
            case Load()=>Transition(base.copy(frame=result,parents=if(w.target==f.path)m.parents else Root()),None())
            case Child() if result.path!=f.path=>Transition(base.copy(frame=result,parents=Parent(f.copy(question=if(f.question==w.frame.question)""else f.question),m.parents)),None())
            case Save()=>Transition(base.copy(frame=f.copy(saved=w.frame.draft,version=result.version)),None())
            case Submit()=>
              val next=base.copy(frame=f.copy(saved=w.frame.draft,submission=result.submission,verdict=result.verdict,grade=result.grade,nextProblem=result.nextProblem,learningStatus=result.learningStatus))
              if(result.submission=="")Transition(next,None())else {
                val feedback=Waiting(m.serial+1,Feedback(),next.frame,m.provider,m.model,m.effort,"",m.note,"")
                Transition(next.copy(serial=feedback.ticket,pending=feedback),Request(feedback))
              }
            case Feedback()=>Transition(base.copy(frame=f.copy(dialogue=result.dialogue,nextProblem=result.nextProblem,learningStatus=result.learningStatus)),None())
            case _=>Transition(base.copy(frame=f.copy(dialogue=result.dialogue,
              question=if(f.question==w.frame.question)""else f.question,
              selection=if(f.selection==w.frame.selection)""else f.selection)),None())
          }
        case _=>Transition(m,None())
      }
      case Failed(ticket,message) if accepts(m,ticket)=>Transition(m.copy(pending=Idle(),notice=message),None())
      case Cancel()=>Transition(m.copy(pending=Idle(),serial=m.serial+1),Abort())
      case Back() if ready(m)=>m.parents match {
        case Parent(parent,tail) if !dirty(m) && f.question==""=>Transition(m.copy(frame=parent,parents=tail,serial=m.serial+1,notice=""),None())
        case _=>Transition(m,None())
      }
      case _=>Transition(m,None())
    }
  }.ensuring(t=>valid(t.model) && effectValid(t) && (msg match {
    case NoteCompleted(ticket,_,_) if !accepts(m,ticket)=>t==Transition(m,None())
    case Completed(ticket,_,_) if !accepts(m,ticket)=>t==Transition(m,None())
    case Failed(ticket,_) if !accepts(m,ticket)=>t==Transition(m,None())
    case Start(_,_) if !ready(m)=>t==Transition(m,None())
    case Completed(ticket,result,_)=>m.pending match {
      case w: Waiting if w.kind==Chat() || w.kind==Example() || (w.kind==Child() && result.path==m.frame.path)=>t.model.frame.draft==m.frame.draft && t.model.frame.saved==m.frame.saved && t.model.parents==m.parents &&
        t.model.frame.submission==m.frame.submission && t.model.frame.verdict==m.frame.verdict && t.model.frame.grade==m.frame.grade
      case _=>true
    }
    case _=>true
  }))
}

/** Which reasoning effort follows a change of model. The catalogue is the server's; the screen reads facts from it and applies this. */
object AgentChoice {
  sealed abstract class Effort
  case class KeepEffort() extends Effort
  case class RecommendedEffort() extends Effort
  case class DefaultEffort() extends Effort
  /** `supported`: the new model supports the current effort (or none is set). `recommendedModel`: the new model is the recommended one. */
  def afterModelChange(supported: Boolean, recommendedModel: Boolean): Effort =
    if(supported)KeepEffort() else if(recommendedModel)RecommendedEffort() else DefaultEffort()
}

/** Time accounting policy; clock readings and persistence remain boundary operations. */
object Work {
  sealed abstract class Mode
  case class Working() extends Mode
  case class Coaching() extends Mode
  case class Away() extends Mode
  case class Finished() extends Mode
  case class Clock(work: BigInt, coach: BigInt, away: BigInt, last: BigInt, mode: Mode)
  def valid(c: Clock): Boolean=c.work>=0 && c.coach>=0 && c.away>=0 && c.last>=0
  def initial(now: BigInt): Clock={require(now>=0);Clock(0,0,0,now,Working())}.ensuring(valid(_))
  def advance(c: Clock, now: BigInt): Clock={
    require(valid(c) && now>=0)
    val next=if(now>c.last)now else c.last;val delta=next-c.last
    c.mode match {
      case Working()=>c.copy(work=c.work+delta,last=next)
      case Coaching()=>c.copy(coach=c.coach+delta,last=next)
      case Away()=>c.copy(away=c.away+delta,last=next)
      case Finished()=>c.copy(last=next)
    }
  }.ensuring(r=>valid(r) && r.last>=c.last && r.work>=c.work && r.coach>=c.coach && r.away>=c.away &&
    r.work+r.coach+r.away-c.work-c.coach-c.away == (if(c.mode==Finished())BigInt(0)else r.last-c.last) &&
    (c.mode==Working() || r.work==c.work))
  def switch(c: Clock, mode: Mode, now: BigInt): Clock={require(valid(c)&&now>=0);advance(c,now).copy(mode=mode)}.ensuring(valid(_))
  def remaining(c: Clock, limit: BigInt): BigInt={require(valid(c)&&limit>=0);if(limit>c.work)limit-c.work else BigInt(0)}.ensuring(r=>r>=0 && r<=limit && (if(c.work>=limit)r==0 else r+c.work==limit))
  def stuck(text: String): Boolean=text=="모르겠다" || text=="모르겠어" || text=="모르겠어요" || text=="잘 모르겠어" || text=="잘 모르겠어요" || text=="i don't know" || text=="i'm stuck" || text=="i am stuck"
  def questionKind(text: String): Coach.Kind=if(stuck(text))Coach.Child()else Coach.Chat()
}
