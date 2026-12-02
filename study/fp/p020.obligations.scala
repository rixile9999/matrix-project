// p020 의무 파일 / obligations for p020. 채점기가 제출 코드를 `object Learner`로 감싸 이 파일과 함께 검증한다.
// The grader wraps the submission in `object Learner` and verifies it together with this file. Do not edit.
import stainless.lang._
import stainless.collection._

object Screens {
  case class Screen(pending: Option[BigInt], shown: List[String], next: BigInt)
  sealed abstract class Msg
  case class Ask() extends Msg
  case class Reply(id: BigInt, text: String) extends Msg
}

object Obligations {
  import Screens._
  import Learner.update

  def empty: Screen = Screen(None[BigInt](), Nil[String](), 0)

  // 단계 1: 구체적인 메시지 열 / stage 1: concrete message sequences
  def case1(): Unit = {
  }.ensuring(_ => update(empty, Ask()) == Screen(Some[BigInt](0), Nil[String](), 1))

  def case2(): Unit = {
  }.ensuring(_ => update(Screen(Some[BigInt](0), Nil[String](), 1), Reply(0, "a")) == Screen(None[BigInt](), List("a"), 1))

  def case3(): Unit = {
  }.ensuring(_ => update(Screen(Some[BigInt](1), List("x"), 2), Reply(0, "a")) == Screen(Some[BigInt](1), List("x"), 2))

  def case4(): Unit = {
  }.ensuring(_ => update(Screen(None[BigInt](), List("x"), 3), Reply(2, "a")) == Screen(None[BigInt](), List("x"), 3))

  def case5(): Unit = {
  }.ensuring(_ => update(update(empty, Ask()), Ask()) == Screen(Some[BigInt](1), Nil[String](), 2))

  def case6(): Unit = {
  }.ensuring(_ =>
    update(update(update(update(empty, Ask()), Ask()), Reply(0, "old")), Reply(1, "new")) ==
      Screen(None[BigInt](), List("new"), 2))

  def case7(): Unit = {
  }.ensuring(_ =>
    update(update(update(update(empty, Ask()), Reply(0, "a")), Ask()), Reply(1, "b")) ==
      Screen(None[BigInt](), List("b", "a"), 2))

  // 단계 2·3: 정리 문장은 고정이다 / stages 2-3: the statements are fixed
  def staleCheck(s: Screen, id: BigInt, t: String): Unit = {
    require(s.pending != Some(id))
  }.ensuring(_ => update(s, Reply(id, t)) == s)

  def duplicateCheck(s: Screen, id: BigInt, t: String): Unit = {
  }.ensuring(_ => update(update(s, Reply(id, t)), Reply(id, t)) == update(s, Reply(id, t)))
}
