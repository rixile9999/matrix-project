package study

/** Pure application: all UI commands, network results, deadlines and view decisions. */
object Tea {
  import Core.*
  sealed abstract class Language
  case class English() extends Language
  case class Korean() extends Language
  sealed abstract class Choices
  case class NoChoices() extends Choices
  case class Choice(id: String, selected: Boolean, tail: Choices) extends Choices
  def anySelected(c: Choices): Boolean = c match {
    case NoChoices() => false
    case Choice(_, yes, tail) => yes || anySelected(tail)
  }
  def selected(c: Choices, id: String): Boolean = c match {
    case NoChoices() => false
    case Choice(key, yes, tail) => (key == id && yes) || selected(tail,id)
  }
  def select(c: Choices, id: String, yes: Boolean, all: Boolean): Choices = c match {
    case NoChoices() => c
    case Choice(key, old, tail) => Choice(key,if(all || key==id)yes else old,select(tail,id,yes,all))
  }
  def reconcile(incoming: Choices, old: Choices, initialized: Boolean): Choices = incoming match {
    case NoChoices() => incoming
    case Choice(id, _, tail) => Choice(id,!initialized || selected(old,id),reconcile(tail,old,initialized))
  }
  sealed abstract class Snapshot
  case class NoSnapshot() extends Snapshot
  case class SaveData(history: History, speed: BigInt, started: BigInt, ended: BigInt) extends Snapshot
  case class Run(state: State, draft: String, quitAsked: Boolean, started: BigInt, request: BigInt, snapshot: Snapshot)
  sealed abstract class Screen
  case class Catalogue() extends Screen
  case class LoadingCatalogue() extends Screen
  case class CatalogueFailed() extends Screen
  case class LoadingSession() extends Screen
  case class SessionFailed(invalid: Boolean) extends Screen
  case class EmptySession() extends Screen
  case class Active(run: Run) extends Screen
  case class Model(screen: Screen, choices: Choices, initialized: Boolean, epoch: BigInt, revision: BigInt, language: Language)

  sealed abstract class Action
  case class Refresh() extends Action
  case class Start() extends Action
  case class Select(id: String, yes: Boolean) extends Action
  case class SelectAll(yes: Boolean) extends Action
  case class ChangeLanguage() extends Action
  case class Edit(answer: String) extends Action
  case class Continue() extends Action
  case class Submit() extends Action
  case class Judge(ok: Boolean) extends Action
  case class Correct(serial: BigInt, ok: Boolean) extends Action
  case class EndSession() extends Action
  case class Save() extends Action
  // A deadline is an event, not a privileged path around update.
  case class Expire() extends Action
  sealed abstract class Msg
  case class Ui(epoch: BigInt, revision: BigInt, action: Action) extends Msg
  case class CatalogueLoaded(epoch: BigInt, choices: Choices) extends Msg
  case class CatalogueError(epoch: BigInt) extends Msg
  case class SessionLoaded(epoch: BigInt, deck: Deck, speed: BigInt) extends Msg
  case class SessionError(epoch: BigInt, invalid: Boolean) extends Msg
  case class Graded(epoch: BigInt, request: BigInt, serial: BigInt, result: Int, judge: Int, reason: String) extends Msg
  case class Stored(epoch: BigInt, request: BigInt, serial: BigInt, success: Boolean) extends Msg

  sealed abstract class Effect
  case class NothingToDo() extends Effect
  case class FetchCatalogue(epoch: BigInt) extends Effect
  case class FetchSession(epoch: BigInt, choices: Choices) extends Effect
  case class AskGrader(epoch: BigInt, request: BigInt, serial: BigInt, card: BigInt, answer: String) extends Effect
  case class Persist(epoch: BigInt, request: BigInt, serial: BigInt, data: SaveData) extends Effect
  case class RememberLanguage(language: Language) extends Effect
  case class Transition(model: Model, effect: Effect)

