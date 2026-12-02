# 집필 계약 / Writing contract

모든 장이 지키는 약속. 장을 쓰는 에이전트는 이 파일, [OUTLINE.md](OUTLINE.md), 말투 기준인 [ch01.md](ch01.md)를 먼저 읽는다.

## 1. 말투와 구성
- 한국어, ~다 체. 짧은 문단. 아픔(직접 겪는 버그) → 다시 발명 → 이름 → 장 끝 문제.
- 몇 문단마다 "실행 전에 맞혀 보자." + 구체적 질문, 답은 그 뒤에. 장마다 5–7개.
- 재미는 내용(긴장, 반전, 보상)에서 낸다. 내용과 무관한 농담·일화·칭찬·이모지·"이 장에서는 ~를 배운다" 목록은 쓰지 않는다.
- 정의는 정확하게. 영어 용어는 처음 한 번 괄호로.
- 분량: 직접 예측하고 실행하는 독자 기준 15–25분, 코드 포함 약 6,000–9,000자.
- 제목 `# N장. 제목`. 끝은 `## 정리`(세 줄) 다음 `[장 끝 문제](../../fp/pNNN.md) — N분짜리 문제다. <한 줄>`. 문제의 풀이는 말하지 않는다.
- 영어판은 아직 쓰지 않는다(말투 확정 뒤 일괄).

## 2. 던전 세계
- 텍스트 턴제 던전. 층(floor)을 내려간다. 3층 보스 `Drake`(hp 40). 졸개 `Bat`(5), `Rat`(3), `Orc`(20), `Imp`(8).
- 장 본문의 타입: `Player`, `Monster(name, hp)`, `GameState`, `Room`, `Floor` 등. 1장은 `Monster(name, hp)`, `GameState(floor, boss)`, `attackBoss`, `descend`를 썼다. 필요한 필드는 장마다 덧붙여도 된다.
- 장 끝 문제는 본문과 **다른 타입·함수 이름**을 쓴다(아래 장별 표). 본문은 자기 장뿐 아니라 **어느 장의 금지 이름도** 타입·함수 이름으로 쓰지 않는다(예: 5장 본문이 2장 문제의 `Foe`를 쓰면 혼동된다). 본문은 그 이름들을 정의하지 않고, 같은 규칙(같은 상한·하한·메시지)을 구현해 보이지 않는다. 일반적인 생각은 본문이 가르친다. 문제는 그것을 새 문맥에 옮기는 전이다.
- 떡밥: 프롤로그의 `var total` 미스터리 → 14장에서 풀림. 1장의 빈 목록 `tail` 예외 → 6장. 3장의 스택 넘침 → 4장 `foldLeft`. 5장의 있을 수 없는 상태 → 19장 증명. 8장의 `for` 해부 → 15장. 9장의 법칙 → 14장 모노이드 법칙 → 18장 "테스트는 표본, 증명은 전부". 11장의 `State` → 20장 상태 기계. 12장의 경계 → 20장(이 플랫폼이 실제로 그렇게 만들어졌다).

## 3. 코드 블록 규칙 (기계 검사 대상)
- Scala 3.3.8: `scala-cli run --scala 3.3.8 file.scala`.
- ` ```scala ` 블록에 `@main`이 있으면 실행 가능한 완전한 프로그램이다. 그 뒤에 오는 첫 펜스 블록이 정보 문자열 없는 ` ``` `이면 그 프로그램의 **표준 출력과 정확히 같아야** 한다(사이에는 산문만).
- 컴파일 오류, 예외 스택, 실행마다 다른 출력은 ` ```text `로 쓴다. 비교하지 않는다. 컴파일 오류는 실제 출력에서 파일 경로 줄만 뺀다.
- `@main` 없는 ` ```scala ` 조각은 본문에 "조각"임을 밝히고, 에이전트가 완전한 프로그램에 넣어 따로 확인한다.
- Stainless 코드는 ` ```scala `(`import stainless...`)로 그 블록만으로 검증되는 완전한 파일(`object`로 감싼다), 결과는 ` ```text `. `check.mjs`가 `study/stainless/verify.sh`로 블록마다 검증한다. 일부러 실패를 보이는 블록은 바로 뒤 ` ```text ` 출력에 `invalid`가 들어간다.
- 검사: `node study/book/check.mjs study/book/fp/<파일>.md`가 "all checks passed"를 내야 한다.
- 외부 라이브러리는 9장의 ScalaCheck(블록 안 `//> using dep org.scalacheck::scalacheck:1.18.1`)와 18–20장의 Stainless만.

