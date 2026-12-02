// p006 채점: 제출한 roomAt, go, monsterIn을 이 파일과 함께 실행한다. Room은 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p006.tests.scala

case class Room(id: Int, monster: Option[String], exits: Map[String, Int])

@main def p006Tests(): Unit =
  val rooms = List(
    Room(10, None,         Map("north" -> 20, "east" -> 30)),
    Room(20, Some("Bat"),  Map("south" -> 10)),
    Room(30, Some("Orc"),  Map("west" -> 10, "north" -> 99)),
    Room(40, None,         Map.empty),
    Room(20, Some("Imp"),  Map.empty))
  val big = (1 to 2000).toList.map(i => Room(i * 3, None, Map.empty))

  val cases: List[(String, () => Boolean)] = List(
    "roomAt: first room"               -> (() => roomAt(rooms, 10) == Some(rooms(0))),
    "roomAt: last room"                -> (() => roomAt(rooms, 40) == Some(rooms(3))),
    "roomAt: ids are not indices"      -> (() => roomAt(rooms, 1).isEmpty && roomAt(rooms, 3).isEmpty && roomAt(rooms, 30) == Some(rooms(2))),
    "roomAt: first of duplicate ids"   -> (() => roomAt(rooms, 20) == Some(rooms(1))),
    "roomAt: missing id"               -> (() => roomAt(rooms, 99) == None),
    "roomAt: empty list"               -> (() => roomAt(Nil, 10) == None),
    "roomAt: 2000 rooms"               -> (() => roomAt(big, 6000) == Some(big.last) && roomAt(big, 6001) == None),
    "go: follows the exit"             -> (() => go(rooms, 10, "north") == Some(rooms(1)) && go(rooms, 10, "east") == Some(rooms(2))),
    "go: two steps"                    -> (() => go(rooms, 10, "east").flatMap(r => go(rooms, r.id, "west")) == Some(rooms(0))),
    "go: no such exit"                 -> (() => go(rooms, 10, "south") == None && go(rooms, 40, "north") == None),
    "go: no such start room"           -> (() => go(rooms, 77, "north") == None && go(Nil, 10, "north") == None),
    "go: exit leads to missing room"   -> (() => go(rooms, 30, "north") == None),
    "monsterIn: room with monster"     -> (() => monsterIn(rooms, 20) == Some("Bat") && monsterIn(rooms, 30) == Some("Orc")),
    "monsterIn: room without monster"  -> (() => monsterIn(rooms, 10) == None && monsterIn(rooms, 40) == None),
    "monsterIn: missing room"          -> (() => monsterIn(rooms, 99) == None && monsterIn(Nil, 10) == None)
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
