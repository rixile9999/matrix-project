# 코치 CLI 연결 / Coach CLI adapters

**localhost:4610/learn의 Scala UI에 연결되어 있다.** `node drill.mjs`로 실행한다. Sites는 시안으로 유지한다. UI의 답 제출·질문 전송이 파일 기록을 만든다. 초안 저장·선택 첨부 버튼은 없다.

Wired into the Scala UI at localhost:4610/learn; run `node drill.mjs`. Sites remains a mockup. UI actions persist immutable answer submissions and conversations. Draft-save and selection-attachment buttons are absent.

```sh
printf '%s' '{"problem":"문제 원문","draft":"내 초안","message":"질문"}' | node coach/cli.mjs claude
# provider: codex | claude | qwen | agy
node --test coach/test/
```

- `askCoach(request, options)`는 `chat`, `subproblem`, `example`, `note` 요청을 받는다. 문제·초안·선택 부분·대화 이력을 명시적으로 전달한다. 제공자를 바꾸어도 이력이 특정 CLI 세션에 묶이지 않는다.
- `chat`과 `example`은 메시지만 반환한다. `subproblem`은 제목과 문제를 추가 반환한다. 하위 문제를 빠뜨리거나 JSON 형식이 틀리면 실패한다.
- 하위 문제는 **미검증 제안**이다. `verified: true`를 믿거나 학습 문제로 자동 게시하지 않는다. README의 출제 검증을 거쳐야 한다.
- 모델은 각 CLI의 기본 모델을 사용한다. 별도 모델 이름을 하드코딩하지 않는다.

Requests carry the problem, draft, selection and conversation explicitly. Chat/example return only a message; subproblem requires a title and prompt. Generated problems are unverified proposals and must pass the study publication checks before use. Models use CLI defaults.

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

`node --test coach/test/`: 가짜 프로세스로 네 제공자의 입력/출력 계약, 질문과 파일 쓰기의 분리, 하위 문제 누락 거부, 실패 종료·시간 초과·취소·출력 제한을 검사한다. 실제 모델의 정확성이나 출제의 교육적 품질을 증명하지 않는다. 이 JS 경계에는 Stainless 검증을 적용하지 않았다.

Boundary checks use fake CLI processes for transport, response projection and failure behavior. They do not prove model accuracy or pedagogy. This JavaScript boundary is not Stainless-verified.

agy의 일반 print 모드는 stdin을 읽지 않아 프롬프트를 argv로 전달한다. 다른 세 CLI는 stdin을 사용한다. agy 실행 중에는 같은 머신의 프로세스 조회에 프롬프트가 보일 수 있다.

agy print receives its prompt through argv (visible to local process inspection); the other providers use stdin.

2026-11-29 실제 연결 확인: Codex·agy 응답 성공, Codex·Qwen 하위 문제 JSON 생성 성공. Claude는 주간 사용 한도로 실패했다. 가상 문제만 사용했고 학습 기록에 저장하지 않았다. Qwen은 앞선 chat 검사에서 도구 호출 제한으로 실패한 이력이 있어, 모든 요청의 성공을 의미하지 않는다.

Live checks on 2026-11-29: Codex/agy replied; Codex/Qwen generated structured subproblem proposals. Claude was blocked by its weekly limit. Qwen previously hit the tool-call limit on a chat request. Synthetic inputs only; no study records were changed.

## Scala UI와 파일 / Scala UI and files

`Coach.update`는 요청 번호·대기 상태·부모 프레임을 관리한다. `CoachUI`는 HTTP 효과를 실행하며 `http.mjs`는 문제 파일을 직접 읽는다. 대화는 `.chat.md`, 제출은 `.answer.md`, `.answer2.md`로 저장한다. 기존 `.draft.md`는 읽어 이어 쓸 수 있고 호환 저장 API는 버전 검사를 유지하지만 웹에서는 초안 저장·선택 첨부를 제공하지 않는다. Tab/Shift+Tab으로 답안을 들여쓰고 제출하며, 제출 성공 시 보관된 답안까지만 저장됨으로 표시한다. 요청 중 더 입력한 내용은 미제출 상태로 남는다. ‘파일 다시 읽기’는 작성 중인 답안을 버릴지 확인하고 원문을 읽는다.

`Coach.update` owns request identity, pending state and parent frames. `CoachUI` interprets HTTP effects. Markdown is read on each operation. Legacy drafts remain readable and the compatibility save endpoint retains version checks; the browser offers neither draft saving nor selection attachment. Tab/Shift+Tab indent the answer. Successful submission acknowledges only the captured answer, keeping edits made during the request unsubmitted. Reload asks before discarding local edits. Submissions are immutable and retry the same request ID without adding a second answer/event.

