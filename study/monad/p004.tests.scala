// p004 채점: 제출한 chain을 이 파일과 함께 실행한다.
// scala-cli run project.scala <answer>.scala p004.tests.scala

@main def p004Tests(): Unit =
  val parse: String => Either[String, Int] = s => s.toIntOption.toRight(s"not a number: $s")
  val recip: Int => Either[String, Double] = n => if n == 0 then Left("zero") else Right(1.0 / n)
  val half: Int => Either[String, Int] = n => if n % 2 == 0 then Right(n / 2) else Left(s"odd: $n")

  var calls = 0
  val counted: Int => Either[String, Double] = n => { calls += 1; recip(n) }
  val alwaysLeft: Int => Either[String, Int] = n => { calls += 1; Left("g failed") }
  val failFirst: String => Either[String, Int] = _ => Left("f failed")

  val cases: List[(String, () => Boolean)] = List(
    "both succeed: \"4\" -> Right(0.25)"      -> (() => chain(parse, recip)("4") == Right(0.25)),
    "second fails: \"0\" -> Left(\"zero\")"   -> (() => chain(parse, recip)("0") == Left("zero")),
    "first fails: \"x\" keeps its error"      -> (() => chain(parse, recip)("x") == Left("not a number: x")),
    "same types: half∘half 8 -> Right(2)"     -> (() => chain(half, half)(8) == Right(2)),
    "same types: half∘half 6 -> Left(\"odd: 3\")" -> (() => chain(half, half)(6) == Left("odd: 3")),
    "same types: half∘half 5 -> Left(\"odd: 5\")" -> (() => chain(half, half)(5) == Left("odd: 5")),
    "first error wins when both would fail"   -> (() => chain(failFirst, alwaysLeft)("a") == Left("f failed")),
    "g's own error is kept"                   -> (() => chain(parse, alwaysLeft)("1") == Left("g failed")),
    "g not called when f fails"               -> (() => { calls = 0; chain(parse, counted)("x"); calls == 0 }),
    "g not called when f fails (g would fail too)" -> (() => { calls = 0; chain(failFirst, alwaysLeft)("a"); calls == 0 }),
    "g called once when f succeeds"           -> (() => { calls = 0; chain(parse, counted)("2"); calls == 1 })
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
