// p003 채점: 제출한 total, alive, corridor를 이 파일과 함께 실행한다.
// scala-cli run project.scala <answer>.scala p003.tests.scala

@main def p003Tests(): Unit =
  val cases: List[(String, () => Boolean)] = List(
    "total: empty"                         -> (() => total(Nil) == 0),
    "total: adds every element"            -> (() => total(List(5, 3, 20, 8)) == 36 && total(List(7)) == 7),
    "total: last element counts"           -> (() => total(List(1, 1, 1, 100)) == 103),
    "total: negatives"                     -> (() => total(List(-3, 3, 10, -4)) == 6),
    "total: 1,000,000 elements"            -> (() => total(List.fill(1000000)(1)) == 1000000),
    "alive: empty"                         -> (() => alive(Nil) == 0),
    "alive: hp > 0 only"                   -> (() => alive(List(5, 0, -3, 8, 1)) == 3),
    "alive: zero is not alive"             -> (() => alive(List(0, 0)) == 0 && alive(List(1)) == 1),
    "alive: last element counts"           -> (() => alive(List(0, 0, 4)) == 1),
    "alive: 1,000,000 elements"            -> (() => alive(List.tabulate(1000000)(i => if i % 2 == 0 then 1 else 0)) == 500000),
    "corridor: from..to inclusive"         -> (() => corridor(2, 5) == List(2, 3, 4, 5)),
    "corridor: single room"                -> (() => corridor(3, 3) == List(3) && corridor(0, 0) == List(0)),
    "corridor: from > to is empty"         -> (() => corridor(5, 2) == Nil && corridor(1, 0) == Nil),
    "corridor: negatives"                  -> (() => corridor(-2, 1) == List(-2, -1, 0, 1)),
    "corridor: 5,000 rooms"                -> (() => { val c = corridor(1, 5000); c.size == 5000 && c.head == 1 && c.last == 5000 && c == List.tabulate(5000)(_ + 1) })
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
