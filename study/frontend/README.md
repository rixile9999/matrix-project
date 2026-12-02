# Scala TEA 암기 UI / Scala TEA recall UI

암기 UI는 Model → View → Msg → Update 구조다. 공유 Scala 소스를 Stainless로 검증한 뒤 Scala.js로 실행한다. Node 서버와 기존 FSRS는 유지한다.

The recall UI follows Model → View → Msg → Update. Stainless verifies the same shared Scala source compiled to Scala.js. The Node server and existing FSRS remain in use.

```mermaid
flowchart LR
  M[Model] --> P[Pure present]
  P --> V[View + bound controls]
  V --> D[DOM renderer]
  D --> Msg[Msg]
  Msg --> U[Pure update]
  U --> M
  U --> E[Effect value]
  E --> X[HTTP / storage / language interpreter]
  X --> Msg
  P --> T[Deadline subscription]
  T --> Msg
```

## 구성 / Modules

| 파일 / File | 역할 / Responsibility |
|---|---|
| `shared/Core.scala` | 학습 전이·이력·판정 수정, ADT 단계 / learning transitions, history, correction, ADT phases |
| `shared/Tea.scala` | Model·Msg·Effect·update·present. 선택·초안·언어·요청 식별·저장 스냅샷의 단일 소유자 / sole application-state owner |
| `browser/Main.scala` | JSON 입력 검사, DOM 표시, 효과 실행. `dispatch`만 update의 결과를 설치 / boundary adapter; only dispatch installs update results |
| `browser/CoachRules.scala` | 화면이 쓰는 일반 순수 함수(노트 링크·상태 단어, 모델 변경 뒤 강도, 막힘 분류). 증명 없음, 브라우저 검사로 확인 / plain pure screen decisions (note link and word, effort after a model change, stuck routing); not proved, covered by browser checks |
| `shared/Wire.scala` | 요청 본문의 시도 목록(필드별 결정). 증명 목록 밖 / attempts of the request bodies, every field decided here; outside the proof list |
| `browser/ProgressRules.scala` | 세션의 시도가 바뀌었을 때만 진행 스냅샷을 보내는 일반 순수 함수. 증명 없음, 브라우저 검사로 확인 / plain pure decision of when a progress snapshot is posted; not proved, covered by the browser checks |
| `verification/Laws.scala`, `TeaLaws.scala` | 실제 코어·앱의 보존 법칙 / universal laws over actual runtime source |
| `../coach/rules.mjs` | 서버의 결정(판정·기록·제출·목표·노트 행선지·책 합치기)은 증명 없이 일반 순수 함수와 표 테스트 / the server's decisions are plain pure functions with table tests, not proved |

`update: (Model, Msg, time) → Transition(Model, Effect)`와 `present: Model → View`는 순수 함수다. 작업은 한 이벤트당 최대 하나의 Effect 값으로 반환한다. 타이머는 View의 절대 마감 시각을 구독하고 Msg로 돌아온다. 시간·난수는 경계에서 입력한다.

Update and presentation are pure. Each event emits at most one effect value. Timers subscribe to absolute deadlines from the view and return messages. Time and randomness enter at the boundary.

## 실행과 검증 / Run and verify

Node.js 26·Java 21과 Coursier `scala` CLI가 필요하다. 먼저 저장소 루트에서 `pnpm -C app install --frozen-lockfile`로 FSRS 의존성을 설치한다. 아래 명령은 `study/`에서 실행한다. 첫 빌드는 Scala 의존성을 내려받는다.

Requires Node.js 26, Java 21 and the Coursier `scala` CLI. Install FSRS dependencies with `pnpm -C app install --frozen-lockfile` at the repository root, then run the following from `study/`. The first build downloads Scala dependencies.

```sh
pnpm -C frontend install --frozen-lockfile
node drill.mjs                         # http://127.0.0.1:4610
node frontend/build.mjs                # Stainless → Scala.js (browser), -Werror
node frontend/verification/mutations.mjs # broken copies must yield counterexamples; parallel, reruns only what changed (--all, --jobs N)
pnpm -C frontend test                  # real Chrome boundary integration
node frontend/properties.mjs           # session rules on generated sessions (--walks N, --seed S, --only I, --mutants)
node --test drill/test/                # unverified Node logic and boundaries
```

