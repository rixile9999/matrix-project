// p009 채점: 제출한 pure, flatMap, map을 이 파일과 함께 실행한다. Logged는 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p009.tests.scala

case class Logged[A](value: A, log: List[String])

@main def p009Tests(): Unit =
  val rnd = scala.util.Random(2024)
  def genLogged(): Logged[Int] =
    Logged(rnd.nextInt(100) - 50, List.fill(rnd.nextInt(4))(s"m${rnd.nextInt(10)}"))
  def genStep(): Int => Logged[Int] =
    val k = rnd.nextInt(5) - 2
    val c = rnd.nextInt(7) - 3
    val n = rnd.nextInt(3)
    x => Logged(x * k + c, List.tabulate(n)(i => s"s$k.$c.$i:$x"))
  def forAll(n: Int)(p: () => Boolean): Boolean = (1 to n).forall(_ => p())

  val a = Logged(5, List("hit", "miss"))
  val inc: Int => Logged[Int] = x => Logged(x + 1, List(s"inc $x", "done"))
  val quiet: Int => Logged[Int] = x => Logged(x * 2, Nil)

  val cases: List[(String, () => Boolean)] = List(
    "pure: value kept, empty log"          -> (() => pure(7) == Logged(7, Nil) && pure("x") == Logged("x", Nil)),
    "flatMap: value comes from f"          -> (() => flatMap(a)(inc).value == 6),
    "flatMap: m.log then f's log"          -> (() => flatMap(a)(inc).log == List("hit", "miss", "inc 5", "done")),
    "flatMap: empty m.log keeps f's log"   -> (() => flatMap(Logged(1, Nil))(inc) == Logged(2, List("inc 1", "done"))),
    "flatMap: quiet f keeps m.log"         -> (() => flatMap(a)(quiet) == Logged(10, List("hit", "miss"))),
    "flatMap: f called once with value"    -> (() => {
      var seen = List.empty[Int]
      val r = flatMap(a)(x => { seen = x :: seen; inc(x) })
      seen == List(5) && r.value == 6
    }),
    "flatMap: chained logs in order"       -> (() => flatMap(flatMap(Logged(1, List("a")))(inc))(inc) ==
                                                    Logged(3, List("a", "inc 1", "done", "inc 2", "done"))),
    "map: value changes, log kept"         -> (() => map(a)(_ * 3) == Logged(15, List("hit", "miss"))),
    "map: changes the type"                -> (() => map(a)(_.toString) == Logged("5", List("hit", "miss"))),
    "map: f called once"                   -> (() => {
      var calls = 0
      val r = map(a)(x => { calls += 1; x + 1 })
      calls == 1 && r == Logged(6, List("hit", "miss"))
    }),
    "law: pure(a) flatMap f == f(a)"       -> (() => forAll(200) { () =>
      val x = rnd.nextInt(100) - 50; val f = genStep(); flatMap(pure(x))(f) == f(x) }),
    "law: m flatMap pure == m"             -> (() => forAll(200) { () =>
      val m = genLogged(); flatMap(m)(pure) == m }),
    "law: flatMap is associative"          -> (() => forAll(200) { () =>
      val m = genLogged(); val f = genStep(); val g = genStep()
      flatMap(flatMap(m)(f))(g) == flatMap(m)(x => flatMap(f(x))(g)) }),
    "law: map is flatMap and pure"         -> (() => forAll(200) { () =>
      val m = genLogged(); val k = rnd.nextInt(9) - 4
      map(m)(_ + k) == flatMap(m)(x => pure(x + k)) && map(m)(identity) == m })
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
