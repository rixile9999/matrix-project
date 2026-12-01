# TEA 암기 UI의 정적 보장과 경계 검사

실제 실행 소스의 핵심 발췌다. 각 증명은 원본 함수의 사전조건 아래에서 성립한다. [빌드 기록](.build/manifest.json): **994개 유효, 반례·미결정 0개**. 증명한 순수 규칙에는 중복 유닛테스트를 추가하지 않는다.

1. **학습 단계는 ADT로 제한한다.** [Core.scala](shared/Core.scala). 정수 단계 범위 검사는 타입으로 대체했다.

   ```scala
   sealed abstract class Phase
   case class Answering() extends Phase
   case class Grading() extends Phase
   case class Saving() extends Phase
   ```

2. **상태·학습 횟수·이력 보존 — Stainless 증명.** [Core.scala](shared/Core.scala), [Laws.scala](verification/Laws.scala). 해당 코어 유닛테스트는 생략한다.

   ```scala
   c.correct >= 0 && c.correct <= c.target
   ((c.stage == 3) == (c.correct == c.target))
   ```

   ```scala
   count(correct(s, serial, ok, at).base.history) == count(s.base.history)
   save(s).base.history == s.base.history
   ```

3. **상태 변경은 update 하나로 — 모든 메시지의 결과 상태·효과 검증.** [TeaLaws.scala](verification/TeaLaws.scala). 효과의 카드·답·요청 번호는 반환된 상태와 일치해야 한다.

   ```scala
   require(Tea.valid(m) && at>=0)
   effectValid(Tea.update(m,msg,at))
   ```

4. **낡은 화면·세션·요청의 사건은 무효 — 예제 테스트 대신 보편 법칙.** [TeaLaws.scala](verification/TeaLaws.scala)

   ```scala
   require(Tea.valid(m) && at>=0 && !accepts(m,msg))
   Tea.update(m,msg,at)==Transition(m,NothingToDo())
   ```

5. **수정 버튼은 표시된 시도에만 연결 — View도 검증.** [TeaLaws.scala](verification/TeaLaws.scala). 같은 판정 버튼은 비활성화한다.

   ```scala
   yes.message==Ui(m.epoch,m.revision,Correct(serial,true)) &&
   no.message==Ui(m.epoch,m.revision,Correct(serial,false)) && yes.enabled == !ok && no.enabled==ok
   ```

6. **저장 중 추가 저장 효과 금지 — 중복 요청 유닛테스트 대체.** [TeaLaws.scala](verification/TeaLaws.scala). 채점 중 중복 제출도 같은 방식으로 증명한다.

   ```scala
   require(Tea.valid(m) && m.screen==Active(r) && r.state.base.phase==Saving() && at>=0)
   Tea.update(m,Ui(m.epoch,m.revision,Save()),at)==Transition(m,NothingToDo())
   ```

7. **재시도 본문 고정·언어 전환의 세션 보존 — 순수 정책 검증.** [TeaLaws.scala](verification/TeaLaws.scala). 실제 JSON 인코딩·언어 버튼 연결은 경계 검사다.

   ```scala
   freeze(r.copy(snapshot=data),later)==data
   ```

   ```scala
   Tea.update(m,Ui(m.epoch,m.revision,ChangeLanguage()),at).model.screen==m.screen
   ```

8. **시간·정답률·표시 버튼 조건 — 순수 View 계산 검증.** [Tea.present의 계약](shared/Tea.scala). 마감 이전 타이머 이벤트는 무효이며 실제 브라우저 타이머의 실행 시점은 보장하지 않는다.

   ```scala
   v.metrics.attempts>=0 && v.metrics.percent>=0 && v.metrics.percent<=100 && v.metrics.meanMs>=0
   v.progress.from>=0 && v.progress.until>=v.progress.from
   v.start.enabled==(m.screen==Catalogue() && anySelected(m.choices))
   ```

9. **증명이 잘못된 코드를 잡는지도 확인한다.** [mutations.mjs](verification/mutations.mjs)는 임시 복사본에서 오래된 사건 차단·수정 대상·재시도 본문·중복 저장 방지를 각각 깨뜨린다. 기존 네 변형·코치의 늦은 응답·부모 초안 복원·노트 수정 덮어쓰기·늦은 자동 갱신·하위 문제 제출 차단·제출 후 미저장 상태·풀이 시계 정지·코치 대기 시간 오산입·막힘 요청 오분류·제출 후 피드백 누락·피드백의 편집 덮어쓰기의 열다섯 변형 모두 실제 반례로 거부해야 통과한다. 런타임 유닛테스트가 아닌 검증 장치의 민감도 검사다.

   ```js
   if(r.error || !summary || +summary[3]===0)throw Error(`${mutant.name}: no proved counterexample; inspect .build/mutation-${mutant.name}.log`);
   ```

10. **DOM·입력기·HTTP 연결 — Chrome 통합 검사 4개 유지.** [browser.test.mjs](test/browser.test.mjs). 오래된 클릭의 무효화뿐 아니라 실제 입력 요소·초안 보존, 언어 전환, 잘못된 JSON, 저장 응답 유실을 확인한다.

    ```js
    await page.locator('textarea').pressSequentially(' x');
    assert.equal(await page.locator('textarea').evaluate(a=>a===window.editNode),true);
    ```

    ```js
    await page.evaluate(()=>window.oldCorrection.click());
    assert.equal(await page.locator('textarea').inputValue(),'unfinished next answer x');
    ```