책 읽기 / Book reader: `http://127.0.0.1:4610/book` (`study/book/<책>/chNN.md`).

책의 `@main` Scala 코드 블록은 예측한 뒤 실행할 수 있다(`scala-cli`, 10초·출력 64 KB·한 번에 하나, 아무것도 기록하지 않는다). / The reader runs a book's `@main` Scala blocks after you predict the output (`scala-cli`; 10 s, 64 KB of output, one run at a time; nothing is recorded).

Tailscale: `tailscale serve --bg --https=4610 http://127.0.0.1:4610`을 한 번 실행하면 tailnet 기기에서 `https://<기기>.<tailnet>.ts.net:4610`으로 연다. 서버는 계속 127.0.0.1에만 묶인다. `drill.mjs`는 시작할 때 `tailscale status --json`의 이 기기 이름을 읽어 코치 API의 Host·Origin 검사(`coach/rules.mjs`의 `originAllowed`)에 더한다. 끄기: `tailscale serve --https=4610 off`.

Tailscale: run `tailscale serve --bg --https=4610 http://127.0.0.1:4610` once, then open `https://<device>.<tailnet>.ts.net:4610` from any tailnet device. The server stays bound to 127.0.0.1; at start `drill.mjs` reads this device's name from `tailscale status --json` and adds it to the coach API's Host/Origin check (`originAllowed` in `coach/rules.mjs`). Turn off: `tailscale serve --https=4610 off`.

코치 서버의 결정 규칙은 `../coach/rules.mjs`의 일반 함수라 `node --test coach/test/`에 빌드가 필요 없다. `drill.mjs`는 시작할 때 브라우저 산출물만 확인한다. 시작 시 소스·산출물 해시가 바뀌면 다시 검증·빌드한다. invalid·unknown·컴파일 오류가 있으면 새 산출물을 발행하지 않는다. `stainless.conf`는 조건별 검증 시간을 제한하며 시간 초과도 통과로 취급하지 않는다.

The coach server's decision rules are plain functions in `../coach/rules.mjs`, so `node --test coach/test/` needs no build; `drill.mjs` checks only the browser artifact at start. Startup verifies and rebuilds changed source/artifact hashes. Invalid or unknown conditions and compiler errors block publication. Per-condition timeout is not treated as success.

## 세션 규칙 / Session rules

증명은 메시지 순서(늦은·중복·낡은 사건이 상태를 바꾸지 못함)에만 쓴다. 세션이 진행되는 규칙(다음 카드, 복습 화면, 판정 수정, 정답 인정)은 `properties/`의 성질로, `Tea.update`만으로 시드에서 생성한 수천 세션의 모든 상태에서 확인한다. 성질 22개에 변이가 하나씩 있고 실행은 그 변이에서 실패해야 한다(`--mutants`).

Proofs cover message ordering only (a late, duplicate or stale event cannot change the state). The rules of how a session proceeds are properties in `properties/`, evaluated on every state of thousands of sessions generated from a seed and driven only through `Tea.update`; 22 properties, one mutant each, which the run must fail on (`--mutants`). The run needs no Stainless.

복습 화면은 단계 `Reviewing(pick)`이고 카드 단계는 `Unseen`·`MustShow`·`Waiting`·`Learned` 열거형이라, 존재할 수 없는 조합은 타입이 막는다. 요청 본문의 시도 목록은 `shared/Wire.scala`(일반 Scala, 증명 목록 밖)가 만들고 `node properties.mjs --wire <dir>`가 생성한 세션의 본문을 파일로 쓴다. `--trace <file>`은 학습자에게 보이는 상태를 걸음마다 찍어 리팩터 전후가 같음을 비교한다.

The review screen is the phase `Reviewing(pick)` and a card's stage is an enumeration, so combinations that cannot exist are not representable. `shared/Wire.scala` (plain Scala, outside the proof list) builds the attempts of both request bodies; `node properties.mjs --wire <dir>` writes the bodies of generated sessions, and `--trace <file>` prints what the learner can observe at every step so a refactor can be compared byte for byte.

