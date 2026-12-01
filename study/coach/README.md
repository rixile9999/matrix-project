# 코치 CLI 연결 / Coach CLI adapters

**localhost:4610/learn의 Scala UI에 연결되어 있다.** `node drill.mjs`로 실행한다. Sites는 시안으로 유지한다. UI의 답 제출·질문 전송이 파일 기록을 만든다. 초안 저장·선택 첨부 버튼은 없다.

Wired into the Scala UI at localhost:4610/learn; run `node drill.mjs`. Sites remains a mockup. UI actions persist immutable answer submissions and conversations. Draft-save and selection-attachment buttons are absent.

```sh
printf '%s' '{"problem":"문제 원문","draft":"내 초안","message":"질문"}' | node coach/cli.mjs claude
# provider: codex | claude | qwen | agy
node --test coach/test/
```

- `askCoach(request, options)`는 `chat`, `subproblem`, `example`, `feedback`, `lessons`, `merge` 요청을 받는다. 문제·초안·선택 부분·대화 이력을 명시적으로 전달한다. 제공자를 바꾸어도 이력이 특정 CLI 세션에 묶이지 않는다.
- `chat`과 `example`은 메시지만 반환한다. `feedback`은 실행 결과를 짚는 짧은 코멘트와 힌트 하나만 반환한다(새 문제·서술 요구·모범답안 없음). `subproblem`은 사실 하나(`fact`) 또는 `{title, prompt, signature, setup, cases, solution}`을 추가 반환한다. 둘 다 없거나 JSON 형식이 틀리면 실패한다.
- 하위 문제는 서버가 **실행으로 검증한 뒤에만** 정식 문제로 게시한다(아래). 모델이 준 경로·판정·`verified` 주장은 버린다. `solution`은 검증에 한 번 쓰고 파일·로그·응답에 남기지 않는다.
- 모델과 추론 강도는 `/learn`에서 고른다(권장값 표시). 선택지는 실행 시점에 각 CLI에서 찾고(Codex `~/.codex/models_cache.json`, Qwen `~/.qwen/settings.json`, agy `agy models`; Claude는 별칭 `sonnet`·`opus`·`haiku`·`fable`) 모델 이름은 Claude 별칭 말고는 코드에 두지 않는다. `''`은 CLI 기본값이다. Qwen은 `-m <id>`가 그 id의 첫 `modelProviders` 항목을 쓰므로, 첫 항목이 기본 설정(`model.baseUrl`)과 같은 엔드포인트인 id만 보여 주고 권장값은 CLI 기본값이다(다른 엔드포인트의 id는 실제 호출에서 401이었다). 기본값이 가리키는 모델을 알면(`fallback`) 화면에 함께 적는다. Qwen 계열 중 3.8 미만은 보여 주지 않는다(`coach/agents.mjs`의 `QWEN_FLOOR`). 요청의 `model`·`effort`는 서버 카탈로그에 있을 때만 받고(증명한 규칙 `acceptsAgent`) 아니면 400이며 프로세스를 시작하지 않는다. `runProvider`도 id 형식과 강도 집합을 다시 검사한다. 선택은 `log.jsonl`(`asked`·`example`·`answered`·`posed`)과 피드백·예제·생성 문제의 머리말에 `model`·`effort`로 남는다. 자동 노트는 CLI 기본값을 쓴다.

Requests carry the problem, draft, selection and conversation explicitly. A `lessons` request (passed problem, executed attempts, questions, existing book titles) returns `lessons`, `errors` and `terms`, shape-checked here and executed by the server before anything is kept. A `merge` request (the field book's items, numbered per section) returns only `merge`, groups `{keep, drop[]}` of item numbers such as `E2`: shape-checked here and judged by the server; no text of the coach reaches the book. Chat/example return only a message; feedback returns a short comment with one hint (no new problem, no prose request, no solution); subproblem returns a syntax fact or `{title, prompt, signature, setup, cases, solution}`, otherwise it fails. A smaller problem is published only after the server verifies it by execution (below); model-supplied paths, verdicts and `verified` claims are discarded. The reference `solution` is used once for that check and is never written, logged or sent. The learner picks the model and reasoning effort on `/learn`, with a recommended pair marked. Choices are discovered at run time (Codex `~/.codex/models_cache.json`, Qwen `~/.qwen/settings.json`, `agy models`; Claude's aliases `sonnet`, `opus`, `haiku`, `fable`), cached in memory for ten minutes, and only the named fields are read from those files. No model name is hard-coded except Claude's aliases; `''` is the CLI default, and a failed discovery leaves only that. A request's `model` and `effort` are accepted only when the server's catalogue lists them (the proved `acceptsAgent`), otherwise 400 with no process started; `runProvider` re-checks the id pattern and effort set. The choice is stored as `model`/`effort` beside `provider` in `log.jsonl` (`asked`, `example`, `answered`, `posed`) and in feedback, example and generated-problem front matter. Automatic notes use the CLI default.

## 부수효과 경계 / Effect boundary

| 경계 / Boundary | 통제 / Control |
|---|---|
| 프로세스 / Process | 허용된 제공자, 고정 argv, shell 없음 / provider allowlist, fixed arguments, no shell |
| 문맥 / Context | 임시 작업 디렉토리, 명시적 프롬프트 전달 / temporary cwd, explicit prompt |
| 수명 / Lifetime | 제한 시간·AbortSignal, 프로세스 그룹 종료 / timeout, cancellation, process-group termination |
| 출력 / Output | 크기 제한, JSON 검사, 파일 경로·판정·검증 주장 폐기 / bounded output, JSON validation, discard paths/verdicts/verification claims |
| 학습 파일 / Study files | 이 모듈에는 쓰기 API 없음 / no study-file write API |

