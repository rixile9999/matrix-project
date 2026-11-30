# FSRS 변경의 안전성 검토

2026년 11월 28일 작업본. 이번 FSRS 연결 변경을 작업 직전 코드와 비교한다. 아래는 소스에 근거한 조건부 논증이며 기계 검증된 증명은 아니다. 타입 표기는 검토용 계약이다. 현재 JavaScript에 타입 검사로 강제되어 있지는 않다.

**판정 — 계산 변경은 아래 전제에서 입력 보존과 일정 선택 규칙을 만족한다. 저장 경로 전체의 원자성과 재시도 안전성은 현재 구현으로 보장할 수 없다.**

## 1 변경한 함수와 계약

`Day`는 실제 달력에 존재하는 `YYYY-MM-DD`, `Events`는 발생 순서대로 정렬된 유효한 학습 기록 배열이다. 객체는 일반 데이터이며 getter·Proxy를 포함하지 않는다고 전제한다. `Policy`는 유효한 양수 상한과 `learnCorrect`, 비어 있지 않은 `steps`를 포함한다.

| 위치와 함수 | 변경 | 입력 → 출력 | 외부 효과·입력 변경 |
|---|---|---|---|
| memorization.mjs · day | 추가 | `{at: string}` → `Day` | 없음. 유효한 at 전제 |
| memorization.mjs · daySeconds | 추가 | `Day` → UTC 자정의 초 단위 number | 없음 |
| memorization.mjs · dueDay | 추가 | 유효한 `Memory` → `Day` | 없음 |
| memorization.mjs · addReview | 추가 | `Map<number, Review>, Day, Rating` → void | 인수 Map 변경 |
| memorization.mjs · studyCardStates | 추가 | `Events, Policy` → `Map<CardId, {stage: number, due: Day 또는 null}>` | 호출자 입력 변경 없음. FSRS 의존성 전제 필요 |
| memorization.mjs · nextNoteReview | 추가 | `Day, Recall[]` → `Day` | 호출자 입력 변경 없음. FSRS 의존성 전제 필요 |
| drill/core/plan.mjs · planSession | 복습 조건 변경 | `{sets, states, today, introduced, policy}` → `SessionCard[]` | 입력 변경 없음 |
| drill/core/plan.mjs · buildSession | schedule 인수 추가 | `{sets, events, today, policy, schedule?}` → `SessionData` | schedule의 순수성에 의존 |
| drill/shell/server.mjs · startDrill 및 내부 HTTP handler | schedule 전달과 저장 후 집계 변경 | `Options` → `Promise<{url, close}>` | 파일·HTTP·시계·콜백 실행 |
| drill.mjs · 최상위 startDrill 호출 | `schedule: studyCardStates` 추가 | CLI·파일 환경 → 실행 중 서버 | 서버 시작·출력, 기존 콜백 효과 |
| stats.mjs · noteRows의 map 콜백 | nextNoteReview 사용 | 노트 날짜 → 통계 행 | 외부 recalls와 today를 읽음 |
| stats.mjs · 암기 집계 최상위 코드 및 trend의 map 콜백 | studyCardStates 사용 | 기록·정책 → 통계 행 | 외부 drills를 읽음. 최상위 실행은 파일 읽기·쓰기 포함 |
| stats.mjs · today 초기화 | 날짜 인수 직접 사용 | CLI 날짜 또는 현재 시각 → 기준일 | 기본값에서 시계·시간대 참조 |

`stats.mjs`에는 실행 전체를 감싸는 함수가 없다. 따라서 최상위 변경도 검토 대상에 포함했다. `chunkRows` 콜백은 FSRS로 계산된 상태를 소비하며 카드 파일을 읽는다.

함수 타입이 입력과 출력만 나타낸다고 해서 순수성이 성립하지는 않는다. 위 계약에는 입력 변경 여부와 외부 효과를 별도로 표시했다. 예를 들어 `addReview`는 void를 반환하면서 Map을 변경한다. `buildSession`은 같은 타입의 schedule이라도 파일을 쓰는 함수를 주입하면 효과가 발생한다.

## 2 계산 변경의 증명 의무

### P1 호출자의 학습 기록을 변경하지 않는다

**전제** — Events와 Policy는 위 계약을 만족하고, `replay`·`replayEach` 및 호출하는 FSRS 라이브러리가 전달된 원본 학습 기록에 접근하지 않는다.

