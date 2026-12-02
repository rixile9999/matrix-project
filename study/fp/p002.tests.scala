// p002 채점: 제출한 pierce, blunt, boosted, hitWith를 이 파일과 함께 실행한다. Foe와 Rule은 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p002.tests.scala

case class Foe(name: String, hp: Int, armor: Int)
type Rule = (Int, Foe) => Int

@main def p002Tests(): Unit =
  val orc = Foe("Orc", 20, 3)
  val bat = Foe("Bat", 5, 0)
  val tank = Foe("Golem", 30, 9)

  val cases: List[(String, () => Boolean)] = List(
    "pierce: damage = power, armor ignored"   -> (() => pierce(5, orc) == 5 && pierce(5, tank) == 5 && pierce(0, orc) == 0),
    "blunt: power - armor"                    -> (() => blunt(5, orc) == 2 && blunt(7, bat) == 7),
    "blunt: at least 1"                       -> (() => blunt(2, tank) == 1 && blunt(3, orc) == 1 && blunt(0, bat) == 1),
    "boosted: k times the rule"               -> (() => boosted(3, blunt)(5, orc) == 6 && boosted(2, pierce)(5, orc) == 10 && boosted(0, pierce)(5, orc) == 0),
    "boosted: passes power and foe through"   -> (() => {
      val probe: Rule = (p, f) => p * 100 + f.hp
      boosted(2, probe)(3, orc) == 640
    }),
    "boosted: rule called once"               -> (() => {
      var calls = 0
      val counted: Rule = (p, f) => { calls += 1; p }
      boosted(4, counted)(2, orc) == 8 && calls == 1
    }),
    "hitWith: hp drops by the rule's damage"  -> (() => hitWith(pierce)(5, orc) == orc.copy(hp = 15) && hitWith(blunt)(5, orc) == orc.copy(hp = 18)),
    "hitWith: hp stops at 0"                  -> (() => hitWith(pierce)(99, orc).hp == 0 && hitWith(pierce)(20, orc).hp == 0 && hitWith(pierce)(99, orc) == orc.copy(hp = 0)),
    "hitWith: rule sees the foe before the hit" -> (() => {
      var seen: List[Foe] = Nil
      val spy: Rule = (p, f) => { seen = f :: seen; p }
      hitWith(spy)(4, orc)
      seen == List(orc)
    }),
    "hitWith: original foe unchanged"         -> (() => { val s = orc.copy(); hitWith(blunt)(9, orc); orc == s }),
    "hitWith(boosted(k, rule)) combined"      -> (() => hitWith(boosted(2, blunt))(5, orc) == orc.copy(hp = 16) && hitWith(boosted(3, pierce))(10, orc).hp == 0),
    "same function works for any foe"         -> (() => {
      val atk = hitWith(boosted(2, blunt))
      atk(4, bat) == bat.copy(hp = 0) && atk(4, tank) == tank.copy(hp = 28)
    })
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
