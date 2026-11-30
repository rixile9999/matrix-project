---
chunk: function-values
needs: []
lang: Scala 3
---
### 1 함수 값
> `x`를 받아 `x + 1`을 돌려주는 함수 값 `inc`를 타입을 밝혀 만들고, `inc(1)`을 호출한다.
```scala
val inc: Int => Int = x => x + 1
inc(1)   // 2
```

### 2 함수를 돌려주는 함수
> `n`을 받아 "받은 수에 `n`을 더하는 함수"를 돌려주는 `adder`를 정의하고, `adder(3)(4)`를 호출한다.
```scala
def adder(n: Int): Int => Int = x => x + n
adder(3)(4)   // 7
```

### 3 돌려받은 함수에 이름 붙이기
> `adder`를 정의하고, `adder(3)`을 `add3`이라는 값에 담아 `add3(4)`를 호출한다.
```scala
def adder(n: Int): Int => Int = x => x + n
val add3: Int => Int = adder(3)
add3(4)   // 7
```

### 4 실패할 수 있는 함수
> 문자열을 받아 `Option[Int]`를 돌려주는 함수 값 `parse`를 만들고, `"4"`와 `"x"`로 호출한다.
```scala
val parse: String => Option[Int] = _.toIntOption
parse("4")   // Some(4)
parse("x")   // None
```