## 정적 보장 / Static guarantees

- ADT 학습 단계, 상태·이력·정답 횟수의 불변식 / ADT phases and learning invariants.
- 화면에 표시한 수정 대상과 버튼 메시지의 시도 번호 일치 / correction controls target the displayed attempt.
- UI 세대·세션·요청 번호가 맞지 않는 사건은 상태·효과를 변경하지 않음 / rejected stale events preserve state and emit no effect.
- 채점·저장 Effect는 반환된 상태의 카드·답·요청과 일치 / issued effects match the resulting state.
- 저장 중 중복 저장 요청 차단, 재시도 데이터 고정 / no concurrent save effect, frozen retry payload.
- 언어 변경은 학습 상태·초안·타이머 기준을 보존 / language changes preserve the session, draft and timing origin.
- 세션 진행 규칙(복습 화면·판정 고르기·다음 카드·정답 인정 횟수)은 증명하지 않고 생성한 세션으로 확인한다 / session rules (review screen, pick, next card, credits) are not proved but checked on generated sessions (see below).
- 빈 선택에서 시작 불가, 제출·넘기기·수정·저장 버튼의 활성 조건 / start and session control eligibility.
- 남의 리뷰 파일은 쓰거나 다시 채점하지 않고, 판정 못 한 실행은 아무것도 쓰지 않으며, `reviewed` 줄은 답마다 한 번 / a foreign review is never written, an unavailable run writes nothing, one `reviewed` line per answer.
- 새 제출만 파일을 쓰고(반복·같은 ID 재시도는 쓰지 않음), `answered`는 한 번만 / only a new submission writes a file; `answered` at most once.
- 모호한 테스트 파일은 채점 안 함, 제안 문제는 채점 안 함, 사실 응답은 하위 문제가 없을 때만 / ambiguous tests and proposals are not graded; a fact reply only when there is no subproblem.
- 목표는 실행 채점 통과로만 충족, 다음 문제는 통과한 뒤에만(하위 문제는 부모로, 루트는 첫 미충족 조건으로), 제안 문제는 늘 머묾 / a criterion is met only by an executed pass; a move needs a pass (a child returns to its parent, a root goes to the first unmet criterion); proposals always stay.
- 하위 문제는 요청·걸러내기·모범답안 통과·stub 실패가 모두 참일 때만 게시 / a child is published only if requested, screened, its solution passed and its stub failed.
- 제출 응답의 다음 문제·목표 상태를 화면이 받고, 다음 버튼은 부모를 그대로 되살림 / a submit reply carries the next problem and goal status, and Next restores the parent as left.

무엇을 어떤 방법으로 검증하고 어떤 테스트를 생략했는지는 [VERIFICATION.md](VERIFICATION.md)에 있다. 다음 에이전트의 작업 절차는 [verify-study-tea 스킬](../.agents/skills/verify-study-tea/SKILL.md)을 따른다.

See [VERIFICATION.md](VERIFICATION.md) for what is verified by which method and which tests are left out, and the [verify-study-tea skill](../.agents/skills/verify-study-tea/SKILL.md) for the maintenance workflow.

## 경계 / Trust boundary

DOM·입력기·JSON·HTTP·파일·외부 채점·기존 JS FSRS는 증명 밖이다. 서버는 텍스트 해석(`PASS`/`FAIL`·`k/n`·`[error]`·머리말)·파일·프로세스·HTTP만 JS로 남기고, 그 사실(불리언·정수)을 받아 결정하는 규칙은 `../coach/rules.mjs`의 순수 함수이고 표 테스트로 확인하며 증명하지 않는다. 실제 Chrome 통합 검사 4개를 유지하며 임시 기록만 쓴다. 미검증 Node 함수의 유닛테스트도 유지한다. 순수 코어·뷰·효과 규칙의 중복 예제 테스트는 추가하지 않는다.