Codex는 read-only sandbox, Claude는 도구 비활성화, Qwen은 plan + 도구 호출 0회, agy는 plan + sandbox로 실행한다. CLI의 제한과 프롬프트는 OS 수준의 완전한 격리 증명이 아니다. 실행 프로그램·인증·CLI 자체의 동작은 신뢰 경계다. 임시 디렉토리만으로 파일 접근 격리가 되지는 않는다.

Provider restrictions are not a proof of complete OS isolation. Executables, authentication and CLI enforcement remain trusted boundaries; a temporary cwd alone is not a filesystem sandbox.

## 검증 / Verification

판정·기록·제출 계획·목표 상태·다음 단계의 결정은 Stainless로 증명한 `frontend/shared/Server.scala`가 한다. 채점 파일 선택·하위 문제 응답 경로·하위 문제 게시 여부 같은 한 줄 조건은 `rules.mjs`의 순수 함수이고 표 테스트(`test/rules.test.mjs`)로 확인한다. `grade.mjs`·`http.mjs`는 텍스트에서 사실을 뽑고 결정대로 쓰기만 한다. 규칙은 `node frontend/build.mjs`가 생성하는 `coach/verified.mjs`(git 무시)로 불러오므로 `node --test coach/test/`는 빌드 뒤에 실행한다. 삭제했다면 `node frontend/build.mjs --if-needed`가 다시 만든다. 예제 테스트는 증명할 수 없는 경계(텍스트 해석·파사드 형태·효과·프로세스·HTTP)만 남겼다.

Verdict, what to record, the submit plan, goal status and what comes next are decided by `frontend/shared/Server.scala`, proved with Stainless. One-line conditions (tests-file choice, the subproblem reply route, whether a child is published) are plain pure functions in `rules.mjs`, checked by a table test (`test/rules.test.mjs`). `grade.mjs` and `http.mjs` only extract facts from text and perform the decided writes. The rules load from `coach/verified.mjs`, generated (git-ignored) by `node frontend/build.mjs`, so build before `node --test coach/test/`; `node frontend/build.mjs --if-needed` recreates a deleted file. Example tests remain only for what cannot be proved: text parsing, the facade shape, effects, processes and HTTP.

`node --test coach/test/`: 가짜 프로세스로 네 제공자의 입력/출력 계약, 모델·강도 argv, 질문과 파일 쓰기의 분리, 하위 문제 누락 거부, 실패 종료·시간 초과·취소·출력 제한을 검사하고, 카탈로그 탐색은 임시 홈과 가짜 `agy`로만 검사한다. 실제 모델의 정확성이나 출제의 교육적 품질을 증명하지 않는다. 이 JS 경계에는 Stainless 검증을 적용하지 않았다.

Boundary checks use fake CLI processes for transport, model/effort argv (discovery runs on a temporary home and a fake `agy`, never the real ones), response projection and failure behavior. They do not prove model accuracy or pedagogy. This JavaScript boundary is not Stainless-verified.

agy의 일반 print 모드는 stdin을 읽지 않아 프롬프트를 argv로 전달한다. 다른 세 CLI는 stdin을 사용한다. agy 실행 중에는 같은 머신의 프로세스 조회에 프롬프트가 보일 수 있다.

agy print receives its prompt through argv (visible to local process inspection); the other providers use stdin.

2026-11-29 실제 연결 확인: Codex·agy 응답 성공, Codex·Qwen 하위 문제 JSON 생성 성공. Claude는 주간 사용 한도로 실패했다. 가상 문제만 사용했고 학습 기록에 저장하지 않았다. Qwen은 앞선 chat 검사에서 도구 호출 제한으로 실패한 이력이 있어, 모든 요청의 성공을 의미하지 않는다.

Live checks on 2026-11-29: Codex/agy replied; Codex/Qwen generated structured subproblem proposals. Claude was blocked by its weekly limit. Qwen previously hit the tool-call limit on a chat request. Synthetic inputs only; no study records were changed.

## Scala UI와 파일 / Scala UI and files

`Coach.update`는 요청 번호·대기 상태·부모 프레임을 관리한다. `CoachUI`는 HTTP 효과를 실행하며 `http.mjs`는 문제 파일을 직접 읽는다. 대화는 `.chat.md`, 제출은 `.answer.md`, `.answer2.md`로 저장한다. 기존 `.draft.md`는 읽어 이어 쓸 수 있고 호환 저장 API는 버전 검사를 유지하지만 웹에서는 초안 저장·선택 첨부를 제공하지 않는다. Tab/Shift+Tab으로 답안을 들여쓰고 제출하며, 제출 성공 시 보관된 답안까지만 저장됨으로 표시한다. 요청 중 더 입력한 내용은 미제출 상태로 남는다. ‘파일 다시 읽기’는 작성 중인 답안을 버릴지 확인하고 원문을 읽는다.

`Coach.update` owns request identity, pending state and parent frames. `CoachUI` interprets HTTP effects. Markdown is read on each operation. Legacy drafts remain readable and the compatibility save endpoint retains version checks; the browser offers neither draft saving nor selection attachment. Tab/Shift+Tab indent the answer. Successful submission acknowledges only the captured answer, keeping edits made during the request unsubmitted. Reload asks before discarding local edits. Submissions are immutable and retry the same request ID without adding a second answer/event.

