// p017 채점: 제출한 parse, eval을 이 파일과 함께 실행한다. Cmd와 Summary는 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p017.tests.scala

enum Cmd:
  case Go(dir: String)
  case Attack(n: Int)
  case Repeat(times: Int, body: List[Cmd])

case class Summary(moves: List[String], damage: Int)

@main def p017Tests(): Unit =
  import Cmd.*

  def ok(src: String, want: List[Cmd]): Boolean = parse(src) == Right(want)
  def bad(src: String): Boolean = parse(src) match
    case Left(msg) => msg.nonEmpty
    case Right(_)  => false

  val dirs = List("north", "south", "east", "west")
  val long = (1 to 300).map(i => if i % 2 == 0 then "go east" else s"attack $i").mkString("; ")
  val longWant: List[Cmd] = (1 to 300).toList.map(i => if i % 2 == 0 then Go("east") else Attack(i))

  val a1 = Attack(1)
  val oneRepeat: List[Cmd] = List(Repeat(3, List(Attack(2))))
  val seqRepeat: List[Cmd] = List(Repeat(2, List(Go("north"), a1)))
  val mixed: List[Cmd] = List(a1, Repeat(2, List(Go("east"))), Go("west"))
  val zero: List[Cmd] = List(Repeat(0, List(Go("north"), Attack(9))))
  val nested: List[Cmd] = List(Repeat(2, List(Repeat(3, List(a1)), Go("south"))))
  val deep: List[Cmd] = List(Repeat(2, List(Repeat(3, List(Repeat(4, List(a1)))))))

  val cases: List[(String, () => Boolean)] = List(
    // [1] 단일 명령
    "[1] go: four directions"            -> (() => dirs.forall(d => ok(s"go $d", List(Go(d))))),
    "[1] attack: integer argument"       -> (() => ok("attack 7", List(Attack(7))) && ok("attack 0", List(Attack(0))) && ok("attack 120", List(Attack(120)))),
    "[1] whitespace is free"             -> (() => ok("  go   east  ", List(Go("east"))) && ok("\tattack\n 12 \n", List(Attack(12))) && ok(" go\nnorth", List(Go("north")))),
    // [2] 연속 명령
    "[2] two commands"                   -> (() => ok("go north; attack 3", List(Go("north"), Attack(3)))),
    "[2] order kept, spacing around ;"   -> (() => ok("attack 1;go south ;  attack 2 ;go west", List(a1, Go("south"), Attack(2), Go("west")))),
    "[2] long sequence"                  -> (() => ok(long, longWant)),
    // [3] repeat, 중첩
    "[3] repeat with one command"        -> (() => ok("repeat 3 { attack 2 }", oneRepeat)),
    "[3] repeat with a sequence"         -> (() => ok("repeat 2 { go north; attack 1 }", seqRepeat)),
    "[3] repeat inside a sequence"       -> (() => ok("attack 1; repeat 2 {go east}; go west", mixed)),
    "[3] no spaces around braces"        -> (() => ok("repeat 2{attack 1}", List(Repeat(2, List(a1)))) && ok("repeat 0 {go north;attack 9}", zero)),
    "[3] nested repeat"                  -> (() => ok("repeat 2 { repeat 3 { attack 1 }; go south }", nested)),
    "[3] three levels deep"              -> (() => ok("repeat 2 { repeat 3 { repeat 4 { attack 1 } } }", deep)),
    // [4] 오류 입력 (Left, 비어 있지 않은 메시지)
    "[4] empty input"                    -> (() => bad("") && bad("   ") && bad("\n")),
    "[4] missing argument"               -> (() => bad("go") && bad("attack") && bad("repeat 2") && bad("repeat { attack 1 }")),
    "[4] bad direction or number"        -> (() => bad("go up") && bad("go North") && bad("attack -3") && bad("attack x") && bad("attack 3.5") && bad("repeat two { attack 1 }")),
    "[4] unknown command"                -> (() => bad("dance") && bad("go north; dance 2") && bad("goeast")),
    "[4] bad separators"                 -> (() => bad("go north;") && bad(";go north") && bad("go north;; attack 1") && bad("go north attack 1")),
    "[4] trailing garbage"               -> (() => bad("go north }") && bad("attack 5 x") && bad("repeat 2 { attack 1 } }") && bad("go north; attack 1 )")),
    "[4] broken repeat"                  -> (() => bad("repeat 2 { attack 1") && bad("repeat 2 attack 1") && bad("repeat 2 { }") && bad("repeat 2 { attack 1; }") && bad("repeat 2 { repeat 3 { attack 1 }")),
    "[4] valid input still accepted"     -> (() => ok("go west", List(Go("west"))) && ok("repeat 1 { attack 1 }", List(Repeat(1, List(a1))))),
    // [5] eval
    "[5] eval: empty list"               -> (() => eval(Nil) == Summary(Nil, 0)),
    "[5] eval: moves in order, damage summed" -> (() => eval(List(Go("north"), Attack(3), Go("east"), Attack(4))) == Summary(List("north", "east"), 7)),
    "[5] eval: repeat runs body times"   -> (() => eval(List(Repeat(3, List(Go("south"), Attack(2))))) == Summary(List("south", "south", "south"), 6)),
    "[5] eval: repeat 0 does nothing"    -> (() => eval(List(Go("west"), Repeat(0, List(Go("north"), Attack(9))), a1)) == Summary(List("west"), 1)),
    "[5] eval: nested repeat multiplies" -> (() => eval(nested) == Summary(List("south", "south"), 6)),
    "[5] eval: large counts"             -> (() => eval(List(Repeat(1000, List(Repeat(1000, List(a1)))))) == Summary(Nil, 1000000)),
    "[5] eval: same input, same result"  -> (() => { val p: List[Cmd] = List(Repeat(2, List(Go("east"), Attack(5)))); eval(p) == eval(p) && eval(p) == Summary(List("east", "east"), 10) }),
    "[5] parse then eval"                -> (() => parse("attack 1; repeat 2 { go north; repeat 2 { attack 3 } }").map(eval) == Right(Summary(List("north", "north"), 13)))
  )
  var failed = 0
  for (name, check) <- cases do
    val passed = try check() catch case e: Throwable => false
    if !passed then failed += 1
    println(s"${if passed then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