DOM, input methods, JSON, HTTP, files, external grading and existing JS FSRS are outside the proof. On the server only text parsing (`PASS`/`FAIL`, `k/n`, `[error]`, front matter), files, processes and HTTP stay in JS; the rules that decide from those facts (booleans and integers) are plain functions in `../coach/rules.mjs` checked by table tests, not proved. Four real-browser integration checks use temporary records. Unverified Node unit tests remain; proved pure core/view/effect rules do not get duplicate example tests.

Stainless·솔버·Scala/Scala.js 컴파일러·런타임은 신뢰 대상이다. 검증용과 브라우저용 컴파일러는 별도로 고정하며 JS 변환 자체를 증명한 것은 아니다. 카드 선택의 모든 교육적 성질·사용성·전원 장애 복구·FSRS 수치 정확성·채점 정확성도 보장하지 않는다.

Stainless, its solver, compilers and runtimes are trusted. Verification and browser compiler versions are pinned separately; compilation semantics are not proved. Pedagogical completeness, usability, power-loss recovery, FSRS numerical accuracy and grading truth are not guaranteed.

근거 / Evidence: `.build/verification.log`, `.build/browser-build.log`, `.build/server-build.log`, `.build/manifest.json`, `.build/mutations.json`, `.build/mutation-*.log`.

## 문제 학습 / Problem workspace

`/learn`은 `shared/Coach.scala`의 별도 순수 TEA 상태와 `browser/CoachUI.scala`의 경계로 구성한다. 암기 세션의 모델과 섞지 않는다. CLI 선택·대화·검증된 하위 문제·부모 복귀·답안 제출·예제 파일 보관을 지원한다. 초안 저장·선택 첨부 버튼은 제거했으며 답안 편집기의 Tab/Shift+Tab으로 들여쓰기·내어쓰기를 한다. `verification/CoachLaws.scala`는 늦은 응답 무효화, 중복 요청 차단, 부모 초안 복원과 채팅/제출 효과 분리를 증명한다. CLI·파일·실제 UI 배선은 `coach/test/`와 `test/coach.test.mjs`로 검사한다.

`/learn` uses a separate pure TEA state (`Coach.scala`) and browser interpreter (`CoachUI.scala`). It supports provider, model and effort selection (the catalogue comes from the server; a recommended pair is marked and the choice is kept per provider in `localStorage`), chat, verified smaller problems, parent restoration, answer submission and archived examples. Draft-save/attachment buttons are removed; Tab/Shift+Tab indent/outdent answers. Coach laws verify that the chosen agent travels with every request and cannot change mid-request, stale-response rejection, duplicate-request suppression, parent restoration and separation of chat from submission. CLI/file/browser wiring remains integration-tested.

전체 공유 Scala 검증은 692/692 valid, invalid·unknown 0. Chrome 검사는 암기 4개와 코치·노트·작성 이력·제출 피드백·채점 표시·다음 단계 8개다. 제출 뒤 서버가 준 `verdict`·`grade`를 답안 옆에 한 단어와 출력으로 보여 주며, 피드백·채팅은 이를 지우지 않는다. 같은 문제를 가리키는 “모르겠어” 응답(문법 예제)은 하위 문제로 내려가지 않는다. 문제를 열기 전에는 복습할 카드·노트를 알린다(강제 아님). [연결·저장 범위](../coach/README.md)를 참고한다. 생성 문제의 교육적 정확성은 증명하지 않는다. 기존 미검증 제안(`.proposal.md`)은 답안을 별도 파일로 제출할 수 있으며 검증·채점 여부는 바뀌지 않는다. 새 하위 문제는 실행 검증을 통과해야만 정식 문제로 게시된다.

All shared Scala: 692/692 valid, zero invalid/unknown. Chrome coverage: four recall checks and eight coach/note/work-history/submission/grading/next-step integration checks. After a submit the server's `verdict` and `grade` show beside the answer as one word plus the output; feedback and chat never erase them. An "I don't know" reply for the same problem (a syntax example) is not a descent into a child. Before a problem is open, due cards and notes are nudged, never enforced. See [adapter and persistence boundaries](../coach/README.md). Generated problem quality is not proved. Existing unverified proposals (`.proposal.md`) accept separate answer files without implying verification or grading; a new smaller problem becomes a regular problem only after execution-based verification.