## 4. 그림
- 장마다 2–4개, `figures/chNN-<이름>.svg`. 본문에 `![짧은 캡션](figures/chNN-xxx.svg)` 다음 줄에 이탤릭 캡션 한 줄.
- 언어 중립: 코드 식별자·값·기호(✗, ✓, =, ≠)·화살표만. `never visited`, `one frame`, `pending` 같은 영어 단어·문장도 넣지 않는다. 설명은 캡션에.
- 스타일: 둥근 배경 카드 `#faf9f6`, 잉크 `#262626`, 흐림 `#64625c`, 선 `#d9d5cc`, 강조 `#71512d`, 경보색 `#b4432f`(그 장의 "배신"·깨지는 지점에만). `font-family="JetBrains Mono, ui-monospace, Menlo, monospace"`, 폭 640–720, `viewBox`, `<marker>` 화살촉. 그림자·그라데이션 없음.
- `xmllint --noout`, `rsvg-convert -w 1100 x.svg -o x.png`로 렌더해 직접 보고 겹침·잘림을 고친다.

## 5. 장 끝 문제 (`study/fp/pNNN.md`, NNN = 장 번호)
- 형식은 [p001.md](../../fp/p001.md)·[p001.tests.scala](../../fp/p001.tests.scala)를 그대로 따른다. 한국어·영어 문단 병기. 머리말 `id`, `field: fp`, `parent: null`, `depth: 0`, `limit`, `targets`(한/영), `gap: null`, `source: internal`, `verified`.
- 채점: `pNNN.tests.scala`, `@main def pNNNTests()`, 사례마다 try/catch, `PASS  이름`/`FAIL  이름`, 마지막 줄 `k/n`. 외부 의존성 없음(무작위 입력은 `scala.util.Random(시드)`로 직접). 복합 문제는 사례 이름 앞에 단계(`[1]`, `[2]` …)를 붙여 중간 진척을 보인다.
- Stainless 문제(18–20장)는 `pNNN.tests.py`(머리말 `tests: pNNN.tests.py`): 답의 Scala 블록을 꺼내 고정된 의무 파일과 함께 `study/stainless/verify.sh`로 검증하고, 학습자가 정리(定理) 문장을 바꾸거나 약하게 하지 못하게 한다. 형식은 [stainless/p001.tests.py](../../stainless/p001.tests.py) 참고. 성공 시 `PASS …`와 `k/n`, 실패 시 `FAIL …`.
- 검증(직접 실행): 임시 폴더에 `study/fp/project.scala`, 채점 파일, `answer.scala`를 두고 `scala-cli run project.scala answer.scala pNNN.tests.scala`.
  1. 모범답안 → 전부 PASS. 2. 빈 답(본문 `???`) → 컴파일되고 전부(또는 거의 전부) FAIL. 3. 그럴듯한 오답 → 해당 사례만 FAIL.
  모두 확인한 뒤에만 `verified: true`. 모범답안·빈 답·오답은 저장소에 두지 않고 스크래치의 `chNN/ref/`, `chNN/stub/`, `chNN/wrong/`에 둔다.
- 학습자가 다시 정의하면 안 되는 타입은 채점 파일이 정의하고 지문에 그렇게 쓴다.

## 6. 장별 명세
유형: write 작성 · fix 수정 · refactor 리팩터 · complete 완성. 문제 시그니처는 그대로 쓴다(이름·순서 고정).

