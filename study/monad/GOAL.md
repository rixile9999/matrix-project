# Monad / 모나드

Write, in code, the pieces that make a type a monad, then reuse them in a new context. Every criterion is confirmed by executed tests only.

코드로 모나드를 이루는 요소를 직접 작성하고, 새 문맥에 다시 적용한다. 모든 조건은 실행된 테스트로만 확인한다.

```study-goal
{
  "title": "Monad / 모나드",
  "criteria": [
    {"id":"composition","problem":"p001.md","description":"Write a chain of two functions that may fail, with short-circuiting. / 실패할 수 있는 두 함수를 이어 붙이는 코드를 작성한다."},
    {"id":"operations","problem":"p002.md","description":"Write pure, flatMap and map for Option. / Option의 pure, flatMap, map을 작성한다."},
    {"id":"laws","problem":"p003.md","description":"Write checks for the three monad laws that accept lawful pairs and reject broken ones. / 세 모나드 법칙을 검사하는 코드를 작성한다."},
    {"id":"transfer","problem":"p004.md","description":"Write the same chain for Either, keeping the first error. / 같은 이어 붙이기를 Either에 작성한다."}
  ]
}
```
