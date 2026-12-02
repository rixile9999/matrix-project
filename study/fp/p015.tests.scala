// p015 채점: 제출한 optionMonad, eitherMonad, twice, both를 이 파일과 함께 실행한다. Monad는 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p015.tests.scala

trait Monad[F[_]]:
  def pure[A](a: A): F[A]
  def flatMap[A, B](fa: F[A])(f: A => F[B]): F[B]
  def map[A, B](fa: F[A])(f: A => B): F[B] = flatMap(fa)(a => pure(f(a)))

// 실행 순서를 기록하는 모나드와 목록 모나드 (채점 전용)
case class Log[A](v: A, trace: List[String])

given logMonad: Monad[Log] with
  def pure[A](a: A): Log[A] = Log(a, Nil)
  def flatMap[A, B](fa: Log[A])(f: A => Log[B]): Log[B] =
    val r = f(fa.v)
    Log(r.v, fa.trace ++ r.trace)

given listMonad: Monad[List] with
  def pure[A](a: A): List[A] = List(a)
  def flatMap[A, B](fa: List[A])(f: A => List[B]): List[B] = fa.flatMap(f)

@main def p015Tests(): Unit =
  type Res[A] = Either[String, A]
  def either = eitherMonad[String]
  var calls = 0

  val cases: List[(String, () => Boolean)] = List(
    "[1] eitherMonad: pure wraps in Right"     -> (() => either.pure(3) == Right(3)),
    "[1] eitherMonad: flatMap continues Right" -> (() => either.flatMap(Right(2): Res[Int])(a => Right(a * 10)) == Right(20)),
    "[1] eitherMonad: Left stops, f not called" -> (() => {
      calls = 0
      val r = either.flatMap(Left("e"): Res[Int])(a => { calls += 1; Right(a) })
      r == Left("e") && calls == 0
    }),
    "[1] eitherMonad: f's Left is kept"        -> (() => either.flatMap(Right(1): Res[Int])(_ => Left("boom"): Res[Int]) == Left("boom")),
    "[1] eitherMonad: map derived, Left kept"  -> (() =>
      either.map(Right(4): Res[Int])(_ + 1) == Right(5) && either.map(Left("x"): Res[Int])(_ + 1) == Left("x")),
    "[1] eitherMonad: works for another E"     -> (() =>
      eitherMonad[Int].flatMap(Left(7): Either[Int, Int])(a => Right(a + 1)) == Left(7)),
    "[2] twice Option: both steps"             -> (() => twice(Some(3): Option[Int])(a => Some(a + 1)) == Some(5)),
    "[2] twice Option: second step None"       -> (() => twice(Some(4): Option[Int])(a => if a < 5 then Some(a + 1) else None) == None),
    "[2] twice Option: None, f not called"     -> (() => {
      calls = 0
      val r = twice(None: Option[Int])(a => { calls += 1; Some(a) })
      r == None && calls == 0
    }),
    "[2] twice Either: two steps, Left kept"   -> (() =>
      twice(Right(1): Res[Int])(a => Right(a * 3)) == Right(9) &&
      twice(Right(15): Res[Int])(a => if a < 20 then Right(a + 8) else Left("full")) == Left("full") &&
      twice(Left("first"): Res[Int])(a => Right(a)) == Left("first")),
    "[2] twice: f called exactly twice, in order" -> (() => {
      val r = twice(Log(1, List("start")))(a => Log(a + 1, List(s"f$a")))
      r == Log(3, List("start", "f1", "f2"))
    }),
    "[2] twice: stops after failure in 1st step" -> (() => {
      calls = 0
      val r = twice(Right(1): Res[Int])(a => { calls += 1; Left(s"no$a"): Res[Int] })
      r == Left("no1") && calls == 1
    }),
    "[3] both Option: pair"                    -> (() => both(Some(1): Option[Int], Some("a"): Option[String]) == Some((1, "a"))),
    "[3] both Option: None on either side"     -> (() =>
      both(None: Option[Int], Some("a"): Option[String]) == None && both(Some(1): Option[Int], None: Option[String]) == None),
    "[3] both Either: pair"                    -> (() => both(Right(1): Res[Int], Right("a"): Res[String]) == Right((1, "a"))),
    "[3] both Either: first Left wins"         -> (() =>
      both(Left("a"): Res[Int], Left("b"): Res[String]) == Left("a") &&
      both(Right(1): Res[Int], Left("b"): Res[String]) == Left("b")),
    "[3] both Log: fa runs before fb"          -> (() =>
      both(Log(1, List("a")), Log("x", List("b"))) == Log((1, "x"), List("a", "b"))),
    "[3] both List: fa-major order"            -> (() =>
      both(List(1, 2), List("a", "b")) == List((1, "a"), (1, "b"), (2, "a"), (2, "b")))
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