11. **JS 로직·파일 I/O — 기존 유닛·통합 테스트 유지.** 파싱·정규화·세션 구성·기록 생성·집계는 미검증 JS다. 예: [저장 복구 검사](../drill/test/save.test.mjs). 전원 장애 원자성은 보장하지 않는다.

    ```js
    assert.equal(saveOnce(args),true);
    assert.equal(readFileSync(args.logPath,'utf8'),committed);
    assert.equal(saveOnce(args),false);
    assert.throws(()=>saveOnce({...args,body:{attempts:[{ok:0}]}}),{code:409});
    ```

12. **FSRS·외부 채점 — 연결 검사를 유지하되 정확성 증명으로 해석하지 않는다.** [FSRS 검사](../drill/test/study.test.mjs)는 복습일 연결, [채점기 검사](../drill/test/server.test.mjs)는 응답·실패·시간 초과를 확인한다.

    ```js
    const states = studyCardStates([learn, review, retry], defaultPolicy);
    assert.deepEqual(states.get('alpha/base.1'), { stage: 0, due: '2026-01-03' });
    ```

기존 JS 상태 머신의 전용 유닛테스트는 이전 이관에서 제거했고, 이번 TEA 이관은 순수 뷰·효과·타이머·집계 규칙을 추가 증명했다. **미검증 Node 테스트 62개와 Chrome 통합 검사 4개는 유지**한다. 옛 테스트의 모든 시나리오를 증명한 것은 아니다.

명세의 적절성·화면 사용성·컴파일러와 런타임·자원 고갈은 증명 밖이다. 검증용 Scala와 브라우저용 Scala 버전도 다르며, 서버 저장·FSRS 수식 전체·실제 에이전트 채점 정확성까지 보장하지 않는다. 재검증 절차는 [프로젝트 전용 스킬](../.agents/skills/verify-study-tea/SKILL.md)에 있다.

13. **코치의 늦은 응답·중복 요청 — 실제 Scala update 증명.** [CoachLaws.scala](verification/CoachLaws.scala)

    ```scala
    require(valid(m) && !accepts(m,ticket))
    update(m,Completed(ticket,frame,text))==Transition(m,None())
    ```

14. **하위 문제에서 돌아오면 부모 프레임 전체 복원.** 부모 답안·대화·작성 중인 질문이 프레임에 포함된다.

    ```scala
    require(valid(m) && ready(m) && !dirty(m) && m.frame.question=="" && m.parents==Parent(parent,tail))
    update(m,Back()).model.frame==parent
    ```

15. **채팅 응답은 답안을 바꾸지 않음 — Coach.update 사후조건.** 채팅 요청의 효과는 Chat으로 한정하며 제출 파일을 쓰는 효과와 다르다.

    ```scala
    t.model.frame.draft==m.frame.draft && t.model.frame.saved==m.frame.saved && t.model.parents==m.parents
    ```

16. **새 코치 경계 검사 — Node 7개, Chrome 1개 추가.** [HTTP 검사](../coach/test/http.test.mjs), [브라우저 검사](test/coach.test.mjs). 외부 CLI는 가짜 프로세스로 오류·취소·시간 제한을 검사하고, Chrome은 실제 HTTP/임시 Markdown 파일을 쓰며 코치 응답만 대체한다. 별도로 Codex 실제 호출을 Scala 화면에서 확인했다. 생성 문제의 정답·교육적 품질은 보장하지 않는다.

17. **자동 노트 갱신은 문제·부모·진행 중 요청을 보존한다.** [CoachLaws.scala](verification/CoachLaws.scala)의 실제 `ObservedNote` 처리 증명이다. 작성 중인 노트의 내용·비교 기준·버전도 유지한다.

    ```scala
    result.frame==m.frame && result.parents==m.parents && result.pending==m.pending && result.serial==m.serial
    result.markdown==m.note.markdown && result.saved==m.note.saved && result.version==m.note.version
    ```

18. **늦은 자동 조회는 무효이며, 수동 저장은 기존 노트의 수정으로 제한한다.** 이전의 검토 체크박스·수동 Notion 효과는 제거했다. 새 정책에 맞춰 계약과 반례 변형도 교체했다.

    ```scala
    require(valid(m) && ticket!=m.serial)
    update(m,ObservedNote(ticket,note))==Transition(m,None())
    // SaveNote 요청의 계약:
    w.note.path!="" && w.note.saved!="" && w.note.markdown!="" && w.note.markdown!=w.note.saved
    ```

