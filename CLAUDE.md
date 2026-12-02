# Matrix Project — 교육 원칙

## English and Korean

- English is the default for first-time visitors. Provide equivalent Korean labels, instructions, exercises, hints, explanations, feedback, accessibility text and coach replies. Respect the learner’s selection on every route.
- Use `t('한국어', 'English')` for interface text. Localize authored material at the point where the server releases it. Keep code, expected outputs, identifiers and learners’ own words intact.
- Both languages share the same exercise IDs, timers, attempts and review history. Check an English → Korean → English switch during an active exercise when changing learning flows.
- Keep the English [README](README.md) and [한국어 README](README.ko.md) in sync, including setup commands and links.

## Publishing connected content

- For a new lesson, extend the track's canonical catalogue. Give it a stable ID and bilingual learning targets, answer fields, feedback, hints, solution, and cheat sheet. Keep published IDs and the meaning/order of stored answers stable. Migrate or version existing attempts when those meanings change.
- Trace an attempt through the learner-facing course, the Sparring question pool, Debrief, Garden, and Coach. Reuse the same account-scoped attempt and server-side deadline. Count a completed attempt once and keep live answers, private history, and post-session coaching behind the appropriate access checks.
- New tracks must implement those entry points and provide their own catalogue-wide integration test. Executable examples are [stats-connectivity.test.ts](app/src/lib/server/stats-connectivity.test.ts) and [scala-connectivity.test.ts](app/src/lib/server/scala-connectivity.test.ts). They verify catalogue discovery, course/sparring dealing, debrief/garden reflection, post-session coach unlock, bilingual parity, and account isolation. Also add independently checked sample answers (e.g. [stats.test.ts](app/src/lib/server/stats.test.ts)).
- Verification runs in three speeds without heavy git hooks:
  - `pnpm verify:fast`: static schema, ID/reference integrity, required bilingual fields, and cross-layer pedagogy warnings (no compiler, DB, or network).
  - `pnpm verify:changed`: `verify:fast` plus diff-scoped execution checks for changed content and referencing items (escalates to full check/test when shared rules, verifiers, or judges change).
  - Before publishing (`pnpm verify:full` or `pnpm -C app check`, `pnpm -C app test`, `pnpm -C app build`): the build also runs [HTTP route checks](app/scripts/verify-stats-connections.mjs) against a disposable account. Update these checks when adding a learning route. When changing a learner flow, exercise the real route in both languages with a temporary account. Report which connections were tested and whether a provider response was live or simulated.

문제·기능·콘텐츠를 만드는 에이전트는 아래 원칙을 따른다.
원칙과 어긋나는 작업은 진행하기 전에 사용자에게 알린다.

## A. 목표
1. 목표는 스피드·정확도·깊이를 모두 올리는 것이다.
2. 세 축은 모드를 나눠 따로 훈련한다. 한 문항으로 셋을 함께 재지 않는다.
3. 요구사항이 검증된 학습 연구와 어긋나면 근거를 대고 수정안을 낸다.

## B. 학습 방식
4. 읽기보다 인출이다. 모든 개념은 직접 써 보는 문제로 끝난다.
5. 이론·문제풀이·암기는 한 사이클로 묶는다. 따로 떨어진 기능으로 만들지 않는다.
6. 호흡은 짧게, 모든 문제에 제한시간을 둔다. (기본 1–3분, 응용 5–10분, 복합 15–25분)
7. 난이도는 실력 바로 아래에 맞춘다. (목표 정답률 약 85%)
8. 약점이 더 자주 나온다. 못하는 태그·고전한 주제에 가중치를 준다.
9. 쉬운 것에서 어려운 것으로 간다. 기본 → 응용 → 복합, 책 문제는 책 순서.

