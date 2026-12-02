package study

import Core.*

/** Plain pure decision of the screen: whether the server is to hear of the attempts of the running session. Covered by the progress check in browser.test.mjs; not proved. */
object ProgressRules {
  def historyOf(m: Tea.Model): Option[History] = m.screen match {
    case Tea.Active(r)=>Some(r.state.base.history)
    case _=>None
  }
  /** A snapshot is due when a session is running, it has an attempt, and its attempts differ from those before the event (no session counts as none). */
  def due(before: Option[History], after: Option[History]): Boolean = after match {
    case Some(h)=>h!=End() && h!=before.getOrElse(End())
    case None=>false
  }
}
