// p003 채점: 제출한 leftIdentity, rightIdentity, associativity를 이 파일과 함께 실행한다.
// 올바른 쌍과 일부러 깨뜨린 쌍을 넘겨 true/false가 기대대로 나오는지 본다.
// scala-cli run project.scala <answer>.scala p003.tests.scala

@main def p003Tests(): Unit =
  val half: Int => Option[Int] = n => if n % 2 == 0 then Some(n / 2) else None

  // 올바른 쌍 (라이브러리 사용)
  val goodPure: Int => Option[Int] = n => Some(n)
  val goodBind: (Option[Int], Int => Option[Int]) => Option[Int] = (m, f) => m.flatMap(f)

  // 깨진 pure
  val nonePure: Int => Option[Int] = _ => None
  val shiftPure: Int => Option[Int] = n => Some(n + 1)
  // 깨진 flatMap
  val ignoreF: (Option[Int], Int => Option[Int]) => Option[Int] = (m, _) => m
  val dropThree: (Option[Int], Int => Option[Int]) => Option[Int] = (m, f) => m.flatMap(f).filter(_ != 3)
  val addX: (Option[Int], Int => Option[Int]) => Option[Int] = (m, f) => m.flatMap(x => f(x).map(_ + x))

  val cases: List[(String, () => Boolean)] = List(
    "left: lawful, 8 -> true"               -> (() => leftIdentity(goodPure, goodBind)(8, half) == true),
    "left: lawful, 7 (f gives None) -> true" -> (() => leftIdentity(goodPure, goodBind)(7, half) == true),
    "left: pure always None -> false"       -> (() => leftIdentity(nonePure, goodBind)(8, half) == false),
    "left: pure shifts value -> false"      -> (() => leftIdentity(shiftPure, goodBind)(8, half) == false),
    "left: flatMap ignores f -> false"      -> (() => leftIdentity(goodPure, ignoreF)(8, half) == false),
    "left: flatMap adds x -> false"         -> (() => leftIdentity(goodPure, addX)(8, half) == false),
    "right: lawful, Some(8) -> true"        -> (() => rightIdentity(goodPure, goodBind)(Some(8)) == true),
    "right: lawful, Some(3) -> true"        -> (() => rightIdentity(goodPure, goodBind)(Some(3)) == true),
    "right: lawful, None -> true"           -> (() => rightIdentity(goodPure, goodBind)(None) == true),
    "right: pure always None -> false"      -> (() => rightIdentity(nonePure, goodBind)(Some(8)) == false),
    "right: pure shifts value -> false"     -> (() => rightIdentity(shiftPure, goodBind)(Some(8)) == false),
    "right: flatMap drops 3 -> false"       -> (() => rightIdentity(goodPure, dropThree)(Some(3)) == false),
    "right: flatMap ignores f, holds -> true" -> (() => rightIdentity(goodPure, ignoreF)(Some(8)) == true),
    "assoc: lawful, Some(8) -> true"        -> (() => associativity(goodBind)(Some(8), half, half) == true),
    "assoc: lawful, Some(2) (None midway) -> true" -> (() => associativity(goodBind)(Some(2), half, half) == true),
    "assoc: lawful, None -> true"           -> (() => associativity(goodBind)(None, half, half) == true),
    "assoc: flatMap adds x -> false"        -> (() => associativity(addX)(Some(8), half, half) == false),
    "assoc: flatMap ignores f, holds -> true" -> (() => associativity(ignoreF)(Some(8), half, half) == true)
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