**논증**

1. `studyCardStates`는 `byCard`, 카드별 `reviews`, 반환용 `states`를 호출 안에서 새로 생성한다.
2. 기록의 `results`와 `tries`에는 읽기와 `filter`만 수행한다. 원본 기록을 대상으로 하는 대입·push·sort가 없다.
3. `addReview`에 전달하는 Map은 모두 1에서 만든 Map이다. 저장되는 Review 객체도 `{at, rating}`으로 새로 만든다.
4. `nextNoteReview`도 호출 안에서 만든 Map에만 기록을 추가한다.
5. FSRS에는 새로 만든 Review 배열을 전달한다.

**결론** — 두 함수의 로컬 변경은 호출 내부에 한정된다. 호출자의 Events와 Policy는 보존된다. 다만 반환한 Map 자체는 호출자가 수정할 수 있다. 파일 보존은 P1의 결론 범위에 포함되지 않는다.

### P2 동일한 날의 후속 결과가 FSRS 입력을 덮어쓰지 않는다

**전제** — 날짜가 유효하며 기록이 발생 순서로 주어진다. 카드의 학습 완료 이후 복습 또는 노트 복습을 대상으로 한다.

**논증**

1. 같은 Day는 `daySeconds`에서 같은 Map 키로 변환된다.
2. 첫 유효 결과 처리 전에는 키가 없으므로 `addReview`가 한 번 삽입한다.
3. 삽입 후 `reviews.has(at)`가 참이므로 후속 결과에서 `set`이 실행되지 않는다.
4. 반복문 처리 횟수에 대한 귀납으로 해당 날짜의 첫 삽입값이 끝까지 보존된다.

**결론** — 같은 날짜의 나중 결과를 추가해도 FSRS에 전달하는 그 날짜의 판정은 동일하다. 새 카드의 학습 완료일은 첫 인출의 성공 여부와 별도로 Again으로 초기화한다. 완료 이전의 연습은 이 주장에 포함되지 않는다.

### P3 새김 상태가 복습 출제를 막지 않는다

**전제** — 카드가 활성 세트에 포함되어 있고 `due`와 `today`가 유효한 Day다.

**논증**

1. 변경된 `planSession`의 복습 조건은 `st.due && st.due <= today`다.
2. 조건에서 stage를 참조하지 않는다.
3. 조건을 만족하는 카드는 reviews에 추가된다.
4. 새 카드 상한 처리 이후에도 반환값은 reviews 전체를 포함한다.
5. 고정 폭의 유효한 Day는 문자열 순서와 날짜 순서가 일치한다.

**결론** — 복습일이 오늘 이전 또는 오늘인 활성 카드는 새김 여부와 관계없이 복습 목록에 포함된다. 은퇴하거나 활성 세트에서 제거된 카드는 전제 밖이다.

### P4 노트 판정이 정답 수와 일치한다

**전제** — asked와 missed가 정수이고 `asked > 0`, `0 ≤ missed ≤ asked`다.

**논증** — 정답 수는 `asked - missed`다. `gradeFromChecklist`는 정답 수가 0이면 Again, 전체이면 Good, 그 사이면 Hard를 반환한다. 세 경우는 서로 겹치지 않으며 유효한 입력 전체를 포함한다.

**결론** — 전부 오답·전부 정답·일부 정답이 각각 의도한 판정으로 변환된다. 유효하지 않은 횟수는 건너뛴다. 정확한 복습 날짜는 FSRS 구현의 정확성을 추가 전제로 한다.

### P5 조회와 저장 후 집계가 같은 스케줄러를 사용한다

**전제** — study 실행기를 사용하고 schedule이 결정적이며 외부 효과가 없다. 비교할 때 같은 Events와 Policy를 전달한다.

**논증** — 실행기는 `studyCardStates`를 startDrill에 전달한다. GET은 이를 buildSession에 전달하고, POST 응답의 새김 집계도 같은 schedule을 호출한다. stats.mjs 역시 studyCardStates를 사용한다.

**결론** — 동일 기록의 카드 상태는 세 경로에서 같은 계산 정의를 따른다. 동시에 파일이 바뀌는 상황의 동일 스냅샷까지 보장하지는 않는다.

### P6 기존 스케줄러 호출의 종료 카드 동작을 보존한다

