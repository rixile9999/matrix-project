import stainless.lang._
import stainless.collection._

// 채점 파일이 정의한다. 학습자는 다시 정의하지 않는다. / Owned by the grader; learners must not redefine it.
def sumOf(xs: List[BigInt]): BigInt = xs match {
  case Nil()      => BigInt(0)
  case Cons(h, t) => h + sumOf(t)
}

// 학습자의 Lemmas.sumAppend / mapFusion 을 부르는 고정된 정리(定理). 채점기는 이름으로 결과를 읽는다.
// Fixed theorems that call the learner's Lemmas.sumAppend / mapFusion. The grader reads the names to report stages.
object Obligations {
  //@@ sumAppend
  def sumAppendHolds(a: List[BigInt], b: List[BigInt]): Unit = {
    Lemmas.sumAppend(a, b)
  }.ensuring(_ => sumOf(a ++ b) == sumOf(a) + sumOf(b))
  //@@ end

  //@@ mapFusion
  def mapFusionHolds[A, B, C](xs: List[A], f: A => B, g: B => C): Unit = {
    Lemmas.mapFusion(xs, f, g)
  }.ensuring(_ => xs.map(f).map(g) == xs.map(x => g(f(x))))
  //@@ end
}