### 프롤로그. 세 줄짜리 배신 (14장 에이전트가 쓴다, `prologue.md`)
여러 스레드가 `var total`에 피해량을 더한다. 실행마다 다른 합(` ```text `로 실제 두세 번의 출력). 답은 주지 않고 "14장에서 돌아온다". 1,500–2,500자, 그림 1개, 문제 없음.

### 2장. 함수도 값이다 — refactor, 7m
아픔: 공식 한 줄만 다른 공격 함수 다섯 개 복붙. 개념: 함수 타입 `A => B`, 함수를 넘기기·돌려받기, 클로저, `andThen`/`compose`.
```scala
case class Foe(name: String, hp: Int, armor: Int)        // 채점 파일이 정의
type Rule = (Int, Foe) => Int                              // 채점 파일이 정의
val pierce: Rule                                           // 피해 = power (방어 무시)
val blunt: Rule                                            // 피해 = max(1, power - armor)
def boosted(k: Int, rule: Rule): Rule                      // 피해 = k * rule(power, foe)
def hitWith(rule: Rule): (Int, Foe) => Foe                 // hp -= 피해, 0 밑으로 안 감
```
지문에는 복붙된 함수 다섯 개를 보여 주고 위 다섯 정의로 줄이게 한다. 금지 이름: `Foe`, `Rule`, `pierce`, `blunt`, `boosted`, `hitWith`.

### 3장. 반복문 없는 반복 — write, 7m
아픔: 인덱스 `while`의 off-by-one(마지막 방을 빠뜨림). 개념: `Nil`/`::` 구조적 재귀, 정수 재귀, 꼬리 재귀와 누적값, `@tailrec`, 깊은 재귀의 `StackOverflowError`(` ```text `).
```scala
def total(hits: List[Int]): Int              // 합. 1,000,000개에서도 넘치지 않아야 함
def alive(hps: List[Int]): Int               // hp > 0 인 개수
def corridor(from: Int, to: Int): List[Int]  // from..to 포함, from > to 면 Nil
```
`while`·`var`·`sum`·`count`·`filter`·`Range` 금지(채점이 강제하진 않음). 금지 이름: `total`, `alive`, `corridor`.

### 4장. 세 번 쓴 코드 — complete, 8m
아픔: 모양이 같은 루프 셋(피해 두 배, 죽은 몬스터 제거, hp 합). 개념: `map`·`filter` 발명, `foldRight`, 모든 루프는 fold, 3장 스택 넘침의 답으로 `foldLeft`.
```scala
def foldL[A, B](xs: List[A], z: B)(f: (B, A) => B): B   // 꼬리 재귀, 1,000,000개 OK
def reverseL[A](xs: List[A]): List[A]                    // foldL만으로
def mapL[A, B](xs: List[A])(f: A => B): List[B]          // foldL·reverseL만으로, 순서 유지
def filterL[A](xs: List[A])(p: A => Boolean): List[A]    // foldL·reverseL만으로, 순서 유지
```
지문은 `foldL` 골격 일부를 채운 완성형. 본문은 `foldRight` 기반 `map`/`filter`를 다른 이름으로 보이되 위 이름은 정의하지 않는다. 금지 이름: `foldL`, `reverseL`, `mapL`, `filterL`.

### 5장. 있을 수 없는 상태 — refactor, 10m
아픔: `Monster(hp, isDead, isPoisoned, poisonTurns)` — 죽었는데 hp 30, 중독 아닌데 남은 턴 3. 개념: `enum`/ADT, 패턴 매칭과 완전성 경고, "잘못된 상태를 표현할 수 없게".
학습자가 정확히 이 타입을 정의한다:
```scala
enum Status:
  case Alive(hp: Int)
  case Poisoned(hp: Int, turns: Int)
  case Dead
def tick(s: Status): Status         // Poisoned(hp,t): hp-2, t-1. hp<=0 → Dead, 아니면 t==0 → Alive(hp). Alive·Dead 그대로
def heal(s: Status, n: Int): Status // Alive(hp+n), Poisoned(hp+n, t), Dead 그대로
def fromFlags(hp: Int, dead: Boolean, poisonTurns: Int): Status  // dead 또는 hp<=0 → Dead; poisonTurns>0 → Poisoned; 아니면 Alive
```
지문은 플래그 클래스를 보여 준다. 금지 이름: `Status`, `Alive`, `Poisoned`, `tick`, `heal`, `fromFlags`(본문은 `Life`/`Burning` 같은 다른 이름).

### 6장. null의 사과 — write, 7m
아픔: `null` 방에서 NPE로 게임이 꺼짐, 1장의 빈 목록 `tail`. 개념: `Option`을 직접 발명(`Maybe` 같은 이름), `match`로 다루기, `None`이 타입에 드러난다.
```scala
case class Room(id: Int, monster: Option[String], exits: Map[String, Int])  // 채점 파일이 정의
def roomAt(rooms: List[Room], id: Int): Option[Room]              // 재귀 + match
def go(rooms: List[Room], from: Int, dir: String): Option[Room]   // 출발 방 → exits.get(dir) → 도착 방
def monsterIn(rooms: List[Room], id: Int): Option[String]         // 방이 없거나 몬스터가 없으면 None
```
`Option`의 메서드(`map`, `flatMap`, `getOrElse`, `fold`, `find` …) 금지, `match`만. 금지 이름: `roomAt`, `go`, `monsterIn`, `Room`의 이 필드 구성.

