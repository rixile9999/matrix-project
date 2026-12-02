package study

import java.io.{File, PrintWriter}
import java.time.Instant
import scala.collection.mutable
import Core.*
import Tea.*

/**
 * `--wire <dir>`: the request bodies a browser would send for the generated sessions, built from `Wire.attempts` and the same
 * decision (`ProgressRules.due`) the browser uses, plus the card sets those bodies refer to. The JSON text is made here (test side).
 */
final class Dump(dir: File) {
  private final class Session(val id: String, val infos: Map[BigInt, Wire.CardInfo]) {
    var seq = 0
    var persisted: Option[SaveData] = None
  }
  private val sets = mutable.LinkedHashMap[String, List[(Int, BigInt)]]()   // set id -> (card number, lines)
  private val bodies = mutable.ArrayBuffer[String]()
  private var session: Option[Session] = None
  private var count = 0

  private def string(s: String): String = {
    val out = new StringBuilder("\"")
    s.foreach {
      case '"' => out ++= "\\\""
      case '\\' => out ++= "\\\\"
      case '\n' => out ++= "\\n"
      case '\r' => out ++= "\\r"
      case '\t' => out ++= "\\t"
      case c if c < ' ' => out ++= f"\\u${c.toInt}%04x"
      case c => out += c
    }
    out += '"'
    out.toString
  }
  private def number(n: BigDecimal): String = if (n.isWhole) n.toBigInt.toString else n.bigDecimal.stripTrailingZeros.toPlainString
  // The walks' clock starts near zero; bodies carry dates of today.
  private val epoch = 1767225600000L
  private def iso(ms: BigInt): String = Instant.ofEpochMilli(epoch + ms.toLong).toString
  private def attempt(a: Wire.Attempt): String =
    s"""{"card":${string(a.card)},"ok":${a.ok},"judge":${string(a.judge)},"auto":${a.auto},"changed":${a.changed},"answer":${string(a.answer)},""" +
    s""""reason":${string(a.reason)},"ms":${a.ms},"shownMs":${a.shownMs},"over":${a.over}}"""
  private def attempts(s: Session, h: History): String = Wire.attempts(h, s.infos).map(attempt).mkString("[", ",", "]")

  private def uuid(walk: Int): String = {
    val rng = new Rng(walk.toLong * 7919L + count)
    val hex = (0 until 32).map(_ => "0123456789abcdef"(rng.int(16))).mkString
    s"${hex.take(8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.drop(20)}"
  }

  private def start(walk: Int, r: Tea.Run): Session = {
    count += 1
    val numbers = mutable.Map[BigInt, Int]()
    def go(d: Deck, acc: Map[BigInt, Wire.CardInfo]): Map[BigInt, Wire.CardInfo] = d match {
      case Empty() => acc
      case More(c, t) =>
        val set = s"w$walk/g${c.group}"
        val n = numbers.getOrElse(c.group, 0) + 1
        numbers(c.group) = n
        sets(set) = sets.getOrElse(set, Nil) :+ ((n, c.lines))
        go(t, acc + (c.id -> Wire.CardInfo(s"$set.$n", c.target == 1, c.lines)))
    }
    new Session(uuid(walk), go(r.state.base.deck, Map.empty))
  }

  /** One step of walk `walk`: the model before, the transition the walk got, and the clock. */
  def step(walk: Int, before: Model, t: Transition, at: BigInt): Unit = {
    val after = t.model
    (before.screen, after.screen) match {
      case (Active(_), Active(_)) => ()
      case (_, Active(r)) => session = Some(start(walk, r))
      case _ => ()
    }
    for (s <- session; r <- Properties.activeRun(after)) {
      if (ProgressRules.due(ProgressRules.historyOf(before), ProgressRules.historyOf(after))) {
        s.seq += 1
        val h = r.state.base.history
        bodies += s"""{"session":"${s.id}","kind":"progress","body":{"sessionId":"${s.id}","seq":${s.seq},"startedAt":"${iso(r.started)}","at":"${iso(at)}",""" +
          s""""secPerLine":${number(BigDecimal(r.state.base.speed.toLong) / 1000)},"attempts":${attempts(s, h)}}}"""
      }
      t.effect match { case Persist(_, _, _, data) => s.persisted = Some(data); case _ => () }
      val doneNow = r.state.base.phase == Done() && !Properties.activeRun(before).exists(_.state.base.phase == Done())
      for (data <- s.persisted if doneNow) {
        bodies += s"""{"session":"${s.id}","kind":"final","body":{"sessionId":"${s.id}","startedAt":"${iso(data.started)}","endedAt":"${iso(data.ended)}",""" +
          s""""secPerLine":${number(BigDecimal(data.speed.toLong) / 1000)},"attempts":${attempts(s, data.history)}}}"""
      }
    }
  }

  def close(): Unit = {
    dir.mkdirs()
    val out = new PrintWriter(new File(dir, "bodies.jsonl"))
    bodies.foreach(out.println)
    out.close()
    def cards(numbers: List[(Int, BigInt)]): String = numbers.map { (n, lines) =>
      val code = (1 to lines.toInt).map(i => s"val x${n}_$i = $i").mkString("\n")
      s"""{"n":$n,"title":${string(s"Card $n")},"prompt":${string("Write it.")},"code":${string(code)}}"""
    }.mkString("[", ",", "]")
    val json = sets.map { (id, numbers) => s"""{"id":${string(id)},"cards":${cards(numbers)}}""" }.mkString("[\n", ",\n", "\n]\n")
    val setsOut = new PrintWriter(new File(dir, "sets.json"))
    setsOut.print(json)
    setsOut.close()
  }
}