## Markdown·학습 노트 / Markdown and study notes

문제·최근 코치 답변은 `browser/Markdown.scala`에서 markdown-it과 KaTeX로 렌더링한다. HTML 입력은 비활성화하며 이미지 자동 로드도 막는다. 코드 블록은 수식 렌더링에서 제외한다. 렌더러와 CSS·폰트는 잠긴 npm 의존성에서 로컬로 복사하므로 CDN에 의존하지 않는다. `pnpm install --frozen-lockfile`이 빌드 전에 필요하다.

Problem and latest coach reply use markdown-it and KaTeX at the DOM boundary. Raw HTML and automatic images are disabled; code blocks are excluded from math rendering. Assets and fonts come from locked local dependencies, without a CDN. Install dependencies before building.

페이지 전체 폭은 오른쪽 바깥 경계선을 끌어 조절하며, 상단 ‘화면 폭 채우기’로 화면 너비까지 확장한다. 바깥 경계선에 초점을 맞추면 좌우 화살표·Home·End로도 조절한다.

대화 원본은 `.chat.md`에 모두 남긴다. 코치 상자는 현재 문제의 마지막 답변만 표시하며 오른쪽 아래 모서리로 크기를 조절한다. 문제·답안·질문·노트 창도 가로·세로로 조절할 수 있다. 데스크톱에서는 가운데 구분선을 끌거나 초점을 맞춘 뒤 좌우 화살표로 답안/코치 영역의 폭을 바꾼다. 같은 페이지 안의 답변 갱신·언어 변경에도 창 크기와 분할 비율을 유지한다. 기록 추출·렌더링·실제 드래그 동작은 Chrome 경계 검사로 확인한다.

Drag the outer right edge to resize the page, or use “Full width” in the header to fill the viewport. The focused edge also accepts arrow keys, Home and End.

Full conversations remain in `.chat.md`. The coach box shows only the last reply for the current problem. Drag its bottom-right corner to resize; problem, answer and question boxes also resize in both directions. On desktop, drag the column separator or focus it and use the arrow keys to adjust the answer/coach split. Dimensions and the split survive reply updates and language changes within the page. Chrome checks cover extraction, rendering and actual drag resizing.

노트는 서버가 저장된 학습 기록에서 스스로 쓰고 Notion에 올린다. 버튼은 없다. 화면에는 한 줄만 있다. `노트` 링크(열린 문제 분야의 책, 없으면 오늘 노트 페이지, `https://`만)와 상태 한 단어(정리 중·올리는 중·다시 시도 중·Notion 연결 안 됨·노트 오류. 오류 문구는 툴팁). 2초마다 `GET /api/coach/notes-status`를 읽고, 실패한 읽기는 화면을 바꾸지 않는다. `ObservedNote`는 현재 요청 번호의 관측만 받아들이며 문제·부모 프레임·진행 중 요청을 바꾸지 않는다(Stainless 증명). 링크 선택(`noteLink`)과 상태 단어(`noteWord`·`noteBusy`·`noteHint`)는 `browser/CoachRules.scala`의 일반 순수 함수이며 Chrome 검사가 확인한다. `https://` 검사와 필드 이름 추출은 경계에서 한다. 자동 생성기의 사실성·파일 I/O·Notion 전송은 형식검증 대상이 아니다. 통과한 문제의 교훈은 `<분야>/pNNN.lessons.md`, 분야의 책은 생성되는 `NOTES.md`에 모이며 행선지·한 번만 쓰기·하루 노트의 항목은 일반 순수 함수(`../coach/rules.mjs`의 `noteHome`, `lessonsAreDue`, `noteEntry`)가 정한다.