### 7장. 이유 있는 실패 — write, 8m
아픔: `None`만 남아 무엇이 왜 실패했는지 모름. 개념: `Either[E, A]`, 오류를 ADT로, 첫 오류 유지.
```scala
enum Cmd:                                   // 채점 파일이 정의
  case Go(dir: String)
  case Attack(target: Int)
  case Drink
def parse(line: String): Either[String, Cmd]
// 앞뒤 공백 무시, 단어는 공백 하나 이상으로 구분
// ""            → Left("empty")
// "go <d>"      → d ∈ {north, south, east, west} 이면 Go(d), 아니면 Left("bad dir: <d>")
// "attack <n>"  → n이 양의 정수면 Attack(n), 아니면 Left("bad target: <n>")
// "drink"       → Drink
// 그 밖         → Left("unknown: <첫 단어>")   (인자 개수가 틀려도 unknown)
```
`Either`의 메서드 금지, `match`만. 금지 이름: `Cmd`, `parse`와 이 메시지들.

### 8장. 계단식 지옥 — refactor, 8m
아픔: 중첩 `match`가 오른쪽으로 밀려남. 개념: `flatMap`이 저절로 나타남, `map`은 `flatMap` + 감싸기, `for`가 `flatMap`/`map`으로 풀리는 방식.
```scala
// 채점 파일이 정의: parseTarget: String => Either[String, Int]; hpOf: Int => Either[String, Int]; requireAlive: Int => Either[String, Int]
def bind[E, A, B](e: Either[E, A])(f: A => Either[E, B]): Either[E, B]  // match로
def mapE[E, A, B](e: Either[E, A])(f: A => B): Either[E, B]             // bind로
def plan(line: String): Either[String, Int]   // 표준 Either의 for로: parseTarget → hpOf → requireAlive → 남은 hp (hp - 5, 0 미만이면 0)
```
지문은 계단식 `plan` 원본을 보여 준다. 실패 시 뒤 단계는 호출되지 않아야 한다. 금지 이름: `bind`, `mapE`, `plan`.

### 9장. 법칙 — write, 10m
아픔: 겉보기 멀쩡한 `flatMap`이 리팩터링(식 재배열) 뒤 결과가 달라짐. 개념: 왼쪽 항등·오른쪽 항등·결합 법칙, ScalaCheck 속성 테스트로 깨진 구현 잡기, 법칙 = 리팩터링해도 된다는 허가.
```scala
case class Logged[A](value: A, log: List[String])     // 채점 파일이 정의
def pure[A](a: A): Logged[A]                           // 빈 로그
def flatMap[A, B](m: Logged[A])(f: A => Logged[B]): Logged[B]   // 로그는 m.log 다음 f의 로그
def map[A, B](m: Logged[A])(f: A => B): Logged[B]      // flatMap과 pure로
```
채점은 고정 사례 + 시드 고정 무작위 입력으로 세 법칙. 금지 이름: `Logged`, 그리고 본문이 Writer 모양을 같은 이름으로 구현하지 않는다(본문은 `Option`·자기 `Maybe`와 깨진 변형으로).

### 10장. 오류를 모두 모으려면 — write, 10m
아픔: 캐릭터 생성 폼이 첫 오류만 알려 줌. 개념: 모나드는 앞 결과가 뒤를 정하니 멈출 수밖에 없다, 독립 계산을 합치는 `map2`/Applicative.
```scala
enum V[+A]:                                   // 채점 파일이 정의
  case Ok(a: A)
  case Bad(errors: List[String])
case class Sheet(name: String, hp: Int, cls: String)   // 채점 파일이 정의
def map2[A, B, C](va: V[A], vb: V[B])(f: (A, B) => C): V[C]   // 오류는 va 것 다음 vb 것
def checkName(s: String): V[String]   // 비었으면 Bad(List("name: empty")), 12자 초과면 Bad(List("name: too long"))
def checkHp(n: Int): V[Int]           // 1..99 밖이면 Bad(List("hp: out of range"))
def checkCls(s: String): V[String]    // warrior|mage|rogue 아니면 Bad(List("class: unknown"))
def sheet(name: String, hp: Int, cls: String): V[Sheet]   // map2로, 오류는 name, hp, class 순
```
금지 이름: `V`, `Sheet`, `map2`, `checkName`, `checkHp`, `checkCls`, `sheet`.