  def effectValid(t: Transition): Boolean = t.effect match {
    case NothingToDo() => true
    case RememberLanguage(lang) => lang==t.model.language
    case FetchCatalogue(epoch) => epoch==t.model.epoch && t.model.screen==LoadingCatalogue()
    case FetchSession(epoch,choices) => epoch==t.model.epoch && t.model.screen==LoadingSession() && choices==t.model.choices && anySelected(choices)
    case AskGrader(epoch,ticket,serial,card,answer) => t.model.screen match {
      case Active(r) => epoch==t.model.epoch && ticket==r.request && serial==r.state.base.serial &&
        r.state.base.phase==Grading() && card==r.state.base.active && answer==r.state.base.answer
      case _ => false
    }
    case Persist(epoch,ticket,serial,data) => t.model.screen match {
      case Active(r) => epoch==t.model.epoch && ticket==r.request && serial==r.state.base.serial &&
        r.state.base.phase==Saving() && r.snapshot==data
      case _ => false
    }
  }
  def snapshotValid(s: Snapshot): Boolean = s match {
    case NoSnapshot() => true
    case SaveData(h,speed,start,end) => historyValid(h) && speed>=3000 && speed<=15000 && start>=0 && end>=start
  }
  def runValid(r: Run): Boolean = Core.valid(r.state) && r.started>=0 && r.request>=0 && snapshotValid(r.snapshot)
  def valid(m: Model): Boolean = m.epoch>=0 && m.revision>=0 && (m.screen match {
    case Active(r) => runValid(r)
    case _ => true
  })
  def initial(language: Language): Model = Model(Catalogue(),NoChoices(),false,0,0,language)
    .ensuring(valid)
  def idle(m: Model): Transition = {
    require(valid(m))
    Transition(m,NothingToDo())
  }.ensuring(t => valid(t.model) && t.model == m && t.effect == NothingToDo())
  def changed(m: Model, screen: Screen): Model = {
    require(valid(m) && (screen match {case Active(r)=>runValid(r);case _=>true}))
    m.copy(screen=screen,revision=m.revision+1)
  }.ensuring(valid)
  def move(m: Model, r: Run, s: State): Transition = {
    require(valid(m) && runValid(r) && Core.valid(s))
    if(s==r.state)idle(m)
    else Transition(changed(m,Active(r.copy(state=s,draft="",quitAsked=false))),NothingToDo())
  }.ensuring(t=>valid(t.model) && t.effect==NothingToDo())
  def mayLeave(m: Model): Boolean = m.screen match {
    case Active(r) => r.state.base.phase==Done()
    case LoadingCatalogue() | LoadingSession() => false
    case _ => true
  }
  def mayEnd(p: Phase): Boolean = p==Showing() || isReviewing(p) || p==Answering() || p==SelfJudging()
  def mayCorrect(p: Phase): Boolean = p==Showing() || isReviewing(p) || p==Answering() || p==Complete()
  def deadline(r: Run): BigInt = {
    require(runValid(r))
    val b=r.state.base
    if(b.phase==Showing()) {
      val duration=get(b.deck,b.active).lines*b.speed
      b.since+(if(duration<6000)BigInt(6000)else duration)
    }else if(b.phase==Complete()) b.since+8000
    else BigInt(-1)
  }.ensuring(t=>t == -1 || t>=0)
  def freeze(r: Run, at: BigInt): SaveData = {
    require(runValid(r) && at>=0)
    r.snapshot match {
      case data: SaveData => data
      case NoSnapshot() => SaveData(r.state.base.history,r.state.base.speed,r.started,if(at<r.started)r.started else at)
    }
  }.ensuring(data=>snapshotValid(data) && (r.snapshot match {
    case previous: SaveData => data==previous
    case NoSnapshot() => data.history==r.state.base.history && data.speed==r.state.base.speed && data.started==r.started
  }))
  def save(m: Model, r: Run, at: BigInt): Transition = {
    require(valid(m) && runValid(r) && at>=0)
    val next=Core.save(r.state)
    if(next==r.state)idle(m)
    else if(next.base.phase==Saving()) {
      val data=freeze(r,at)
      val ticket=m.revision+1
      val out=changed(m,Active(r.copy(state=next,draft="",quitAsked=false,request=ticket,snapshot=data)))
      Transition(out,Persist(m.epoch,ticket,next.base.serial,data))
    }else move(m,r,next)
  }.ensuring(t=>valid(t.model) && (t.effect match {
    case Persist(epoch,ticket,serial,data) => t.model.screen match {
      case Active(run) => epoch==t.model.epoch && ticket==run.request && serial==run.state.base.serial && run.state.base.phase==Saving() && run.snapshot==data
      case _ => false
    }
    case NothingToDo() => true
    case _ => false
  }))
  def actionSafe(m: Model, action: Action, at: BigInt, t: Transition): Boolean = {
    require(valid(m))
    action match {
      case ChangeLanguage() => t.model.screen==m.screen && t.model.epoch==m.epoch && t.model.choices==m.choices
      case Submit() => m.screen match {
        case Active(r) if r.state.base.phase!=Answering() => t==Transition(m,NothingToDo())
        case _=>true
      }
      case Save() => m.screen match {
        case Active(r) if r.state.base.phase==Saving() => t==Transition(m,NothingToDo())
        case _=>true
      }
      case Expire() => m.screen match {
        case Active(r) if deadline(r)<0 || at<deadline(r) => t==Transition(m,NothingToDo())
        case _=>true
      }
      case _=>true
    }
  }
  // The pick of the review screen becomes that attempt's verdict, exactly as a correction made at once would.
  def applyPick(r: Run, at: BigInt): State = {
    require(runValid(r) && isReviewing(r.state.base.phase) && at>=0)
    Core.commit(Core.correct(r.state,Core.heldSerial(r.state),true,at))
  }.ensuring(s=>Core.valid(s))
  def act(m: Model, action: Action, at: BigInt): Transition = {
    require(valid(m) && at>=0)
    action match {
      case ChangeLanguage() =>
        val lang=if(m.language==English())Korean()else English()
        Transition(m.copy(language=lang,revision=m.revision+1),RememberLanguage(lang))
      case Refresh() if mayLeave(m) =>
        val next=m.copy(screen=LoadingCatalogue(),epoch=m.epoch+1,revision=m.revision+1)
        Transition(next,FetchCatalogue(next.epoch))
      case Select(id,yes) if m.screen==Catalogue() =>
        Transition(m.copy(choices=select(m.choices,id,yes,false),revision=m.revision+1),NothingToDo())
      case SelectAll(yes) if m.screen==Catalogue() =>
        Transition(m.copy(choices=select(m.choices,"",yes,true),revision=m.revision+1),NothingToDo())
      case Start() if m.screen==Catalogue() && anySelected(m.choices) =>
        val next=m.copy(screen=LoadingSession(),epoch=m.epoch+1,revision=m.revision+1)
        Transition(next,FetchSession(next.epoch,next.choices))
      case _ => m.screen match {
        case Active(r) =>
          val b=r.state.base
          action match {
            case Edit(answer) if b.phase==Answering() =>
              // Typing does not replace the screen's controls or invalidate its input element.
              Transition(m.copy(screen=Active(r.copy(state=Core.commit(r.state),draft=answer,quitAsked=false))),NothingToDo())
            case Continue() => move(m,r,b.phase match {
              case Reviewing(true) => applyPick(r,at)
              case _ => Core.shown(r.state,at)
            })
            case Submit() if b.phase==Answering() =>
              val next=Core.submit(r.state,r.draft,at)
              val ticket=m.revision+1
              Transition(changed(m,Active(r.copy(state=next,draft="",quitAsked=false,request=ticket))),
                AskGrader(m.epoch,ticket,next.base.serial,b.active,r.draft))
            case Judge(ok) => move(m,r,Core.selfJudge(r.state,ok,at))
            case Correct(serial,ok) if isReviewing(b.phase) =>
              if(serial==Core.heldSerial(r.state) && Reviewing(ok)!=b.phase)Transition(changed(m,Active(r.copy(state=r.state.copy(base=b.copy(phase=Reviewing(ok)))))),NothingToDo())else idle(m)
            case Correct(serial,ok) => move(m,r,Core.correct(r.state,serial,ok,at))
            case EndSession() if mayEnd(b.phase) =>
              if(r.quitAsked)move(m,r,Core.quit(if(b.phase==Reviewing(true))applyPick(r,at)else r.state,at))
              else Transition(changed(m,Active(r.copy(quitAsked=true))),NothingToDo())
            case Save() => save(m,r,at)
            case Expire() if deadline(r)>=0 && at>=deadline(r) =>
              if(b.phase==Showing())move(m,r,Core.shown(r.state,at))else save(m,r,at)
            case _ => idle(m)
          }
        case _ => idle(m)
      }
    }
  }.ensuring(t=>valid(t.model) && effectValid(t) && actionSafe(m,action,at,t))

