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
| `sets` | 카드 세트. 넘긴 세트가 곧 켜진 세트다. 순서가 우선순위 |
| `logPath` | 기록 파일. `event: "drilled"` 줄만 읽고 쓴다 |
| `answersDir` | 답 원문을 남길 폴더 (`YYYY-MM-DD.drill.md`) |
| `policy` | 간격, 하루 상한, 끼우는 장수, 시간 조절 (`core/policy.mjs`) |
| `scheduleLabel` | 화면에 표시할 스케줄러 이름. 기본 `Review schedule`, study 실행기는 `FSRS` |
| `schedule` | 선택 사항. `(events, policy) => Map<카드 id, { stage, due }>` 순수 함수. 기본은 고정 간격이다. `due`는 `YYYY-MM-DD` 또는 `null`, `stage`는 새 카드가 `-1`, 새김이 `policy.steps.length` 이상이다 |
| `grader` | 채점기 명령, 제한시간, 프롬프트 파일 |
| `stamp` | 세트 id를 받아 기록 줄에 덧붙일 필드를 돌려주는 함수 |
| `onSessionEnd` | 기록을 쓴 뒤 부르는 함수 |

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

## 자동 판정과 수정

브라우저 사건은 `Tea.update`로 모이고, 공유 Scala `Core.grade`가 판정을 반영하고 자동 진행한다. `Tea.present`가 버튼 대상·활성 조건을 만들며, HTTP·타이머는 경계 계층에서 실행한다. 채점 불가일 때만 `Core.selfJudge`로 직접 판정한다. `Core.correct`는 직전 판정 전 상태에서 다시 계산하며 시도 횟수를 보존한다. 수정은 시도 번호와 지정한 맞음/틀림에만 적용하며, 다음 답 입력·카드 넘기기·세션 종료 때 수정 기회를 닫고, 마지막 판정은 8초 뒤 저장한다. 학습 횟수·이력·판정 수정 규칙은 실제 런타임 소스로 검증한다.

The pure TEA update owns application state and issues effect values; its view binds eligible controls to messages. The shared Scala core applies grades, advances automatically, and preserves the attempt count when correcting the last verdict. Self-judgment is needed only when grading is unavailable. Correction explicitly sets one identified attempt’s verdict; repeated requests are idempotent. Typing the next answer, continuing a card, or ending the session commits it. The final result saves after eight seconds.

저장 재시도는 같은 UUID와 본문을 사용한다. 서버는 중복 저장을 건너뛰며, 같은 ID의 다른 본문은 409로 거부한다. 로그 저장 후 답 원문 저장이 실패하면 재시도로 빠진 부분을 복구한다. 파일시스템 전원 장애에 대한 원자적 트랜잭션 보장은 아니다.

Retries reuse the same UUID and payload. The server deduplicates writes, rejects conflicting payloads, and repairs an interrupted log/answer write. This is not a power-loss-safe filesystem transaction.

Stainless 계약 카드는 전체 실행 프로그램 암기를 명시한 4–6번을 사용한다. 기존 1–3번은 범위가 모호해 은퇴했다. 실행 골격도 재현하되 동등한 Scala 3 진입점 문법은 허용한다. 변경 당시 저장된 Stainless 답 원문과 drilled 기록이 없어 과거 판정은 정정하지 않았다.
