# 검증

무엇을 어떤 방법으로 확인하고, 그래서 어떤 테스트를 두지 않는지 적는다. 규칙은 [CLAUDE.md](../../CLAUDE.md) H-33~40.

## 명령

| 명령 | 확인하는 것 | 시간 |
|---|---|---|
| `node frontend/build.mjs` | 메시지 순서 법칙 증명(Stainless) 뒤 브라우저 산출물 생성. 증명이 깨지면 만들지 않는다 | 22초 |
| `node frontend/verification/mutations.mjs` | 법칙 변이. 바뀐 정의에 걸린 것만 다시 돈다 | 변이당 약 25초 |
| `node frontend/properties.mjs` | 암기 세션 진행 성질 22개를 무작위 세션 2,000개에서 검사 | 9초 |
| `node frontend/properties.mjs --mutants` | 성질마다 변이 하나가 그 성질에 잡히는지 | 66초 |
| `node --test drill/test/save-properties.test.mjs` | 기록 저장 규칙 7개를 무작위 요청 열 60개에서 검사 | 1초 |
| `pnpm -C frontend test` | 브라우저 경계와 본문 계약(`wire.test.mjs`) | 29초 |

## 증명: 메시지 순서

늦게 온 응답, 지난 화면의 입력, 중복 요청은 상태를 바꾸거나 효과를 내지 못한다. 실행되는 소스 그대로 증명한다.

| 화면 | 법칙 | 변이 |
|---|---|---|
| 암기 ([Laws](verification/Laws.scala), [TeaLaws](verification/TeaLaws.scala)) | 15 | 4 |
| 문제 학습 ([CoachLaws](verification/CoachLaws.scala)) | 30 | 32 |

암기 쪽 변이 4개는 `update`, `feedback`, `freeze`, `act`의 사후조건을 깬다. 이름 붙은 법칙 15개에 하나씩 대응하는 변이는 없어서, 그 법칙들은 미검증으로 센다.

## 성질: 암기 세션 진행

구현을 보지 않은 에이전트가 규칙만으로 썼다([SpecProperties](properties/SpecProperties.scala)). 생성기와 실행기는 구현 쪽이 썼다.

| 규칙 | 성질 | 변이 | 생략한 테스트 |
|---|---|---|---|
| 틀린 뒤 화면에 마감이 없다 | `reviewNoDeadline` | `review-keeps-a-deadline` | 9초 뒤에도 화면이 그대로 |
| 만료 신호는 아무것도 바꾸지 않는다 | `expireOnReviewDoesNothing` | `expire-leaves-the-review-screen` | 같은 9초 검사 |
| 판정 고르기는 고른 것만 바꾼다 | `pickChangesOnlyThePick` | `pick-corrects-the-attempt` | 고른 뒤 같은 카드와 두 글 |
| `계속`이 고른 판정을 확정한다 | `continueFixesVerdictToPick` | `continue-ignores-the-pick` | 고른 뒤 계속하면 다음 카드 |
| 세션 종료도 고른 판정을 적용한다 | `endSessionAppliesPick` | `end-session-drops-the-pick` | 종료 시 고른 판정 적용 |
| 고친 판정은 첫 판정자를 유지한다 | `changedVerdictKeepsFirstJudge` | `change-credits-the-changer` | – |
| 되돌리면 손대지 않은 시도와 같다 | `changingBackRestoresAttempt` | `change-back-stays-changed` | – |
| 채점기의 틀림은 그 카드의 틀린 뒤 화면으로 | `agentIncorrectGoesToReview` | `agent-miss-counts-as-a-hit` | – |
| 학습자의 틀림도 같다 | `selfIncorrectGoesToReview` | `learner-miss-counts-as-a-hit` | – |
| 맞음을 틀림으로 고쳐도 같다 | `flipToIncorrectGoesToReview` | `flip-leaves-the-card-learned` | 자동 진행 뒤 틀림으로 고치기 |
| 그 화면과 되돌리기 정보가 서로 맞는다 | `reviewPhaseMatchesData` | `learner-miss-skips-the-review` | – |
| 화면 표시도 그 화면에서만 켜진다 | `feedbackHeldOnReview` | `verdict-held-is-inverted` | – |
| 전부 익혔을 때만 끝난다 | `endsExactlyWhenAllLearned` | `session-ends-with-a-card-waiting` | – |
| 방금 답한 카드를 곧바로 다시 묻지 않는다 | `answeredCardNotAskedAgain` | `last-card-asked-again` | 새 카드 넷의 순서 추적 |
| 틀리면 최대 1점을 잃고 다음에 보여 준다 | `missCostsAtMostOneCredit` | `miss-is-not-shown` | 끼운 카드 오답의 화면 |
| 익힌 카드를 맞혀도 상태는 그대로다 | `fillerHitChangesNothing` | `filler-hit-costs-credit` | – |
| 맞히면 1점, 목표에 닿으면 익힘 | `hitAddsOneCreditAndLearnsAtTarget` | `hit-adds-no-credit` | – |
| 보여 주는 카드는 익힌 카드가 아니다 | `a1ShownCardIsUnlearned` | `waiting-card-is-shown` | – |
| 판정을 기다리는 동안 보여 줄 카드가 없다 | `a2NoMustShowWhileWaiting` | `miss-leaves-a-card-to-show` | – |
| 고칠 수 있는 시도는 채점 직전 상태에서 만든 것이다 | `a3AttemptBuiltFromBefore` | `attempt-time-is-off` | – |
| 카드 번호는 겹치지 않는다 | `a4DistinctIds` | `deck-repeats-a-card` | – |
| 방금 답한 카드는 아직 차례가 아니다 | `a5AnsweredWaitingCardNotDue` | `hit-is-due-at-once` | – |