  def accepts(m: Model, msg: Msg): Boolean = msg match {
    case Ui(epoch,revision,_) => epoch==m.epoch && revision==m.revision
    case CatalogueLoaded(epoch,_) => epoch==m.epoch && m.screen==LoadingCatalogue()
    case CatalogueError(epoch) => epoch==m.epoch && m.screen==LoadingCatalogue()
    case SessionLoaded(epoch,_,_) => epoch==m.epoch && m.screen==LoadingSession()
    case SessionError(epoch,_) => epoch==m.epoch && m.screen==LoadingSession()
    case Graded(epoch,request,serial,result,judge,_) => m.screen match {
      case Active(r) => epoch==m.epoch && request==r.request && serial==r.state.base.serial &&
        r.state.base.phase==Grading() && result>=0 && result<=2 && judge>=0 && judge<=1
      case _=>false
    }
    case Stored(epoch,request,serial,_) => m.screen match {
      case Active(r) => epoch==m.epoch && request==r.request && serial==r.state.base.serial && r.state.base.phase==Saving()
      case _=>false
    }
  }

  def update(m: Model, msg: Msg, at: BigInt): Transition = {
    require(valid(m) && at>=0)
    if(!accepts(m,msg))idle(m)else msg match {
      case Ui(epoch,revision,action) =>
        if(epoch!=m.epoch || revision!=m.revision)idle(m)else act(m,action,at)
      case CatalogueLoaded(epoch,choices) if epoch==m.epoch && m.screen==LoadingCatalogue() =>
        Transition(m.copy(screen=Catalogue(),choices=reconcile(choices,m.choices,m.initialized),initialized=true,revision=m.revision+1),NothingToDo())
      case CatalogueError(epoch) if epoch==m.epoch && m.screen==LoadingCatalogue() =>
        Transition(changed(m,CatalogueFailed()),NothingToDo())
      case SessionLoaded(epoch,deck,speed) if epoch==m.epoch && m.screen==LoadingSession() =>
        if(!deckValid(deck) || speed<3000 || speed>15000)Transition(changed(m,SessionFailed(true)),NothingToDo())
        else deck match {
          case Empty() => Transition(changed(m,EmptySession()),NothingToDo())
          case _ => Transition(changed(m,Active(Run(Core.initial(deck,speed,at),"",false,at,0,NoSnapshot()))),NothingToDo())
        }
      case SessionError(epoch,bad) if epoch==m.epoch && m.screen==LoadingSession() =>
        Transition(changed(m,SessionFailed(bad)),NothingToDo())
      case Graded(epoch,request,serial,result,judge,reason) => m.screen match {
        case Active(r) if epoch==m.epoch && request==r.request && result>=0 && result<=2 && judge>=0 && judge<=1 =>
          move(m,r,Core.grade(r.state,serial,result,judge,reason,at))
        case _ => idle(m)
      }
      case Stored(epoch,request,serial,ok) => m.screen match {
        case Active(r) if epoch==m.epoch && request==r.request => move(m,r,Core.saved(r.state,serial,ok))
        case _ => idle(m)
      }
      case _ => idle(m)
    }
  }.ensuring(t=>valid(t.model) && effectValid(t) && (if(!accepts(m,msg)) t==Transition(m,NothingToDo()) else true) && (msg match {
    case Ui(epoch,revision,_) if epoch!=m.epoch || revision!=m.revision => t==Transition(m,NothingToDo())
    case Ui(_,_,action) => actionSafe(m,action,at,t)
    case _ => true
  }))

