// p010 채점: 제출한 map2, checkName, checkHp, checkCls, sheet를 이 파일과 함께 실행한다. V와 Sheet는 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p010.tests.scala

enum V[+A]:
  case Ok(a: A)
  case Bad(errors: List[String])
case class Sheet(name: String, hp: Int, cls: String)

@main def p010Tests(): Unit =
  import V.*
  val e1: V[Int] = Bad(List("x", "y"))
  val e2: V[Int] = Bad(List("z"))
  val long12 = "a" * 12
  val long13 = "a" * 13

  val cases: List[(String, () => Boolean)] = List(
    "[1] map2: both Ok"                 -> (() => map2(Ok(2), Ok(3))(_ + _) == Ok(5)),
    "[1] map2: f gets (a, b) in order"  -> (() => map2(Ok("a"), Ok("b"))(_ + _) == Ok("ab")),
    "[1] map2: left Bad only"           -> (() => map2(e1, Ok(3))(_ + _) == Bad(List("x", "y"))),
    "[1] map2: right Bad only"          -> (() => map2(Ok(3), e2)(_ + _) == Bad(List("z"))),
    "[1] map2: both Bad, left first"    -> (() => map2(e1, e2)(_ + _) == Bad(List("x", "y", "z"))),
    "[1] map2: f not called on Bad"     -> (() => {
      var calls = 0
      val r = map2(e1, e2)((a, b) => { calls += 1; a + b })
      val r2 = map2(Ok(1), e2)((a, b) => { calls += 1; a + b })
      calls == 0 && r == Bad(List("x", "y", "z")) && r2 == Bad(List("z"))
    }),
    "[2] checkName: ok"                 -> (() => checkName("Ari") == Ok("Ari") && checkName(long12) == Ok(long12)),
    "[2] checkName: empty"              -> (() => checkName("") == Bad(List("name: empty"))),
    "[2] checkName: too long"           -> (() => checkName(long13) == Bad(List("name: too long"))),
    "[2] checkHp: bounds ok"            -> (() => checkHp(1) == Ok(1) && checkHp(99) == Ok(99) && checkHp(50) == Ok(50)),
    "[2] checkHp: out of range"         -> (() => List(0, 100, -5, 1000).forall(n => checkHp(n) == Bad(List("hp: out of range")))),
    "[2] checkCls: ok"                  -> (() => List("warrior", "mage", "rogue").forall(c => checkCls(c) == Ok(c))),
    "[2] checkCls: unknown"             -> (() => List("bard", "Mage", "").forall(c => checkCls(c) == Bad(List("class: unknown")))),
    "[3] sheet: all ok"                 -> (() => sheet("Ari", 10, "mage") == Ok(Sheet("Ari", 10, "mage"))),
    "[3] sheet: one error"              -> (() => sheet("Ari", 100, "mage") == Bad(List("hp: out of range")) && sheet("", 10, "mage") == Bad(List("name: empty"))),
    "[3] sheet: name + class"           -> (() => sheet(long13, 10, "bard") == Bad(List("name: too long", "class: unknown"))),
    "[3] sheet: hp + class"             -> (() => sheet("Ari", 0, "bard") == Bad(List("hp: out of range", "class: unknown"))),
    "[3] sheet: all three, in order"    -> (() => sheet("", 0, "bard") == Bad(List("name: empty", "hp: out of range", "class: unknown")))
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
