package study

import scala.collection.mutable.ArrayBuffer
import Core.*
import Tea.*

/** Small seeded generator (SplitMix64); no dependency, same numbers on every run of a seed. */
final class Rng(start: Long) {
  private var s = start
  def next(): Long = {
    s += 0x9E3779B97F4A7C15L
    var z = s
    z = (z ^ (z >>> 30)) * 0xBF58476D1CE4E5B9L
    z = (z ^ (z >>> 27)) * 0x94D049BB133111EBL
    z ^ (z >>> 31)
  }
  def int(n: Int): Int = ((next() >>> 1) % n).toInt
  def chance(p: Double): Boolean = (next() >>> 11).toDouble / (1L << 53).toDouble < p
  def pick[A](xs: Seq[A]): A = xs(int(xs.size))
  /** Index drawn with the given weights. */
  def weighted(weights: Seq[Int]): Int = {
    var n = int(weights.sum)
    weights.indices.find { i => n -= weights(i); n < 0 }.getOrElse(weights.size - 1)
  }
}

final case class Event(at: BigInt, msg: Msg)

/**
 * One session driven only through `Tea.update` from `Tea.initial`. The walk plays the learner (clicks, typing, ending the session),
 * the environment (catalogue, deck, grader and store answers, a clock that passes deadlines or not) and noise (stale, duplicate and
 * misfit messages). Everything it knows about the model it reads from `Tea.present`, as the screen does.
 */
final class Walk(seed: Long, val limit: Int) {
  val rng = new Rng(seed)
  var model: Model = Tea.initial(if (rng.chance(0.5)) English() else Korean())
  var at: BigInt = BigInt(1000000)
  val events = ArrayBuffer[Event]()
  private val inbox = ArrayBuffer[Msg]()      // answers of the environment not delivered yet
  private val delivered = ArrayBuffer[Msg]()  // answers already delivered, kept to be delivered again
  private val sent = ArrayBuffer[Msg]()       // earlier UI messages, kept to be sent again (stale)
  private var finished = false
  /** Whether the message just produced is noise (stale, duplicate or misfit) and not a learner or environment step. */
  var noisy = false

  def done: Boolean = finished || events.size >= limit

  private val answers = Vector("", "val a = 1", "val b = 2", "x", "wrong", "  val a = 1 // c")

  def deck(): Deck = {
    val n = 1 + rng.int(6)
    val groups = if (rng.chance(0.5)) 1 else 2
    val mixed = rng.weighted(Seq(3, 2, 3)) // 0 all new, 1 all review, 2 mixed
    val cards = (0 until n).map { i =>
      val review = mixed == 1 || (mixed == 2 && rng.chance(0.5))
      val lines = BigInt(1 + rng.int(3))
      if (review) Card(BigInt(i), BigInt(rng.int(groups)), 1, 0, Waiting(), 1, 0, 0, lines)
      else Card(BigInt(i), BigInt(rng.int(groups)), 3, 0, Unseen(), 1, 0, 0, lines)
    }
    cards.foldRight[Deck](Empty())((c, tail) => More(c, tail))
  }

  private def choiceIds(c: Choices): List[String] = c match {
    case NoChoices() => Nil
    case Choice(id, _, tail) => id :: choiceIds(tail)
  }
  private def choices(): Choices =
    (1 to (1 + rng.int(3))).toList.foldRight[Choices](NoChoices())((i, tail) => Choice("set" + i, true, tail))

  /** The environment's answer to an effect, queued for later delivery. */
  private def answer(effect: Effect): Unit = effect match {
    case FetchCatalogue(epoch) =>
      inbox += (if (rng.chance(0.04)) CatalogueError(epoch) else CatalogueLoaded(epoch, choices()))
    case FetchSession(epoch, _) =>
      inbox += (if (rng.chance(0.03)) SessionError(epoch, rng.chance(0.5))
        else SessionLoaded(epoch, if (rng.chance(0.02)) Empty() else deck(), BigInt(rng.pick(Seq(3000, 6000, 8000, 8000, 8000, 12000, 15000)))))
    case AskGrader(epoch, request, serial, _, _) =>
      val kind = rng.weighted(Seq(52, 36, 12)) // correct, incorrect, unavailable
      val judge = if (kind == 0 && rng.chance(0.6)) 0 else 1
      inbox += Graded(epoch, request, serial, if (kind == 0) 1 else if (kind == 1) 0 else 2, judge, "r" + rng.int(100))
    case Persist(epoch, request, serial, _) =>
      inbox += Stored(epoch, request, serial, !rng.chance(0.15))
    case _ => ()
  }

  def accept(msg: Msg, t: Transition): Unit = {
    events += Event(at, msg)
    model = t.model
    msg match { case u: Ui => sent += u; case _ => () }
    answer(t.effect)
    model.screen match {
      case Active(r) if r.state.base.phase == Done() => finished = true
      case _ => ()
    }
  }

