# Functional programming / 함수형 프로그래밍

The end-of-chapter problems of the book `study/book/fp/`. One criterion per chapter, in chapter order. Every criterion is confirmed by executed tests only.

교본 `study/book/fp/`의 장 끝 문제. 장마다 조건 하나, 장 순서대로. 모든 조건은 실행된 테스트로만 확인한다.

```study-goal
{
  "title": "Functional programming / 함수형 프로그래밍",
  "criteria": [
    {"id":"values","problem":"p001.md","description":"Rewrite a mutating hero and its undo as pure functions over immutable values. / 상태를 바꾸는 영웅 코드와 되돌리기를 불변 값 위의 순수 함수로 다시 쓴다."},
    {"id":"functions","problem":"p002.md","description":"Collapse copy-pasted attack functions into functions that take and return functions. / 복붙된 공격 함수를 함수를 받고 돌려주는 함수로 줄인다."},
    {"id":"recursion","problem":"p003.md","description":"Write list and integer recursion without loops, tail-recursive where the input is large. / 반복문 없이 목록·정수 재귀를 쓰고, 큰 입력은 꼬리 재귀로 처리한다."},
    {"id":"fold","problem":"p004.md","description":"Write a tail-recursive foldLeft and build reverse, map and filter from it. / 꼬리 재귀 foldLeft를 쓰고 그것으로 reverse·map·filter를 만든다."},
    {"id":"adt","problem":"p005.md","description":"Replace boolean flags with an enum that cannot represent impossible states. / 불리언 플래그를 있을 수 없는 상태를 표현하지 못하는 enum으로 바꾼다."},
    {"id":"option","problem":"p006.md","description":"Return possibly missing rooms and monsters as Option, handled with match. / 없을 수 있는 방과 몬스터를 Option으로 돌려주고 match로 다룬다."},
    {"id":"either","problem":"p007.md","description":"Parse commands into Either, keeping the reason of the first failure. / 명령을 Either로 해석하고 첫 실패의 이유를 남긴다."},
    {"id":"flatmap","problem":"p008.md","description":"Write bind and map for Either and flatten a staircase of matches with for. / Either의 bind·map을 쓰고 계단식 match를 for로 편다."},
    {"id":"laws","problem":"p009.md","description":"Write pure, flatMap and map for a logging type that obey the monad laws. / 모나드 법칙을 지키는 로그 타입의 pure·flatMap·map을 쓴다."},
    {"id":"applicative","problem":"p010.md","description":"Accumulate every validation error with map2 instead of stopping at the first. / 첫 오류에서 멈추지 않고 map2로 모든 검증 오류를 모은다."},
    {"id":"state","problem":"p011.md","description":"Thread a seed through dice rolls with unit, map and flatMap. / unit·map·flatMap으로 주사위 굴림에 시드를 이어 넘긴다."},
    {"id":"boundary","problem":"p012.md","description":"Keep the game rules a pure core that returns output as data, with input and printing in a thin shell. / 게임 규칙을 출력을 값으로 돌려주는 순수한 핵심으로 두고, 입력과 출력은 얇은 껍질에 둔다."},
    {"id":"laziness","problem":"p013.md","description":"Unfold an endless dungeon as a LazyList and compute only what is needed. / 끝없는 던전을 LazyList로 펼치고 필요한 만큼만 계산한다."},
    {"id":"monoid","problem":"p014.md","description":"Combine with an associative operation and an identity so chunked folds agree. / 결합법칙과 항등원을 지키는 합치기로 조각별 접기가 같은 결과를 내게 한다."},
    {"id":"typeclass","problem":"p015.md","description":"Write one generic function over F[_] with given/using instead of one copy per context. / 문맥마다 한 벌씩 쓰는 대신 given/using으로 F[_] 위의 일반 함수 하나를 쓴다."},
    {"id":"traverse","problem":"p016.md","description":"Flip lists of Option and Either inside out with traverse and sequence. / traverse·sequence로 Option·Either의 목록을 뒤집는다."},
    {"id":"interpreter","problem":"p017.md","description":"Parse commands into an ADT with parser combinators and run them with a separate interpreter. / 파서 조합기로 명령을 ADT로 읽고 따로 둔 해석기로 실행한다."},
    {"id":"induction","problem":"p018.md","description":"Prove two list lemmas by structural induction in Stainless. / Stainless에서 목록 보조정리 두 개를 구조적 귀납으로 증명한다."},
    {"id":"invariant","problem":"p019.md","description":"Fix functions that break a class invariant until Stainless proves it is preserved. / 클래스 불변식을 깨는 함수를 고쳐 Stainless가 보존을 증명하게 한다."},
    {"id":"order","problem":"p020.md","description":"Write a message-driven state machine that ignores late and duplicate replies, and prove it. / 늦은 응답과 중복 응답을 무시하는 메시지 상태 기계를 쓰고 증명한다."}
  ]
}
```
