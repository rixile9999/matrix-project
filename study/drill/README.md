# drill — 암기 모듈

카드 세트를 인수로 받아 암기 세션을 돌리는 독립 모듈. HTTP 서버는 Node 내장 모듈을 사용하고, 브라우저는 [Scala.js 프론트엔드](../frontend/README.md)를 사용한다.
The HTTP server uses Node built-ins; the browser runs the shared, Stainless-verified Scala core through Scala.js.

## 실행
```
node frontend/build.mjs --if-needed
node drill/cli.mjs <세트 파일|폴더|id=경로>... --log <기록.jsonl> [--answers <폴더>] [--port 4610]
```
```js
import { startDrill, defaultPolicy } from './drill/index.mjs';
const { url, close } = await startDrill({ sets: [{ id, path }], logPath, answersDir, policy: defaultPolicy });
```

## 인수
| 인수 | 내용 |
|---|---|
| `sets` | 카드 세트. 넘긴 세트가 곧 켜진 세트다. 순서가 우선순위. 항목은 파일 참조 `{id, path}` 또는 이미 파싱한 세트 `{id, needs, lang, format, cards:[{n, title, prompt, code}]}`. 배열 또는 요청마다 다시 부르는 함수 |
| `logPath` | 기록 파일. `event: "drilled"` 줄만 읽고 쓴다 |
| `answersDir` | 답 원문을 남길 폴더 (`YYYY-MM-DD.drill.md`) |
| `policy` | 간격, 하루 상한, 끼우는 장수, 시간 조절 (`core/policy.mjs`) |
| `scheduleLabel` | 화면에 표시할 스케줄러 이름. 기본 `Review schedule`, study 실행기는 `FSRS` |
| `schedule` | 선택 사항. `(events, policy) => Map<카드 id, { stage, due }>` 순수 함수. 기본은 고정 간격이다. `due`는 `YYYY-MM-DD` 또는 `null`, `stage`는 새 카드가 `-1`, 새김이 `policy.steps.length` 이상이다 |
| `grader` | 채점기 명령, 제한시간, 프롬프트 파일 |
| `stamp` | 세트 id를 받아 기록 줄에 덧붙일 필드를 돌려주는 함수 |
| `onSessionEnd` | 기록을 쓴 뒤 부르는 함수 |
| `eventOf` | `(줄) => 줄`. 기록에 덧붙이기 직전 모든 줄(최종 저장과 청소 모두)에 적용한다. `set`을 유지해야 한다. 저장의 중복 방지가 `sessionId`와 `set`으로 줄을 맞춘다 |

## 페이지에서 선택

첫 화면에서 분야별 청크와 카드 수를 보고 선택한다. 전체 선택·선택 해제·새로고침을 지원한다. 선택한 청크의 `needs`는 자동 포함하며, 하루 새 카드 한도는 전체 기록으로 계산한다. 선택과 조회는 기록을 쓰지 않는다. 종료 후 카드 선택 화면으로 돌아갈 수 있다. 전체 상태와 카드별 상태·복습일은 세션에 사용하는 동일한 `schedule`의 결과를 표시한다. 새 카드·학습 중·복습 단계·새김은 서로 겹치지 않으며, 복습 차례는 날짜가 도래한 카드 수다. 과거 기록에만 남은 카드는 현재 목록 집계에서 제외한다.

`GET /api/sets`는 활성 청크의 id·카드 수·언어·선행 청크와 전체/청크/카드별 상태를 반환한다. 정답 코드·지시문·파일 경로는 포함하지 않는다. `GET /api/session?set=<id>&set=<id>`는 선택한 청크와 선행 청크로 세션을 구성한다. 알 수 없는 id는 400이며, 쿼리가 없으면 기존처럼 전체를 사용한다.

## 세트 파일
```
---
id: early-stop          # 없으면 chunk, 그것도 없으면 파일 이름
needs: [array-bounds]
lang: Scala 3
format: code            # code | text
---
### 2 조건이 처음 참인 위치
> 지시문 한 줄
```scala
예문
```
```

## 구조
| 폴더 | 내용 | 규칙 |
|---|---|---|
| `core/` | 세트 파싱, 일정 계산, 세션 카드 구성, 기록 만들기, 채점 메시지 | 순수 함수만. 파일, 시각, 난수, 네트워크를 쓰지 않는다 |
| `shell/` | 파일 입출력, HTTP 서버, 채점기 실행 | `core/`를 불러 값만 실행한다 |
| `../frontend/shared/` | 순수 Scala 학습 코어·TEA update·View·Effect | Stainless 계약과 보존 법칙 검증 |
| `../frontend/browser/` | Scala.js DOM·JSON·HTTP 경계 | 경계 테스트로 검사 |
| `web/` | HTML·CSS·생성된 `frontend.js` | 빌드 결과를 제공한다 |