  private def advanceClock(v: View): Unit = {
    val passes = v.deadline >= 0 && at < v.deadline && rng.chance(0.10)
    at = at + (if (passes) (v.deadline - at) + rng.int(300) else if (rng.chance(0.03)) BigInt(20000) else BigInt(30 + rng.int(1200)))
  }

  private def ui(a: Action): Msg = Ui(model.epoch, model.revision, a)

  def next(): Msg = {
    val v0 = Tea.present(model)
    advanceClock(v0)
    val v = Tea.present(model)
    val waiting = model.screen match {
      case LoadingCatalogue() | LoadingSession() => true
      case Active(r) => r.state.base.phase == Grading() || r.state.base.phase == Saving()
      case _ => false
    }
    noisy = false
    if (inbox.nonEmpty && rng.chance(if (waiting) 0.85 else 0.45)) {
      val m = inbox.remove(rng.int(inbox.size))
      delivered += m
      m
    } else if (rng.chance(if (waiting) 0.5 else 0.12)) noise(v)
    else learner(v)
  }

  private def verdictButton(v: View): Option[Msg] = v.feedback match {
    case Verdict(_, _, _, _, _, _, _, yes, no) =>
      val enabled = List(yes, no).filter(_.enabled)
      Some((if (enabled.nonEmpty && rng.chance(0.9)) rng.pick(enabled) else rng.pick(List(yes, no))).message)
    case NoFeedback() => None
  }

  private def learner(v: View): Msg = model.screen match {
    case Catalogue() =>
      val ids = choiceIds(model.choices)
      if (ids.isEmpty) v.refresh.message
      else if (v.start.enabled && rng.chance(0.8)) v.start.message
      else rng.int(3) match {
        case 0 => ui(Select(rng.pick(ids), rng.chance(0.5)))
        case 1 => ui(SelectAll(true))
        case _ => v.refresh.message
      }
    case LoadingCatalogue() | LoadingSession() => v.refresh.message
    case CatalogueFailed() | SessionFailed(_) | EmptySession() => v.refresh.message
    case Active(r) =>
      val due = v.deadline >= 0 && at >= v.deadline
      val end = if (r.quitAsked) 40 else 5
      val panel = verdictButton(v)
      def panelOr(fallback: => Msg, weight: Int): Msg = if (panel.isDefined && rng.chance(weight / 100.0)) panel.get else fallback
      r.state.base.phase match {
        case Showing() | Reviewing(_) =>
          if (due && rng.chance(0.8)) v.expiry
          else rng.weighted(Seq(55, 25, end)) match {
            case 0 => v.continue.message
            case 1 => panelOr(v.continue.message, 100)
            case _ => v.end.message
          }
        case Answering() =>
          rng.weighted(Seq(30, 45, 20, end)) match {
            case 0 => ui(Edit(rng.pick(answers)))
            case 1 => v.submit.message
            case 2 => panelOr(ui(Edit(rng.pick(answers))), 100)
            case _ => v.end.message
          }
        case SelfJudging() =>
          if (rng.chance(0.06)) v.end.message else if (rng.chance(0.6)) v.yes.message else v.no.message
        case Complete() | SaveFailed() =>
          if (due && rng.chance(0.5)) v.expiry
          else if (rng.chance(0.4)) panelOr(v.save.message, 100)
          else v.save.message
        case _ => noise(v)
      }
  }

  private def noise(v: View): Msg = {
    noisy = true
    val serial = model.screen match { case Active(r) => r.state.base.serial; case _ => BigInt(0) }
    rng.weighted(Seq(25, 15, 30, 15, 15)) match {
      case 0 if sent.nonEmpty => rng.pick(sent.toSeq)                                      // a stale click, replayed
      case 1 if events.nonEmpty => events.last.msg                                          // a duplicate of the last message
      case 2 =>                                                                             // a click that does not fit the phase
        ui(rng.pick(Seq[Action](Start(), Submit(), Continue(), Save(), Expire(), EndSession(), Judge(true), Judge(false),
          Correct(serial, true), Correct(serial, false), Correct(serial + 1, true), Correct(serial - 1, false), Select("set1", true), Refresh())))
      case 3 => Ui(model.epoch + rng.int(2), model.revision + 1 + rng.int(3), rng.pick(Seq[Action](Continue(), Submit(), Expire(), Save())))
      case _ =>                                                                             // an answer that is old or for another request
        if (delivered.nonEmpty && rng.chance(0.5)) rng.pick(delivered.toSeq)
        else rng.pick(Seq[Msg](Graded(model.epoch, BigInt(rng.int(8)), serial, 1, 1, "late"), Graded(model.epoch + 1, BigInt(1), serial, 0, 1, ""),
          Stored(model.epoch, BigInt(rng.int(8)), serial, true), Stored(model.epoch, BigInt(rng.int(8)), serial + 1, false),
          CatalogueError(model.epoch), SessionError(model.epoch, false)))
    }
  }
}
