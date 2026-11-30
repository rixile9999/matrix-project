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
| `verification/Laws.scala`, `TeaLaws.scala` | 실제 코어·앱의 보존 법칙 / universal laws over actual runtime source |

`update: (Model, Msg, time) → Transition(Model, Effect)`와 `present: Model → View`는 순수 함수다. 작업은 한 이벤트당 최대 하나의 Effect 값으로 반환한다. 타이머는 View의 절대 마감 시각을 구독하고 Msg로 돌아온다. 시간·난수는 경계에서 입력한다.

Update and presentation are pure. Each event emits at most one effect value. Timers subscribe to absolute deadlines from the view and return messages. Time and randomness enter at the boundary.

## 실행과 검증 / Run and verify

Node.js 26·Java 21과 Coursier `scala` CLI가 필요하다. 먼저 저장소 루트에서 `pnpm -C app install --frozen-lockfile`로 FSRS 의존성을 설치한다. 아래 명령은 `study/`에서 실행한다. 첫 빌드는 Scala 의존성을 내려받는다.

Requires Node.js 26, Java 21 and the Coursier `scala` CLI. Install FSRS dependencies with `pnpm -C app install --frozen-lockfile` at the repository root, then run the following from `study/`. The first build downloads Scala dependencies.

```sh
pnpm -C frontend install --frozen-lockfile
node drill.mjs                         # http://127.0.0.1:4610
node frontend/build.mjs                # Stainless → Scala.js, -Werror
node frontend/verification/mutations.mjs # broken copies must yield counterexamples
pnpm -C frontend test                  # real Chrome boundary integration
node --test drill/test/                # unverified Node logic and boundaries
```

시작 시 소스·산출물 해시가 바뀌면 다시 검증·빌드한다. invalid·unknown·컴파일 오류가 있으면 새 산출물을 발행하지 않는다. `stainless.conf`는 조건별 검증 시간을 제한하며 시간 초과도 통과로 취급하지 않는다.

Startup verifies and rebuilds changed source/artifact hashes. Invalid or unknown conditions and compiler errors block publication. Per-condition timeout is not treated as success.

## 정적 보장 / Static guarantees

- ADT 학습 단계, 상태·이력·정답 횟수의 불변식 / ADT phases and learning invariants.
- 화면에 표시한 수정 대상과 버튼 메시지의 시도 번호 일치 / correction controls target the displayed attempt.
- UI 세대·세션·요청 번호가 맞지 않는 사건은 상태·효과를 변경하지 않음 / rejected stale events preserve state and emit no effect.
- 채점·저장 Effect는 반환된 상태의 카드·답·요청과 일치 / issued effects match the resulting state.
- 저장 중 중복 저장 요청 차단, 재시도 데이터 고정 / no concurrent save effect, frozen retry payload.
- 언어 변경은 학습 상태·초안·타이머 기준을 보존 / language changes preserve the session, draft and timing origin.
- 빈 선택에서 시작 불가, 제출·넘기기·수정·저장 버튼의 활성 조건 / start and session control eligibility.

정확한 코드 발췌와 남겨 둔 검사는 [VERIFICATION.md](VERIFICATION.md)에 있다. 다음 에이전트의 작업 절차는 [verify-study-tea 스킬](../.agents/skills/verify-study-tea/SKILL.md)을 따른다.

See [VERIFICATION.md](VERIFICATION.md) for contract excerpts and retained tests, and the [verify-study-tea skill](../.agents/skills/verify-study-tea/SKILL.md) for the maintenance workflow.

## 경계 / Trust boundary

DOM·입력기·JSON·HTTP·파일·외부 채점·기존 JS FSRS는 증명 밖이다. 실제 Chrome 통합 검사 4개를 유지하며 임시 기록만 쓴다. 미검증 Node 함수의 유닛테스트도 유지한다. 순수 코어·뷰·효과 규칙의 중복 예제 테스트는 추가하지 않는다.

DOM, input methods, JSON, HTTP, files, external grading and existing JS FSRS are outside the proof. Four real-browser integration checks use temporary records. Unverified Node unit tests remain; proved pure core/view/effect rules do not get duplicate example tests.

Stainless·솔버·Scala/Scala.js 컴파일러·런타임은 신뢰 대상이다. 검증용과 브라우저용 컴파일러는 별도로 고정하며 JS 변환 자체를 증명한 것은 아니다. 카드 선택의 모든 교육적 성질·사용성·전원 장애 복구·FSRS 수치 정확성·채점 정확성도 보장하지 않는다.

Stainless, its solver, compilers and runtimes are trusted. Verification and browser compiler versions are pinned separately; compilation semantics are not proved. Pedagogical completeness, usability, power-loss recovery, FSRS numerical accuracy and grading truth are not guaranteed.

근거 / Evidence: `.build/verification.log`, `.build/browser-build.log`, `.build/manifest.json`, `.build/mutations.json`, `.build/mutation-*.log`.

## 문제 학습 / Problem workspace

`/learn`은 `shared/Coach.scala`의 별도 순수 TEA 상태와 `browser/CoachUI.scala`의 경계로 구성한다. 암기 세션의 모델과 섞지 않는다. CLI 선택·대화·하위 문제 제안·부모 복귀·답안 제출·예제 파일 보관을 지원한다. 초안 저장·선택 첨부 버튼은 제거했으며 답안 편집기의 Tab/Shift+Tab으로 들여쓰기·내어쓰기를 한다. `verification/CoachLaws.scala`는 늦은 응답 무효화, 중복 요청 차단, 부모 초안 복원과 채팅/제출 효과 분리를 증명한다. CLI·파일·실제 UI 배선은 `coach/test/`와 `test/coach.test.mjs`로 검사한다.