19. **자동 생성·파일 저장·외부 전송은 Node 경계 검사로 관리한다.** [auto-notes.mjs](../coach/auto-notes.mjs), [경계 검사](../coach/test/auto-notes.test.mjs). Stainless로 증명한 영역이 아니다.

    ```js
    assert.equal(attempts[1],first); // 재시작해도 실패한 전송의 MD 스냅샷 고정
    assert.equal((recovered.read().saved.match(/Question 1/g)||[]).length,1);
    assert.ok(w.read().saved.includes('Question 2')); // Notion 미설정이어도 이후 기록 저장
    ```

    첫 활성화 시 과거 기록 제외·4건 누적·종료/루트 통과·미완성 로그 줄·과거 로그 변경 감지·수동 수정 보존·생성 실패·재시작·Notion 순서 재시도·같은 내용으로 되돌리는 편집을 검사한다. 생성 자료는 검증 대기 MD에 분리한다. 모델 출력의 사실성은 증명하지 않는다.

20. **실제 DOM·HTTP 연결을 확인한다.** [Chrome 검사](test/notes.test.mjs)는 자동 저장→동기화, 입력 DOM 유지, 작성 중인 질문·노트 수정 보존, 충돌 후 수정 복구, Markdown/수식 렌더링과 위험 HTML 비실행을 확인한다. [Notion 검사](../coach/test/notes.test.mjs)는 날짜별 페이지 식별·새 블록 추가 실패 시 기존 블록 보존을 확인한다. 원격 API는 대체했으며 실제 Notion 쓰기 성공을 주장하지 않는다.

    ```js
    assert.equal(await page.locator('#note-generate,#note-reviewed,#note-sync').count(),0);
    assert.equal(await page.locator('#note-draft').inputValue(),saved+'\nMy correction');
    ```

최신 검사 수와 소스 대응은 `.build/manifest.json`, `.build/mutations.json` 및 실행 결과로 확인한다. 서버 한 프로세스 내부 직렬화와 버전 검사는 운영 통제이며, 다른 프로세스의 동시 편집·전원 장애·여러 Notion 요청을 하나의 트랜잭션처럼 보장하지는 않는다.

21. **기존 미검증 제안(`.proposal.md`)도 답안 저장 가능 — 채점 여부와 분리한다.** [CoachLaws.scala](verification/CoachLaws.scala). `proposalAllowsSubmission`은 유효한 대기 없는 상태에서 문제 경로·답안이 있으면 제출 효과가 반드시 나옴을 증명한다. `submissionPreservesWorkspace`는 제출 응답이 문제·검증 표시·부모 상태를 보존하고, 요청 시점 답안만 저장됨으로 표시함을 증명한다. 이후 추가 입력은 미제출 상태로 남는다.

    ```scala
    case Request(w)=>w.kind==Submit() && w.frame==m.frame
    next.frame==m.frame.copy(saved=w.frame.draft,submission=result.submission,verdict=result.verdict,grade=result.grade) && next.parents==m.parents
    ```

22. **답안·예제 실제 보관은 경계 검사다.** [HTTP 검사](../coach/test/http.test.mjs), [Chrome 검사](test/coach.test.mjs). 제안 답안의 중복 요청·재제출, 정상적인 부모/깊이, 예제의 번호별 보존·출처·미검증 표시와 화면 제출 버튼을 검사한다. 예제는 문제 옆 `.example*.md`에 저장하며 모델 응답의 정답 여부를 증명한 것은 아니다.

23. **편집기의 Tab은 DOM 경계 검사다.** [CoachUI.scala](browser/CoachUI.scala)의 `indentAnswer`는 선택 범위와 텍스트를 갱신하고 `Edit`로 상태를 전달한다. [Chrome 검사](test/coach.test.mjs)에서 Tab 두 칸 삽입·Shift+Tab 제거·여러 줄 들여쓰기/복원·커서 범위·입력 요소와 포커스 유지·제출 후 부모 복귀를 확인한다. 이 브라우저 문자열 처리는 Stainless 증명 대상이 아니다. 초안 저장·선택 첨부 버튼이 없는 것도 검사한다.

24. **풀이 시간 계산 — 실제 공유 `Work` 정책을 증명한다.** [Coach.scala](shared/Coach.scala), [CoachLaws.scala](verification/CoachLaws.scala). 시계 관측값이 뒤로 가도 누적 시간은 줄지 않고, 코치 대기·다른 화면 시간은 풀이 시간에 더하지 않는다. 입력이 없더라도 Working 상태의 경과 시간은 모두 포함한다. 남은 시간은 음수가 되지 않는다.

    ```scala
    Work.advance(c,now).work==c.work // Working 이외 상태
    next.work==c.work+(if(now>c.last)now-c.last else BigInt(0)) // Working 상태
    if(c.work>=limit)r==0 else r+c.work==limit // remaining 계약
    ```

25. **명시적 막힘은 하위 문제 요청으로 분류한다.** `Work.questionKind`의 알려진 표현에 대한 법칙과 오분류 변형을 검사한다. 자연어 전체의 의도 분류를 증명한 것은 아니다.

    ```scala
    Work.questionKind("모르겠다")==Child()
    ```

26. **작성 이력의 저장·복구·전달은 경계 검사다.** [Node 검사](../coach/test/work.test.mjs), [HTTP 검사](../coach/test/http.test.mjs), [Chrome 검사](test/work.test.mjs). UTF-16 편집 재생, 중복 전송, 순서 누락/손상 거부, 요청 이후 수정 제외, 저장 실패 시 코치 호출 차단, 새로고침 복구, 시간 기록과 제출 응답 유실 후 재시도를 검사한다. 브라우저 시계·저장소·파일 시스템·모델의 학습 진단 정확성은 형식검증 밖이다.

    ```js
    assert.equal(calls.length,0); // 기록을 전송하지 못했을 때
    assert.deepEqual((await retryRequest).postDataJSON().work,originalReference);
    assert.equal(readFileSync(join(dir,'sample/p001.answer.md'),'utf8'),firstSubmission);
    ```