  case class Totals(attempts: BigInt, correct: BigInt, ms: BigInt)
  case class Metrics(attempts: BigInt, percent: BigInt, meanMs: BigInt)
  def totals(h: History): Totals = {
    require(historyValid(h))
    h match {
      case End()=>Totals(0,0,0)
      case Entry(a,t)=>
        val rest=totals(t)
        Totals(rest.attempts+1,rest.correct+(if(a.ok)BigInt(1)else BigInt(0)),rest.ms+a.ms)
    }
  }.ensuring(r=>r.attempts>=0 && r.correct>=0 && r.correct<=r.attempts && r.ms>=0)
  def metrics(h: History): Metrics = {
    require(historyValid(h))
    val n=totals(h)
    if(n.attempts==0)Metrics(0,0,0)
    else Metrics(n.attempts,(n.correct*100+n.attempts/2)/n.attempts,n.ms/n.attempts)
  }.ensuring(r=>r.attempts>=0 && r.percent>=0 && r.percent<=100 && r.meanMs>=0)
  case class Progress(from: BigInt, until: BigInt)
  def progress(r: Run): Progress = {
    require(runValid(r))
    val b=r.state.base
    val due=deadline(r)
    if(due>=0)Progress(b.since,due)
    else if(b.phase==Answering() && get(b.deck,b.active).target==1)
      Progress(b.since,b.since+get(b.deck,b.active).lines*10000)
    else Progress(0,0)
  }.ensuring(r=>r.from>=0 && r.until>=r.from)

