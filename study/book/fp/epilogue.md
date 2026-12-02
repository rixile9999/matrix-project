# 에필로그. 지금까지 만든 것의 이름

라이브러리 없이 시작해서 직접 만들었다. 매번 이름은 만든 뒤에 붙었다. 이제 그 이름들을 밖에서 쓰는 이름과 나란히 놓는다.

| 장 | 직접 만든 것 | 밖에서 부르는 이름 |
|---|---|---|
| 2 | `forge`, `adder` | 함수를 받고 돌려주는 함수, 클로저, `andThen` |
| 4 | `foldR`, `mapAll`, `keepIf` | `foldRight`, `map`, `filter` |
| 5 | `Life` | `enum`(합 타입), 대수적 데이터 타입 |
| 6 | `Maybe`, `Just`, `Nope` | `Option`, `Some`, `None` |
| 7 | `Outcome`, `Broke`, `Fine` | `Either`, `Left`, `Right` |
| 8 | `thenTry`, `alter` | `flatMap`, `map` (그리고 `for`) |
| 9 | `pure`와 세 법칙 | `pure`, 모나드 법칙. ScalaCheck의 `forAll`, Cats의 `cats-laws` |
| 10 | `Verdict`, `Flawed`, `lift2` | Cats의 `Validated`, `map2`(`mapN`) |
| 11 | `Draw` | Cats의 `State` |
| 12 | `Out`, `perform` | `IO`(cats-effect), `ZIO` |
| 13 | `Trail` | `LazyList` |
| 14 | `Combine` | `Monoid`, `foldMap` |
| 15 | `Chain`(`wrap`, `link`) | `Monad`(`pure`, `flatMap`) |
| 16 | `Zippy`(`lift`, `join2`), `flipAll` | `Applicative`(`pure`, `map2`), `sequence`, `traverse` |
| 17 | `Parser` | cats-parse, fastparse 같은 파서 조합기 |
| 18 | `countIf`의 귀납 증명 | 구조적 귀납, 보조정리(lemma). Stainless의 `ensuring`·`decreases` |
| 19 | `Lantern`의 `require` | 클래스 불변식. 표준의 `require`는 실행 중에 검사하고, Stainless는 모든 입력에 대해 증명한다 |
| 20 | `turn(h, e)` | `update(model, msg)`. Elm 아키텍처의 상태 기계 |

![이름이 붙기까지의 사다리](figures/epilogue-ladder.svg)

*왼쪽은 우리가 지은 이름, 오른쪽은 밖에서 부르는 이름이다. 위로 갈수록 앞의 칸을 딛고 선다.*

표의 오른쪽 칸이 낯설지 않은 것은 우리가 한 번 거기까지 걸었기 때문이다. 이름을 외운 것이 아니다. `Validated`를 처음 보면 10장의 `Verdict`를 떠올리면 된다. 첫 오류에서 멈추면 모나드, 독립이라 모두 모으면 어플리커티브다. `State`는 11장의 `Draw`에서 시드를 아무 타입으로 바꾼 것과 같은 모양이다. 이름이 다르면 모양을 본다. 무엇을 받아 무엇을 돌려주는가, 어떤 법칙이 지켜지는가.

라이브러리는 이 칸들 위에 있고, 더 위에도 칸이 있다. 낯선 이름은 어디에나 나올 것이다. 그때는 문서를 열기 전에 받는 것, 돌려주는 것, 지켜야 할 법칙부터 적어 본다.

처음 보는 추상을 만나면, 다시 발명해 본다.