서버는 독립 모듈이며 브라우저 산출물은 `frontend/build.mjs`가 생성한다. 브라우저의 학습 정책은 study README의 새 카드 3회, 복습 1회, 간격 1·2·4, 줄당 3–15초에 맞춰 검증한다. 서버 `policy`를 바꿔도 브라우저의 이 상수들은 바뀌지 않는다.
The verified browser follows the study policy above; arbitrary server policy overrides do not reconfigure its learning transitions.

## 검사
```
node frontend/build.mjs      # Stainless 검증 후 Scala.js 빌드
node drill/check-pure.mjs     # JS core의 금지된 의존성 검사 (형식증명 아님)
node --test drill/test/       # 미검증 Node 계층
pnpm -C frontend test        # 실제 브라우저 경계
```

## 진행 저장과 청소

`POST /api/session/progress`는 세션의 전체 스냅샷을 받는다. 본문: `{sessionId, seq, startedAt, at, secPerLine, attempts[]}` (`attempts`는 최종 저장과 같은 모양, `changed` 포함). 응답은 모두 200이다: `{ok:true}` 저장, `{ok:true, stale:true}` `seq`가 저장된 값 이하라 바뀐 것 없음, `{ok:true, closed:true}` 이미 기록에 쓴 세션이라 바뀐 것 없음. 형식이 틀리면 400. 스냅샷은 임시 파일에 쓴 뒤 이름을 바꿔 `<answersDir>/.sessions/<sessionId>.journal.json`에 둔다(영수증 `<sessionId>.json` 옆).

최종 저장(`POST /api/session`)은 지금까지와 같고, 끝나면 그 세션의 저널을 지운다. 최종 본문이 저널보다 앞선다.

청소(sweep): 서버 시작, `GET /api/sets`, `GET /api/session`에서 열린 저널을 모두 최종 저장과 똑같이 기록에 쓴다(`endedAt`은 스냅샷의 `at`, 모든 `drilled` 줄에 `unfinished: true`). 그 뒤 닫고, 쓴 것이 있으면 `onSessionEnd`를 한 번 부른다. 한계: 세션은 한 번에 하나다. 다른 탭에서 카드 목록을 열면 다른 곳에서 진행 중인 세션이 닫히고, 그 세션의 이후 저장은 거부된다(최종 저장은 409, 진행 저장은 `closed`).

Sweep: on start, `GET /api/sets` and `GET /api/session`, every open journal is written to the log as a final save of that snapshot would be, with `unfinished: true`, then closed; `onSessionEnd` runs once if anything was written. One session at a time: opening the card list in another tab closes a session still running elsewhere, and that session's later saves are refused.

`changed`: 시도에 `changed: true`가 있으면 마지막 판정이 첫 판정과 다르다. `judge`는 첫 판정자 그대로다. 기록(`drilled`)에는 참일 때만 쓰고, 답 파일 제목에는 ` · 수정`이 붙는다.

## 자동 판정과 수정

맞으면 자동으로 다음 카드로 간다. 틀리면 그 카드의 화면(`Reviewing`)에 머물러 내 답과 카드를 나란히 보여 주고, 판정 고르기는 표시만 바꾸며 `계속`이나 세션 종료에서 확정한다. 이 화면에는 마감이 없다. 고친 판정은 첫 판정자를 유지하고 `changed`로 표시한다. 채점기를 못 부를 때만 학습자가 첫 판정을 한다. 마지막 판정은 8초 뒤 저장한다. 이 규칙들은 `node frontend/properties.mjs`가 무작위 세션에서 확인한다.

A correct verdict advances by itself. An incorrect one stays on that card's review screen (`Reviewing`), with the answer beside the reference and no deadline; picking a verdict there only changes the display, and Continue or ending the session applies it. A changed verdict keeps its first judge and is marked `changed`. `node frontend/properties.mjs` checks these rules on generated sessions.

저장 재시도는 같은 UUID와 본문을 사용한다. 서버는 중복 저장을 건너뛰며, 같은 ID의 다른 본문은 409로 거부한다. 로그 저장 후 답 원문 저장이 실패하면 재시도로 빠진 부분을 복구한다. 파일시스템 전원 장애에 대한 원자적 트랜잭션 보장은 아니다.

Retries reuse the same UUID and payload. The server deduplicates writes, rejects conflicting payloads, and repairs an interrupted log/answer write. This is not a power-loss-safe filesystem transaction.

Stainless 계약 카드는 전체 실행 프로그램 암기를 명시한 4–6번을 사용한다. 기존 1–3번은 범위가 모호해 은퇴했다. 실행 골격도 재현하되 동등한 Scala 3 진입점 문법은 허용한다. 변경 당시 저장된 Stainless 답 원문과 drilled 기록이 없어 과거 판정은 정정하지 않았다.
