// p005 채점: 제출한 Status(enum)와 tick, heal, fromFlags를 이 파일과 함께 실행한다. Status는 제출물이 정의한다.
// scala-cli run project.scala <answer>.scala p005.tests.scala

@main def p005Tests(): Unit =
  import Status.*

  // 있을 수 없는 상태를 뺀 무작위 입력으로 tick 결과가 항상 올바른 상태인지 본다.
  def valid(s: Status): Boolean = s match
    case Alive(hp)       => hp > 0
    case Poisoned(hp, t) => hp > 0 && t > 0
    case Dead            => true
  val rnd = scala.util.Random(5)
  val samples: List[Status] = List.fill(200)(
    rnd.nextInt(3) match
      case 0 => Alive(1 + rnd.nextInt(30))
      case 1 => Poisoned(1 + rnd.nextInt(30), 1 + rnd.nextInt(5))
      case _ => Dead
  )

  val cases: List[(String, () => Boolean)] = List(
    "[1] fromFlags: dead flag -> Dead"                 -> (() => fromFlags(30, true, 0) == Dead && fromFlags(30, true, 3) == Dead),
    "[1] fromFlags: hp <= 0 -> Dead"                   -> (() => fromFlags(0, false, 0) == Dead && fromFlags(-3, false, 2) == Dead),
    "[1] fromFlags: poisonTurns > 0 -> Poisoned"       -> (() => fromFlags(12, false, 3) == Poisoned(12, 3)),
    "[1] fromFlags: otherwise Alive"                   -> (() => fromFlags(12, false, 0) == Alive(12) && fromFlags(7, false, -1) == Alive(7)),
    "[2] heal: Alive adds hp"                          -> (() => heal(Alive(10), 5) == Alive(15)),
    "[2] heal: Poisoned adds hp, turns kept"           -> (() => heal(Poisoned(10, 3), 5) == Poisoned(15, 3)),
    "[2] heal: Dead stays Dead"                        -> (() => heal(Dead, 5) == Dead),
    "[3] tick: Alive and Dead unchanged"               -> (() => tick(Alive(10)) == Alive(10) && tick(Dead) == Dead),
    "[3] tick: Poisoned loses 2 hp and 1 turn"         -> (() => tick(Poisoned(10, 3)) == Poisoned(8, 2)),
    "[3] tick: last turn ends poison"                  -> (() => tick(Poisoned(10, 1)) == Alive(8)),
    "[3] tick: hp reaching 0 -> Dead"                  -> (() => tick(Poisoned(2, 3)) == Dead),
    "[3] tick: death beats the last turn"              -> (() => tick(Poisoned(1, 1)) == Dead && tick(Poisoned(2, 1)) == Dead),
    "[3] tick: never leaves an impossible state"       -> (() => samples.forall(s => valid(tick(s)))),
    "[3] tick: poison runs out in exactly turns ticks" -> (() => tick(tick(tick(Poisoned(20, 3)))) == Alive(14))
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
