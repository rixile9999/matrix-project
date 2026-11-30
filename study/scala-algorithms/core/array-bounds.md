---
chunk: array-bounds
needs: []
lang: Scala 3
---
### 1 범위 검사 먼저
> 빈 배열 `nums`와 `i = 0`을 두고, "`i`가 끝이거나 `nums(i)`가 0 이하"인지 예외 없이 검사하는 식을 쓴다.
```scala
val nums = Array.empty[Int]
val i = 0
i == nums.size || nums(i) <= 0   // true. 오른쪽은 평가하지 않는다
```

### 2 앞에서 n개
> `Array(4, 2, 0, 8)`의 앞 2개를 자르는 식을 쓴다.
```scala
Array(4, 2, 0, 8).take(2)   // Array(4, 2)
```

### 3 구간 자르기
> `Array(4, 2, 0, 8)`에서 인덱스 1부터 2까지를 자르는 식을 쓴다.
```scala
Array(4, 2, 0, 8).slice(1, 3)   // Array(2, 0). 끝은 미포함
```

### 4 범위를 넘겨도 안전
> 원소가 2개인 `Array(4, 2)`에서 앞 99개를 요청하는 식을 쓴다.
```scala
Array(4, 2).take(99)   // Array(4, 2)
```

### 5 경계 입력 세 가지
> 항상 돌려 볼 입력 세 가지를 `List`에 담는다: 빈 배열, 전부 양수, 첫 원소가 음수.
```scala
List(Array.empty[Int], Array(1, 2, 3), Array(-1, 2, 3))   // 빈 배열, 전부 통과, 첫 원소부터 실패
```