**전제** — schedule을 생략하고 기존 cardStates가 생성한 유효 상태를 사용한다.

**논증** — buildSession과 startDrill의 기본 schedule은 cardStates다. 기존 종료 카드의 due는 null이다. 새 planSession 조건도 due가 null인 카드를 reviews에 추가하지 않는다.

**결론** — 기본 호출의 종료 카드 제외 동작은 보존된다. 외부 호출자가 직접 만든 모순된 상태까지의 호환성은 이 논증에 포함되지 않는다.

## 3 순수성의 신뢰 경계

`replay`와 `replayEach`는 복사한 배열을 정렬하고 명시적으로 전달한 시각으로 계산한다. 스케줄러는 모듈 전역 인스턴스이며 fuzz와 short-term 옵션은 false다. 두 함수의 관찰 가능한 결정성은 외부 `ts-fsrs`의 동작에 의존한다. 이번 검토에서 라이브러리 전체의 숨은 상태나 효과를 형식적으로 검증하지 않았다.

`buildSession`은 policy 객체를 반환값에도 그대로 포함한다. 호출 중 입력 변경은 없지만 반환값을 통한 참조 공유가 있다. 임의의 호출자가 반환된 policy를 변경해도 안전하다는 보장은 별도다.

`Day`의 유효성은 현재 타입 시스템으로 강제되지 않는다. `Date.parse`가 일부 잘못된 날짜를 정규화할 수 있고, `dueDay`는 유효하지 않은 Date에서 예외를 낼 수 있다. P1–P6은 모든 임의의 JSON에 대한 예외 없음 증명이 아니다.

## 4 부수효과 경로와 통제

이번 변경에서 새 계산이 연결되는 기존 I/O 함수도 함께 검토했다.

| 함수 또는 실행 구간 | 발생하는 효과 | 코드의 통제 | 보장 한계 |
|---|---|---|---|
| activatedSets, readEvents, loadSets | 로그·카드 파일 읽기 | 경로를 인수 또는 실행기에서 결정, 요청마다 다시 읽기, JSON 파싱 실패 시 예외 | 읽기 전체의 스냅샷·파일 잠금 없음. 로그 이벤트 전체 스키마 검증 없음 |
| startDrill의 요청 처리 | HTTP 수신·응답, 계산 함수 호출 | 기본 127.0.0.1 바인딩, 메서드 제한, 세션 본문 1MiB 제한, parseSessionBody 검사 | loopback 바인딩만으로 인증이 성립하지 않음. schedule 계약은 실행 시 강제되지 않음 |
| appendLines | log.jsonl 추가 쓰기 | 기록을 직렬화해 동기 append, 기존 마지막 줄 구분 보정 | 중복 요청 식별자·잠금·트랜잭션 없음 |
| appendAnswers | 답안 파일 추가 쓰기 | 대상 폴더 생성 후 날짜별 파일에 동기 append | 로그 쓰기와 함께 성공하거나 함께 실패하는 보장 없음 |
| onSessionEnd | stats.mjs 자식 프로세스 실행 | execFile과 인수 배열, 로그 저장 뒤 실행 | 실행 오류를 무시하고 완료 처리, 타임아웃 없음 |
| stats.mjs 최상위 실행 | 파일 읽기, STATS 덮어쓰기, stdout | 로그 경로·출력 경로·날짜를 인수로 전달 가능 | 임시 파일 후 rename 방식이 없어 중단 시 부분 출력 가능. 여러 실행 간 직렬화 없음 |
| runGrader | 외부 CLI 실행·타이머·강제 종료 요청 | shell 없이 spawn, stdin 차단, 임시 작업 디렉터리, 제한시간, 결과 파싱, Promise 중복 완료 방지 | 직접 자식에 SIGKILL 요청. 프로세스 트리 종료·네트워크/파일 격리·출력 크기 상한 보장 없음 |
| now, today, localIso, ymd | 현재 시각·호스트 시간대 읽기 | now 주입 및 CLI 날짜 지정 가능 | POST 기록 시각은 클라이언트 endedAt을 호스트 시간대로 변환. 서버 시각과의 일치 검증 없음 |

## 5 저장 안전성을 보장할 수 없는 반례

현재 POST 처리 순서는 다음과 같다.

