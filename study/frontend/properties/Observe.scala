package study

import Core.*
import Tea.*

/** What the learner can observe of a model, printed one line per step by `--trace`; the same line before and after a refactor means nothing observable changed. */
object Observe {
  def review(r: Tea.Run): Boolean = isReviewing(r.state.base.phase)
  def pick(r: Tea.Run): Boolean = r.state.base.phase match { case Reviewing(p) => p; case _ => false }
  def stageNo(c: Card): Int = c.stage match { case Unseen() => 0; case MustShow() => 1; case Waiting() => 2; case Learned() => 3 }

  private def screenName(m: Model): String = m.screen match {
    case Catalogue() => "catalogue"
    case LoadingCatalogue() => "loading-catalogue"
    case CatalogueFailed() => "catalogue-failed"
    case LoadingSession() => "loading-session"
    case SessionFailed(bad) => s"session-failed($bad)"
    case EmptySession() => "empty"
    case Active(r) => r.state.base.phase match {
      case Ready() => "ready"
      case Showing() => "show"
      case Reviewing(_) => "review"
      case Answering() => "answering"
      case Grading() => "grading"
      case SelfJudging() => "self-judging"
      case Complete() => "complete"
      case Saving() => "saving"
      case SaveFailed() => "save-failed"
      case Done() => "done"
    }
  }

  private def cards(d: Deck): String = d match {
    case Empty() => ""
    case More(c, t) => s"(${c.id},${c.correct},${stageNo(c)},${c.ready})" + cards(t)
  }
  private def attempts(h: History): String = h match {
    case End() => ""
    case Entry(a, t) => attempts(t) + s"(${a.card},${a.ok},${a.judge},${a.changed})"
  }
  private def enabled(v: View): String =
    List("start" -> v.start, "refresh" -> v.refresh, "submit" -> v.submit, "continue" -> v.continue, "end" -> v.end, "save" -> v.save,
      "yes" -> v.yes, "no" -> v.no).filter(_._2.enabled).map(_._1).mkString(",")

  def message(m: Msg): String = m match {
    case SessionLoaded(e, d, s) => s"SessionLoaded($e,${cards(d)},$s)"
    case other => other.toString
  }

  def line(walk: Int, step: Int, at: BigInt, msg: String, m: Model): String = {
    val v = Tea.present(m)
    val fb = v.feedback match {
      case Verdict(card, serial, _, original, ok, reason, held, yes, no) => s"($card,$serial,$original,$ok,$reason,$held,${yes.enabled},${no.enabled})"
      case NoFeedback() => "none"
    }
    val body = m.screen match {
      case Active(r) =>
        val b = r.state.base
        s"card=${b.active} pick=${pick(r)} quit=${r.quitAsked} draft=${r.draft} attempts=[${attempts(b.history)}] cards=[${cards(b.deck)}]"
      case _ => ""
    }
    s"w$walk s$step at=$at msg=$msg | ${screenName(m)} ctl=[${enabled(v)}] dl=${v.deadline} fb=$fb $body"
  }
}