  // View values contain the exact messages a renderer must dispatch, never domain callbacks.
  case class Control(enabled: Boolean, message: Ui)
  sealed abstract class Feedback
  case class NoFeedback() extends Feedback
  case class Verdict(card: BigInt, serial: BigInt, answer: String, original: Boolean, ok: Boolean, reason: String,
                     held: Boolean, yes: Control, no: Control) extends Feedback
  case class View(screen: Screen, language: Language, start: Control, refresh: Control, submit: Control,
                  continue: Control, end: Control, save: Control, yes: Control, no: Control,
                  feedback: Feedback, deadline: BigInt, expiry: Ui, warnOnLeave: Boolean, metrics: Metrics, progress: Progress)
  def control(m: Model, enabled: Boolean, action: Action): Control = Control(enabled,Ui(m.epoch,m.revision,action))
    .ensuring(c=>c.enabled==enabled && c.message==Ui(m.epoch,m.revision,action))
  def feedback(m: Model): Feedback = {
    require(valid(m))
    m.screen match {
      case Active(r) if mayCorrect(r.state.base.phase) => r.state.undo match {
        case CanUndo(before,original,reason,last,_) =>
          Core.sameKeysContain(before.deck,r.state.base.deck,before.active)
          val review=isReviewing(r.state.base.phase)
          val ok=r.state.base.phase match {case Reviewing(pick)=>pick;case _=>last}
          Verdict(before.active,before.serial,before.answer,original,ok,reason,review,
          control(m,if(review)!ok else Core.canCorrect(r.state,before.serial,true),Correct(before.serial,true)),
          control(m,if(review)ok else Core.canCorrect(r.state,before.serial,false),Correct(before.serial,false)))
        case NoUndo() => NoFeedback()
      }
      case _ => NoFeedback()
    }
  }.ensuring(v=>v match {
    case Verdict(card,serial,_,_,ok,_,review,yes,no) => m.screen match {
      case Active(r) => contains(r.state.base.deck,card) && review==isReviewing(r.state.base.phase) &&
        yes.message==Ui(m.epoch,m.revision,Correct(serial,true)) && no.message==Ui(m.epoch,m.revision,Correct(serial,false)) &&
        yes.enabled == !ok && no.enabled == ok &&
        (review || (yes.enabled==Core.canCorrect(r.state,serial,true) && no.enabled==Core.canCorrect(r.state,serial,false)))
      case _ => false
    }
    case NoFeedback() => true
  })
  def present(m: Model): View = {
    require(valid(m))
    val p=m.screen match {case Active(r)=>r.state.base.phase;case _=>Ready()}
    val expiry=Ui(m.epoch,m.revision,Expire())
    val due=m.screen match {case Active(r)=>deadline(r);case _=>BigInt(-1)}
    val warn=m.screen match {case Active(r)=>p!=Done() && (count(r.state.base.history)>0 || r.draft!="");case _=>false}
    val stats=m.screen match {case Active(r)=>metrics(r.state.base.history);case _=>Metrics(0,0,0)}
    val bar=m.screen match {case Active(r)=>progress(r);case _=>Progress(0,0)}
    View(m.screen,m.language,control(m,m.screen==Catalogue() && anySelected(m.choices),Start()),control(m,mayLeave(m),Refresh()),
      control(m,p==Answering(),Submit()),control(m,p==Showing() || isReviewing(p),Continue()),control(m,mayEnd(p),EndSession()),
      control(m,p==Complete() || p==SaveFailed(),Save()),control(m,p==SelfJudging(),Judge(true)),control(m,p==SelfJudging(),Judge(false)),
      feedback(m),due,expiry,warn,stats,bar)
  }.ensuring(v=>v.screen==m.screen && v.language==m.language &&
    v.metrics.attempts>=0 && v.metrics.percent>=0 && v.metrics.percent<=100 && v.metrics.meanMs>=0 &&
    v.progress.from>=0 && v.progress.until>=v.progress.from &&
    v.start.enabled==(m.screen==Catalogue() && anySelected(m.choices)) &&
    v.expiry==Ui(m.epoch,m.revision,Expire()) && v.deadline>= -1 &&
    v.start.message==Ui(m.epoch,m.revision,Start()) && v.submit.message==Ui(m.epoch,m.revision,Submit()) &&
    v.continue.message==Ui(m.epoch,m.revision,Continue()) && v.end.message==Ui(m.epoch,m.revision,EndSession()) &&
    v.save.message==Ui(m.epoch,m.revision,Save()) && v.yes.message==Ui(m.epoch,m.revision,Judge(true)) && v.no.message==Ui(m.epoch,m.revision,Judge(false)) &&
    v.refresh.message==Ui(m.epoch,m.revision,Refresh()) && v.refresh.enabled==mayLeave(m) &&
    (m.screen match {
      case Active(r) => v.end.enabled==mayEnd(r.state.base.phase) &&
        v.continue.enabled==(r.state.base.phase==Showing() || isReviewing(r.state.base.phase)) &&
        v.save.enabled==(r.state.base.phase==Complete() || r.state.base.phase==SaveFailed()) &&
        v.yes.enabled==(r.state.base.phase==SelfJudging()) && v.no.enabled==v.yes.enabled
      case _ => !v.end.enabled && !v.continue.enabled && !v.save.enabled && !v.yes.enabled && !v.no.enabled
    }) &&
    (v.submit.enabled==(m.screen match {case Active(r)=>r.state.base.phase==Answering();case _=>false})))
}
