package study
import Tea.*
import Core.*

/** Universal obligations over the actual application, not an abstract copy. */
object TeaLaws {
  def staleUiCannotExecute(m: Model, epoch: BigInt, revision: BigInt, action: Action, at: BigInt): Boolean = {
    require(Tea.valid(m) && at>=0 && (epoch!=m.epoch || revision!=m.revision))
    Tea.update(m,Ui(epoch,revision,action),at)==Transition(m,NothingToDo())
  }.ensuring((result: Boolean)=>result)

  def rejectedResponsesCannotExecute(m: Model, msg: Msg, at: BigInt): Boolean = {
    require(Tea.valid(m) && at>=0 && !accepts(m,msg))
    Tea.update(m,msg,at)==Transition(m,NothingToDo())
  }.ensuring((result: Boolean)=>result)

  def allIssuedEffectsMatchState(m: Model, msg: Msg, at: BigInt): Boolean = {
    require(Tea.valid(m) && at>=0)
    effectValid(Tea.update(m,msg,at))
  }.ensuring((result: Boolean)=>result)

  def duplicateSubmitCannotIssueGrading(m: Model, r: Run, at: BigInt): Boolean = {
    require(Tea.valid(m) && m.screen==Active(r) && r.state.base.phase==Grading() && at>=0)
    Tea.update(m,Ui(m.epoch,m.revision,Submit()),at)==Transition(m,NothingToDo())
  }.ensuring((result: Boolean)=>result)

  def duplicateSaveCannotIssuePersistence(m: Model, r: Run, at: BigInt): Boolean = {
    require(Tea.valid(m) && m.screen==Active(r) && r.state.base.phase==Saving() && at>=0)
    Tea.update(m,Ui(m.epoch,m.revision,Save()),at)==Transition(m,NothingToDo())
  }.ensuring((result: Boolean)=>result)

  def languagePreservesSession(m: Model, at: BigInt): Boolean = {
    require(Tea.valid(m) && at>=0)
    Tea.update(m,Ui(m.epoch,m.revision,ChangeLanguage()),at).model.screen==m.screen
  }.ensuring((result: Boolean)=>result)

  def retryPayloadIsFrozen(r: Run, data: SaveData, later: BigInt): Boolean = {
    require(runValid(r) && snapshotValid(data) && later>=0)
    freeze(r.copy(snapshot=data),later)==data
  }.ensuring((result: Boolean)=>result)

  def correctionButtonsTargetDisplayedAttempt(m: Model): Boolean = {
    require(Tea.valid(m))
    feedback(m) match {
      case Verdict(_,serial,_,_,ok,_,_,yes,no) =>
        yes.message==Ui(m.epoch,m.revision,Correct(serial,true)) &&
        no.message==Ui(m.epoch,m.revision,Correct(serial,false)) && yes.enabled == !ok && no.enabled==ok
      case NoFeedback()=>true
    }
  }.ensuring((result: Boolean)=>result)

  def emptySelectionCannotEnableStart(m: Model): Boolean = {
    require(Tea.valid(m) && !anySelected(m.choices))
    !present(m).start.enabled
  }.ensuring((result: Boolean)=>result)
}