### 11장. 주사위를 굴리는 순수 함수 — write, 10m
아픔: `Random` 때문에 전투 테스트가 재현 안 됨. 개념: 상태를 받아 새 상태를 돌려주기, 반복되는 배관 → `State` 발명, `map`/`flatMap`, 시드 고정 재현.
```scala
case class Rng(seed: Long):                    // 채점 파일이 정의
  def next: (Int, Rng) =
    val s = (seed * 0x5DEECE66DL + 0xBL) & 0xFFFFFFFFFFFFL
    ((s >>> 16).toInt, Rng(s))
type Rand[A] = Rng => (A, Rng)                 // 채점 파일이 정의
def unit[A](a: A): Rand[A]
def mapR[A, B](r: Rand[A])(f: A => B): Rand[B]
def flatMapR[A, B](r: Rand[A])(f: A => Rand[B]): Rand[B]
val d6: Rand[Int]                // next의 n → Math.floorMod(n, 6) + 1
val attack: Rand[Int]            // d6 두 번의 합 (첫 굴림 다음 둘째)
def rolls(k: Int): Rand[List[Int]]  // d6 k번, 굴린 순서대로
```
금지 이름: `Rng`, `Rand`, `unit`, `mapR`, `flatMapR`, `d6`, `attack`, `rolls`(본문은 `Seed`/`Dice` 등).

### 12장. 경계선 — refactor, 10m
아픔: `println`·`readLine`이 로직 사이에 박혀 테스트 불가. 개념: 출력도 데이터로 돌려주기, 효과를 값으로, 순수한 핵심과 얇은 껍질(functional core, imperative shell).
```scala
case class Game(hp: Int, floor: Int)          // 채점 파일이 정의
def step(g: Game, input: String): (Game, List[String])
// "down" → floor+1, 출력 List(s"floor ${floor}")
// "rest" → hp+3 (최대 20), 출력 List(s"hp ${hp}")
// "look" → 그대로, 출력 List(s"floor ${floor}", s"hp ${hp}")
// 그 밖  → 그대로, 출력 List("?")
def run(g: Game, inputs: List[String]): (Game, List[String])   // 차례로 step, 출력은 이어 붙임
```
지문은 콘솔과 뒤섞인 원본 루프를 보여 준다. 금지 이름: `Game`, `step`, `run`과 이 출력 형식.

### 13장. 게으름의 힘 — write, 8m
아픔: 무한한 던전 층을 미리 만들 수 없음. 개념: 엄격/지연 평가, by-name 인자, `lazy val`, `LazyList`, 필요한 만큼만 계산됨을 관찰.
```scala
def unfoldL[S, A](s: S)(f: S => Option[(A, S)]): LazyList[A]   // f가 None이면 끝. 강제된 만큼만 f 호출
def floorsFrom(n: Int): LazyList[Int]                          // n, n+1, ... 무한 (unfoldL로)
def firstAtLeast(k: Int, xs: LazyList[Int]): Int               // k 이상인 첫 원소의 위치(0부터). 없으면 -1 (유한 목록)
```
채점은 호출 횟수를 세는 `f`로 지연을 확인. 금지 이름: `unfoldL`, `floorsFrom`, `firstAtLeast`.

### 14장. 합치기의 대수 — write, 8m (+ 프롤로그)
아픔: 프롤로그의 미스터리 해결 — 공유 `var` 대신 조각별로 합치고 결과를 합치면 결정적이다. 그때 필요한 조건이 결합법칙과 항등원. 개념: Semigroup·Monoid, 법칙, `foldMap`, 조각으로 나눠 합쳐도 같다.
```scala
trait Monoid[A]:                               // 채점 파일이 정의
  def empty: A
  def combine(x: A, y: A): A
case class Stats(count: Int, total: Int, max: Int)   // 채점 파일이 정의
val sumM: Monoid[Int]
val maxM: Monoid[Int]                // 피해는 0 이상이라 empty = 0
val statsM: Monoid[Stats]            // empty = Stats(0, 0, 0), 필드별로 합/합/최대
def foldMap[A, B](xs: List[A])(f: A => B)(m: Monoid[B]): B
def foldMapChunks[A, B](xs: List[A], size: Int)(f: A => B)(m: Monoid[B]): B  // size개씩 나눠 각각 foldMap 후 합침. foldMap과 같은 결과
```
금지 이름: `Monoid`(본문은 `Combine` 같은 이름으로 발명 후 "정식 이름은 Monoid"라고만), `Stats`, `sumM`, `maxM`, `statsM`, `foldMap`, `foldMapChunks`.

