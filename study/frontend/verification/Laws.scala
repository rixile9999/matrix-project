package study
import Core.*

/** Universal laws over arbitrary valid inputs, checked by Stainless, not sampled tests. */
object Laws {
  def duplicateGrade(s: State, serial: BigInt, result: Int, judge: Int, reason: String, at: BigInt): Boolean = {
    require(valid(s) && result >= 0 && result <= 1 && judge >= 0 && judge <= 1 && at >= 0)
    val once = grade(s, serial, result, judge, reason, at)
    grade(once, serial, result, judge, reason, at) == once
  }.ensuring((result: Boolean) => result)

  def correctionPreservesAttemptCount(s: State, serial: BigInt, ok: Boolean, at: BigInt): Boolean = {
    require(valid(s) && at >= 0)
    count(correct(s, serial, ok, at).base.history) == count(s.base.history)
  }.ensuring((result: Boolean) => result)

  def correctionIsIdempotent(s: State, serial: BigInt, ok: Boolean, at: BigInt, later: BigInt): Boolean = {
    require(valid(s) && at >= 0 && later >= 0)
    val once = correct(s, serial, ok, at)
    correct(once, serial, ok, later) == once
  }.ensuring((result: Boolean) => result)

  def committedVerdictCannotChange(s: State, serial: BigInt, ok: Boolean, at: BigInt): Boolean = {
    require(valid(s) && at >= 0 && !isReviewing(s.base.phase))
    val locked = commit(s)
    correct(locked, serial, ok, at) == locked
  }.ensuring((result: Boolean) => result)

  def staleCorrectionIsIgnored(s: State, serial: BigInt, ok: Boolean, at: BigInt): Boolean = {
    require(valid(s) && at >= 0 && (s.undo match {
      case CanUndo(before, _, _, _, _) => before.serial != serial
      case NoUndo() => true
    }))
    correct(s, serial, ok, at) == s
  }.ensuring((result: Boolean) => result)

  def savingPreservesHistory(s: State): Boolean = {
    require(valid(s))
    save(s).base.history == s.base.history
  }.ensuring((result: Boolean) => result)
}
