---
chunk: early-stop
needs: [array-bounds]
lang: Scala 3
---
### 1 조건이 유지되는 동안 반복
> `v`를 1에서 시작해 5보다 작은 동안 2배 하는 반복문을 쓰고, 마지막 줄에 `v`를 둔다.
```scala
var v = 1
while v < 5 do v *= 2
v   // 8
```

### 2 조건이 처음 참인 위치
> `Array(4, 2, 0, 8)`에서 0 이하가 처음 나오는 위치를 구하는 식을 쓴다.
```scala
Array(4, 2, 0, 8).indexWhere(_ <= 0)   // 2. 없으면 -1
```

### 3 앞에서 조건을 만족하는 원소
> `Array(4, 2, 0, 8)`의 앞에서부터 양수인 원소만 자르는 식을 쓴다.
```scala
Array(4, 2, 0, 8).takeWhile(_ > 0)   // Array(4, 2)
```

### 4 앞에서 조건을 만족하는 개수
> `Array(4, 2, 0, 8)`의 앞에서부터 양수가 이어지는 개수를 구하는 식을 쓴다.
```scala
Array(4, 2, 0, 8).segmentLength(_ > 0)   // 2
```

### 5 값을 들고 조기 종료
> `boundary`와 `break`로 `nums = Array(4, 2, 0, 8)`에서 0 이하가 처음 나오는 인덱스를 들고 빠져나온다. 없으면 `nums.length`다. import도 쓴다.
```scala
import scala.util.boundary, boundary.break

val nums = Array(4, 2, 0, 8)
boundary:
  for i <- nums.indices do
    if nums(i) <= 0 then break(i)
  nums.length
// 2
```

### 6 foldLeft는 끝까지 돈다
> `Array(4, 2, 0, 8)`을 `foldLeft`로 돌면서 원소마다 1을 더해 개수를 센다.
```scala
Array(4, 2, 0, 8).foldLeft(0)((acc, x) => acc + 1)   // 4. 중간에 못 멈춘다
```
