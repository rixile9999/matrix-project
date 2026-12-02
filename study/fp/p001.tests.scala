// p001 채점: 제출한 pickUp, hit, drink, act, undo를 이 파일과 함께 실행한다. Hero는 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p001.tests.scala

case class Hero(name: String, hp: Int, maxHp: Int, bag: List[String])

@main def p001Tests(): Unit =
  val a = Hero("Ari", 10, 20, List("rope", "potion", "key", "potion"))
  val low = Hero("Ari", 18, 20, List("potion"))
  val bare = Hero("Ari", 10, 20, List("rope"))

  val cases: List[(String, () => Boolean)] = List(
    "pickUp: item goes to the front"       -> (() => pickUp(a, "map") == a.copy(bag = "map" :: a.bag)),
    "pickUp: original unchanged"           -> (() => { val s = a.copy(); pickUp(a, "map"); a == s && a.bag == List("rope", "potion", "key", "potion") }),
    "hit: hp drops by damage"              -> (() => hit(a, 4) == a.copy(hp = 6)),
    "hit: hp stops at 0"                   -> (() => hit(a, 99).hp == 0 && hit(a, 10).hp == 0 && hit(a, 99).bag == a.bag),
    "drink: potion heals 5, first removed" -> (() => drink(a) == a.copy(hp = 15, bag = List("rope", "key", "potion"))),
    "drink: hp capped at maxHp"            -> (() => drink(low) == low.copy(hp = 20, bag = Nil)),
    "drink: no potion -> unchanged"        -> (() => drink(bare) == bare),
    "drink: original unchanged"            -> (() => { val s = a.copy(); drink(a); a == s && a.bag.count(_ == "potion") == 2 }),
    "act: new state in front"              -> (() => act(List(a), hit(_, 4)) == List(a.copy(hp = 6), a)),
    "act: f applied to newest, once"       -> (() => {
      var calls = 0
      val h2 = a.copy(hp = 7)
      val r = act(List(h2, a), h => { calls += 1; h.copy(hp = h.hp + 1) })
      calls == 1 && r == List(h2.copy(hp = 8), h2, a)
    }),
    "undo: back to the state before acts"  -> (() => {
      val h0 = List(a)
      val h2 = act(act(h0, hit(_, 3)), pickUp(_, "map"))
      h2.size == 3 && undo(undo(h2)) == h0 && undo(h2) == act(h0, hit(_, 3))
    }),
    "undo: single state stays"             -> (() => undo(List(a)) == List(a)),
    "act then undo == original history"    -> (() => { val h = List(low, a); undo(act(h, drink)) == h })
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