정식 문제의 채팅은 `asked`, 답 제출은 `answered` 이벤트를 기록한다. 테스트 파일이 있는 정식 문제는 제출 직후 실행 채점한다(아래). 기존 `.proposal.md`는 그대로 읽고 답을 제출할 수 있으며(`.proposal.answer.md`, 채점·통과로 해석하지 않음) 새 제안은 만들지 않는다. 하위 답안을 제출하면 별도 초안 저장 없이 부모로 돌아갈 수 있다.

Canonical questions record `asked`; submissions record `answered`. Problems with a tests file are graded by execution right after submission (below). Existing `.proposal.md` files stay readable and answerable (`.proposal.answer.md`, never graded or read as a pass); no new proposal is created. Submit the child answer before returning; no separate draft-save step is required.

제출 성공 뒤 Scala 상태 전이가 자동으로 `feedback`을 요청한다. 서버는 편집창의 현재 내용 대신 저장된 답안과 체크포인트를 읽고 `.feedback*.md`에 피드백을 보관한다. 화면의 코치 답변이 갱신되며, 실패하면 저장된 답을 유지하고 피드백만 재시도한다. 재요청은 기존 피드백을 재사용하며 답안·대화 기록을 중복 추가하지 않는다. 새로고침 후에도 마지막 제출에 대한 피드백 요청이 가능하다.

After saving, the Scala transition automatically requests feedback on the immutable answer and its checkpoint. Feedback is stored in `.feedback*.md` and displayed in the coach box. Failure preserves the answer; retries reuse the same submission and cached feedback without duplicating answer or dialogue records. The last submission remains available for feedback after reload.

## 목표와 다음 단계 / Goal and what comes next

이해는 실행 채점으로만 판정한다. 분야 폴더의 `GOAL.md`가 목표다. 자유 Markdown과 `study-goal` 블록 하나로, 조건마다 `id`(`[-a-z0-9]+`, 유일), `problem`(같은 폴더의 루트 문제 `pNNN.md`, 유일, 존재, 테스트 파일 있음), `description`(화면에 나오지 않음)을 적는다. 조건은 1~20개이며 시도할 순서대로 둔다. 규칙을 어기면 그 폴더의 문제를 여는 요청이 409와 파일명이 든 메시지로 실패한다. 조건은 `log.jsonl`에 그 문제의 `reviewed`(`judge: tests`, `verdict: pass`)가 있을 때만 충족이다. 코치의 평가·인용·손으로 쓴 분석·제안 문제는 세지 않는다. `GOAL.md`가 없는 폴더는 목표 없이 동작한다. 이전의 `pNNN.goal.md`·`pNNN.progress.md`는 더 이상 읽거나 쓰지 않고 기록으로 남는다.

다음 문제는 서버가 로그에서 계산한다(`nextProblem`, `learningStatus`; 증명한 규칙). 통과한 적 없으면 머문다. 통과한 하위 문제는 부모로 돌아온다. 통과한 루트는 미충족 조건의 첫 문제로 가고, 모두 충족이면 `mastered`(화면 ‘목표 달성’)다. 제안 문제는 항상 머문다. 피드백은 문제를 만들지 않는다.

Understanding is judged by executed tests alone. `<field>/GOAL.md` is the goal: free Markdown plus one `study-goal` block whose criteria give an `id` (`[-a-z0-9]+`, unique), a `problem` (a root `pNNN.md` of the same folder: unique, existing, with a tests file) and a `description` (never shown). One to 20 criteria, in the order to attempt them. Breaking a rule makes requests that open problems of that folder fail with 409 and a message naming the file. A criterion is met only when `log.jsonl` holds a `reviewed` line with `judge: tests` and `verdict: pass` for that problem; coach assessments, quotes, hand-written reviews and proposals do not count. A folder without `GOAL.md` has no goal. Old `pNNN.goal.md` and `pNNN.progress.md` files are no longer read or written and stay as history.

What comes next is computed by the server from the log with a proved rule (`nextProblem`, `learningStatus`): never passed means stay; a passed child returns to its parent; a passed root goes to the first unmet criterion's problem, or is `mastered` when all are met ("Goal met"); proposals always stay. Feedback creates no problem.

## 하위 문제 / Smaller problems

학습자가 ‘모르겠어’를 눌러야만 내려간다(`action: subproblem`). 이 응답은 사실 예제(`fact`) 또는 `{title, prompt, signature, setup, cases[2..8]{call, expect}, solution}`이다. 서버는 (1) 모든 코드 필드의 길이를 제한하고 `//>`, `import`, `sys`, `java`, `Process`, `System`, `Thread`, `File`, `Class`, `reflect`, `@main`, `extends App`, `???` 등을 걸러내고 (2) 고정 틀로 `<자식>.tests.scala`를 만들고 (3) 임시 폴더에서 `solution`이 모든 사례를 통과하고 본문 없는 stub이 실패하는지 실행해 본 뒤 (4) 증명한 규칙이 허락할 때만 `<부모>.<n>.md`(`source: coach`, `verified: true`)와 테스트 파일을 쓰고 `posed` 한 줄을 남긴다. 그 밖에는 아무것도 쓰지 않고 ‘힌트만’으로 응답한다. Scala 분야(루트 문제에 `.tests.scala`가 있는 곳)의 정식 문제에서만 만든다.

**걸러내기는 문턱일 뿐 샌드박스가 아니다.** 검증 실행은 학습자 권한으로 로컬에서 돈다(임시 폴더·고정 argv·시간 제한·프로세스 그룹 종료만 적용). 한 번 통과한 하위 문제는 일반 문제처럼 채점된다.