같은 실행기가 바꾸기 전후의 관찰 기록을 비교한다(`--trace`). 타입을 바꾼 뒤 세션 500개의 기록이 같았다.

## 생성 입력 테스트: 기록

| 대상 | 규칙 | 테스트 |
|---|---|---|
| 시도 저장 | 닫힌 세션의 시도는 로그에 한 번, 로그는 늘기만, 늦거나 낡은 요청은 무효, 재시도는 무해, 충돌 저장은 거부, 저널은 남지 않음, 끝내지 않은 세션은 표시 | [save-properties](../drill/test/save-properties.test.mjs) |
| 본문 계약 | 클라이언트가 만든 모든 본문을 서버가 받고 보낸 그대로 기록 | [wire](test/wire.test.mjs) |

## 생략한 테스트: 문제 학습

브라우저 테스트의 단언 묶음 75개를 법칙과 대조했다. 대체 8, 경계 53, 법칙 없음 14.

| 테스트 | 지운 확인 | 법칙 |
|---|---|---|
| coach | 연타해도 요청 1건 | `duplicateRequest` |
| grading | 피드백이 판정과 채점을 지우지 않음 | `feedbackPreservesEdits`, `submissionPreservesWorkspace` |
| grading | 같은 문제 응답 뒤 경로와 초안 유지 (2건) | `sameProblemReplyIsNotDescent` |
| grading | 다른 문제 응답은 하위 문제로 | `otherProblemReplyDescends` |
| submission | 재시도 피드백이 편집 초안 보존 | `feedbackPreservesEdits` |
| submission | 하위 문제에 Back 표시 | `otherProblemReplyDescends` |
| submission | 복귀 뒤 Back 없음 | `nextReturnsToTheParentAsLeft` |

## 검증 밖

- 문제 학습에서 법칙이 없어 테스트로만 지키는 것: 내려갈 때 쌓는 부모 화면, 채팅·예제 응답의 초안 보존, 버튼 활성 조건, 실패·취소·완료 뒤 상태, 미저장 판정.
- 화면 표시, 타이머 배선, 브라우저 저장소. 브라우저 테스트로 확인한다.
- `Wire.attempts`의 결과를 요청 객체로 옮기는 필드 대입([Main](browser/Main.scala)). 본문 계약 테스트는 실행기가 만든 JSON을 쓴다.
- 서버의 판정 함수([rules.mjs](../coach/rules.mjs))는 표 테스트로 확인한다.
- 코치와 채점기 프로세스, Notion.
