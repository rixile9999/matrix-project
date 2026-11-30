// p002 채점: 제출한 pure, flatMap, map을 이 파일과 함께 실행한다.
// scala-cli run project.scala <answer>.scala p002.tests.scala

@main def p002Tests(): Unit =
  var calls = 0
  val counted: Int => Option[Int] = n => { calls += 1; Some(n + 1) }
  val countedPlain: Int => Int = n => { calls += 1; n + 1 }
  val pos: Int => Option[Int] = n => if n > 0 then Some(n * 2) else None
  val none: Option[Int] = None

  val cases: List[(String, () => Boolean)] = List(
    "pure(3) -> Some(3)"                      -> (() => pure(3) == Some(3)),
    "pure(\"a\") -> Some(\"a\")"              -> (() => pure("a") == Some("a")),
    "flatMap: f gives Some -> Some(8)"        -> (() => flatMap(Some(4))(pos) == Some(8)),
    "flatMap: f gives None -> None"           -> (() => flatMap(Some(-4))(pos) == None),
    "flatMap: None stays None"                -> (() => flatMap(none)(pos) == None),
    "flatMap: result of f is not re-wrapped"  -> (() => flatMap(Some(1))(n => Some(Some(n))) == Some(Some(1))),
    "flatMap: f not called on None"           -> (() => { calls = 0; flatMap(none)(counted); calls == 0 }),
    "flatMap: f called once on Some"          -> (() => { calls = 0; flatMap(Some(1))(counted); calls == 1 }),
    "map: Some(4) +1 -> Some(5)"              -> (() => map(Some(4))(_ + 1) == Some(5)),
    "map: None stays None"                    -> (() => map(none)(_ + 1) == None),
    "map: result is wrapped, even if f gives Option" -> (() => map(Some(2))(n => Some(n)) == Some(Some(2))),
    "map: Some(0) -> Some(None) when f gives None"   -> (() => map(Some(0))(n => if n > 0 then Some(n) else None) == Some(None)),
    "map: f not called on None"               -> (() => { calls = 0; map(none)(countedPlain); calls == 0 }),
    "map: f called once on Some"              -> (() => { calls = 0; map(Some(1))(countedPlain); calls == 1 })
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