## C. 도움과 피드백
10. **소크라테스식 문답(산파술)을 기본 원칙으로 삼는다.** 사고·설계·디버깅에는 답을 먼저 주지 않고, 최소한의 반례·질문·더 작은 하위 문제(비계 설정 → 원래 문제로 상향 복귀)로 학습자가 스스로 깨달을 때까지 안내한다. 단, 단순 문법·API 사실 조회는 최소한으로 즉시 답해 흐름을 끊지 않으며, 풀이 예제·모범답안은 학습자가 스스로 포기·요청하거나 단계적 도움(`힌트 1 → 힌트 2 → 모범답안`)의 끝에서만 공개한다.
11. 답을 누설하는 정보는 서버가 쥐고, 세션 상태가 허용할 때만 보낸다.
12. 참고자료는 막지 않고 측정한다. 치트시트는 언제든 열 수 있고 조회는 기록한다.
13. 통과가 끝이 아니다. 통과 후 모범답안·노트·출제 취지를 보여준다.
14. 피드백은 판정이 아니라 정보다. 어느 케이스가 왜 틀렸는지 보여준다.
15. "통과"와 "관용적 풀이"를 구분한다. (`avoid` 키워드, clean 표시)
16. 시간 초과·포기도 기록이다. 세션을 끊지 않고 다음 추천에 반영한다.

## D. 콘텐츠
17. 문제마다 가르칠 대상(`targets`)을 명시한다. 책 문제는 출제 취지(`intent`)도 쓴다.
18. 검증되지 않은 콘텐츠는 넣지 않는다. 모범답안 통과, starter 실패, 치트시트 예제 값을 기계로 확인한다.
19. 유형을 섞는다: 작성(write)·수정(fix)·리팩터(refactor)·완성(complete).
20. 복합 문제는 단계별 테스트로 중간 진척을 보여준다.
21. 설명·힌트·노트는 짧고 명확하게 쓴다. 기본 노출은 영어이며, 한국어 locale에는 한국어 대응 문구를 제공한다.

## E. 측정
22. 레이팅은 외부 척도(Codeforces)에 고정한다. 내부에서만 통하는 점수를 만들지 않는다.
23. 시도 기록이 원본이다. 레이팅은 저장하지 않고 기록에서 재계산한다.
24. 정답 여부만 재지 않는다. 소요 시간, 힌트 사용, 조회, 초과 여부를 함께 남긴다.

## F. 동기
25. 선택권을 준다. 다음 문제는 후보 2–3개로 제시하고 경로를 강제하지 않는다.
26. 보상이 아니라 성장을 보여준다. 포인트·배지·스트릭을 쓰지 않는다.
27. 비교 대상은 타인이 아니라 과거의 나다.

## G. 화면의 글과 디자인
28. 시크하게 쓴다. 설명은 최소한으로, 없어도 된다. 분위기와 느낌을 전하는 데 공을 들인다.
29. 장황한 데이터 설명을 쓰지 않는다. 산출 방식, 건수, 근거, 각주, 면책 문구, "~를 보여 줍니다" 같은 안내문을 화면에 늘어놓지 않는다.
30. 제목은 한두 단어, 부제는 짧은 한 줄 이하. 안내 문장보다 배치·여백·글꼴·움직임으로 전한다.
31. 예외는 짧게 둔다. 외부 전송 고지, 오류 메시지, 문제 지문·힌트·노트(21번)는 필요한 만큼만 쓴다.
32. 숫자와 근거는 기록에 그대로 남긴다(23번). 화면에 다 보여 줄 필요는 없다.

