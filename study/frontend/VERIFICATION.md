# TEA 암기 UI의 정적 보장과 경계 검사

실제 실행 소스의 핵심 발췌다. 각 증명은 원본 함수의 사전조건 아래에서 성립한다. [빌드 기록](.build/manifest.json): **534개 유효, 반례·미결정 0개**. 증명한 순수 규칙에는 중복 유닛테스트를 추가하지 않는다.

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

9. **증명이 잘못된 코드를 잡는지도 확인한다.** [mutations.mjs](verification/mutations.mjs)는 임시 복사본에서 오래된 사건 차단·수정 대상·재시도 본문·중복 저장 방지를 각각 깨뜨린다. 기존 네 변형·코치의 늦은 응답·부모 초안 복원·노트 수정 덮어쓰기·늦은 자동 갱신·하위 문제 제출 차단·제출 후 미저장 상태·풀이 시계 정지·코치 대기 시간 오산입·막힘 요청 오분류의 열세 변형 모두 실제 반례로 거부해야 통과한다. 런타임 유닛테스트가 아닌 검증 장치의 민감도 검사다.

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

    첫 활성화 시 과거 기록 제외·4건 누적·종료/루트 통과·미완성 로그 줄·과거 로그 변경 감지·수동 수정 보존·생성 실패·재시작·Notion 순서 재시도·같은 내용으로 되돌리는 편집을 검사한다. 생성 자료는 검증 대기 MD에 분리한다. 모델 출력의 사실성·예문의 실행 결과까지 증명하지 않는다.

20. **실제 DOM·HTTP 연결을 확인한다.** [Chrome 검사](test/notes.test.mjs)는 자동 저장→동기화, 입력 DOM 유지, 작성 중인 질문·노트 수정 보존, 충돌 후 수정 복구, Markdown/수식 렌더링과 위험 HTML 비실행을 확인한다. [Notion 검사](../coach/test/notes.test.mjs)는 날짜별 페이지 식별·새 블록 추가 실패 시 기존 블록 보존을 확인한다. 원격 API는 대체했으며 실제 Notion 쓰기 성공을 주장하지 않는다.

    ```js
    assert.equal(await page.locator('#note-generate,#note-reviewed,#note-sync').count(),0);
    assert.equal(await page.locator('#note-draft').inputValue(),saved+'\nMy correction');
    ```

최신 검사 수와 소스 대응은 `.build/manifest.json`, `.build/mutations.json` 및 실행 결과로 확인한다. 서버 한 프로세스 내부 직렬화와 버전 검사는 운영 통제이며, 다른 프로세스의 동시 편집·전원 장애·여러 Notion 요청을 하나의 트랜잭션처럼 보장하지는 않는다.

21. **미검증 하위 문제도 답안 저장 가능 — 채점 여부와 분리한다.** [CoachLaws.scala](verification/CoachLaws.scala). `proposalAllowsSubmission`은 유효한 대기 없는 상태에서 문제 경로·답안이 있으면 제출 효과가 반드시 나옴을 증명한다. `submissionPreservesWorkspace`는 제출 응답이 문제·검증 표시·부모 상태를 보존하고, 요청 시점 답안만 저장됨으로 표시함을 증명한다. 이후 추가 입력은 미제출 상태로 남는다.

    ```scala
    case Request(w)=>w.kind==Submit() && w.frame==m.frame
    next.frame==m.frame.copy(saved=w.frame.draft) && next.parents==m.parents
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
