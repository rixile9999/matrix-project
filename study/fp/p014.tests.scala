// p014 채점: 제출한 sumM, maxM, statsM, foldMap, foldMapChunks를 이 파일과 함께 실행한다. Monoid와 Stats는 이 파일이 정의한다.
// scala-cli run project.scala <answer>.scala p014.tests.scala

import scala.util.Random

trait Monoid[A]:
  def empty: A
  def combine(x: A, y: A): A

case class Stats(count: Int, total: Int, max: Int)

@main def p014Tests(): Unit =
  val textM = new Monoid[String]:
    def empty = ""
    def combine(x: String, y: String) = x + y
  val listM = new Monoid[List[Int]]:
    def empty = Nil
    def combine(x: List[Int], y: List[Int]) = x ++ y

  val rnd = Random(14)
  def stats(r: Random) = { val c = r.nextInt(5); Stats(c, r.nextInt(100), r.nextInt(100)) }
  def lawsOk[A](m: Monoid[A], gen: Random => A): Boolean =
    val r = Random(7)
    List.fill(300)((gen(r), gen(r), gen(r))).forall { (x, y, z) =>
      m.combine(m.empty, x) == x && m.combine(x, m.empty) == x &&
        m.combine(m.combine(x, y), z) == m.combine(x, m.combine(y, z))
    }
  def lists(n: Int): List[List[Int]] = (0 to n).toList.map(k => List.fill(k)(rnd.nextInt(50)))
  val samples = lists(25)
  val toStats = (h: Int) => Stats(1, h, h)

  val cases: List[(String, () => Boolean)] = List(
    "sumM: empty and combine"             -> (() => sumM.empty == 0 && sumM.combine(3, 4) == 7),
    "sumM: laws on random input"          -> (() => lawsOk(sumM, _.nextInt(100))),
    "maxM: empty is 0"                    -> (() => maxM.empty == 0),
    "maxM: combine"                       -> (() => maxM.combine(3, 9) == 9 && maxM.combine(9, 3) == 9 && maxM.combine(0, 0) == 0),
    "maxM: laws on random input"          -> (() => lawsOk(maxM, _.nextInt(100))),
    "statsM: empty"                       -> (() => statsM.empty == Stats(0, 0, 0)),
    "statsM: sum, sum, max"               -> (() => statsM.combine(Stats(2, 10, 7), Stats(1, 4, 4)) == Stats(3, 14, 7)),
    "statsM: max of maxes, not their sum" -> (() => statsM.combine(Stats(1, 5, 5), Stats(1, 3, 3)) == Stats(2, 8, 5)),
    "statsM: laws on random input"        -> (() => lawsOk(statsM, stats)),
    "foldMap: sum of mapped"              -> (() => foldMap(List(1, 2, 3))(_ * 2)(sumM) == 12),
    "foldMap: Stats of a log"             -> (() => foldMap(List(5, 3, 20))(toStats)(statsM) == Stats(3, 28, 20)),
    "foldMap: empty list gives empty"     -> (() => foldMap(List.empty[Int])(h => h)(maxM) == 0 && foldMap(List.empty[Int])(toStats)(statsM) == Stats(0, 0, 0)),
    "foldMap: keeps order"                -> (() => foldMap(List(1, 2, 3, 4, 5))(_.toString)(textM) == "12345" && foldMap(List(1, 2, 3))(List(_))(listM) == List(1, 2, 3)),
    "foldMap: f called once per element"  -> (() => {
      val seen = scala.collection.mutable.ListBuffer.empty[Int]
      foldMap(List(4, 5, 6))(h => { seen += h; h })(sumM)
      seen.toList == List(4, 5, 6)
    }),
    "foldMap: a million elements"         -> (() => foldMap(List.tabulate(1_000_000)(i => i % 5 + 1))(h => h)(sumM) == 3_000_000),
    "chunks: equals foldMap, sum"         -> (() => samples.forall(xs => (1 to 12).forall(n => foldMapChunks(xs, n)(h => h)(sumM) == foldMap(xs)(h => h)(sumM)))),
    "chunks: equals foldMap, max"         -> (() => samples.forall(xs => (1 to 12).forall(n => foldMapChunks(xs, n)(h => h)(maxM) == foldMap(xs)(h => h)(maxM)))),
    "chunks: equals foldMap, Stats"       -> (() => samples.forall(xs => (1 to 12).forall(n => foldMapChunks(xs, n)(toStats)(statsM) == foldMap(xs)(toStats)(statsM)))),
    "chunks: last short chunk is kept"    -> (() => foldMapChunks(List(1, 2, 3, 4, 5, 6, 7), 3)(h => h)(sumM) == 28 && foldMapChunks(List(5, 3, 20, 8), 3)(h => h)(maxM) == 20),
    "chunks: size larger than the list"   -> (() => foldMapChunks(List(1, 2, 3), 10)(h => h)(sumM) == 6 && foldMapChunks(List(1, 2, 3), 1)(h => h)(sumM) == 6),
    "chunks: empty list gives empty"      -> (() => foldMapChunks(List.empty[Int], 3)(h => h)(maxM) == 0 && foldMapChunks(List.empty[Int], 3)(toStats)(statsM) == Stats(0, 0, 0)),
    "chunks: keeps order"                 -> (() => foldMapChunks((1 to 10).toList, 3)(_.toString)(textM) == "12345678910" && foldMapChunks(List(1, 2, 3, 4, 5), 2)(List(_))(listM) == List(1, 2, 3, 4, 5)),
    "chunks: a million elements"          -> (() => foldMapChunks(List.tabulate(1_000_000)(i => i % 5 + 1), 250_000)(toStats)(statsM) == Stats(1_000_000, 3_000_000, 5))
  )
  var failed = 0
  for (name, check) <- cases do
    val ok = try check() catch case e: Throwable => false
    if !ok then failed += 1
    println(s"${if ok then "PASS" else "FAIL"}  $name")
  println(s"${cases.size - failed}/${cases.size}")