## H. 개발 방식
33. **증명은 메시지 순서에만 쓴다.** 늦게 온 응답, 지난 화면의 입력, 중복 요청이 상태를 바꾸거나 효과를 내지 못한다는 성질만 Scala로 쓰고 Stainless로 증명한다. 세션이 진행되는 규칙(다음 카드, 화면 전이, 판정 수정, 점수)은 실제 상태 기계를 초기 상태에서 무작위 세션으로 돌려, 닿은 상태마다 성질을 검사한다. 입력이 불리언 몇 개인 판정은 순수 함수와 표 테스트 하나로 확인한다. 검증은 깨지면 되돌릴 수 없는 곳(기록 저장)에 먼저 쓴다.
34. **경계와 결정을 나누고, 잘못된 상태는 타입으로 막는다.** 텍스트 파싱, 파일, 프로세스, HTTP, DOM, 외부 CLI는 사실을 뽑아 넘기고 결과를 실행만 한다. 결정은 순수 함수가 한다. 있을 수 없는 상태는 불변식으로 지키기 전에 표현할 수 없게 만든다(화면은 필드 조합이 아니라 생성자로, 단계는 숫자가 아니라 열거로). 서버와 클라이언트가 주고받는 형식은 한쪽이 만든 실제 본문을 다른 쪽에 넣어 확인한다.
35. **테스트는 최소한으로 둔다.** 변이는 증명한 법칙과 생성 입력 성질마다 하나 둔다. 실패하는 것을 본 적 없는 검사는 검증으로 세지 않는다. 일반 코드의 판정은 결과가 갈리는 경우를 한 표에 모아 테스트 하나로 확인한다. 증명을 통과시키려고 가정, 검증 제외 표시, 약한 전제를 넣지 않는다.
36. **지표는 생략한 테스트 수와 검증 시간이다.** 작업을 마치면 생략한 테스트, 남긴 테스트와 남긴 이유, 성질과 변이 수, 검증에 걸린 시간을 전후로 보고한다. 증명 조건 수는 코드 양에 따라 저절로 늘어나므로 진척으로 세지 않는다. 변경 한 번의 검증 시간이 코드가 커지는 만큼 늘어나면 방침을 다시 본다.
37. **검증은 필요한 만큼만 돌린다.** 증명은 캐시를 켠 채 돌려 바뀐 조건만 다시 푼다. 변이 검사는 모든 변경을 합친 뒤 한 번만 돌리고, 바뀐 정의에 걸린 변이만 다시 돌린다(`mutations.mjs --list`로 미리 확인한다). 서브에이전트의 완료 조건에 변이 검사를 넣지 않는다. 전체 증명이 통과하지 않으면 산출물을 만들지 않는 규칙은 그대로 둔다.
38. **법칙과 성질은 구현을 보지 않은 에이전트가 쓴다.** 규칙 문장과 타입·함수 시그니처만 받아 쓴다. 구현한 에이전트는 생성기와 실행기를 만들고, 법칙과 성질의 결론은 고치지 않는다. 실패하면 구현의 결함으로 보고하고, 통과시키려고 결론을 약하게 하지 않는다. 변이가 잡히지 않은 법칙과 성질은 미검증으로 센다.
39. **검증한 성질의 예제 테스트는 지운다.** 법칙이나 성질이 통과하고 그 변이가 잡히면, 같은 성질을 확인하던 테스트와 단언을 지운다. 검증이 닿지 않는 경계(DOM, HTTP 본문, 파일, 타이머 배선)의 테스트만 남긴다.
40. **생략한 테스트를 기록한다.** 규칙, 성질 이름, 변이, 생략한 테스트를 한 줄씩 [VERIFICATION.md](study/frontend/VERIFICATION.md)의 표에 적는다. 개발 문서는 핵심만 짧게 쓴다.

절차와 예: [verify-study-tea 스킬](study/.agents/skills/verify-study-tea/SKILL.md), [VERIFICATION.md](study/frontend/VERIFICATION.md).

## 구현 현황 메모 (채택 원칙 중 미구현 항목)
- 정확도 모드(확신도 입력 기반 보정)
- 체스 팩
- 교차 출제의 일반 커리큘럼 확대 *(암기 FSRS·점검·Sparring Recall/Sprint·모바일 암기 창구·Debrief는 구현됨)*

근거: `notes/idea.md`, `app/src/lib/core/`, `app/scripts/verify-*.ts`