27. **제출 저장 후 피드백으로 이어짐 — 공유 Scala 전이 증명.** `submissionRequestsFeedback`은 유효한 제출 응답에 저장 경로가 있으면 반드시 Feedback 효과가 나옴을 증명한다. `feedbackPreservesEdits`는 응답이 추가 입력·제출 기준·질문·부모 상태를 보존함을 증명한다.

    ```scala
    case Request(w)=>w.kind==Feedback() && w.frame.submission==result.submission
    next.frame==m.frame.copy(dialogue=result.dialogue,nextProblem=result.nextProblem,learningStatus=result.learningStatus)
    ```

28. **이해는 실행 채점으로만 판정한다 — 목표·다음 단계·하위 문제 게시를 증명한다.** [Server.scala](shared/Server.scala), [ServerLaws.scala](verification/ServerLaws.scala). `GOAL.md`와 `log.jsonl`은 [learning.mjs](../coach/learning.mjs)가 사실(조건별 `reviewed/tests/pass` 여부, 부모 존재 여부)로 바꾸고, 규칙은 그 사실만 본다. 증명한 법칙(전부 Server 객체의 실제 함수): 빈 목록은 목표가 아니다(`emptyIsNoGoal`). 조건이 모두 충족일 때만 `Mastered`다(`masteredExactlyWhenNoCriterionIsUnmet`, `aMetGoalHasEveryCriterionMet`). 다음 조건은 첫 미충족 조건이다. 앞은 모두 충족이고 그 자신은 미충족이다(`theNextCriterionIsTheFirstUnmetOne`, 귀납). 통과 없이는 이동하지 않고(`noMoveWithoutAnExecutedPass`), 제안 문제는 늘 머물며(`aProposalNeverMoves`), 통과한 하위 문제는 어떤 목표 상태에서도 부모로 돌아온다(`aPassedChildReturnsToItsParent`, `returnOnlyFromAPassedChild`). 앞으로 가는 것은 미충족 조건이 있는 통과한 루트뿐이고(`advanceOnlyFromAPassedRootWithAnUnmetCriterion`, `aPassedRootAdvancesToTheFirstUnmetCriterion`), 끝남은 모든 조건이 충족일 때뿐이다(`doneOnlyWhenEveryCriterionIsMet`, `aPassedRootOfAMetGoalIsDone`). 목표 없는 루트는 머문다(`aPassedRootWithoutAGoalStays`). 하위 문제는 요청·걸러내기·모범답안 통과·stub 실패가 모두 참일 때만 게시한다(`noChildWithoutARequest`, `noChildFromUnscreenedText`, `noChildWithoutAPassingSolution`, `noChildWhenAStubPassesItsCases`, `aVerifiedRequestedChildIsPublished`). 미검증으로 남긴 것: 텍스트 걸러내기(샌드박스가 아님), 생성한 테스트 파일 틀, 검증 실행(로컬 권한), `GOAL.md` 읽기와 오류 메시지, 사실 추출. 이를 [subproblem.test.mjs](../coach/test/subproblem.test.mjs), 실제 `scala-cli` 한 번([grade.test.mjs](../coach/test/grade.test.mjs)), [효과별 HTTP 검사](../coach/test/http.test.mjs)가 확인한다. 증명은 사실이 맞다는 것까지 보장하지 않는다.

    ```scala
    nextStep(passed,child,proposal,goal) match {case Advance(k)=>passed && !child && !proposal && goal==Pursuing(k); case _=>true}
    !publishChild(requested,screened,solutionPassed,false)
    ```

29. **제출 직후 다음 단계와 부모 복귀를 화면에서 확인한다.** `Coach.update`는 제출 응답의 `nextProblem`·`learningStatus`를 프레임에 싣는다(`submissionPreservesWorkspace`). 그래서 피드백이 실패해도 통과한 제출 뒤에 ‘다음’이 보인다. 다음 문제가 스택 맨 위의 부모면 `nextMsg`는 `Back()`을 내어 부모를 떠난 그대로(미제출 초안 포함) 되살린다(`nextReturnsToTheParentAsLeft`). 아니면 그 문제를 연다(`nextLoadsAnotherProblem`). [submission.test.mjs](test/submission.test.mjs)는 모나드 문제의 임시 복사본과 가짜 채점기로 피드백 실패 중에도 나타나는 ‘다음’, 마지막 조건의 ‘목표 달성’, 하위 문제 통과 뒤 부모 복귀를 검사한다. 실제 학습자의 답안·로그는 쓰지 않는다. 실제 제공자 호출은 하지 않았다.

