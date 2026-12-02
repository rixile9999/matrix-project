// p011 채점: 제출한 unit, mapR, flatMapR, d6, attack, rolls를 이 파일과 함께 실행한다. Rng와 Rand는 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p011.tests.scala

case class Rng(seed: Long):
  def next: (Int, Rng) =
    val s = (seed * 0x5DEECE66DL + 0xBL) & 0xFFFFFFFFFFFFL
    ((s >>> 16).toInt, Rng(s))

type Rand[A] = Rng => (A, Rng)

@main def p011Tests(): Unit =
  // 정답과 겹치지 않게 next만으로 기대값을 만든다.
  def face(n: Int): Int = Math.floorMod(n, 6) + 1
  def draw(r: Rng, k: Int): (List[Int], Rng) =
    (1 to k).foldLeft((List.empty[Int], r)) { case ((acc, cur), _) =>
      val (n, nx) = cur.next
      (acc :+ face(n), nx)
    }
  val seeds = List(0L, 1L, 7L, 42L, 2024L, 99999L, 123456789L)
  val r0 = Rng(7)
  val wide = (0L until 300L).map(_ * 982451653L)

  val cases: List[(String, () => Boolean)] = List(
    "unit: value kept, rng untouched"       -> (() => unit(5)(r0) == (5, r0) && unit("x")(Rng(1)) == ("x", Rng(1))),
    "mapR: applies f to the value"          -> (() => seeds.forall(s => mapR(d6)(_ * 10)(Rng(s))._1 == face(Rng(s).next._1) * 10)),
    "mapR: rng advances exactly as r does"  -> (() => seeds.forall(s => mapR(d6)(_ + 1)(Rng(s))._2 == d6(Rng(s))._2)),
    "flatMapR: second roll uses next rng"   -> (() => seeds.forall(s =>
      flatMapR(d6)(a => mapR(d6)(b => (a, b)))(Rng(s)) == { val (xs, end) = draw(Rng(s), 2); ((xs(0), xs(1)), end) })),
    "flatMapR: f chosen by the first value" -> (() => seeds.forall(s =>
      flatMapR(d6)(a => if a > 3 then unit("hi") else mapR(d6)(_.toString))(Rng(s)) ==
        { val (xs, end) = draw(Rng(s), 2); if xs(0) > 3 then ("hi", Rng(s).next._2) else (xs(1).toString, end) })),
    "flatMapR: unit is a left/right identity" -> (() => seeds.forall(s =>
      flatMapR(unit(3))(a => mapR(d6)(_ + a))(Rng(s)) == mapR(d6)(_ + 3)(Rng(s)) &&
      flatMapR(d6)(unit)(Rng(s)) == d6(Rng(s)))),
    "d6: floorMod(n, 6) + 1 and next rng"   -> (() => seeds.forall(s => d6(Rng(s)) == (face(Rng(s).next._1), Rng(s).next._2))),
    "d6: always 1..6, also for negative n"  -> (() => wide.forall(s => { val v = d6(Rng(s))._1; v >= 1 && v <= 6 }) && wide.exists(s => Rng(s).next._1 < 0)),
    "d6: all six faces appear"              -> (() => wide.map(s => d6(Rng(s))._1).toSet == Set(1, 2, 3, 4, 5, 6)),
    "attack: sum of two rolls in order"     -> (() => seeds.forall(s => { val (xs, end) = draw(Rng(s), 2); attack(Rng(s)) == (xs.sum, end) })),
    "attack: the two dice are independent"  -> (() => wide.exists(s => { val (xs, _) = draw(Rng(s), 2); xs(0) != xs(1) && attack(Rng(s))._1 == xs.sum })),
    "attack: same seed, same result"        -> (() => attack(Rng(42)) == attack(Rng(42)) && attack(Rng(42)) != attack(attack(Rng(42))._2)),
    "rolls: zero rolls keeps rng"           -> (() => rolls(0)(r0) == (Nil, r0)),
    "rolls: one roll == d6"                 -> (() => seeds.forall(s => { val (v, r) = d6(Rng(s)); rolls(1)(Rng(s)) == (List(v), r) })),
    "rolls: k rolls in order, final rng"    -> (() => seeds.forall(s => List(2, 3, 5, 8).forall(k => rolls(k)(Rng(s)) == draw(Rng(s), k)))),
    "rolls: continues after attack"         -> (() => { val (_, r1) = attack(r0); rolls(3)(r1) == draw(r1, 3) })
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