The server writes notes from saved learning events and uploads them to Notion by itself; the page has no note buttons. It shows one line: a `Notes` link (the book of the open problem's field, else today's page; `https://` only) and one status word (Writing, Uploading, Retrying, Notion not connected, Notes error; the server's error text goes to the tooltip). The page polls `GET /api/coach/notes-status` every 2 s; a failed poll changes nothing. `ObservedNote` is accepted only for the current serial and never changes the frame, the parents or the pending request (proved). The link choice (`noteLink`) and the status word (`noteWord`, `noteBusy`, `noteHint`) are plain pure functions in `browser/CoachRules.scala`, covered by the Chrome check; the `https://` check and the field name are extracted at the boundary. Where a note item goes (canonical, pending section or nowhere) is decided by `noteHome` (`../coach/rules.mjs`): coach-written lessons, errors and terms reach `<field>/pNNN.lessons.md` only once executed with every checked result held, and only if they define no name the problem asks for and (for an error) quote a recorded output; `lessonsAreDue` writes a problem's lessons once, and `noteEntry` keeps submissions, verdicts, questions and examples out of the day's note. Generator correctness, filesystem I/O and Notion transport remain unverified boundaries. Test: `test/notes.test.mjs` (the status endpoint is stubbed with `page.route`).

## 대기 표시 / Wait indicator

제출·피드백·질문·하위 문제·예제 요청이 진행 중이면 약 0.4초마다 `GET /api/coach/progress`를 읽어 서버의 실제 단계(저장·채점·코치·검증)를 한두 단어와 움직이는 점으로 보여 준다. 제출은 제출 버튼 옆, 나머지는 코치 답변 상자 안이다. 코치 단계에는 이미 고른 코치·모델·강도를 함께 적는다. `Stage(ticket, stage)`는 `ObservedNote`처럼 요청 번호를 달고 오는 관측이다. 같은 요청이 아직 진행 중일 때만 그 요청의 단계만 바꾸며, 화면을 다시 그리지 않고 표시만 갱신하므로 답안·질문 입력의 초점·선택·스크롤이 유지된다. 경과 시간·카운트다운·퍼센트는 보이지 않는다. 취소 버튼은 표시 옆에 있다. 움직임 줄이기 설정에서는 점이 멈춘다. 모델 출력은 스트리밍하지 않는다.

While a submit, feedback, chat, smaller-problem or example request is pending, the page reads `GET /api/coach/progress` about every 0.4 s and shows the server's real stage (saving, grading, coach, checking) as one word with three breathing dots: beside the submit button for a submission, inside the coach reply box otherwise. The coach stage also names the chosen coach, model and effort. `Stage(ticket, stage)` is a polled observation like `ObservedNote`: it changes only the stage of the request it names while that request is still pending, and it updates the indicator in place, so the answer and question editors keep focus, selection and scroll. No elapsed time, countdown or percentage is shown. Cancel sits beside it. Reduced-motion settings stop the dots. Model text is never streamed. Test: `test/progress.test.mjs`.

## 작성 이력과 풀이 시계 / Work history and solving clock

`WorkUI.scala`가 편집·탭 전환·코치 대기·전송을 연결하고 `Coach.scala`의 순수 `Work`가 시간을 계산한다. 시간 갱신은 답안 DOM을 다시 만들지 않는다. `CoachLaws.scala`는 대기 시간을 풀이 시간에 더하지 않음, 실제 풀이 구간의 정확한 누적, 음수 없는 남은 시간을 검증한다. 명시적 막힘의 하위 문제 분류는 `CoachRules.scala`의 일반 함수이며 `test/work.test.mjs`·`test/grading.test.mjs`가 검사한다. HTTP/Markdown·복구 저장소·시계 관측·에이전트 진단은 경계다.

`WorkUI.scala` connects editing, navigation, waiting and persistence; the pure `Work` policy accounts for time. Timer updates do not recreate the editor. Laws cover excluding coaching/away time, exact accumulation while working, and nonnegative remaining time. Explicit stuck-question routing is a plain function in `CoachRules.scala`, checked by `test/work.test.mjs` and `test/grading.test.mjs`. Browser storage, clock observations, HTTP/Markdown and agent diagnoses are boundaries.

검사: `node --test coach/test/`, `pnpm -C frontend test`. `work.test.mjs`는 변경 재생·전송 재시도·요청 체크포인트·오프라인 편집 복구·측정값 제출을 확인한다. [저장 형식과 복구 한계](../coach/README.md)를 참고한다.