30. **채점 결과 표시·같은 문제 응답·복습 알림 — 공유 Scala 전이 증명과 경계 검사.** `Frame`의 `verdict`·`grade`는 제출 응답에서만 갱신되고 피드백·채팅·예제·같은 문제 응답은 보존한다(`Coach.update` 사후조건). `sameProblemReplyIsNotDescent`는 하위 문제 요청이 같은 경로로 끝나면 부모·초안·저장본이 그대로이고 대화만 갱신됨을, `otherProblemReplyDescends`는 다른 경로면 이전처럼 내려감을 증명한다. 변이 `submission-drops-grading`과 `fact-reply-descends`는 반례로 거부돼야 한다. 표시·복습 알림은 DOM 경계다. [grading.test.mjs](test/grading.test.mjs)는 서버 응답(`verdict`·`grade`·같은 경로 하위 문제 응답·`review`)을 가로채 대체한다. 서버 쪽 실행 채점은 실제로 확인한 것이 아니다.

    ```scala
    case w: Waiting if w.kind==Chat() || w.kind==Example() || (w.kind==Child() && result.path==m.frame.path)=>t.model.frame.verdict==m.frame.verdict && t.model.parents==m.parents
    ```

31. **서버의 결정 규칙 — 실제 Scala `Server`를 증명하고 JS는 사실 추출과 효과만 맡는다.** [Server.scala](shared/Server.scala), [ServerLaws.scala](verification/ServerLaws.scala). `coach/grade.mjs`·`coach/http.mjs`는 텍스트에서 불리언·정수 사실을 뽑고, 규칙의 결정대로 파일·로그를 쓴다. 규칙은 `build.mjs`가 `coach/verified.mjs`로 내보낸다(생성물, 얇은 [파사드](server/Exports.scala)). 증명한 법칙: 실패는 근거(FAIL 줄·짧은 요약·`answer.scala` 컴파일 오류·검증 문제의 테스트 파일 오류)가 있을 때만이고 그 근거는 숨겨지지 않는다. 통과는 종료 0·FAIL 없음·일관된 요약일 때만이다. Python은 컴파일 오류 사실만으로 실패하지 않는다. 판정 못 한 실행은 아무것도 쓰지 않는다. 남의 리뷰 파일은 쓰거나 다시 채점하지 않으며 로그 줄도 없다. `reviewed` 줄은 답마다 최대 한 번이다. 리뷰 파일은 비어 있고 통과·실패가 났을 때만 쓴다. 모호한 테스트 파일·제안 문제는 채점하지 않는다. 새 제출만 답 파일을 쓰고 반복·같은 ID 재시도는 쓰지 않으며 충돌은 아무것도 쓰지 않는다. `answered`는 한 번만이다. 사실 응답은 하위 문제가 없고 사실이 있을 때만이다. 위 규칙의 예제 표·분기별 HTTP 사례는 법칙으로 대체해 줄였다(`coach/test/` 보고 참조). 텍스트 해석(줄 인식·들여쓰기·마지막 요약·ANSI·`[error]`·머리말 키), 파사드의 JS 형태, 효과 종류별 HTTP 검사(리뷰 파일+로그, 기록 없음, 기존 리뷰 보존, 반복 무기록, 사실 보관)는 미검증이라 남겼다. 증명은 입력 사실이 맞다는 것까지 보장하지 않는다.

    ```scala
    // 근거 없는 실패 금지 / failure needs evidence
    case Fail(_)=>f.failLines>0 || (f.hasSummary && f.passed<f.total) || (f.isScala && !f.exitZero && f.errAnswer) || (f.isScala && !f.exitZero && f.verified && f.errTests)
    // 로그 한 줄 / one log line
    !record(review,logged,hasTests,run).appendLog || !logged
    ```

32. **코치의 모델·추론 강도 — 서버 수용 규칙과 화면 전달을 증명한다.** [Server.scala](shared/Server.scala) `acceptsAgent`, [Coach.scala](shared/Coach.scala) `Agent`·`AgentChoice`, [ServerLaws.scala](verification/ServerLaws.scala), [CoachLaws.scala](verification/CoachLaws.scala). [agents.mjs](../coach/agents.mjs)가 CLI 파일·`agy models`에서 목록을 찾고(필드만 읽음) `http.mjs`가 요청을 카탈로그에 대어 불리언 사실로 바꾼다. 증명한 법칙: 모르는 제공자는 받지 않는다(`anUnknownProviderIsNeverAccepted`). 받은 모델은 목록에 있다(`anAcceptedModelIsListed`). 받은 강도는 그 목록의 모델이 지원한다(`anAcceptedEffortBelongsToAListedModelThatSupportsIt`). CLI 기본값과 목록의 선택은 받는다(`theCliDefaultIsAlwaysAccepted`, `aListedChoiceIsAccepted`). 화면: 선택은 요청 중이 아닐 때만 바뀌고 알려진 제공자만 받는다(`agentChangesOnlyWhenIdle`, `anUnknownAgentIsIgnored`, `agentChoiceIsKept`). 모든 요청과 제출 뒤 피드백 요청은 고른 제공자·모델·강도를 그대로 싣는다(`everyRequestCarriesTheChosenAgent`, `feedbackCarriesTheChosenAgent`, `effectValid`). 모델을 바꾸면 지원하는 강도는 유지, 아니면 권장 모델에서만 권장 강도, 그 밖에는 기본값이다(`aSupportedEffortIsKept`, `theRecommendedEffortFollowsOnlyTheRecommendedModel`, `anUnsupportedEffortOnAnotherModelFallsBackToTheDefault`). 변이 12개(전체 55개)가 각각 반례로 거부된다(`agent-*`, `feedback-forgets-the-chosen-model`, `model-change-*`, `recommended-effort-for-any-model`). 미검증으로 남긴 것: 파일·`agy` 프로세스 읽기와 파서, 카탈로그 캐시, 사실 추출(목록 조회), argv 구성과 id 재검사([agents.test.mjs](../coach/test/agents.test.mjs), [boundary.test.mjs](../coach/test/boundary.test.mjs)), 효과별 HTTP 검사, 선택 상자·`localStorage`·언어 전환([agent.test.mjs](test/agent.test.mjs)).