A descent happens only when the learner presses "I don't know" (`action: subproblem`). The reply is a syntax `fact` or `{title, prompt, signature, setup, cases[2..8]{call, expect}, solution}`. The server (1) caps every code field and rejects `//>`, `import`, `sys`, `java`, `Process`, `System`, `Thread`, `File`, `Class`, `reflect`, `@main`, `extends App`, `???` and similar, (2) builds `<child>.tests.scala` from a fixed template, (3) runs, in a temporary directory, the `solution` (must pass every case) and a body-less stub (must fail), and (4) only if the proved rule allows writes `<parent>.<n>.md` (`source: coach`, `verified: true`) with its tests file and one `posed` line. Otherwise nothing else is written and the response says "Hint only". Children are made only for regular problems of Scala fields (the root problem has a `.tests.scala`).

**The screen raises the bar; it is not a sandbox.** Verification runs generated code locally with the learner's privileges (temporary directory, fixed argv, timeout and process-group kill only). A published child is graded like any problem.

HTTP 경계는 로컬 Host·Origin·요청 토큰을 검사하며 동시에 하나의 코치 작업만 실행한다. 파일 버전 확인과 rename 사이의 외부 프로세스 경합, 전원 장애 시 여러 파일의 원자성, 악의적인 로컬 프로세스는 보장 밖이다. 취소는 대기 응답 적용을 막지만 이미 완료한 파일 쓰기를 되돌리지 않는다.

The HTTP boundary checks local Host/Origin and a request token, and allows one coach operation at a time. External edits between version check and rename, power-loss atomicity across files, and malicious local processes remain outside guarantees. Cancellation rejects stale results but does not roll back already completed writes.

## 실행 채점 / Executed grading

`<분야>/pNNN.tests.scala` 또는 `.tests.py`가 있으면 `grade.mjs`가 제출 직후 실행한다. 둘 다 있으면 문제 머리말의 `tests: <파일명>`이 고르며, 없으면 채점하지 않는다. 제안 문제와 테스트 없는 문제도 채점하지 않는다. Scala는 임시 폴더에서 `scala-cli run [project.scala] answer.scala <tests>`, Python은 `python3 -I <tests> <answer.md>`로 실행한다. `PASS`/`FAIL` 줄과 `k/n` 줄이 판정 근거다.

- 통과·실패만 기록한다: `pNNN.reviewN.md`(`judge: tests`, 답·테스트 해시, 출력)와 `reviewed` 한 줄. 같은 답을 다시 보내거나 다시 열어도 중복되지 않는다. 같은 번호의 리뷰 파일이 이미 있으면(코치가 쓴 것 포함) 덮어쓰거나 다시 채점하지 않는다.
- 실행기 없음·시간 초과·근거 없는 비정상 종료는 `unavailable`이다. 답과 `answered`는 남지만 아무것도 기록하지 않는다. 틀렸다는 근거가 없는데 기록한 실패는 추가 전용 로그에서 고칠 수 없기 때문이다. Scala 컴파일 오류는 `answer.scala`를 가리킬 때 실패다. `verified: true`인 문제는 테스트 파일 안의 컴파일 오류도 실패로 본다. 모범답안과는 컴파일되는 테스트이므로 제출한 답의 시그니처가 원인이다.
- 직전 제출과 글자까지 같은 답(문제 불변)은 새 제출이 아니다. 파일도 `answered`도 만들지 않는다.
- 피드백 요청에는 저장된 실행 결과를 `grading`으로 넘긴다. 코치는 인용할 수 있으나 반박하거나 덧붙일 수 없다.
- **신뢰 경계:** 제출 코드는 학습자 권한으로 이 컴퓨터에서 실행된다. 임시 폴더·고정 argv·제한 시간(기본 90초)·프로세스 그룹 종료는 샌드박스가 아니다. 채점 중에는 다른 코치 작업이 대기한다.

If `<field>/pNNN.tests.scala` or `.tests.py` exists, `grade.mjs` runs it right after submission. With both, the problem's `tests: <basename>` key picks one; without it nothing is graded, and proposals and problems without tests are never graded. Cases are `PASS`/`FAIL` lines plus a `k/n` summary.

Only pass and fail are recorded, once each: `pNNN.reviewN.md` (`judge: tests`, answer/tests hashes, output) and one `reviewed` line, surviving retries and reloads. An existing review file, including a coach's, is never overwritten or regraded. A missing runner, timeout or non-zero exit without evidence yields a transient `unavailable`: the answer and `answered` stay, nothing else is written, because a false fail cannot be corrected in an append-only log. A Scala compile error counts as a fail when it names `answer.scala`; for a `verified: true` problem, one inside the tests file also counts, since those tests compile against the reference answer and the submitted signature is the cause. A resubmission byte-identical to the latest answer of an unchanged problem creates no file and no event. Feedback requests receive the stored result as `grading`: the coach may cite but not contradict or extend it.

**Trust boundary:** submitted code is executed locally with the learner's privileges. The temporary directory, fixed argv, timeout (90 s) and process-group kill bound a run; they are not a sandbox. Other coach operations wait while a run is in progress. Tests inject the process runner (`createCoachHandler(dir, {grader:{run}})`); only one test uses the real `scala-cli`, and it is skipped when missing.

`subproblem` 응답은 작은 문제 대신 `fact`(문법·API 사실 하나의 최소 예제)일 수 있다. 하위 문제를 만들지 않고 `.exampleN.md`(`kind: fact`)에 보관하고 `example` 이벤트를 남기며 같은 문제로 돌아온다. `GET /api/coach/problems`는 `review`(`{cards, notes}`, 오늘 복습할 카드 수와 노트 날짜)를 함께 준다. `drill.mjs`가 채우며 실패하면 0이다.

