// p016 채점: 제출한 traverseO, sequenceE, priceAll을 이 파일과 함께 실행한다.
// scala-cli run project.scala <answer>.scala p016.tests.scala

@main def p016Tests(): Unit =
  val shop = Map("rope" -> 3, "torch" -> 2, "map" -> 10)
  def half(n: Int): Option[Int] = if n % 2 == 0 then Some(n / 2) else None
  def oddIs(n: Int): Either[String, Int] = if n % 2 == 0 then Right(n) else Left(s"odd $n")
  val big = 100000
  val bigList = List.range(0, big)

  val cases: List[(String, () => Boolean)] = List(
    "traverseO: all Some -> Some, order kept"   -> (() => traverseO(List(2, 4, 6))(half) == Some(List(1, 2, 3))),
    "traverseO: empty -> Some(Nil)"             -> (() => traverseO(List.empty[Int])(half) == Some(Nil)),
    "traverseO: one None -> None"               -> (() => traverseO(List(2, 3, 6))(half) == None && traverseO(List(3))(half) == None),
    "traverseO: None in last/first place"       -> (() => traverseO(List(2, 4, 5))(half) == None && traverseO(List(5, 2, 4))(half) == None),
    "traverseO: element type changes"           -> (() => traverseO(List("a", "bb"))(s => Some(s.length)) == Some(List(1, 2))),
    "traverseO: f called at most once each"     -> (() => {
      var calls = 0
      val r = traverseO(List(2, 4, 6, 8))(n => { calls += 1; half(n) })
      r == Some(List(1, 2, 3, 4)) && calls <= 4
    }),
    "sequenceE: all Right -> Right, order kept" -> (() => sequenceE(List(Right(1), Right(2), Right(3))) == Right(List(1, 2, 3))),
    "sequenceE: empty -> Right(Nil)"            -> (() => sequenceE(List.empty[Either[String, Int]]) == Right(Nil)),
    "sequenceE: single Left"                    -> (() => sequenceE(List(Right(1), Left("x"), Right(3))) == Left("x")),
    "sequenceE: first Left wins"                -> (() => sequenceE(List(Right(1), Left("a"), Right(2), Left("b"), Left("c"))) == Left("a")),
    "sequenceE: Left first of all"              -> (() => sequenceE(List(Left("a"), Right(1))) == Left("a") && sequenceE(List(Right(1), Left("z"))) == Left("z")),
    "sequenceE: map then sequence"              -> (() => sequenceE(List(2, 4, 6).map(oddIs)) == Right(List(2, 4, 6)) && sequenceE(List(2, 3, 5).map(oddIs)) == Left("odd 3")),
    "priceAll: all present -> sum"              -> (() => priceAll(List("rope", "torch"), shop) == Some(5)),
    "priceAll: duplicates counted twice"        -> (() => priceAll(List("rope", "rope", "map"), shop) == Some(16)),
    "priceAll: one missing -> None"             -> (() => priceAll(List("rope", "sword", "torch"), shop) == None),
    "priceAll: empty -> Some(0)"                -> (() => priceAll(Nil, shop) == Some(0)),
    "large: traverseO 100000 Some"              -> (() => traverseO(bigList)(n => Some(n + 1)) == Some(List.range(1, big + 1))),
    "large: traverseO 100000, None at end"      -> (() => traverseO(bigList)(n => if n == big - 1 then None else Some(n)) == None),
    "large: sequenceE 100000 Right"             -> (() => sequenceE(bigList.map(n => Right(n): Either[String, Int])) == Right(bigList)),
    "large: sequenceE 100000, Left at end"      -> (() => sequenceE(bigList.map(n => if n == big - 1 then Left("end") else Right(n))) == Left("end")),
    "large: priceAll 100000 items"              -> (() => priceAll(List.fill(big)("torch"), shop) == Some(2 * big))
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
