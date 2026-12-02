package study

import scala.collection.mutable
import Core.*
import Tea.*

/**
 * Drives generated sessions and feeds every reached model to `SpecProperties.all`.
 * Exit code 1 when a property is violated or throws, when one never applied, when `Tea.update` throws on a reachable state
 * (a failed `require` or `ensuring`), or when a situation the generator is meant to reach never occurred.
 */
object Properties {
  final class Stat { var applied = 0L; var held = 0L; var violated = 0L; var first = "" }

  def activeRun(m: Model): Option[Tea.Run] = m.screen match { case Active(r) => Some(r); case _ => None }
  def heldNow(m: Model): Boolean = activeRun(m).exists(Observe.review)
  def phaseOf(m: Model): Option[Phase] = activeRun(m).map(_.state.base.phase)

  /** Situations the rules speak about, recognised from one step; the run counts them to show the generator reaches them. */
  val situations = List("review screen reached", "pick changed", "verdict flipped after an automatic advance", "verdict changed back",
    "filler asked", "learned card missed", "agent unavailable", "continue with a pick", "session ended early", "session completed", "session saved",
    "save failed", "message ignored (stale, duplicate, misfit)")

  def seen(before: Model, msg: Msg, after: Model): List[String] = {
    val out = mutable.ListBuffer[String]()
    val h0 = heldNow(before); val h1 = heldNow(after)
    if (!h0 && h1) out += "review screen reached"
    for (a <- activeRun(before); b <- activeRun(after) if h0 && h1 && Observe.pick(a) != Observe.pick(b)) out += "pick changed"
    msg match {
      case Ui(_, _, Correct(_, false)) if !h0 && h1 => out += "verdict flipped after an automatic advance"
      case Ui(_, _, Continue()) if h0 && activeRun(before).exists(Observe.pick) => out += "continue with a pick"
      case _ => ()
    }
    for (a <- activeRun(before); b <- activeRun(after)) (a.state.base.history, b.state.base.history) match {
      case (Entry(x, _), Entry(y, _)) if x.changed && !y.changed && x.serial == y.serial => out += "verdict changed back"
      case _ => ()
    }
    for (b <- activeRun(after); a <- activeRun(before)) {
      val p0 = a.state.base.phase; val p1 = b.state.base.phase
      if (p1 == Answering() && p0 != Answering() && Observe.stageNo(get(b.state.base.deck, b.state.base.active)) == 3) out += "filler asked"
      if (!h0 && h1) b.state.undo match {
        case CanUndo(pre, _, _, _, _) if Observe.stageNo(get(pre.deck, pre.active)) == 3 => out += "learned card missed"
        case _ => ()
      }
      if (p1 == SelfJudging() && p0 != SelfJudging()) out += "agent unavailable"
      if (p1 == Complete() && p0 != Complete()) out += (if (unfinished(b.state.base.deck)) "session ended early" else "session completed")
      if (p1 == Done() && p0 != Done()) out += "session saved"
      if (p1 == SaveFailed() && p0 != SaveFailed()) out += "save failed"
    }
    if (before == after) out += "message ignored (stale, duplicate, misfit)"
    out.toList
  }

  def describe(e: Event): String = {
    val text = e.msg.toString
    s"  at=${e.at} ${if (text.length > 400) text.take(400) + "…" else text}"
  }

  def main(args: Array[String]): Unit = {
    def arg(name: String): Option[String] = args.indexOf(name) match { case -1 => None; case i => Some(args(i + 1)) }
    val walks = arg("--walks").map(_.toInt).getOrElse(2000)
    val seed = arg("--seed").map(_.toLong).getOrElse(1L)
    val only = arg("--only").map(_.toInt)
    val limit = arg("--limit").map(_.toInt).getOrElse(400)
    val dump = arg("--wire").map(d => new Dump(new java.io.File(d)))
    val trace = arg("--trace").map(f => new java.io.PrintWriter(new java.io.File(f)))
    val props = SpecProperties.all
    val stats = props.map(p => p._1 -> new Stat).toMap
    val coverage = mutable.LinkedHashMap[String, Long](situations.map(_ -> 0L)*)
    var steps = 0L
    var failures = 0
    val started = System.nanoTime()

    def report(title: String, index: Int, w: Walk, step: Int): Unit = {
      println(s"$title\n  replay: node frontend/properties.mjs --seed $seed --only $index   (walk $index, step $step; the last messages before it)")
      w.events.take(step + 1).takeRight(30).foreach(e => println(describe(e)))
    }

    def check(index: Int, w: Walk, step: Int): Unit =
      for ((name, f) <- props) {
        val st = stats(name)
        val result = try f(w.model, w.at) catch { case e: Throwable => st.violated += 1; failures += 1; if (st.first.isEmpty) { st.first = "threw"; report(s"VIOLATED: $name (threw ${e})", index, w, step) }; None }
        result.foreach { ok =>
          st.applied += 1
          if (ok) st.held += 1
          else { st.violated += 1; failures += 1; if (st.first.isEmpty) { st.first = "false"; report(s"VIOLATED: $name", index, w, step) } }
        }
      }

    var index = 0
    var updateFailures = 0
    while (index < walks) {
      val i = if (only.isDefined) only.get else index
      val w = new Walk(new Rng(seed * 1000003L + i).next(), limit)
      check(i, w, -1)
      trace.foreach(_.println(Observe.line(i, -1, w.at, "-", w.model)))
      var broken = false
      while (!w.done && !broken) {
        val before = w.model
        val msg = w.next()
        try {
          val t = Tea.update(before, msg, w.at)
          dump.foreach(_.step(i, before, t, w.at))
          w.accept(msg, t)
          steps += 1
          for (s <- seen(before, msg, w.model)) coverage(s) += 1
          trace.foreach(_.println(Observe.line(i, w.events.size - 1, w.at, Observe.message(msg), w.model)))
          check(i, w, w.events.size - 1)
        } catch {
          case e: Throwable =>
            broken = true; updateFailures += 1
            trace.foreach(_.println(s"w$i THREW $e"))
            if (updateFailures <= 3) { w.events += Event(w.at, msg); report(s"UPDATE THREW on a reachable state: $e", i, w, w.events.size - 1) }
        }
        if (only.isDefined) println(describe(w.events.last))
      }
      index += 1
      if (only.isDefined) index = walks
    }

    trace.foreach(_.close())
    dump.foreach(_.close())
    val seconds = (System.nanoTime() - started) / 1e9
    println(f"\n$walks%d walks, $steps%d steps, seed $seed, $seconds%.1f s")
    println("\nproperty applied / held")
    for ((name, _) <- props) { val st = stats(name); println(f"  ${st.applied}%8d ${st.held}%8d  $name") }
    println("\nsituations reached")
    for ((name, n) <- coverage) println(f"  $n%8d  $name")
    val never = props.filter(p => stats(p._1).applied == 0).map(_._1)
    val unreached = coverage.collect { case (k, 0L) => k }.toList
    val violated = props.filter(p => stats(p._1).violated > 0).map(_._1)
    violated.foreach(n => println(s"violated: $n"))
    never.foreach(n => println(s"NEVER APPLIED: $n"))
    unreached.foreach(n => println(s"NEVER REACHED: $n"))
    if (updateFailures > 0) println(s"update threw in $updateFailures walk(s)")
    if (only.isEmpty && (never.nonEmpty || unreached.nonEmpty) || violated.nonEmpty || updateFailures > 0) sys.exit(1)
  }
}