A `subproblem` reply may instead carry a `fact` (one minimal example of a syntax/API fact): no child is created, the example is archived as `.exampleN.md` (`kind: fact`), one `example` event is logged and the response stays on the same problem. `GET /api/coach/problems` also returns `review` (`{cards, notes}`: today's due cards and note dates), supplied by `drill.mjs`, zeros on any error.

`GET /api/coach/progress`는 진행 중인 코치 작업 하나의 단계 `{stage}`만 준다. `saving`(답 저장), `grading`(테스트 실행), `coach`(코치 CLI 대기), `checking`(생성한 하위 문제의 모범답안·stub 실행), 쉬는 중이면 `''`. 다른 GET과 같은 Host/Origin 검사를 거치고 프롬프트·답·모델 출력은 담지 않는다. 단계는 `finally`에서 비운다. 모델 출력을 흘려 보내지 않는다. 코치 응답은 서버가 검증하기 전에는 화면에 닿지 않는다.

`GET /api/coach/progress` returns only `{stage}` for the one coach operation in flight: `saving` (answer being stored), `grading` (tests running), `coach` (waiting for the coach CLI), `checking` (a generated sub-problem's reference and stub being executed), or `''` when idle. Same local Host/Origin checks as the other GET routes; no prompt, answer or model output. The stage is cleared in `finally`. Model text is never streamed: replies reach the browser only after the server has validated them. `saving` is a synchronous disk write, so in practice a poll sees `grading` or `coach` first.

## 노트와 Notion / Notes and Notion

노트는 기록 목록이 아니라 읽을 자료다. 제출·판정·시간·질문은 `log.jsonl`과 `.review.md`에 있고 노트에는 넣지 않는다. 루트 문제가 처음으로 실행 채점을 통과하면 코치가 그 시도(하위 문제 포함)에서 **교훈**을 한 번 쓴다(`action: lessons`): 규칙 한 줄 제목과 실행되는 예문(`lessons` 1~6), 학습자가 실제로 만난 오류 메시지(`errors` 0~4), 용어(`terms` 0~6). 서버가 모든 예문을 실행하고, 텍스트 검사·컴파일·결과 주석이 전부 맞은 항목만 `<분야>/pNNN.lessons.md`에 남긴다. 문제가 요구한 이름(`pure`, `map` …)을 정의하는 예문, 기록된 출력에 없는 오류 메시지는 어디에도 남기지 않고, 나머지 미검증 항목은 Notion의 `코치 설명` 구역에만 간다. 어디로 가는지와 한 번만 쓴다는 규칙은 증명한 `Server.place`(`Taught`)·`Server.lessonsDue`가 정하고 JS는 사실만 모은다. 코치·검증기를 쓸 수 없으면 아무것도 쓰지 않고 점점 길게 기다려 다시 시도한다. 살아남은 항목이 없으면 빈 목록의 파일을 쓰고 다시 시도하지 않는다. 같은 날의 노트(`notes/YYYY-MM-DD.md`)에는 교훈이 쓰인 날 문제 제목 아래 한 블록, 하루가 지난 뒤 그날 아직 풀지 못한 문제의 `진행 중 · 제목` 한 줄, 암기·복습 한 줄만 들어간다(`Server.entryFor`). 암기·복습 한 줄은 기록되는 즉시, `진행 중` 줄은 날짜가 바뀐 뒤 첫 폴링(또는 서버 시작)에 쓴다. 닫힌 날(`state.closedThrough`)은 다시 닫지 않고 오늘은 닫지 않으며, 그날 노트에 이미 같은 줄이 있으면 더하지 않는다. 문제를 그날 또는 그 전에 통과했으면 그날은 그 문제를 올리지 않는다(증명한 `Server.progressLine`). 기존 항목과 손으로 쓴 노트는 다시 쓰지 않는다. 최초 활성화 전 기록은 소급 처리하지 않으며, 커서·작업·고정 전송본은 `.coach-notes/`에 보관해 재시작 후 이어 처리한다.

`<분야>/NOTES.md`는 그 분야의 모든 `*.lessons.md`로 통째로 다시 만드는 책이다(수정 금지, 생성 주석으로 시작). `GOAL.md` 조건 순서의 문제별 장, 같은 제목은 처음 나온 곳에 한 번, `자주 만나는 오류`, `용어`. 문제 번호·날짜·시간·제공자는 없고 빈 구역은 생략한다. 책이 바뀌면 Notion에 `<분야> · 노트` 페이지로 반영하며, 날짜 노트와 재시도·고정 전송본이 서로 독립이다.

`node coach/lessons.mjs <분야>/<pNNN>.md [--provider codex] [--model …] [--effort …] [--dir <study 폴더>] [--dry-run]`은 이미 통과한 루트 문제 하나에 대해 위 과정을 직접 실행하고 책을 다시 만든다. 무엇이 남았고 무엇이 왜 버려졌는지 출력한다. 통과 기록이 없는 문제와 이미 교훈이 있는 문제는 거절하며, `--dry-run`은 만들어질 파일과 책을 출력만 한다. Notion에는 접속하지 않는다.

분야의 목표(`GOAL.md`)를 완료하면(모든 조건 문제에 실행 통과 기록, 모두 교훈 파일 있음) 노트 작업이 같은 뜻의 항목을 한 번 합친다. 코치(`action: merge`)는 책의 항목을 구역마다 번호로 받고(`L1` 교훈 제목, `E1` 오류 메시지와 뜻, `T1` 용어와 정의) 같은 규칙을 말하는 묶음 `{keep, drop[]}`의 번호만 답한다. 새 글은 어느 것도 쓰지 않으므로 다시 실행할 것이 없다. 번호를 키(정규화한 제목·메시지·영문명)로 바꾸는 일과 묶음을 받을지(같은 구역의 실제 항목만, 한 항목은 한 묶음에만, 잘못된 묶음이 다른 묶음을 막지 않음), 어느 항목을 뺄지(남는 대표가 책에 있을 때만, 대표는 절대 빼지 않음), 지금 해야 하는지(목표 완료·교훈 파일·파일 없음·학습자 응대 중 아님·실패 뒤 대기 끝)는 증명한 `Server.groupOk`·`accepted`·`leftOut`·`keeps`·`mergeDue`·`worthAsking`이 정하고 JS는 사실만 모은다. 구역마다 항목이 둘 미만이면 코치 없이 빈 파일을 쓴다. 결과는 `<분야>/NOTES.merge.md`(`study-merge` JSON 한 블록과 사람이 읽는 목록)에 한 번 쓰고 `{field, event: noted, merged}` 한 줄을 남기며 책을 다시 만든다. 코치를 쓸 수 없으면 아무것도 쓰지 않고 점점 길게 기다려 다시 시도하며, 다른 작업(교훈·하루 닫기·업로드)은 막지 않는다. `.lessons.md`는 바꾸지 않으며 `NOTES.merge.md`를 지우면 책이 원래대로 돌아온다.

`node coach/lessons.mjs --merge <분야> [--provider codex] [--model …] [--effort …] [--dir <study 폴더>] [--dry-run]`은 목표 완료 여부와 상관없이 한 분야에 같은 과정을 직접 실행한다. 제안된 묶음마다 항목 글과 받아들였는지(아니면 이유)를 출력하고, `--dry-run`은 아무것도 쓰지 않으며, 그 밖에는 `NOTES.merge.md`가 이미 있으면 거절한다. Notion에는 접속하지 않는다.

The notes are reading material, not a list of log events. Submissions, verdicts, times and questions live in `log.jsonl` and the `.review.md` files, not in notes. When a root problem first passes an executed grading, the coach writes its **lessons** once from the attempts (sub-problems included; `action: lessons`): a rule as the title with a runnable example (`lessons`, 1 to 6), the compiler or test messages the learner actually hit (`errors`, 0 to 4) and terms (`terms`, 0 to 6). The server runs every example and keeps in `<field>/pNNN.lessons.md` only items that pass the text screen, compile, and hold every result comment. An example that defines a name the problem asks for (`pure`, `map` …) and an error whose message is in no recorded output are kept nowhere; other unverified items go only to the Notion `코치 설명` section. Where each item goes and "written once" are the proved `Server.place` (`Taught`) and `Server.lessonsDue`; JavaScript gathers facts. If the coach or the verifier is unavailable nothing is written and the job retries with growing waits; if nothing survives, a file with empty lists is written and the problem is not retried. The day's note (`notes/YYYY-MM-DD.md`) holds only one block under the problem title on the day lessons are written, one `진행 중 · title` line per problem worked on that day and not passed by its end once the day is over, and the drill/recall lines (`Server.entryFor`). A drill or recall line is written as soon as it is recorded; the `진행 중` lines are written on the first poll after the date changes (or at server start). A closed day (`state.closedThrough`) is never closed again, today is never closed, and a line the day's note already holds is not added again. A day on or after a problem's pass lists nothing for it (the proved `Server.progressLine`). Existing entries and hand-written notes are never rewritten. Activation does not backfill; cursors, jobs and frozen snapshots in `.coach-notes/` resume after restarts.

`<field>/NOTES.md` is the field's book, regenerated whole from every `*.lessons.md` (never edit; it starts with a generated comment): a chapter per problem in `GOAL.md` criterion order, a repeated title appearing once under the first problem, `자주 만나는 오류`, `용어`. It has no problem numbers, dates, times or providers, and empty sections are omitted. When it changes it is mirrored to Notion as a `<field> · 노트` page, with retries and a frozen snapshot independent of the dated notes.

`node coach/lessons.mjs <field>/<pNNN>.md [--provider codex] [--model …] [--effort …] [--dir <study dir>] [--dry-run]` runs that process by hand for one already-passed root problem and regenerates the book, printing what was kept and what was dropped and why. It refuses a problem with no executed pass and one that already has lessons; `--dry-run` only prints the would-be files. It never contacts Notion.

When a field's goal (`GOAL.md`) is complete (every criterion problem has an executed pass and every one has a lessons file), the note worker merges items of the same meaning, once. The coach (`action: merge`) receives the book's items numbered per section (`L1` a lesson title, `E1` an error message and its meaning, `T1` a term and its definition) and answers only with the numbers of groups `{keep, drop[]}` that state the same rule. It writes no text, so nothing has to be executed again. Mapping numbers to keys (normalized title, message, English name) is a boundary; whether a group is accepted (real items of one section only, an item in at most one group, an invalid group never blocks the others), which items are left out (only when the keeper is in the book, a keeper is never left out) and whether the merge is due (goal complete, lessons files present, no merge file, learner not being served, wait after a failure over) are the proved `Server.groupOk`, `accepted`, `leftOut`, `keeps`, `mergeDue` and `worthAsking`; JavaScript gathers facts. A book with fewer than two items in every section gets an empty file without a coach call. The result is written once to `<field>/NOTES.merge.md` (one `study-merge` JSON block and a readable list), one `{event: noted, merged}` log line is added and the book is regenerated. If the coach is unavailable nothing is written and it retries with growing waits without holding back lessons, day close or uploads. The `.lessons.md` files are never changed; deleting `NOTES.merge.md` restores the full book.

`node coach/lessons.mjs --merge <field> [--provider codex] [--model …] [--effort …] [--dir <study dir>] [--dry-run]` runs the same process for one field by hand, whether or not the goal is complete. For each proposed group it prints the items' texts and whether it was accepted (or why not); `--dry-run` writes nothing, otherwise it refuses when `NOTES.merge.md` exists. It never contacts Notion.

코치가 날짜 노트용 설명을 따로 쓰지 않는다(`note` 요청은 없다). 날짜 노트의 `코치 설명` 구역에는 교훈 작업에서 버려진 미검증 항목(`notes/YYYY-MM-DD.pending-<id>.md`)만 간다. 예전 대기 파일은 그대로 두고 그날 페이지에 계속 포함한다. 세션 종료 개념은 없다: `session-ended` 기록은 옛 기록으로 읽어도 아무것도 하지 않고 서버는 더 쓰지 않는다. 미저장 풀이를 수집하거나 제출을 통과로 추정하지 않는다.

There is no coach-written explanation for a dated note (no `note` request). The `코치 설명` section holds only what a lessons job dropped as unverified (`notes/YYYY-MM-DD.pending-<id>.md`); earlier pending files stay and are still part of their day's page. There is no session end: a `session-ended` row is an old record that is read as nothing and no longer written. Unsaved drafts are not collected and submissions do not imply passes.

MD 저장 후 `sync-notion.mjs`로 자동 전송한다. 날짜 페이지는 정식 노트 다음에 `코치 설명 · Coach notes` 구역 하나(그날의 대기 초안)를 붙인 것이다. 로컬 정식 노트와 암기 복습에는 이 구역이 없다. 마지막으로 올린 페이지와 내용이 다르고 10초(`settleMs`) 동안 그대로이면 올린다(증명한 `Server.uploadDue`: 설정됨 ∧ 다름 ∧ 안정됨 ∧ 실패 뒤 대기 끝). 직접 수정과 예전에 올린 날의 따라잡기도 같은 길이다. 작업이 없던 날의 노트 파일은 처음 볼 때 현재 내용을 기준선으로 기록하고 올리지 않으며 그 뒤의 변경만 올린다. 실패하면 5초에서 5분까지 늘려 가며 다시 시도하고 수동 재시도는 없다. 교훈 작업은 학습자가 코치 요청·채점을 진행하는 동안 시작하지 않고(`Server.lessonsStart`) 시도 횟수를 쓰지 않은 채 다음 폴링으로 미룬다. `GET /api/coach/notes-status`는 `{note:{status,error,url},books:{<분야>:url}}`를 준다. `status`는 증명한 `Server.shown`이 열린 작업·책·날짜에서 정한다(`idle`, `working`, `uploading`, `retrying`, `unconfigured`, `error`). `.env.local`의 자격 증명은 서버에만 둔다. Notion 오류·미설정은 이후 로컬 노트 저장을 막지 않는다. 노트 읽기·저장·재시도·세션 종료 엔드포인트는 없다(404).

The date-named Notion page is the canonical note followed by one titled `코치 설명 · Coach notes` section holding that day's pending drafts; the local canonical note and recall never contain it. A page is uploaded when it differs from the last upload and has stayed the same for the settle time (10 s, `settleMs`): the proved `Server.uploadDue` (configured, different, settled, wait after a failure over). Direct edits and catching up days uploaded earlier take the same path. A note file of a day without work is recorded as the baseline when first seen and not uploaded; only a later change is. Failures retry with waits growing from 5 s to 5 minutes; there is no manual retry. A lessons job does not start while the learner's coach request or grading run is in flight (`Server.lessonsStart`); it is deferred to a later poll without using an attempt. `GET /api/coach/notes-status` returns `{note:{status,error,url},books:{<field>:url}}`; `status` is the proved `Server.shown` over every unfinished job, book and day (`idle`, `working`, `uploading`, `retrying`, `unconfigured`, `error`). Credentials remain server-side. Failures never prevent subsequent local notes. The endpoints that read, saved or retried notes and ended a session are gone (404).

Notion에서만 추가한 내용은 다음 동기화에 유지되지 않는다. 새 블록 추가 후 기존 블록을 정리하므로 도중 실패하면 신·구 내용이 함께 남을 수 있다. 여러 API 호출은 트랜잭션이 아니며, 서버 하나가 운영 상태를 관리해야 한다. 경계 검사는 임시 파일·대체 API를 사용하므로 실제 Notion 쓰기 성공을 주장하지 않는다.

Text copied from records is backslash-escaped in the note (`def pure\[A\]`); `sync-notion.mjs` reads CommonMark backslash escapes and long code fences, so Notion shows the original characters. Notion-only edits are replaced by the next Markdown snapshot. New blocks append before old blocks are archived; partial failure can leave mixed content until retry. API calls are not transactional, and one server owns the worker state. Tests use temporary files and simulated APIs, not real Notion writes.

## 예제 보관 / Example archive

예제 요청 응답은 대화와 별도로 문제 옆의 `.example.md`, `.example2.md`에 저장한다. 제안 문제는 `.proposal.example.md`를 사용한다. 이전 예제는 덮어쓰지 않으며 출처 문제·제공자·시각·`verified: false`를 기록한다. 화면에 저장 경로를 표시하고 `example` 이벤트에도 남긴다. 정규 학습·카드로 옮기기 전 실행·출제 검증은 별도로 해야 한다.

Example responses are archived beside the source problem in numbered `.example.md` files (`.proposal.example.md` for proposals), preserving earlier versions. Metadata records source, provider, timestamp and unverified status. The response shows the saved path and the log records an `example` event. Reuse in published lessons/cards still requires the study verification workflow.

## 작성 과정과 시간 / Editing history and timing

`work.mjs`는 문제 옆 `.work.md`에 세션·순서·시도·입력 종류·시각·삽입/삭제·시간을 Markdown의 `study-work` 코드 블록으로 추가한다. 변경 전후 해시를 확인해 답안을 재생하며, 동일 식별자의 재전송은 중복 저장하지 않는다. 순서 누락·내용 충돌·손상된 마지막 기록은 중지하고 오류를 돌려준다. 원본은 이 Markdown이며 브라우저 저장소는 미전송 데이터의 복구 사본이다.

`work.mjs` appends replayable edits and time observations to `.work.md`. Session/sequence identities deduplicate retransmissions; hashes detect changed chains. Gaps, conflicting identities and incomplete records fail explicitly. Markdown is canonical; browser storage holds an unacknowledged delivery queue.

웹은 입력마다 복구 사본을 갱신하고 약 0.5초 단위로 전송한다. 입력 없는 풀이도 5초 간격으로 시간 기록을 남긴다. 코치 요청·제출·전환에서는 필요한 순서까지 저장 확인을 기다린다. 실패하면 코치를 호출하지 않고 기록을 유지한다. 새로고침 후 같은 탭에서 문제를 다시 열면 미전송 편집을 복구한다. 닫기 시 전송은 최선의 시도이며, 저장소 삭제/차단/용량 초과·브라우저 강제 종료 직전의 미저장 입력까지 보장하지 않는다. 새 탭은 별도 기록 세션이다. 여러 세션의 이력은 모두 보관하지만 동시 편집을 자동 병합하지 않는다.

The browser buffers each edit durably and sends batches roughly every half second, with five-second timing heartbeats. Requests wait for the required acknowledged revision; failures retain the queue and block coaching on incomplete evidence. Reopening the problem in the same tab restores queued edits. Unload delivery is best effort. Storage deletion, denial, quota exhaustion and abrupt termination remain boundaries. Separate tabs have separate sessions; their records are retained without automatic text merging.

`Work`의 순수 시계는 풀이·코치 대기·다른 화면·종료 상태를 구분한다. `performance.now`의 관측값을 사용하고 뒤로 간 값은 누적 시간을 줄이지 않는다. 하위 문제 체류는 부모에게 더하지 않는다. 페이지가 없었던 구간을 풀이 시간으로 추정하지 않는다. 이 값은 브라우저 관측이며 시험용 부정행위 방지 시계가 아니다. `time`은 제출 시점의 풀이 시간, `coachMs`·`awayMs`는 별도 누적값이며 재시도는 원래 제출값을 유지한다.

The pure `Work` clock separates working, waiting for coaching, away and finished modes. Browser monotonic readings are the unverified input. Inactivity while the problem is active counts as thinking; child-problem and unobserved offline time are not charged to the parent. These are observed durations, not an examination anti-cheating mechanism. Submission timing is frozen independently of later retries and edits.

제한·풀이·대기·이탈 시간과 작성 이력 저장 상태는 화면에 표시하지 않는다. 시간 측정과 초과 기록은 계속하며 제출·채점을 강제하지 않는다. 기존 문제에 제한이 없거나 유효하지 않으면 미설정으로 취급한다. 새 하위 문제의 기본 제한은 부모 제한과 2분 중 짧은 값이며, 부모 값이 없으면 2분이다. `모르겠다`, `모르겠어`, `모르겠어요`, `잘 모르겠어`, `잘 모르겠어요`, `I don't know`, `I'm stuck`, `I am stuck` 단독 채팅과 하위 문제 요청은 이력 기반 하위 문제로 연결한다. 앞뒤 공백·끝의 `.?!。！？`는 무시한다. 일반 문장 속 인용문은 자동 분류하지 않는다.

Limits, solving/waiting/away times and history-save status are hidden from the UI. Measurement and overtime recording continue without refusing submission or implying failure. Missing limits remain unset. New proposals receive the shorter of the parent's limit and two minutes (two minutes if the parent has no limit). Explicit standalone stuck expressions and the child request trigger a smaller problem; quoted phrases within other messages do not.

코치는 정확한 요청 체크포인트의 답안과 최근 작성 이력(최대 약 14,000자)을 받는다. 오래된/큰 변경은 생략될 수 있지만 전체 기록은 MD에 남는다. 제공자 프롬프트는 수정 근거를 인용하고 관찰과 이해 부족의 가설을 구분하도록 지시한다. 이 지시가 교육적 진단의 정확성을 증명하지는 않는다. 파일 크기 한도는 32MB이며 한도에 도달하거나 원본 문제 내용이 바뀌면 조용히 버리지 않고 오류를 표시한다.

Agents receive the exact checkpoint and bounded recent edit evidence; the full history remains in Markdown. Prompts require observed evidence and tentative diagnoses, not claims that deleting text proves misunderstanding. Model reasoning is not formally verified. A 32MB history limit and source changes produce explicit errors rather than silent history loss.
