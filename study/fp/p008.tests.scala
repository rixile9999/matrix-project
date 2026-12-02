// p008 채점: 제출한 bind, mapE, plan을 이 파일과 함께 실행한다. parseTarget, hpOf, requireAlive는 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p008.tests.scala

val calls = scala.collection.mutable.ListBuffer[String]()
val hpTable = Map(1 -> 12, 2 -> 5, 3 -> 0, 4 -> 3)

def parseTarget(s: String): Either[String, Int] =
  calls += "parse"
  s.trim.toIntOption match
    case Some(n) if n > 0 => Right(n)
    case _                => Left(s"bad target: ${s.trim}")

def hpOf(id: Int): Either[String, Int] =
  calls += "hp"
  hpTable.get(id) match
    case Some(hp) => Right(hp)
    case None     => Left(s"no such foe: $id")

def requireAlive(hp: Int): Either[String, Int] =
  calls += "alive"
  if hp > 0 then Right(hp) else Left("already dead")

@main def p008Tests(): Unit =
  def traced(line: String): (Either[String, Int], List[String]) =
    calls.clear()
    val r = plan(line)
    (r, calls.toList)

  val cases: List[(String, () => Boolean)] = List(
    "[1] bind: Right goes into f"            -> (() => bind(Right(3): Either[String, Int])(n => Right(n * 2)) == Right(6)),
    "[1] bind: f may fail"                   -> (() => bind(Right(3): Either[String, Int])(n => Left(s"no $n")) == Left("no 3")),
    "[1] bind: Left stays, f not called"     -> (() => {
      var called = 0
      val r = bind(Left("boom"): Either[String, Int])(n => { called += 1; Right(n) })
      r == Left("boom") && called == 0
    }),
    "[1] bind: works for any error type"     -> (() => bind(Left(7): Either[Int, String])(s => Right(s.length)) == Left(7)),
    "[2] mapE: Right is mapped"              -> (() => mapE(Right(4): Either[String, Int])(_ + 1) == Right(5)),
    "[2] mapE: type may change"              -> (() => mapE(Right("orc"): Either[String, String])(_.length) == Right(3)),
    "[2] mapE: Left stays, f not called"     -> (() => {
      var called = 0
      val r = mapE(Left("boom"): Either[String, Int])(n => { called += 1; n })
      r == Left("boom") && called == 0
    }),
    "[3] plan: hp - 5"                       -> (() => traced("1")._1 == Right(7)),
    "[3] plan: trims the line"               -> (() => traced("  1 ")._1 == Right(7)),
    "[3] plan: floor at 0 (hp 5)"            -> (() => traced("2")._1 == Right(0)),
    "[3] plan: floor at 0 (hp 3)"            -> (() => traced("4")._1 == Right(0)),
    "[3] plan: bad target"                   -> (() => traced("x")._1 == Left("bad target: x")),
    "[3] plan: no such foe"                  -> (() => traced("9")._1 == Left("no such foe: 9")),
    "[3] plan: already dead"                 -> (() => traced("3")._1 == Left("already dead")),
    "[4] success calls each step once"       -> (() => traced("1")._2 == List("parse", "hp", "alive")),
    "[4] bad target stops after parse"       -> (() => traced("x")._2 == List("parse")),
    "[4] no such foe stops after hp"         -> (() => traced("9")._2 == List("parse", "hp")),
    "[4] dead foe calls all three once"      -> (() => traced("3")._2 == List("parse", "hp", "alive"))
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
