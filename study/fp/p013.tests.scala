//> using javaOpt -Xmx256m
// p013 채점: 제출한 unfoldL, floorsFrom, firstAtLeast를 이 파일과 함께 실행한다.
// scala-cli run project.scala <answer>.scala p013.tests.scala

import java.util.concurrent.atomic.AtomicReference

@main def p013Tests(): Unit =
  // 무한 입력에서 끝나지 않는 답이 채점 전체를 멈추지 못하게 한다.
  var hung = false // 한 번 멈췄으면 더 띄우지 않는다
  def timed(ms: Long)(body: => Boolean): Boolean =
    if hung then false
    else
      val out = AtomicReference[Boolean](false)
      val t = Thread(() => out.set(try body catch case _: Throwable => false))
      t.setDaemon(true)
      t.start()
      t.join(ms)
      if t.isAlive then hung = true
      out.get

  // 1000 미만이면 s, s+1, ... 을 내는 유한한 f. 부른 횟수를 센다.
  def counted(calls: Array[Int])(s: Int): Option[(Int, Int)] =
    calls(0) += 1
    if s >= 1000 then None else Some((s, s + 1))

  val cases: List[(String, () => Boolean)] = List(
    "unfoldL: counts down until None"        -> (() => unfoldL(3)(s => if s == 0 then None else Some((s, s - 1))).toList == List(3, 2, 1)),
    "unfoldL: None at once -> empty"         -> (() => unfoldL(0)(_ => None: Option[(Int, Int)]).isEmpty),
    "unfoldL: state is threaded (pairs)"     -> (() =>
      unfoldL((0, 1)) { case (a, b) => if a > 50 then None else Some((a, (b, a + b))) }.toList
        == List(0, 1, 1, 2, 3, 5, 8, 13, 21, 34)),
    "unfoldL: element type differs from state" -> (() => unfoldL("abc")(s => if s.isEmpty then None else Some((s.length, s.tail))).toList == List(3, 2, 1)),
    "unfoldL: building calls f at most once"  -> (() => { val c = Array(0); val xs = unfoldL(0)(counted(c)); c(0) <= 1 && xs.nonEmpty }),
    "unfoldL: head costs one call in all"    -> (() => { val c = Array(0); val xs = unfoldL(0)(counted(c)); xs.head == 0 && c(0) == 1 }),
    "unfoldL: take(3) calls f 3 times"       -> (() => { val c = Array(0); val xs = unfoldL(0)(counted(c)); xs.take(3).toList == List(0, 1, 2) && c(0) == 3 }),
    "unfoldL: forced prefix is remembered"   -> (() => { val c = Array(0); val xs = unfoldL(0)(counted(c)); xs.take(3).toList; xs.take(3).toList; xs(1); c(0) == 3 }),
    "unfoldL: 200000 elements, no overflow"  -> (() => timed(5000)(unfoldL(1)(s => if s > 200000 then None else Some((s, s + 1))).foldLeft(0L)(_ + _) == 20000100000L)),
    "unfoldL: infinite f, take(5)"           -> (() => timed(2000)(unfoldL(1)(s => Some((s * 2, s + 1))).take(5).toList == List(2, 4, 6, 8, 10))),
    "floorsFrom: 3, 4, 5, 6"                 -> (() => timed(2000)(floorsFrom(3).take(4).toList == List(3, 4, 5, 6))),
    "floorsFrom: negative start"             -> (() => timed(2000)(floorsFrom(-2).take(4).toList == List(-2, -1, 0, 1))),
    "floorsFrom: deep index"                 -> (() => timed(2000)(floorsFrom(1)(999) == 1000 && floorsFrom(7).head == 7)),
    "floorsFrom: no overflow before the end" -> (() => timed(2000)(floorsFrom(Int.MaxValue - 1).take(2).toList == List(Int.MaxValue - 1, Int.MaxValue))),
    "firstAtLeast: finds the position"       -> (() => firstAtLeast(5, LazyList(1, 3, 5, 7)) == 2),
    "firstAtLeast: first element"            -> (() => firstAtLeast(1, LazyList(4, 2, 9)) == 0 && firstAtLeast(-5, LazyList(4)) == 0),
    "firstAtLeast: first match, not last"    -> (() => firstAtLeast(5, LazyList(1, 9, 5, 7, 9)) == 1),
    "firstAtLeast: none -> -1"               -> (() => firstAtLeast(10, LazyList(1, 3, 5, 7)) == -1 && firstAtLeast(1, LazyList.empty) == -1),
    "firstAtLeast: stops at the match"       -> (() => {
      var calls = 0
      val xs = LazyList.range(0, 1000).map { n => calls += 1; n }
      firstAtLeast(3, xs) == 3 && calls == 4
    }),
    "firstAtLeast: 1000000 elements"         -> (() => firstAtLeast(999999, LazyList.range(0, 1000000)) == 999999),
    "floorsFrom + firstAtLeast together"     -> (() => timed(2000)(firstAtLeast(10, floorsFrom(1).takeWhile(_ <= 20)) == 9))
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
  sys.exit(0)
