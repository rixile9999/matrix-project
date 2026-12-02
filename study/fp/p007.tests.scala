// p007 채점: 제출한 parse를 이 파일과 함께 실행한다. Cmd는 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p007.tests.scala

enum Cmd:
  case Go(dir: String)
  case Attack(target: Int)
  case Drink

@main def p007Tests(): Unit =
  import Cmd.*

  // 독립된 기준 구현(채점 전용): 단어를 정규식으로 쪼개 규칙을 그대로 옮긴 것
  def expected(line: String): Either[String, Cmd] =
    val words = line.trim.split("\\s+").toList.filter(_.nonEmpty)
    words match
      case Nil => Left("empty")
      case List("go", d) =>
        if List("north", "south", "east", "west").contains(d) then Right(Go(d)) else Left("bad dir: " + d)
      case List("attack", n) =>
        n.toIntOption.filter(_ > 0) match
          case Some(k) => Right(Attack(k))
          case None    => Left("bad target: " + n)
      case List("drink") => Right(Drink)
      case w :: _        => Left("unknown: " + w)

  def is(line: String, want: Either[String, Cmd]): () => Boolean = () => parse(line) == want

  val rnd = scala.util.Random(7)
  val pool = Vector("go", "attack", "drink", "north", "up", "7", "0", "-2", "x", "dance")
  val fuzz: List[String] = List.fill(300) {
    val n = rnd.nextInt(4)
    List.fill(n)(pool(rnd.nextInt(pool.size))).mkString(" " * (1 + rnd.nextInt(3)))
  }

  val cases: List[(String, () => Boolean)] = List(
    "[1] empty line"                      -> is("", Left("empty")),
    "[1] blank line"                      -> is("   ", Left("empty")),
    "[2] go with a direction"             -> is("go north", Right(Go("north"))),
    "[2] all four directions"             -> (() => List("north", "south", "east", "west").forall(d => parse(s"go $d") == Right(Go(d)))),
    "[2] bad direction"                   -> is("go up", Left("bad dir: up")),
    "[3] attack with a number"            -> is("attack 12", Right(Attack(12))),
    "[3] zero is not a target"            -> is("attack 0", Left("bad target: 0")),
    "[3] negative is not a target"        -> is("attack -3", Left("bad target: -3")),
    "[3] not a number"                    -> is("attack x", Left("bad target: x")),
    "[3] too big for an Int"              -> is("attack 99999999999", Left("bad target: 99999999999")),
    "[4] drink"                           -> is("drink", Right(Drink)),
    "[5] unknown word"                    -> is("dance now", Left("unknown: dance")),
    "[5] wrong argument count"            -> (() => parse("go") == Left("unknown: go") && parse("attack") == Left("unknown: attack") &&
                                                    parse("drink now") == Left("unknown: drink") && parse("go north east") == Left("unknown: go")),
    "[6] outer spaces ignored"            -> is("  go north  ", Right(Go("north"))),
    "[6] several spaces between words"    -> is("attack    5", Right(Attack(5))),
    "[6] spaces around a single word"     -> is("   drink   ", Right(Drink)),
    "[7] 300 random lines agree"          -> (() => fuzz.forall(l => parse(l) == expected(l)))
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