정식 문제의 채팅은 `asked`, 답 제출은 `answered` 이벤트를 기록한다. **채점은 연결하지 않았다.** 하위 문제는 `.proposal.md`로 저장하고 더 작은 제안도 생성할 수 있다. 미검증 제안도 답을 제출할 수 있고 `.proposal.answer.md`, `.proposal.answer2.md`에 원문을 보존한다. 제출 기록에는 원본 문제 경로와 제안 여부를 남기며 자동 채점·통과로 해석하지 않는다. 하위 답안을 제출하면 별도 초안 저장 없이 부모로 돌아갈 수 있다.

Canonical questions record `asked`; submissions record `answered`. **Automatic grading is not connected.** Recursive subproblem proposals are saved as `.proposal.md`, visibly unverified, with submissions saved separately as `.proposal.answer.md`, `.proposal.answer2.md`. Events preserve the source path and proposal flag; submitting never implies grading or passing. Submit the child answer before returning; no separate draft-save step is required.

HTTP 경계는 로컬 Host·Origin·요청 토큰을 검사하며 동시에 하나의 코치 작업만 실행한다. 파일 버전 확인과 rename 사이의 외부 프로세스 경합, 전원 장애 시 여러 파일의 원자성, 악의적인 로컬 프로세스는 보장 밖이다. 취소는 대기 응답 적용을 막지만 이미 완료한 파일 쓰기를 되돌리지 않는다.

The HTTP boundary checks local Host/Origin and a request token, and allows one coach operation at a time. External edits between version check and rename, power-loss atomicity across files, and malicious local processes remain outside guarantees. Cancellation rejects stale results but does not roll back already completed writes.

## 노트와 Notion / Notes and Notion

`auto-notes.mjs`는 `log.jsonl`의 새 기록을 감시한다. 루트 통과·세션 종료·하루 질문/오답 4건부터 기록된 사실을 날짜별 MD에 자동 추가하고 STATS를 갱신한다. 웹과 터미널이 같은 원본을 사용한다. 최초 활성화 전 기록은 소급 처리하지 않는다. 커서·작업·고정 전송본은 `.coach-notes/`에 보관해 재시작 후 이어 처리한다.

The worker watches new log events. Root passes, session ends and more than three daily questions/errors trigger dated Markdown updates. Web and terminal share the same source. Initial activation skips historical events; persisted cursors, jobs and frozen snapshots resume after restarts.

추가 설명은 기록에 남은 코치(없으면 Codex)가 저장된 MD를 참고해 자동 생성한다. 아직 실행·정답 검증기가 없으므로 `notes/YYYY-MM-DD.pending-<id>.md`에 분리하며 정식 복습 노트나 Notion에 자동 승격하지 않는다. 미저장 풀이를 수집하거나 제출을 통과로 추정하지 않는다. 정식 노트 수정은 선택 사항이며 버전 충돌 시 입력을 보존하고 저장을 거부한다.

Additional material is generated using the recorded provider (Codex by default) and saved Markdown. No execution/correctness verifier is connected: generated material stays in separate pending files, outside canonical recall and Notion. Unsaved drafts are not collected and submissions do not imply passes. Optional corrections use optimistic version checks.

MD 저장 후 `sync-notion.mjs`로 자동 전송한다. `.env.local`의 자격 증명은 서버에만 둔다. 동일 날짜 페이지에 스냅샷을 순서대로 반영하고 실패하면 자동 재시도한다. Notion 오류·미설정은 이후 로컬 노트 저장을 막지 않는다. 화면에는 상태·수정·재시도만 남겼으며 생성·검토 승인·전송 버튼은 제거했다.

Canonical snapshots sync automatically in order to the date-named Notion page. Credentials remain server-side. Failures retry automatically and never prevent subsequent local notes. The UI exposes status, optional corrections and retry; manual generation, review approval and publication controls are removed.

Notion에서만 추가한 내용은 다음 동기화에 유지되지 않는다. 새 블록 추가 후 기존 블록을 정리하므로 도중 실패하면 신·구 내용이 함께 남을 수 있다. 여러 API 호출은 트랜잭션이 아니며, 서버 하나가 운영 상태를 관리해야 한다. 경계 검사는 임시 파일·대체 API를 사용하므로 실제 Notion 쓰기 성공을 주장하지 않는다.

Notion-only edits are replaced by the next Markdown snapshot. New blocks append before old blocks are archived; partial failure can leave mixed content until retry. API calls are not transactional, and one server owns the worker state. Tests use temporary files and simulated APIs, not real Notion writes.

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
