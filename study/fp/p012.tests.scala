// p012 채점: 제출한 step, run을 이 파일과 함께 실행한다. Game은 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p012.tests.scala

case class Game(hp: Int, floor: Int)

@main def p012Tests(): Unit =
  val g = Game(10, 3)
  val rnd = scala.util.Random(12)
  val words = Vector("down", "rest", "look", "dance", "", "Down", "rest ")
  val seq = List.fill(60)(words(rnd.nextInt(words.size)))
  lazy val ref = seq.foldLeft((Game(5, 1), List.empty[String])) { case ((s, out), w) =>
    val (s2, o) = step(s, w)
    (s2, out ++ o)
  }

  val cases: List[(String, () => Boolean)] = List(
    "step down: floor + 1, says floor"        -> (() => step(g, "down") == (Game(10, 4), List("floor 4"))),
    "step rest: hp + 3, says hp"              -> (() => step(g, "rest") == (Game(13, 3), List("hp 13"))),
    "step rest: capped at 20"                 -> (() => step(Game(19, 1), "rest") == (Game(20, 1), List("hp 20")) && step(Game(18, 1), "rest")._1.hp == 20),
    "step rest: already full"                 -> (() => step(Game(20, 2), "rest") == (Game(20, 2), List("hp 20"))),
    "step look: unchanged, two lines"         -> (() => step(g, "look") == (g, List("floor 3", "hp 10"))),
    "step other: unchanged, ?"                -> (() => step(g, "dance") == (g, List("?"))),
    "step: input compared exactly"            -> (() => List("", "Down", "rest ", " look").forall(w => step(g, w) == (g, List("?")))),
    "step: same input, same result"           -> (() => step(g, "down") == step(g, "down") && step(g, "rest") == step(g, "rest")),
    "run: no inputs"                          -> (() => run(g, Nil) == (g, Nil)),
    "run: state carries over"                 -> (() => run(Game(10, 1), List("rest", "look")) == (Game(13, 1), List("hp 13", "floor 1", "hp 13"))),
    "run: floors accumulate"                  -> (() => run(Game(10, 1), List("down", "down", "down"))._1 == Game(10, 4)),
    "run: outputs in order, ? included"       -> (() => run(Game(1, 1), List("dance", "down", "rest")) == (Game(4, 2), List("?", "floor 2", "hp 4"))),
    "run: cap applies across steps"           -> (() => run(Game(15, 1), List("rest", "rest", "rest", "look")) == (Game(20, 1), List("hp 18", "hp 20", "hp 20", "floor 1", "hp 20"))),
    "run: equals stepping one by one (random)" -> (() => run(Game(5, 1), seq) == ref)
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
