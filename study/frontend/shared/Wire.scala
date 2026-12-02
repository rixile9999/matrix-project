package study

import Core.*

/** The attempts of a request body, decided here and nowhere else; plain Scala shared by the browser and the property runs (not in the Stainless list). */
object Wire {
  case class CardInfo(id: String, review: Boolean, lines: BigInt)          // id = "<set id>.<n>"
  case class Attempt(card: String, ok: Int, judge: String, auto: Boolean, answer: String, reason: String,
                     ms: BigInt, shownMs: BigInt, over: Boolean, changed: Boolean)
  private val judges = Vector("auto", "agent", "self")
  /** Oldest first. A review card is over its limit when the answer took more than ten seconds a line. */
  def attempts(h: History, card: BigInt => CardInfo): List[Attempt] = {
    @annotation.tailrec def go(h: History, acc: List[Attempt]): List[Attempt] = h match {
      case End() => acc
      case Entry(a, rest) =>
        val c = card(a.card)
        go(rest, Attempt(c.id, if (a.ok) 1 else 0, judges(a.judge), a.judge == 0, a.answer, a.reason, a.ms, a.shown,
          c.review && a.ms > c.lines * 10000, a.changed) :: acc)
    }
    go(h, Nil)
  }
}