`/learn` uses a separate pure TEA state (`Coach.scala`) and browser interpreter (`CoachUI.scala`). It supports provider selection, chat, recursive subproblem proposals, parent restoration, answer submission and archived examples. Draft-save/attachment buttons are removed; Tab/Shift+Tab indent/outdent answers. Coach laws verify stale-response rejection, duplicate-request suppression, parent restoration and separation of chat from submission. CLI/file/browser wiring remains integration-tested.

전체 공유 Scala 검증은 534/534 valid, invalid·unknown 0. Chrome 검사는 암기 4개와 코치·노트·작성 이력 3개다. [연결·저장 범위](../coach/README.md)를 참고한다. 생성 문제의 교육적 정확성은 증명하지 않는다. 미검증 하위 문제도 답안을 별도 파일로 제출할 수 있으며 검증·채점 여부는 바뀌지 않는다.

All shared Scala: 534/534 valid, zero invalid/unknown. Chrome coverage: four recall checks and three coach/note/work-history integration checks. See [adapter and persistence boundaries](../coach/README.md). Generated problem quality is not proved. Unverified proposals accept separate answer files without implying verification or grading.

## Markdown·학습 노트 / Markdown and study notes

문제·최근 코치 답변·노트 미리보기는 `browser/Markdown.scala`에서 markdown-it과 KaTeX로 렌더링한다. HTML 입력은 비활성화하며 이미지 자동 로드도 막는다. 코드 블록은 수식 렌더링에서 제외한다. 렌더러와 CSS·폰트는 잠긴 npm 의존성에서 로컬로 복사하므로 CDN에 의존하지 않는다. `pnpm install --frozen-lockfile`이 빌드 전에 필요하다.

Problem, latest coach reply and note previews use markdown-it and KaTeX at the DOM boundary. Raw HTML and automatic images are disabled; code blocks are excluded from math rendering. Assets and fonts come from locked local dependencies, without a CDN. Install dependencies before building.

페이지 전체 폭은 오른쪽 바깥 경계선을 끌어 조절하며, 상단 ‘화면 폭 채우기’로 화면 너비까지 확장한다. 바깥 경계선에 초점을 맞추면 좌우 화살표·Home·End로도 조절한다.

대화 원본은 `.chat.md`에 모두 남긴다. 코치 상자는 현재 문제의 마지막 답변만 표시하며 오른쪽 아래 모서리로 크기를 조절한다. 문제·답안·질문·노트 창도 가로·세로로 조절할 수 있다. 데스크톱에서는 가운데 구분선을 끌거나 초점을 맞춘 뒤 좌우 화살표로 답안/코치 영역의 폭을 바꾼다. 같은 페이지 안의 답변 갱신·언어 변경에도 창 크기와 분할 비율을 유지한다. 기록 추출·렌더링·실제 드래그 동작은 Chrome 경계 검사로 확인한다.

Drag the outer right edge to resize the page, or use “Full width” in the header to fill the viewport. The focused edge also accepts arrow keys, Home and End.

Full conversations remain in `.chat.md`. The coach box shows only the last reply for the current problem. Drag its bottom-right corner to resize; problem, answer, question and note boxes also resize in both directions. On desktop, drag the column separator or focus it and use the arrow keys to adjust the answer/coach split. Dimensions and the split survive reply updates and language changes within the page. Chrome checks cover extraction, rendering and actual drag resizing.

노트는 저장된 학습 기록에서 서버가 자동 생성하고 MD 저장 뒤 Notion에 자동 반영한다. Scala 화면은 상태·미리보기·선택적인 수정·재시도를 제공한다. `ObservedNote`는 문제·부모 프레임·진행 중 요청과 미저장 노트 수정을 보존하며, 오래된 요청 번호의 응답은 무효다. 이 순수 상태 조건은 Stainless로 검증한다. 자동 생성기의 사실성·파일 I/O·Notion 전송은 형식검증 대상이 아니다.

The server automatically derives notes from saved learning events and mirrors canonical Markdown to Notion. Scala displays status, previews, optional corrections and retry. Stainless verifies that observations preserve workspace state, in-flight requests and unsaved note edits, and reject stale tickets. Generator correctness, filesystem I/O and Notion transport remain unverified boundaries.

## 작성 이력과 풀이 시계 / Work history and solving clock

`WorkUI.scala`가 편집·탭 전환·코치 대기·전송을 연결하고 `Coach.scala`의 순수 `Work`가 시간을 계산한다. 시간 갱신은 답안 DOM을 다시 만들지 않는다. `CoachLaws.scala`는 대기 시간을 풀이 시간에 더하지 않음, 실제 풀이 구간의 정확한 누적, 음수 없는 남은 시간, 명시적 막힘의 하위 문제 분류를 검증한다. HTTP/Markdown·복구 저장소·시계 관측·에이전트 진단은 경계다.

`WorkUI.scala` connects editing, navigation, waiting and persistence; the pure `Work` policy accounts for time. Timer updates do not recreate the editor. Laws cover excluding coaching/away time, exact accumulation while working, nonnegative remaining time and explicit stuck-question routing. Browser storage, clock observations, HTTP/Markdown and agent diagnoses are boundaries.

검사: `node --test coach/test/`, `pnpm -C frontend test`. `work.test.mjs`는 변경 재생·전송 재시도·요청 체크포인트·오프라인 편집 복구·측정값 제출을 확인한다. [저장 형식과 복구 한계](../coach/README.md)를 참고한다.
