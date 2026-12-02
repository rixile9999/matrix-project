import stainless.lang._
import stainless.collection._

// 채점 파일이 정의한다. 학습자는 다시 정의하지 않는다. / Owned by the grader; learners must not redefine it.
case class Fighter(hp: BigInt, maxHp: BigInt) {
  require(0 <= hp && hp <= maxHp)
}

// 학습자의 Duel.damage / healF / fight 를 부르는 고정된 정리(定理)들. 이름은 채점기가 단계별로 읽는다.
// Fixed theorems about the learner's Duel.damage / healF / fight. The grader reads the names to report stages.
object Obligations {
  def specDamage(f: Fighter, d: BigInt): Unit = {
    require(d >= 0)
  }.ensuring(_ => {
    val r = Duel.damage(f, d)
    r.maxHp == f.maxHp && (if (f.hp - d < 0) r.hp == BigInt(0) else r.hp == f.hp - d)
  })

  def specHeal(f: Fighter, n: BigInt): Unit = {
    require(n >= 0)
  }.ensuring(_ => {
    val r = Duel.healF(f, n)
    r.maxHp == f.maxHp && (if (f.hp + n > f.maxHp) r.hp == f.maxHp else r.hp == f.hp + n)
  })

  def specFightNil(f: Fighter): Unit = {
  }.ensuring(_ => Duel.fight(f, Nil[BigInt]()) == f)

  def specFightCons(f: Fighter, d: BigInt, t: List[BigInt]): Unit = {
    require(d >= 0 && t.forall(_ >= 0))
  }.ensuring(_ => Duel.fight(f, Cons(d, t)) == Duel.fight(Duel.damage(f, d), t))

  def valueDamageFloor(): Unit = {
  }.ensuring(_ => Duel.damage(Fighter(5, 20), 9) == Fighter(0, 20))

  def valueDamagePlain(): Unit = {
  }.ensuring(_ => Duel.damage(Fighter(10, 20), 3) == Fighter(7, 20))

  def valueHealCap(): Unit = {
  }.ensuring(_ => Duel.healF(Fighter(18, 20), 5) == Fighter(20, 20))

  def valueHealPlain(): Unit = {
  }.ensuring(_ => Duel.healF(Fighter(10, 20), 4) == Fighter(14, 20))

  def valueFightSequence(): Unit = {
  }.ensuring(_ => Duel.fight(Fighter(10, 20), List[BigInt](3, 4)) == Fighter(3, 20))

  def valueFightFloor(): Unit = {
  }.ensuring(_ => Duel.fight(Fighter(5, 20), List[BigInt](3, 4, 1)) == Fighter(0, 20))
}