33. **대기 단계 관측 — 공유 Scala 전이 증명과 경계 검사.** [Coach.scala](shared/Coach.scala) `Stage`, `Waiting.stage`, `shownStage`, [CoachLaws.scala](verification/CoachLaws.scala). 서버가 알려 주는 단계는 `ObservedNote`처럼 요청 번호를 단 관측이다. 증명한 법칙: 오래됐거나 쉬는 중인 번호의 단계는 아무것도 바꾸지 않는다(`aStaleOrIdleStageChangesNothing`). 단계는 프레임·부모 스택·번호·종류·요청 내용을 건드리지 않는다(`aStageNeverTouchesTheWorkspaceOrTheRequest`). 맞는 요청은 알려진 단계를 그대로 보여 준다(`theNamedRequestShowsTheReportedStage`). 모르는 이름은 무시한다(`anUnknownStageIsIgnored`). 노트·열기 요청은 단계를 받지 않는다(`aStageOnlyReachesRequestsThatReportOne`). 요청이 끝나거나 실패하거나 취소되면 단계가 남지 않고(`aFinishedRequestLeavesNoStage`) 새 요청은 단계 없이 시작한다(`aNewRequestStartsWithoutAStage`). 첫 보고 전에는 종류의 첫 단계를 보여 준다(`beforeAnyReportTheFirstStepIsShown`). 변이 12개(전체 67개)가 각각 반례로 거부된다(`stage-*`, `failure-keeps-the-request-and-its-stage`, `feedback-inherits-the-submit-stage`, `request-starts-with-a-stage`, `submit-begins-at-the-coach`). 경계 검사: [HTTP](../coach/test/http.test.mjs)는 `GET /api/coach/progress`가 단계를 알맞은 때 한 키로만 답하고 성공·실패·연결 끊김 뒤 `''`임을, [progress.test.mjs](test/progress.test.mjs)는 느린 가짜 코치·실행기로 표시 순서(저장→채점→코치, 코치→검증), 입력 초점·선택·스크롤 유지, 언어 전환, 취소, 움직임 줄이기를 확인한다. `saving`은 동기 디스크 쓰기라 실제로는 거의 보이지 않는다. 실제 제공자는 호출하지 않았다.