### 15장. 타입클래스 — complete, 10m
아픔: `Option`·`Either`·`Rand`용으로 같은 `twice`를 세 벌. 개념: `trait F[_]`, `given`/`using`, 문맥 경계, 8장의 `for`가 기대는 메서드, 타입 람다.
```scala
trait Monad[F[_]]:                             // 채점 파일이 정의
  def pure[A](a: A): F[A]
  def flatMap[A, B](fa: F[A])(f: A => F[B]): F[B]
  def map[A, B](fa: F[A])(f: A => B): F[B] = flatMap(fa)(a => pure(f(a)))
given optionMonad: Monad[Option]
given eitherMonad[E]: Monad[[A] =>> Either[E, A]]
def twice[F[_], A](fa: F[A])(f: A => F[A])(using m: Monad[F]): F[A]     // fa에 f를 두 번 차례로
def both[F[_], A, B](fa: F[A], fb: F[B])(using m: Monad[F]): F[(A, B)]  // fa 다음 fb
```
지문은 `optionMonad`를 채워 주고 나머지를 비워 둔 완성형. 금지 이름: `optionMonad`, `eitherMonad`, `twice`, `both`(본문은 `Chain`/`Stepper` 같은 이름으로 발명, `Monad`라는 이름은 말해도 되지만 위 given 정의를 보이지 않는다).

### 16장. 뒤집기 — write, 8m
아픔: `List[Option[A]]`를 손으로 펼치는 지옥. 개념: `sequence`/`traverse`, 일반화하면 Applicative 하나로 된다.
```scala
def traverseO[A, B](xs: List[A])(f: A => Option[B]): Option[List[B]]   // 하나라도 None이면 None, 순서 유지
def sequenceE[E, A](xs: List[Either[E, A]]): Either[E, List[A]]        // 첫 Left
def priceAll(items: List[String], shop: Map[String, Int]): Option[Int] // 모두 있으면 가격 합, 하나라도 없으면 None (traverseO로)
```
금지 이름: `traverseO`, `sequenceE`, `priceAll`.

### 17장. 작은 언어 — write(복합), 20m, 단계별 채점
아픔: 명령 처리가 거대한 `if`. 개념: 명령을 ADT로(프로그램 = 데이터), 해석기, 파서 조합기(`Parser[A] = String => Option[(A, String)]` 류)를 직접 발명.
```scala
enum Cmd:                                       // 채점 파일이 정의
  case Go(dir: String)
  case Attack(n: Int)
  case Repeat(times: Int, body: List[Cmd])
case class Summary(moves: List[String], damage: Int)   // 채점 파일이 정의
def parse(src: String): Either[String, List[Cmd]]
// 문법: cmds := cmd (';' cmd)* ; cmd := "go" dir | "attack" int | "repeat" int "{" cmds "}" ; 공백 자유
// dir ∈ {north,south,east,west}. 실패하면 Left(아무 비어 있지 않은 메시지)
def eval(cmds: List[Cmd]): Summary   // Go는 moves에 차례로, Attack n은 damage += n, Repeat는 body를 times번
```
단계: [1] 단일 명령 파싱, [2] 연속 명령, [3] 중첩 repeat, [4] 오류 입력, [5] eval. 금지 이름: `Cmd`(이 구성), `Summary`, `parse`, `eval`과 이 문법(본문은 더 작은 계산기 언어 또는 다른 명령 집합으로 파서 조합기를 발명).