```text
본문 검증 → 기록 계산 → 로그 append → 답안 append → 통계 실행 → 응답
```

**반례 A — 부분 저장**

로그 append는 성공하고 답안 append에서 디스크 오류가 발생하면 로그만 남고 HTTP 500이 반환된다. 이를 되돌리는 코드가 없다. 따라서 “500 응답이면 아무것도 저장되지 않았다”는 성질은 거짓이다.

**반례 B — 재시도 중복**

반례 A 또는 응답 유실 뒤 같은 요청을 재전송하면 새로운 로그 줄이 다시 추가된다. 요청 식별자와 중복 검사가 없다. 날짜별 첫 결과 선택은 FSRS 판정 중복 반영을 제한하지만, 시도 수·답안·통계의 중복까지 막지 않는다.

**반례 C — 통계 갱신 실패의 은폐**

로그와 답안이 저장된 뒤 stats 프로세스가 실패해도 실행기 콜백은 완료로 처리한다. 요청이 성공해도 STATS가 최신이라는 성질은 성립하지 않는다.

이 세 경로는 기존 I/O 구조에서 확인한 한계다. FSRS 연결 변경이 이를 해결했다는 근거는 없다. 따라서 이 업데이트의 계산 안전성과 프로그램 전체의 저장 안전성을 각각 평가해야 한다.

## 6 논증을 보조하는 실행 증거

2026년 11월 28일 Node.js v26.13.0에서 로컬 검사 109개 중 108개, 웹 스케줄러 15개가 통과했다. study 연결 4개는 미국 서부 시간대에서도 통과했다. 구문 검사 5개 파일, core 금지 패턴 검사 8개 파일, diff 검사가 통과했다.

P2의 키 중복 방지 제거, P3의 새김 카드 제외, P4의 부분 정답 Good 처리라는 세 변이를 임시 복사본에 각각 적용했다. 기존 study 검사가 세 오류를 모두 검출했다. 이는 해당 사례의 회귀 검출 근거다.

채점기 타임아웃 검사는 HTTP 503 확인 이후 PID가 undefined여서 종료 확인에 실패했다. PID가 확보되지 않은 정확한 원인은 미확정이다. 타입 검사와 기계적 형식 검증은 수행하지 않았다. FSRS의 구체적인 날짜 기대값은 같은 라이브러리에서 얻었으므로 독립적인 수학적 정확성 증거는 제한적이다.

## 7 재현과 대상 식별

저장소 루트에서 실행한다.

```sh
node --test study/drill/test/
pnpm -C app exec vitest run src/lib/core/memo-sched.test.ts
TZ=America/Los_Angeles node --test study/drill/test/study.test.mjs
node study/drill/check-pure.mjs
node --check study/memorization.mjs
node --check study/drill.mjs
node --check study/stats.mjs
node --check study/drill/core/plan.mjs
node --check study/drill/shell/server.mjs
git diff --check
```

작업본의 기준 커밋은 `93d796b05328f0af7b9732f00bbb392f34d3347f`다. 미커밋 파일은 아래 SHA-256으로 식별한다.

| 파일 | SHA-256 |
|---|---|
| `memorization.mjs` | `c8491108765387d2c8973c37256a93fff1ecbb07470081f0989b84f742d149e5` |
| `drill.mjs` | `7d36b69223993f468666a7d6bbef083bdff7bf56f8dcf6b798653d550d57384b` |
| `stats.mjs` | `a7cd99cc61761f9888b8b890db9330aed0905e6d7ba1097e8c16fc2a1988715c` |
| `drill/core/plan.mjs` | `9eb8e800e0d61938a333fc609349c73215f5a60e981e5b0a0ca1dd035e4cfc63` |
| `drill/shell/server.mjs` | `0d24984b0ba47964bfcf44b5028c20ed1677caef0b3b5ee1c2dd8afc36961761` |
| `drill/test/study.test.mjs` | `ff37ddb1bcff3ebf6c7a180046d092e1217c1b29b399f704a0f667764d464d13` |
| `../app/src/lib/core/memo-sched.ts` | `8f1168ec0fe99fcdd130c7e53e46c6cb9500e286014e09538461f4a74bc8a9f8` |
| `../app/pnpm-lock.yaml` | `0ac4343e1d5c2ccfe330b7fbbc437ee32410660a20c9b0ff090884217d242702` |