34. **노트 항목의 행선지 — 공유 Scala 규칙 증명과 경계 검사.** [Server.scala](shared/Server.scala) `place`·`mayRun`·`verified`, [ServerLaws.scala](verification/ServerLaws.scala). JS가 사실(실행 기록인가·생성물인가·텍스트 검사 통과·컴파일·확인한 결과 주석 수와 맞은 수·풀지 못한 문제의 답인가)만 넘기면 정식 노트·검증 대기·어디에도 안 보냄을 규칙이 정한다. 증명한 법칙: 실행 채점 기록과 로그 사실은 늘 정식 노트로 간다. 풀지 못한 문제의 답은 어디에도 가지 않고 실행되지도 않는다. 텍스트 검사에 실패한 글·코드가 아닌 글은 실행되지 않으며 정식 노트에 오르지 않는다. 생성 자료는 실행됐고, 컴파일됐고, 확인한 주석이 하나 이상이며 전부 맞을 때만 정식 노트에 오른다. 그 밖의 자료는 대기에 남는다(`note-*` 변형 열두 개). 경계 검사: [note-entries.test.mjs](../coach/test/note-entries.test.mjs)는 하루 노트의 줄(암기·하루가 끝난 뒤의 진행 중)을 기록과 문제 파일에서 만드는 일, 결과 주석 세 모양과 미지원 형태, 주입한 실행기로 실행·텍스트 검사에서 거절(실행 없음)을, [auto-notes.test.mjs](../coach/test/auto-notes.test.mjs)는 정식 노트 뒤에 붙는 검증 대기 구역(교훈 작업의 미검증 항목)을, [notes.test.mjs](../coach/test/notes.test.mjs)는 `[ ] \\ * _ ` | < >` 이스케이프의 Notion 왕복을 확인한다. 예문은 한 번만 실행해 항목을 쓴다. 텍스트 검사는 허들이지 샌드박스가 아니다. 실제 Notion과 제공자는 호출하지 않았다.

35. **교훈과 책 — 공유 Scala 규칙 증명과 경계 검사.** [Server.scala](shared/Server.scala) `Taught`·`place`·`mayRunTaught`·`lessonsDue`·`entryFor`·`progressLine`, [ServerLaws.scala](verification/ServerLaws.scala). 코치가 통과한 문제에서 쓴 교훈·오류·용어는 JS가 모은 사실(예문을 실행했나·컴파일됐나·확인한 주석 수와 맞은 수·문제가 요구한 이름을 정의하나·오류 메시지가 기록된 출력에 있나)로 규칙이 `<분야>/pNNN.lessons.md`(정식), 미검증 구역(대기), 어디에도 안 보냄 가운데 정한다. 증명한 법칙: 문제가 요구한 이름을 정의하는 항목은 어디에도 가지 않고 실행되지도 않는다(`aTaughtItemThatDefinesARequiredNameGoesNowhere`, `…IsNeverRun`). 기록되지 않은 오류 메시지의 항목은 어디에도 가지 않고 실행되지 않는다(`anUnrecordedTaughtItemGoesNowhere`, `…IsNeverRun`). 정식에 오른 항목은 실행됐고(`taughtMaterialIsKeptOnlyAfterAnExecution`), 컴파일됐고, 확인한 주석이 하나 이상이며 전부 맞았다(`…WhenItCompiled`, `…WhenEveryCheckHeld`, `…WithACheck`, `…WhenRecordedAndFreeOfAnAnswer`). 검증된 항목은 정식으로, 아닌 항목은 대기에 남는다(`aVerifiedRecordedTaughtItemIsKept`, `unverifiedTaughtMaterialIsKeptPending`). 이미 교훈이 있는 문제, 통과 못 한 문제, 자식·제안 문제는 다시 처리하지 않는다(`aProblemWithLessonsIsNeverProcessedAgain`, `anUnpassedProblemHasNoLessonsDue`, `aChildOrProposalHasNoLessonsDue`). 하루 노트에는 제출·판정·질문·예제가 항목을 더하지 않고(`aSubmissionVerdictQuestionOrExampleHasNoEntryOfItsOwn`), 암기·복습은 한 줄, 하루가 닫히면 진행 중 목록(`DayClosed`), 교훈은 한 블록이다. 옛 `session-ended` 기록은 항목을 더하지 않는다(`anOldSessionEndAddsNothing`). 변이가 각각 반례로 거부된다(`taught-*`, `lessons-*`, `entry-*`). 경계 검사: [lessons.test.mjs](../coach/test/lessons.test.mjs)는 기록에서 코치 요청 만들기, 답 형식 검사, 주입한 실행기로 남김·대기·버림 경로, 검증기 없음이면 쓰지 않음, 파일 한 번 쓰기와 빈 목록, 명령(거절·`--dry-run`)을, [book.test.mjs](../coach/test/book.test.mjs)는 목표 순서·중복 병합·생략·통째 재생성을, [auto-notes.test.mjs](../coach/test/auto-notes.test.mjs)는 교훈 작업·재시도·책 페이지의 독립 전송을 확인한다. 코치의 정확성과 교육적 질은 증명하지 않으며, 실제 Notion과 제공자는 호출하지 않았다.
36. **노트가 스스로 쓰이고 올라가는 때 — 공유 Scala 규칙 증명과 경계 검사.** [Server.scala](shared/Server.scala) `progressLine`·`lessonsStart`·`uploadDue`·`shown`, [ServerLaws.scala](verification/ServerLaws.scala). 버튼 없이 기록이 모이고 노트가 쓰인다. 하루가 닫힐 때(날짜가 바뀐 뒤 첫 폴링) 그날 일한 문제 가운데 그날까지 실행 통과가 없는 것만 `진행 중`으로 오른다. 증명한 법칙: 오늘은 닫히지 않는다(`todayIsNeverClosed`). 그날 또는 그 전에 통과한 문제는 오르지 않는다(`aProblemPassedOnOrBeforeTheDayIsNeverListed`). 그날 이후에 통과한 문제는 그날 오른다(`aProblemPassedAfterTheDayIsStillListedForIt`). 손대지 않은 문제는 오르지 않는다. 같은 문제의 `진행 중` 줄과 교훈 블록(통과한 날 또는 그 뒤에 쓴다)은 같은 날에 놓이지 않는다(`aProgressLineAndTheLessonsOfTheSameProblemNeverShareADay`). 업로드는 설정됨 ∧ 내용이 마지막으로 올린 것과 다름 ∧ 안정됨 ∧ 실패 뒤 대기 끝일 때만 한다. 같은 내용·미설정·불안정·대기 중에는 올리지 않는다(`identicalContentIsNeverUploaded`, `nothingIsUploadedWhileUnconfigured`, `nothingIsUploadedBeforeTheContentSettles`, `nothingIsUploadedDuringTheWaitAfterAFailure`). 교훈 작업은 학습자가 코치 요청·채점을 진행하는 동안 시작하지 않고 마땅하지 않을 때도 시작하지 않는다(`aLessonsJobNeverStartsWhileTheLearnerIsServed`, `aLessonsJobThatIsNotDueNeverStarts`). 화면의 상태는 오류가 늘 이긴다(`aPausedErrorIsAlwaysShown`). 쓰는 중, 올리는 중, 실패 대기, Notion 미설정 순이며 `idle`은 열린 작업이 없을 때뿐이다(`idleOnlyWhenNothingIsUnfinished`). 변이 스물세 개(전체 120개)가 각각 반례로 거부된다(`progress-*`, `entry-*`, `lessons-start-*`, `lessons-never-start`, `upload-*`, `status-*`). 경계 검사: [auto-notes.test.mjs](../coach/test/auto-notes.test.mjs)는 옛 상태 파일 이관(`pending`, 코치 초안을 기다리던 작업), 하루 닫기의 쓰기·재시작에도 한 번·이미 있는 줄 건너뛰기, 기준선 뒤 변경만 안정 시간 후 한 번 업로드(주입한 시계), 실패 뒤 늘어나는 대기, 학습자를 응대하는 동안 교훈을 미루고 시도를 쓰지 않는 일, 상태 응답의 모양을, [http.test.mjs](../coach/test/http.test.mjs)는 없어진 엔드포인트의 404와 요청 중 교훈 보류를 확인한다. 실제 Notion과 제공자는 호출하지 않았고 주입한 `sync`·`generate`·`run`·`now`만 썼다.

37. **책 합치기 — 같은 뜻의 항목은 코치가 번호로 고르고, 받을지·뺄지·언제인지는 공유 Scala 규칙이 정한다.** [Server.scala](shared/Server.scala) `groupOk`·`claimed`·`accepted`·`leftOut`·`keeps`·`mergeDue`·`worthAsking`, [ServerLaws.scala](verification/ServerLaws.scala). JS는 코치가 답한 번호(`E2`)를 구역과 숫자로 풀고(구역 밖·읽을 수 없는 이름은 0) 저장된 묶음을 항목의 사실(`drop`·`keeper`·`keeperHere`·`keeperDropped`)로 바꿔 넘기며, 규칙의 결정대로 `<분야>/NOTES.merge.md`를 쓰고 책을 만든다. 코치는 새 글을 쓰지 않는다. 증명한 법칙: 받은 묶음의 대표와 모든 뺄 항목은 그 구역의 실제 항목이다(`aKeeperIsAnExistingItem`, `everyDropIsAnExistingItem`). 대표는 자기 자신을 빼지 못하고(`aKeeperIsNeverItsOwnDrop`), 뺄 항목은 겹치지 않으며(`aRepeatedDropIsRejected`), 뺄 항목이 없는 묶음은 받지 않는다(`aGroupWithoutADropIsRejected`). 앞서 받은 묶음이 쓴 항목을 다시 쓰는 묶음은 거절하고(`aTakenKeeperIsRejected`, `aTakenDropIsRejected`, `aLaterGroupThatReusesAnItemIsRejected`, 귀납 보조정리 둘 포함), 거절한 묶음은 뒤의 묶음에 아무 영향도 없다(`aRejectedGroupLeavesTheRestAsIfItWereAbsent`). 항목은 빼는 묶음의 대표가 책에 남아 있고 그 대표가 다시 빠지지 않을 때만 빠진다(`anItemIsLeftOutOnlyWhenItsKeeperIsPresent`, `anItemWhoseKeeperIsDroppedStays`, `aDropWhoseKeeperStaysIsLeftOut`). 대표는 절대 빠지지 않고(`aKeeperIsNeverLeftOut`), 어느 묶음에도 없는 항목은 그대로이며(`anItemOutsideEveryGroupStays`), 구역의 결과는 기존 항목마다 하나의 판정이어서 항목을 더할 수 없다(`theMergedSectionHasOneVerdictPerItem`). 묶음이 없으면 책은 그대로다(`withoutGroupsEverySectionIsUnchanged`). 목표 완료 전·조건 문제 중 교훈 파일이 없을 때·이미 합쳤을 때·학습자 응대 중·실패 뒤 대기 중에는 시작하지 않고(`aMergeIsNeverDue…`, `aMergeNeverStartsWhileTheLearnerIsServed`, `aMergeWaitsOutItsBackoff`) 모두 갖추면 시작한다(`aMergeIsDueOnceEverythingHolds`). 구역마다 항목이 둘 미만이면 코치를 부르지 않는다(`aBookWithFewerThanTwoItemsInEverySectionAsksNothing`). 변형 26개(전체 156개)가 각각 반례로 거부된다(`merge-*`). 경계 검사: [merge.test.mjs](../coach/test/merge.test.mjs)는 번호를 매긴 요청 글·답 형식·번호에서 키로의 변환·입력 길이 제한·`NOTES.merge.md` 한 번 쓰기와 읽기(깨진 파일은 묶음 없음)·묶음을 적용한 책의 순서·한 줄 기록·명령(`--merge`, `--dry-run`, 거절)을, [auto-notes.test.mjs](../coach/test/auto-notes.test.mjs)는 주입한 `generate`·`now`로 목표 완료 전에는 부르지 않음·학습자 응대 중 미룸·한 번만·코치 실패 시 쓰지 않고 늘어나는 대기 속에서도 다른 작업은 막지 않음·바뀐 책의 업로드를, [verified.test.mjs](../coach/test/verified.test.mjs)는 파사드 모양을 확인한다. 코치가 고른 묶음이 정말 같은 뜻인지는 증명하지 않는다. 실제 Notion과 제공자는 호출하지 않았다.
