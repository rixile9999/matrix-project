// p004 채점: 제출한 foldL, reverseL, mapL, filterL을 이 파일과 함께 실행한다.
// scala-cli run project.scala <answer>.scala p004.tests.scala

@main def p004Tests(): Unit =
  val big = List.fill(1000000)(1)
  val words = List("imp", "bat", "rat", "orc")

  val cases: List[(String, () => Boolean)] = List(
    "foldL: sum"                         -> (() => foldL(List(5, 0, 20, 3), 0)(_ + _) == 28),
    "foldL: empty list gives z"          -> (() => foldL(List.empty[Int], 7)(_ + _) == 7),
    "foldL: f gets (acc, x), left first" -> (() => foldL(List(1, 2, 3), "z")((acc, x) => s"f($acc,$x)") == "f(f(f(z,1),2),3)"),
    "foldL: result type may differ"      -> (() => foldL(words, (0, 0))((acc, w) => (acc._1 + 1, acc._2 + w.length)) == (4, 12)),
    "foldL: f called once per element"   -> (() => { var calls = 0; foldL(words, 0)((a, w) => { calls += 1; a }); calls == 4 }),
    "foldL: 1,000,000 elements"          -> (() => foldL(big, 0L)(_ + _) == 1000000L),
    "reverseL: basic"                    -> (() => reverseL(List(1, 2, 3)) == List(3, 2, 1)),
    "reverseL: empty and single"         -> (() => reverseL(List.empty[Int]) == Nil && reverseL(List("a")) == List("a")),
    "reverseL: 1,000,000 elements"       -> (() => { val r = reverseL(big.zipWithIndex.map(_._2)); r.head == 999999 && r.last == 0 && r.size == 1000000 }),
    "mapL: keeps order"                  -> (() => mapL(List(5, 0, 20, 3))(_ * 2) == List(10, 0, 40, 6)),
    "mapL: changes type"                 -> (() => mapL(words)(_.length) == List(3, 3, 3, 3) && mapL(List(1, 2))(_.toString) == List("1", "2")),
    "mapL: empty"                        -> (() => mapL(List.empty[Int])(_ + 1) == Nil),
    "mapL: f called once per element"    -> (() => { var calls = 0; val r = mapL(words)(w => { calls += 1; w.toUpperCase }); calls == 4 && r == List("IMP", "BAT", "RAT", "ORC") }),
    "mapL: 1,000,000 elements"           -> (() => { val r = mapL(big.zipWithIndex.map(_._2))(_ + 1); r.head == 1 && r.last == 1000000 }),
    "filterL: keeps order"               -> (() => filterL(List(5, 0, 20, 3, 8))(_ > 3) == List(5, 20, 8)),
    "filterL: keeps duplicates"          -> (() => filterL(List(2, 2, 1, 2))(_ == 2) == List(2, 2, 2)),
    "filterL: none / all / empty"        -> (() => filterL(List(1, 2))(_ > 9) == Nil && filterL(List(1, 2))(_ > 0) == List(1, 2) && filterL(List.empty[Int])(_ => true) == Nil),
    "filterL: 1,000,000 elements"        -> (() => { val r = filterL(big.zipWithIndex.map(_._2))(_ % 2 == 0); r.size == 500000 && r.head == 0 && r.last == 999998 })
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
