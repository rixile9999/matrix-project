---
chunk: scan-state
needs: [early-stop, array-bounds]
lang: Scala 3
---
### 1 개수 세기
> `Array(4, 2, 0, 8)`에서 양수의 개수를 `foldLeft`로 센다.
```scala
Array(4, 2, 0, 8).foldLeft(0)((acc, x) => if x > 0 then acc + 1 else acc)   // 3. x가 아니라 1을 더한다
```

### 2 최댓값 갱신
> `best = 2`, `cur = 3`을 두고, 둘 중 큰 값을 구하는 식을 쓴다.
```scala
val best = 2
val cur = 3
best.max(cur)   // 3
```

### 3 if는 값이다
> `a = 3`, `b = 5`를 두고, 둘 중 큰 값을 `if`로 골라 `x`에 담는다.
```scala
val a = 3
val b = 5
val x = if a > b then a else b   // 5. 삼항 연산자는 없다
```

### 4 가장 긴 양수 구간
> 가장 긴 양수 구간의 길이를 돌려주는 `longestPositiveRun`을 내부 헬퍼 `loop(i, cur, best)`와 꼬리 재귀로 쓰고, `Array(2, 5, 0, 3, 4, 1, -2)`로 호출한다.
```scala
def longestPositiveRun(nums: Array[Int]): Int =
  @annotation.tailrec
  def loop(i: Int, cur: Int, best: Int): Int =
    if i == nums.size then best
    else if nums(i) > 0 then loop(i + 1, cur + 1, best.max(cur + 1))
    else loop(i + 1, 0, best)
  loop(0, 0, 0)

longestPositiveRun(Array(2, 5, 0, 3, 4, 1, -2))   // 3
```
