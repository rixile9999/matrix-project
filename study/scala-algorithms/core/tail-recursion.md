---
chunk: tail-recursion
needs: []
lang: Scala 3
---
### 1 꼬리 재귀
> `n`번 세어 `n`을 돌려주는 `count`를 내부 헬퍼 `loop(i, acc)`와 `@annotation.tailrec`으로 쓰고, `count(100000)`을 호출한다.
```scala
def count(n: Int): Int =
  @annotation.tailrec
  def loop(i: Int, acc: Int): Int =
    if i == 0 then acc else loop(i - 1, acc + 1)
  loop(n, 0)

count(100000)   // 100000. 스택 O(1)
```

### 2 꼬리가 아닌 재귀
> 0부터 `n`까지의 합을 돌려주는 `sum`을 꼬리가 아닌 재귀로 쓴다.
```scala
def sum(n: Int): Int =
  if n == 0 then 0 else n + sum(n - 1)   // 호출 뒤에 +가 남는다
```
