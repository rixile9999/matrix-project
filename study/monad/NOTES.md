<!-- Generated from the *.lessons.md files of this folder. Do not edit: it is rewritten whole. -->

# Monad / 모나드

## 이어 붙이기 / Chaining

### 함수 리터럴의 `=>` 왼쪽에는 매개변수를, 오른쪽에는 함수 본문을 쓴다.
```scala
((word: String) => word.length)("cedar") // 5
```

### `Some(value)` 패턴은 `Option` 안의 값을 해당 분기에 바인딩한다.
```scala
Option("fern") match { case Some(word) => word.length > 3; case None => false } // true
```
`Option[String]`을 그대로 넘기는 대신 패턴에서 꺼낸 `String`을 사용할 수 있다.

### `None` 분기에서 `None`을 반환하면 다음 계산을 건너뛴다.
```scala
List.empty[String].headOption match { case Some(word) => Some(word.length); case None => None } // None
```
`match`는 선택된 분기의 식만 평가한다.

## 연산 / Operations

### 타입 인수를 명시할 때는 선언된 타입 매개변수에 맞춰 모두 쓴다.
```scala
def pair[L, R](left: L, right: R): (L, R) = (left, right)
val result = pair[Int, Boolean](12, true) // (12,true)
```
Scala가 인수에서 두 타입을 추론할 수 있으면 `pair(12, true)`처럼 타입 인수 목록 전체를 생략할 수 있다.

### 여러 매개변수 목록 중 일부만 적용하면 나머지 인수를 받는 함수로 사용할 수 있다.
```scala
def multiply(factor: Int)(number: Int): Int = factor * number
val timesSeven: Int => Int = multiply(7)
val product = timesSeven(9) // 63
```

### `map`은 함수 결과를 원소로 담고 `flatMap`은 함수가 반환한 컬렉션의 원소를 이어 붙인다.
```scala
val words = List("juniper", "eucalyptus")
val grouped = words.map(word => List(word.length)) // List(List(7), List(10))
val lengths = words.flatMap(word => List(word.length)) // List(7, 10)
```
함수가 원소 하나를 반환하면 `map`을 쓰고, 반환한 컬렉션의 원소를 펼치려면 `flatMap`을 쓴다.

## 자주 만나는 오류

### `Found:    Option[B]`
`B` 값을 받는 자리에 `Option[B]` 값이 전달됐다.
```scala
Option("moss") match { case Some(word) => word.startsWith("m"); case None => false } // true
```

### `Required: A => Option[C]`
함수를 반환할 때도 그 함수의 입력과 결과 타입이 선언된 반환 타입에 맞아야 한다.
```scala
{ val measure: String => Option[Int] = text => Some(text.length); measure("birch") } // Some(5)
```

### `Found:    (A => Option[Any]) => Option[Any]`
이 위치는 값을 기대하지만, 첫 번째 인수 목록만 넘긴 호출은 다음 인수 목록을 받는 함수로 해석됐다.
```scala
def subtract(left: Int)(right: Int): Int = left - right
val difference = subtract(19)(7) // 12
```

### `Not enough type arguments`
명시한 타입 인수의 개수가 메서드에 선언된 타입 매개변수의 개수보다 적다.
```scala
def second[L, R](left: L, right: R): R = right
val chosen = second[Boolean, Int](false, 11) // 11
```

### `Required: A => Option[Any]`
호출은 `Option`을 반환하는 함수를 요구하므로 일반 값을 반환하는 함수는 그 자리에 넘길 수 없다.
```scala
val lengths = Option("magnolia").flatMap(word => Some(word.length)) // Some(8)
```

## 용어

- **패턴 매칭 (pattern matching)** — 값을 `case` 패턴에 차례로 대조해 첫 번째로 맞는 분기를 실행하고 패턴에 이름이 있으면 해당 값을 바인딩하는 방식이다.
  ```scala
  Option(12) match { case Some(score) => score > 10; case None => false } // true
  ```
- **타입 매개변수 (Type parameter)** — 메서드나 클래스 선언에서 구체적인 타입을 대신하는 이름으로, 호출할 때 그 타입을 추론하거나 타입 인수로 지정한다.
  ```scala
  def duplicate[T](entry: T): List[T] = List(entry, entry)
  val flags = duplicate[Boolean](true) // List(true, true)
  ```
- **다형적 메서드 (Polymorphic method)** — 타입 매개변수를 선언해 같은 정의를 여러 타입에 사용할 수 있는 메서드다.
  ```scala
  def repeated[T](entry: T): (T, T) = (entry, entry)
  val flags = repeated(false) // (false,false)
  val numbers = repeated(13) // (13,13)
  ```
