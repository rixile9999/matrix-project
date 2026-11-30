---
chunk: contracts
needs: []
lang: Scala 3
---
### ~1 입력 조건 / Input condition
> 정수 `n`이 양수일 때만 그대로 반환하는 `positive`를 정의하고 `positive(3)`을 출력한다. / Define `positive` to accept only a positive integer `n` and return it; print `positive(3)`.
```scala
object InputContract {
  def positive(n: Int): Int = {
    require(n > 0)
    n
  }
  def main(args: Array[String]): Unit = println(positive(3)) // 3
}
```

### ~2 결과 조건 / Result condition
> 정수 `n`을 그대로 반환하는 `identity`에 결과 `r`이 `n`과 같다는 계약을 붙이고 `identity(4)`를 출력한다. / Define `identity` returning integer `n`, specify that result `r` equals `n`, and print `identity(4)`.
```scala
object OutputContract {
  def identity(n: Int): Int = {
    n
  }.ensuring(r => r == n)
  def main(args: Array[String]): Unit = println(identity(4)) // 4
}
```

### ~3 중간 성질 / Intermediate property
> `n`에 3을 넣고 `n`이 양수라는 실행 중 검사를 작성한 뒤 `n`을 출력한다. / Set `n` to 3, check at runtime that it is positive, then print `n`.
```scala
object IntermediateCheck {
  def main(args: Array[String]): Unit = {
    val n = 3
    assert(n > 0)
    println(n) // 3
  }
}
```

### 4 입력 조건 / Input condition
> 실행 골격(`object`와 `main`)을 포함한 전체 프로그램을 쓴다. 같은 동작의 Scala 3 진입점 문법도 허용한다. / Write the complete program, including its entry point; equivalent Scala 3 entry-point syntax is accepted. 정수 `n`이 양수일 때만 그대로 반환하는 `positive`를 정의하고 `positive(3)`을 출력한다. / Define `positive` to accept only a positive integer `n` and return it; print `positive(3)`.
```scala
object InputContract {
  def positive(n: Int): Int = {
    require(n > 0)
    n
  }
  def main(args: Array[String]): Unit = println(positive(3)) // 3
}
```

### 5 결과 조건 / Result condition
> 실행 골격(`object`와 `main`)을 포함한 전체 프로그램을 쓴다. 같은 동작의 Scala 3 진입점 문법도 허용한다. / Write the complete program, including its entry point; equivalent Scala 3 entry-point syntax is accepted. 정수 `n`을 그대로 반환하는 `identity`에 결과 `r`이 `n`과 같다는 계약을 붙이고 `identity(4)`를 출력한다. / Define `identity` returning integer `n`, specify that result `r` equals `n`, and print `identity(4)`.
```scala
object OutputContract {
  def identity(n: Int): Int = {
    n
  }.ensuring(r => r == n)
  def main(args: Array[String]): Unit = println(identity(4)) // 4
}
```

### 6 중간 성질 / Intermediate property
> 실행 골격(`object`와 `main`)을 포함한 전체 프로그램을 쓴다. 같은 동작의 Scala 3 진입점 문법도 허용한다. / Write the complete program, including its entry point; equivalent Scala 3 entry-point syntax is accepted. `n`에 3을 넣고 `n`이 양수라는 실행 중 검사를 작성한 뒤 `n`을 출력한다. / Set `n` to 3, check at runtime that it is positive, then print `n`.
```scala
object IntermediateCheck {
  def main(args: Array[String]): Unit = {
    val n = 3
    assert(n > 0)
    println(n) // 3
  }
}
```