### 18장. 테스트가 닿지 않는 곳 — complete, 10m, Stainless
아픔: 속성 테스트 백만 번이 놓친 경계(예: 오버플로나 드문 길이). 개념: 손으로 하는 등식 추론(귀납), Stainless의 `ensuring`, 귀납 증명(`decreases`, 재귀 호출로 귀납 가정).
```scala
import stainless.lang._
import stainless.collection._
// 의무 파일이 정의 (학습자는 다시 정의하지 않음):
def sumOf(xs: List[BigInt]): BigInt = xs match { case Nil() => BigInt(0); case Cons(h, t) => h + sumOf(t) }
// 학습자:
def sumAppend(a: List[BigInt], b: List[BigInt]): Unit = {
  ...
}.ensuring(_ => sumOf(a ++ b) == sumOf(a) + sumOf(b))
def mapFusion[A, B, C](xs: List[A], f: A => B, g: B => C): Unit = {
  ...
}.ensuring(_ => xs.map(f).map(g) == xs.map(x => g(f(x))))
```
주의: Stainless 라이브러리의 `++`·`size`·`content` 등에는 이미 사후조건이 붙어 있어 그런 성질은 빈 증명으로도 통과한다. 문제와 본문의 "귀납이 필요한" 예는 라이브러리가 모르는 자기 함수(`sumOf`처럼)에 대한 성질로 고르고, 빈 증명(본문 `()`)이 실제로 실패하는지 확인한다. `ListSpecs`·`@extern`·`assume`·`@library` 금지(채점이 검사). 정리 문장은 고정(채점이 비교). 금지: 본문이 이 두 보조정리를 증명해 보이지 않는다(본문은 다른 자기 함수, 예: `countIf`·`reverse`의 성질로). 금지 이름: `sumOf`, `sumAppend`, `mapFusion`.

### 19장. 불변식 — fix, 12m, Stainless
아픔: 5장에서 막은 잘못된 상태가 다른 경로(회복·피해 조합)로 새어 들어옴. 개념: 클래스 불변식 `require`, 전이가 불변식을 보존함을 증명, 목록 전체 접기에도 보존.
```scala
case class Fighter(hp: BigInt, maxHp: BigInt):  // 채점 의무 파일이 정의 (require(0 <= hp && hp <= maxHp))
def damage(f: Fighter, d: BigInt): Fighter      // require(d >= 0). 결과 불변식 유지
def healF(f: Fighter, n: BigInt): Fighter       // require(n >= 0). 결과 불변식 유지
def fight(f: Fighter, ds: List[BigInt]): Fighter  // require(ds.forall(_ >= 0)). 차례로 damage
```
지문은 Stainless가 반례를 내는 깨진 구현(상한·하한 누락)을 보여 주고 고치게 한다. 금지: 본문은 다른 타입(`Gauge`/`Mana` 등)으로.

### 20장. 늦게 온 메시지 — write(복합), 20m, Stainless
아픔: 이전 요청의 늦은 응답이 현재 화면을 덮어씀(이 플랫폼에서 실제로 증명하는 성질). 개념: 상태 기계, 요청 번호, "늦은 응답·중복 응답은 상태를 바꾸지 않는다"를 증명, 11장 `State`·12장 경계와 연결.
```scala
case class Screen(pending: Option[BigInt], shown: List[String], next: BigInt)  // 의무 파일이 정의
sealed abstract class Msg                                              // 의무 파일이 정의
case class Ask() extends Msg
case class Reply(id: BigInt, text: String) extends Msg
def update(s: Screen, m: Msg): Screen
// Ask: pending = Some(next), next + 1. Reply(id, t): pending == Some(id) 이면 shown = t :: shown, pending = None; 아니면 그대로
def staleIgnored(s: Screen, id: BigInt, t: String): Unit = {
  require(s.pending != Some(id))
  ...
}.ensuring(_ => update(s, Reply(id, t)) == s)
def duplicateIgnored(s: Screen, id: BigInt, t: String): Unit = {
  ...
}.ensuring(_ => update(update(s, Reply(id, t)), Reply(id, t)) == update(s, Reply(id, t)))
```
단계: [1] update 동작(실행), [2] staleIgnored 증명, [3] duplicateIgnored 증명. 본문은 다른 상태 기계(예: 문 열기 요청)로.

### 에필로그. 지금까지 만든 것의 이름 (20장 에이전트, `epilogue.md`)
장마다 직접 만든 것 → Cats/ZIO/표준 라이브러리 이름 표(`Maybe`→`Option`, `Combine`→`Monoid`, `Rand`/`State`→`cats.data.State`, `V`→`Validated`, `traverse`, 효과 값→`IO` …). 마지막 한 줄: "처음 보는 추상을 만나면, 다시 발명해 본다." 1,500–2,500자, 그림 1개(사다리), 문제 없음.
