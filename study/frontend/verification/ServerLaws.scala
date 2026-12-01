package study
import Server.*

/** Universal laws over the server's actual decision rules. They replace example tables for the same properties. */
object ServerLaws {
  // ---- grading verdict ----
  def failNeedsEvidence(f: Facts): Boolean = {
    verdict(f) match {
      case Fail(_)=>f.failLines>0 || (f.hasSummary && f.passed<f.total) ||
        (f.isScala && !f.exitZero && f.errAnswer) || (f.isScala && !f.exitZero && f.verified && f.errTests)
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def passIsSound(f: Facts): Boolean = {
    require(valid(f))
    verdict(f) match {
      case Pass(_)=>f.exitZero && f.failLines==0 && (!f.hasSummary || (f.passed==f.total && f.total>0))
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def failureEvidenceIsNeverHidden(f: Facts): Boolean = {
    require(f.failLines>0 || (f.hasSummary && f.passed<f.total))
    verdict(f) match {
      case Fail(_)=>true
      case _=>false
    }
  }.ensuring((r: Boolean)=>r)
  def pythonNeverFailsOnCompileFacts(f: Facts): Boolean = {
    require(!f.isScala && f.failLines==0 && !(f.hasSummary && f.passed<f.total))
    verdict(f) match {
      case Fail(_)=>false
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def cleanExitWithoutEvidencePasses(f: Facts): Boolean = {
    require(f.exitZero && f.failLines==0 && !f.hasSummary)
    verdict(f)==Pass(counts(f))
  }.ensuring((r: Boolean)=>r)
  def noEvidenceIsNeverRecorded(f: Facts): Boolean = {
    require(!f.exitZero && f.failLines==0 && !(f.hasSummary && f.passed<f.total) && !compileFault(f))
    verdict(f)==Unavailable(NoResults())
  }.ensuring((r: Boolean)=>r)
  def inconsistentSummaryIsUnavailable(f: Facts): Boolean = {
    require(f.exitZero && f.failLines==0 && f.hasSummary && f.passed>f.total)
    verdict(f)==Unavailable(Inconsistent())
  }.ensuring((r: Boolean)=>r)
  def emptySummaryIsUnavailable(f: Facts): Boolean = {
    require(f.exitZero && f.failLines==0 && f.hasSummary && f.passed==0 && f.total==0)
    verdict(f)==Unavailable(Inconsistent())
  }.ensuring((r: Boolean)=>r)
  def countsPreferSummary(f: Facts): Boolean = {
    require(f.hasSummary)
    counts(f)==Known(f.passed,f.total)
  }.ensuring((r: Boolean)=>r)
  def countsFallBackToCases(f: Facts): Boolean = {
    require(!f.hasSummary && f.passLines+f.failLines>0)
    counts(f)==Known(f.passLines,f.passLines+f.failLines)
  }.ensuring((r: Boolean)=>r)
  def countsAreAbsentWithoutEvidence(f: Facts): Boolean = {
    require(!f.hasSummary && f.passLines+f.failLines<=0)
    counts(f)==NoCounts()
  }.ensuring((r: Boolean)=>r)
  def verdictCarriesTheCounts(f: Facts): Boolean = {
    verdict(f) match {
      case Pass(c)=>c==counts(f)
      case Fail(c)=>c==counts(f)
      case Unavailable(_)=>true
    }
  }.ensuring((r: Boolean)=>r)

  // ---- what to record ----
  def unavailableWritesNothing(logged: Boolean, hasTests: Boolean, reason: Reason): Boolean = {
    val r=record(NoReview(),logged,hasTests,Ran(Unavailable(reason)))
    !r.writeReview && !r.appendLog
  }.ensuring((r: Boolean)=>r)
  def existingReviewIsNeverWritten(review: Review, logged: Boolean, hasTests: Boolean, run: Run): Boolean = {
    require(review!=NoReview())
    val r=record(review,logged,hasTests,run)
    !r.writeReview && r.show==ShowExisting()
  }.ensuring((r: Boolean)=>r)
  def foreignReviewIsLeftAlone(logged: Boolean, hasTests: Boolean, run: Run): Boolean = {
    val r=record(Foreign(),logged,hasTests,run)
    !r.writeReview && !r.appendLog && r.show==ShowExisting()
  }.ensuring((r: Boolean)=>r)
  def unrecordableReviewGetsNoLogLine(logged: Boolean, hasTests: Boolean, run: Run): Boolean = {
    !record(OwnOther(),logged,hasTests,run).appendLog
  }.ensuring((r: Boolean)=>r)
  def logLineAtMostOnce(review: Review, logged: Boolean, hasTests: Boolean, run: Run): Boolean = {
    !record(review,logged,hasTests,run).appendLog || !logged
  }.ensuring((r: Boolean)=>r)
  def reviewIsWrittenOnlyForAGradedRun(review: Review, logged: Boolean, hasTests: Boolean, run: Run): Boolean = {
    !record(review,logged,hasTests,run).writeReview || (review==NoReview() && hasTests && graded(run))
  }.ensuring((r: Boolean)=>r)
  def gradedRunIsRecorded(logged: Boolean, run: Run): Boolean = {
    require(graded(run))
    val r=record(NoReview(),logged,true,run)
    r.writeReview && r.appendLog==(!logged) && r.show==ShowOutcome()
  }.ensuring((r: Boolean)=>r)
  def logLineNeedsItsReview(review: Review, logged: Boolean, hasTests: Boolean, run: Run): Boolean = {
    val r=record(review,logged,hasTests,run)
    !r.appendLog || r.writeReview || review==OwnVerdict()
  }.ensuring((r: Boolean)=>r)
  def unrunTestsDoNotChangeTheRecord(review: Review, logged: Boolean, hasTests: Boolean, run: Run): Boolean = {
    require(!needsRun(review,hasTests))
    record(review,logged,hasTests,run)==record(review,logged,hasTests,NotRun())
  }.ensuring((r: Boolean)=>r)

  // ---- tests file ----
  def chosenFileExists(s: Boolean, p: Boolean, ks: Boolean, kp: Boolean, proposal: Boolean): Boolean = {
    chooseTests(s,p,ks,kp,proposal) match {
      case ScalaTests()=>s && !proposal
      case PythonTests()=>p && !proposal
      case NoTests()=>true
    }
  }.ensuring((r: Boolean)=>r)
  def ambiguousWithoutKeyIsNotGraded(ks: Boolean, kp: Boolean, proposal: Boolean): Boolean = {
    require(!ks && !kp)
    chooseTests(true,true,ks,kp,proposal)==NoTests()
  }.ensuring((r: Boolean)=>r)
  def keyBreaksTheTie(ks: Boolean, kp: Boolean): Boolean = {
    require(ks || kp)
    chooseTests(true,true,ks,kp,false)==(if(ks)ScalaTests() else PythonTests())
  }.ensuring((r: Boolean)=>r)
  def singleFileIsChosen(s: Boolean, ks: Boolean, kp: Boolean): Boolean = {
    chooseTests(s,!s,ks,kp,false)==(if(s)ScalaTests() else PythonTests())
  }.ensuring((r: Boolean)=>r)
  def noFileIsNoTests(ks: Boolean, kp: Boolean, proposal: Boolean): Boolean = {
    chooseTests(false,false,ks,kp,proposal)==NoTests()
  }.ensuring((r: Boolean)=>r)
  def proposalIsNeverGraded(s: Boolean, p: Boolean, ks: Boolean, kp: Boolean): Boolean = {
    chooseTests(s,p,ks,kp,true)==NoTests()
  }.ensuring((r: Boolean)=>r)

  // ---- submit ----
  def fileIsWrittenOnlyForANewSubmission(f: SubmitFacts): Boolean = {
    !writesFile(submit(f)) || (!f.sameId && !repeat(f))
  }.ensuring((r: Boolean)=>r)
  def newSubmissionWritesItsFile(f: SubmitFacts): Boolean = {
    require(!f.sameId && !repeat(f))
    submit(f)==Proceed(true,!f.logged,false)
  }.ensuring((r: Boolean)=>r)
  def repeatNeverWrites(f: SubmitFacts): Boolean = {
    require(!f.sameId && repeat(f))
    submit(f)==Proceed(false,false,true)
  }.ensuring((r: Boolean)=>r)
  def retryNeverWritesAFile(f: SubmitFacts): Boolean = {
    require(f.sameId)
    !writesFile(submit(f)) && !repeated(submit(f))
  }.ensuring((r: Boolean)=>r)
  def retryStillRecordsAMissingAnsweredLine(f: SubmitFacts): Boolean = {
    require(f.sameId && f.sameBody)
    submit(f)==Proceed(false,!f.logged,false)
  }.ensuring((r: Boolean)=>r)
  def answeredLineAtMostOnce(f: SubmitFacts): Boolean = {
    !appendsAnswered(submit(f)) || (!repeated(submit(f)) && !f.logged)
  }.ensuring((r: Boolean)=>r)
  def answeredLineIsNotLost(f: SubmitFacts): Boolean = {
    require(!f.logged && !repeated(submit(f)) && submit(f)!=Conflict())
    appendsAnswered(submit(f))
  }.ensuring((r: Boolean)=>r)
  def conflictOnlyForADifferentBody(f: SubmitFacts): Boolean = {
    submit(f)!=Conflict() || (f.sameId && !f.sameBody)
  }.ensuring((r: Boolean)=>r)
  def conflictWritesNothing(f: SubmitFacts): Boolean = {
    require(submit(f)==Conflict())
    !writesFile(submit(f)) && !appendsAnswered(submit(f)) && !repeated(submit(f))
  }.ensuring((r: Boolean)=>r)
  def repeatNeedsTheLatestUnchangedAnswer(f: SubmitFacts): Boolean = {
    !repeated(submit(f)) || (!f.sameId && f.latestSame && f.unchanged)
  }.ensuring((r: Boolean)=>r)
  def nothingElseIsARetry(f: SubmitFacts): Boolean = {
    submit(f) match {
      case Proceed(false,_,false)=>f.sameId && f.sameBody
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)

  // ---- reply route ----
  def factOnlyWithoutSubproblem(sub: Boolean, fact: Boolean): Boolean = {
    route(sub,fact)!=FactReply() || (!sub && fact)
  }.ensuring((r: Boolean)=>r)
  def descendExactlyWithSubproblem(sub: Boolean, fact: Boolean): Boolean = {
    (route(sub,fact)==Descend())==sub
  }.ensuring((r: Boolean)=>r)
  def neitherIsRejected(): Boolean = {
    route(false,false)==Reject()
  }.ensuring((r: Boolean)=>r)

  // ---- learning goal ----
  def emptyIsNoGoal(): Boolean = {
    goalOf(End())==NoGoal()
  }.ensuring((r: Boolean)=>r)
  def masteredExactlyWhenNoCriterionIsUnmet(c: Criteria): Boolean = {
    (goalOf(c)==Mastered())==(c!=End() && allMet(c))
  }.ensuring((r: Boolean)=>r)
  def anUnmetCriterionKeepsTheGoalOpen(c: Criteria): Boolean = {
    require(!allMet(c))
    goalOf(c)==Pursuing(firstUnmet(c))
  }.ensuring((r: Boolean)=>r)
  def theNextCriterionIsTheFirstUnmetOne(c: Criteria): Boolean = {
    require(!allMet(c))
    val k=firstUnmet(c)
    (c match {
      case Item(m,t) if m && !allMet(t)=>theNextCriterionIsTheFirstUnmetOne(t)
      case _=>true
    }) && k>=0 && k<size(c) && prefixMet(c,k) && !nth(c,k)
  }.ensuring((r: Boolean)=>r)

  def aMetGoalHasEveryCriterionMet(c: Criteria, k: BigInt): Boolean = {
    require(allMet(c) && k>=0 && k<size(c))
    (c match {
      case Item(_,t) if k>0=>aMetGoalHasEveryCriterionMet(t,k-1)
      case _=>true
    }) && nth(c,k)
  }.ensuring((r: Boolean)=>r)

  // ---- what comes next ----
  def noMoveWithoutAnExecutedPass(child: Boolean, proposal: Boolean, goal: Goal): Boolean = {
    nextStep(false,child,proposal,goal)==Stay()
  }.ensuring((r: Boolean)=>r)
  def aProposalNeverMoves(passed: Boolean, child: Boolean, goal: Goal): Boolean = {
    nextStep(passed,child,true,goal)==Stay()
  }.ensuring((r: Boolean)=>r)
  def aPassedChildReturnsToItsParent(goal: Goal): Boolean = {
    nextStep(true,true,false,goal)==Return()
  }.ensuring((r: Boolean)=>r)
  def returnOnlyFromAPassedChild(passed: Boolean, child: Boolean, proposal: Boolean, goal: Goal): Boolean = {
    nextStep(passed,child,proposal,goal) match {
      case Return()=>passed && child && !proposal
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def advanceOnlyFromAPassedRootWithAnUnmetCriterion(passed: Boolean, child: Boolean, proposal: Boolean, goal: Goal): Boolean = {
    nextStep(passed,child,proposal,goal) match {
      case Advance(k)=>passed && !child && !proposal && goal==Pursuing(k)
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def doneOnlyWhenEveryCriterionIsMet(passed: Boolean, child: Boolean, proposal: Boolean, goal: Goal): Boolean = {
    nextStep(passed,child,proposal,goal) match {
      case Done()=>passed && !child && !proposal && goal==Mastered()
      case _=>true
    }
  }.ensuring((r: Boolean)=>r)
  def aPassedRootAdvancesToTheFirstUnmetCriterion(c: Criteria): Boolean = {
    require(!allMet(c))
    nextStep(true,false,false,goalOf(c))==Advance(firstUnmet(c))
  }.ensuring((r: Boolean)=>r)
  def aPassedRootOfAMetGoalIsDone(c: Criteria): Boolean = {
    require(c!=End() && allMet(c))
    nextStep(true,false,false,goalOf(c))==Done()
  }.ensuring((r: Boolean)=>r)
  def aPassedRootWithoutAGoalStays(): Boolean = {
    nextStep(true,false,false,NoGoal())==Stay()
  }.ensuring((r: Boolean)=>r)

  // ---- a smaller problem is published only if it can be graded ----
  def noChildWithoutARequest(screened: Boolean, solutionPassed: Boolean, stubFailed: Boolean): Boolean = {
    !publishChild(false,screened,solutionPassed,stubFailed)
  }.ensuring((r: Boolean)=>r)
  def noChildFromUnscreenedText(requested: Boolean, solutionPassed: Boolean, stubFailed: Boolean): Boolean = {
    !publishChild(requested,false,solutionPassed,stubFailed)
  }.ensuring((r: Boolean)=>r)
  def noChildWithoutAPassingSolution(requested: Boolean, screened: Boolean, stubFailed: Boolean): Boolean = {
    !publishChild(requested,screened,false,stubFailed)
  }.ensuring((r: Boolean)=>r)
  def noChildWhenAStubPassesItsCases(requested: Boolean, screened: Boolean, solutionPassed: Boolean): Boolean = {
    !publishChild(requested,screened,solutionPassed,false)
  }.ensuring((r: Boolean)=>r)
  def aVerifiedRequestedChildIsPublished(): Boolean = {
    publishChild(true,true,true,true)
  }.ensuring((r: Boolean)=>r)

  // ---- which model and effort a coach request may run with ----
  def anUnknownProviderIsNeverAccepted(f: AgentFacts): Boolean = {
    require(!f.providerKnown)
    !acceptsAgent(f)
  }.ensuring((r: Boolean)=>r)
  def anAcceptedModelIsListed(f: AgentFacts): Boolean = {
    require(acceptsAgent(f) && f.modelGiven)
    f.modelListed
  }.ensuring((r: Boolean)=>r)
  def anAcceptedEffortBelongsToAListedModelThatSupportsIt(f: AgentFacts): Boolean = {
    require(acceptsAgent(f) && f.effortGiven)
    f.modelGiven && f.modelListed && f.effortSupported
  }.ensuring((r: Boolean)=>r)
  def theCliDefaultIsAlwaysAccepted(): Boolean = {
    acceptsAgent(AgentFacts(true,false,false,false,false))
  }.ensuring((r: Boolean)=>r)
  def aListedChoiceIsAccepted(effortGiven: Boolean): Boolean = {
    acceptsAgent(AgentFacts(true,true,true,effortGiven,effortGiven))
  }.ensuring((r: Boolean)=>r)

  // ---- where an item of the day's notes goes ----
  def anExecutedRecordIsAlwaysCanonical(): Boolean = {
    place(Executed())==Canonical()
  }.ensuring((r: Boolean)=>r)
  def aLoggedFactIsAlwaysCanonical(): Boolean = {
    place(Logged())==Canonical()
  }.ensuring((r: Boolean)=>r)
  def anUnsolvedAnswerGoesNowhere(g: Generated): Boolean = {
    require(g.unsolvedAnswer)
    place(g)==Nowhere()
  }.ensuring((r: Boolean)=>r)
  def anUnsolvedAnswerIsNeverRun(g: Generated): Boolean = {
    require(g.unsolvedAnswer)
    !mayRun(g)
  }.ensuring((r: Boolean)=>r)
  def unscreenedTextIsNeverRun(g: Generated): Boolean = {
    require(!g.screened)
    !mayRun(g)
  }.ensuring((r: Boolean)=>r)
  def unscreenedTextIsNeverCanonical(g: Generated): Boolean = {
    require(!g.screened)
    place(g)!=Canonical()
  }.ensuring((r: Boolean)=>r)
  def proseIsNeverRun(g: Generated): Boolean = {
    require(!g.code)
    !mayRun(g)
  }.ensuring((r: Boolean)=>r)
  def generatedMaterialIsCanonicalOnlyAfterAnExecution(g: Generated): Boolean = {
    require(place(g)==Canonical())
    g.ran
  }.ensuring((r: Boolean)=>r)
  def generatedMaterialIsCanonicalOnlyWhenItCompiled(g: Generated): Boolean = {
    require(place(g)==Canonical())
    g.compiled
  }.ensuring((r: Boolean)=>r)
  def generatedMaterialIsCanonicalOnlyWhenEveryCheckHeld(g: Generated): Boolean = {
    require(place(g)==Canonical())
    g.held==g.checked
  }.ensuring((r: Boolean)=>r)
  def generatedMaterialIsCanonicalOnlyWithACheck(g: Generated): Boolean = {
    require(place(g)==Canonical())
    g.checked>0
  }.ensuring((r: Boolean)=>r)
  def anExecutedAndHeldExampleIsCanonical(g: Generated): Boolean = {
    require(!g.unsolvedAnswer && mayRun(g) && g.ran && g.compiled && g.held==g.checked)
    place(g)==Canonical()
  }.ensuring((r: Boolean)=>r)
  def unverifiedMaterialIsKeptPending(g: Generated): Boolean = {
    require(!g.unsolvedAnswer && !verified(g))
    place(g)==Pending()
  }.ensuring((r: Boolean)=>r)

  // ---- lessons: what a coach wrote from a passed problem reaches the lessons file only when it was executed and held ----
  def aTaughtItemThatDefinesARequiredNameGoesNowhere(t: Taught): Boolean = {
    require(t.example.unsolvedAnswer)
    place(t)==Nowhere()
  }.ensuring((r: Boolean)=>r)
  def aTaughtItemThatDefinesARequiredNameIsNeverRun(t: Taught): Boolean = {
    require(t.example.unsolvedAnswer)
    !mayRunTaught(t)
  }.ensuring((r: Boolean)=>r)
  def anUnrecordedTaughtItemGoesNowhere(t: Taught): Boolean = {
    require(!t.recorded)
    place(t)==Nowhere()
  }.ensuring((r: Boolean)=>r)
  def anUnrecordedTaughtItemIsNeverRun(t: Taught): Boolean = {
    require(!t.recorded)
    !mayRunTaught(t)
  }.ensuring((r: Boolean)=>r)
  def unscreenedTaughtTextIsNeverRun(t: Taught): Boolean = {
    require(!t.example.screened)
    !mayRunTaught(t)
  }.ensuring((r: Boolean)=>r)
  def taughtMaterialIsKeptOnlyAfterAnExecution(t: Taught): Boolean = {
    require(place(t)==Canonical())
    t.example.ran
  }.ensuring((r: Boolean)=>r)
  def taughtMaterialIsKeptOnlyWhenItCompiled(t: Taught): Boolean = {
    require(place(t)==Canonical())
    t.example.compiled
  }.ensuring((r: Boolean)=>r)
  def taughtMaterialIsKeptOnlyWhenEveryCheckHeld(t: Taught): Boolean = {
    require(place(t)==Canonical())
    t.example.held==t.example.checked
  }.ensuring((r: Boolean)=>r)
  def taughtMaterialIsKeptOnlyWithACheck(t: Taught): Boolean = {
    require(place(t)==Canonical())
    t.example.checked>0
  }.ensuring((r: Boolean)=>r)
  def taughtMaterialIsKeptOnlyWhenRecordedAndFreeOfAnAnswer(t: Taught): Boolean = {
    require(place(t)==Canonical())
    t.recorded && !t.example.unsolvedAnswer
  }.ensuring((r: Boolean)=>r)
  def aVerifiedRecordedTaughtItemIsKept(t: Taught): Boolean = {
    require(t.recorded && !t.example.unsolvedAnswer && verified(t.example))
    place(t)==Canonical()
  }.ensuring((r: Boolean)=>r)
  def unverifiedTaughtMaterialIsKeptPending(t: Taught): Boolean = {
    require(t.recorded && !t.example.unsolvedAnswer && !verified(t.example))
    place(t)==Pending()
  }.ensuring((r: Boolean)=>r)

  // ---- the lessons of a problem are written once, after its executed pass ----
  def aProblemWithLessonsIsNeverProcessedAgain(passed: Boolean, root: Boolean): Boolean = {
    !lessonsDue(passed,root,true)
  }.ensuring((r: Boolean)=>r)
  def anUnpassedProblemHasNoLessonsDue(root: Boolean, hasLessons: Boolean): Boolean = {
    !lessonsDue(false,root,hasLessons)
  }.ensuring((r: Boolean)=>r)
  def aChildOrProposalHasNoLessonsDue(passed: Boolean, hasLessons: Boolean): Boolean = {
    !lessonsDue(passed,false,hasLessons)
  }.ensuring((r: Boolean)=>r)
  def aPassedRootWithoutLessonsIsDue(): Boolean = {
    lessonsDue(true,true,false)
  }.ensuring((r: Boolean)=>r)

  def aLessonsJobNeverStartsWhileTheLearnerIsServed(due: Boolean, waitOver: Boolean): Boolean = {
    !lessonsStart(due,true,waitOver)
  }.ensuring((r: Boolean)=>r)
  def aLessonsJobThatIsNotDueNeverStarts(busy: Boolean, waitOver: Boolean): Boolean = {
    !lessonsStart(false,busy,waitOver)
  }.ensuring((r: Boolean)=>r)
  def aLessonsJobStartsOnceDueIdleAndPastItsWait(): Boolean = {
    lessonsStart(true,false,true)
  }.ensuring((r: Boolean)=>r)
  def aLessonsJobWaitsOutItsBackoff(due: Boolean, busy: Boolean): Boolean = {
    !lessonsStart(due,busy,false)
  }.ensuring((r: Boolean)=>r)

  // ---- what an event adds to the day's note ----
  def aSubmissionVerdictQuestionOrExampleHasNoEntryOfItsOwn(e: Event): Boolean = {
    require(e==Submitted() || e==Judged() || e==Asked() || e==ExampleSaved())
    entryFor(e)==NoEntry()
  }.ensuring((r: Boolean)=>r)
  def aDrillOrRecallIsOneCompactLine(e: Event): Boolean = {
    require(e==Drilled() || e==Recalled())
    entryFor(e)==CompactLine()
  }.ensuring((r: Boolean)=>r)
  def anOldSessionEndAddsNothing(): Boolean = {
    entryFor(SessionEnded())==NoEntry()
  }.ensuring((r: Boolean)=>r)
  def aClosedDayListsTheUnfinished(): Boolean = {
    entryFor(DayClosed())==ProgressLines()
  }.ensuring((r: Boolean)=>r)
  def writtenLessonsAreOneBlock(): Boolean = {
    entryFor(LessonsWritten())==LessonsBlock()
  }.ensuring((r: Boolean)=>r)

  // ---- which problems a closed day lists ----
  def todayIsNeverClosed(today: BigInt, day: BigInt, worked: Boolean, hasPass: Boolean, passDay: BigInt): Boolean = {
    require(day>=today)
    !progressLine(today,day,worked,hasPass,passDay)
  }.ensuring((r: Boolean)=>r)
  def aProblemPassedOnOrBeforeTheDayIsNeverListed(today: BigInt, day: BigInt, worked: Boolean, passDay: BigInt): Boolean = {
    require(passDay<=day)
    !progressLine(today,day,worked,true,passDay)
  }.ensuring((r: Boolean)=>r)
  def anUntouchedProblemIsNeverListedAsInProgress(today: BigInt, day: BigInt, hasPass: Boolean, passDay: BigInt): Boolean = {
    !progressLine(today,day,false,hasPass,passDay)
  }.ensuring((r: Boolean)=>r)
  def aWorkedUnpassedProblemOfAPastDayIsListed(today: BigInt, day: BigInt, passDay: BigInt): Boolean = {
    require(day<today)
    progressLine(today,day,true,false,passDay)
  }.ensuring((r: Boolean)=>r)
  def aProblemPassedAfterTheDayIsStillListedForIt(today: BigInt, day: BigInt, passDay: BigInt): Boolean = {
    require(day<today && passDay>day)
    progressLine(today,day,true,true,passDay)
  }.ensuring((r: Boolean)=>r)
  /** The lessons block of a problem is dated on or after its pass day, so it never shares a day with that problem's in-progress line. */
  def aProgressLineAndTheLessonsOfTheSameProblemNeverShareADay(today: BigInt, day: BigInt, worked: Boolean, passDay: BigInt, lessonsDay: BigInt): Boolean = {
    require(lessonsDay>=passDay && progressLine(today,day,worked,true,passDay))
    lessonsDay!=day
  }.ensuring((r: Boolean)=>r)

  // ---- uploading to Notion ----
  def identicalContentIsNeverUploaded(configured: Boolean, content: String, settled: Boolean, waitOver: Boolean): Boolean = {
    !uploadDue(configured,content,content,settled,waitOver)
  }.ensuring((r: Boolean)=>r)
  def nothingIsUploadedWhileUnconfigured(content: String, sent: String, settled: Boolean, waitOver: Boolean): Boolean = {
    !uploadDue(false,content,sent,settled,waitOver)
  }.ensuring((r: Boolean)=>r)
  def nothingIsUploadedBeforeTheContentSettles(configured: Boolean, content: String, sent: String, waitOver: Boolean): Boolean = {
    !uploadDue(configured,content,sent,false,waitOver)
  }.ensuring((r: Boolean)=>r)
  def nothingIsUploadedDuringTheWaitAfterAFailure(configured: Boolean, content: String, sent: String, settled: Boolean): Boolean = {
    !uploadDue(configured,content,sent,settled,false)
  }.ensuring((r: Boolean)=>r)
  def changedSettledContentIsUploadedOnceConfiguredAndPastTheWait(content: String, sent: String): Boolean = {
    require(content!=sent)
    uploadDue(true,content,sent,true,true)
  }.ensuring((r: Boolean)=>r)

  // ---- the note line ----
  def aPausedErrorIsAlwaysShown(f: StatusFacts): Boolean = {
    require(f.paused)
    shown(f)==Paused()
  }.ensuring((r: Boolean)=>r)
  def writingIsShownUnlessPaused(f: StatusFacts): Boolean = {
    require(!f.paused && f.writing)
    shown(f)==Working()
  }.ensuring((r: Boolean)=>r)
  def anUploadIsShownWhenNothingIsBeingWritten(f: StatusFacts): Boolean = {
    require(!f.paused && !f.writing && f.uploading)
    shown(f)==Uploading()
  }.ensuring((r: Boolean)=>r)
  def aFailedItemIsShownAsRetrying(f: StatusFacts): Boolean = {
    require(!f.paused && !f.writing && !f.uploading && f.failed)
    shown(f)==Retrying()
  }.ensuring((r: Boolean)=>r)
  def anItemWaitingForNotionIsShownAsUnconfigured(f: StatusFacts): Boolean = {
    require(!f.paused && !f.writing && !f.uploading && !f.failed && f.unconfigured)
    shown(f)==Unconfigured()
  }.ensuring((r: Boolean)=>r)
  def idleOnlyWhenNothingIsUnfinished(f: StatusFacts): Boolean = {
    shown(f)!=Idle() || (!f.paused && !f.writing && !f.uploading && !f.failed && !f.unconfigured)
  }.ensuring((r: Boolean)=>r)
  def nothingUnfinishedIsIdle(): Boolean = {
    shown(StatusFacts(false,false,false,false,false))==Idle()
  }.ensuring((r: Boolean)=>r)

  // ---- merging the items of a field book: which proposed groups are accepted ----
  def aKeeperIsAnExistingItem(count: BigInt, used: Ids, keep: BigInt, drops: Ids): Boolean = {
    require(groupOk(count,used,keep,drops))
    keep>=1 && keep<=count
  }.ensuring((r: Boolean)=>r)
  def everyDropIsAnExistingItem(count: BigInt, used: Ids, keep: BigInt, drops: Ids): Boolean = {
    require(groupOk(count,used,keep,drops))
    within(drops,count)
  }.ensuring((r: Boolean)=>r)
  def aKeeperIsNeverItsOwnDrop(count: BigInt, used: Ids, keep: BigInt, drops: Ids): Boolean = {
    require(groupOk(count,used,keep,drops))
    !has(drops,keep)
  }.ensuring((r: Boolean)=>r)
  def aRepeatedDropIsRejected(count: BigInt, used: Ids, keep: BigInt, drops: Ids): Boolean = {
    require(repeats(drops))
    !groupOk(count,used,keep,drops)
  }.ensuring((r: Boolean)=>r)
  def aTakenKeeperIsRejected(count: BigInt, used: Ids, keep: BigInt, drops: Ids): Boolean = {
    require(has(used,keep))
    !groupOk(count,used,keep,drops)
  }.ensuring((r: Boolean)=>r)
  def aTakenDropIsRejected(count: BigInt, used: Ids, keep: BigInt, drops: Ids): Boolean = {
    require(meets(drops,used))
    !groupOk(count,used,keep,drops)
  }.ensuring((r: Boolean)=>r)
  def aGroupWithoutADropIsRejected(count: BigInt, used: Ids, keep: BigInt): Boolean = {
    !groupOk(count,used,keep,NoIds())
  }.ensuring((r: Boolean)=>r)
  /** A rejected group changes nothing for the groups after it: an invalid group never invalidates the others. */
  def aRejectedGroupLeavesTheRestAsIfItWereAbsent(count: BigInt, used: Ids, keep: BigInt, drops: Ids, rest: Groups): Boolean = {
    require(!groupOk(count,used,keep,drops))
    accepted(count,used,Group(keep,drops,rest))==Flag(false,accepted(count,used,rest))
  }.ensuring((r: Boolean)=>r)
  def aJoinKeepsItsLeftItems(a: Ids, b: Ids, x: BigInt): Boolean = {
    require(has(a,x))
    (a match {
      case Id(n,r) if n!=x=>aJoinKeepsItsLeftItems(r,b,x)
      case _=>true
    }) && has(join(a,b),x)
  }.ensuring((r: Boolean)=>r)
  def aSharedItemMakesTwoListsMeet(a: Ids, b: Ids, x: BigInt): Boolean = {
    require(has(a,x) && has(b,x))
    (a match {
      case Id(n,r) if n!=x=>aSharedItemMakesTwoListsMeet(r,b,x)
      case _=>true
    }) && meets(a,b)
  }.ensuring((r: Boolean)=>r)
  def anAcceptedGroupTakesEveryItemItNames(count: BigInt, used: Ids, keep: BigInt, drops: Ids, x: BigInt): Boolean = {
    require(groupOk(count,used,keep,drops) && (x==keep || has(drops,x)))
    (if(x!=keep) aJoinKeepsItsLeftItems(drops,used,x) else true) && has(claimed(count,used,keep,drops),x)
  }.ensuring((r: Boolean)=>r)
  /** An item occurs in at most one accepted group: a later group that names an item an accepted one took is rejected. */
  def aLaterGroupThatReusesAnItemIsRejected(count: BigInt, used: Ids, k1: BigInt, d1: Ids, k2: BigInt, d2: Ids, rest: Groups, x: BigInt): Boolean = {
    require(groupOk(count,used,k1,d1) && (x==k1 || has(d1,x)) && (x==k2 || has(d2,x)))
    val taken=claimed(count,used,k1,d1)
    anAcceptedGroupTakesEveryItemItNames(count,used,k1,d1,x) &&
    (if(x!=k2) aSharedItemMakesTwoListsMeet(d2,taken,x) else true) &&
    (accepted(count,used,Group(k1,d1,Group(k2,d2,rest))) match {
      case Flag(true,Flag(false,_))=>true
      case _=>false
    })
  }.ensuring((r: Boolean)=>r)

  // ---- merging the items of a field book: which items are left out ----
  def anItemIsLeftOutOnlyWhenItsKeeperIsPresent(s: Stand): Boolean = {
    require(leftOut(s))
    s.keeperHere
  }.ensuring((r: Boolean)=>r)
  def anItemWhoseKeeperIsDroppedStays(s: Stand): Boolean = {
    require(s.keeperDropped)
    !leftOut(s)
  }.ensuring((r: Boolean)=>r)
  def aKeeperIsNeverLeftOut(s: Stand): Boolean = {
    require(s.keeper)
    !leftOut(s)
  }.ensuring((r: Boolean)=>r)
  def anItemOutsideEveryGroupStays(s: Stand): Boolean = {
    require(!s.drop)
    !leftOut(s)
  }.ensuring((r: Boolean)=>r)
  def aDropWhoseKeeperStaysIsLeftOut(s: Stand): Boolean = {
    require(s.drop && !s.keeper && s.keeperHere && !s.keeperDropped)
    leftOut(s)
  }.ensuring((r: Boolean)=>r)
  /** The merged section is read off one verdict per existing item, so it cannot gain an item. */
  def theMergedSectionHasOneVerdictPerItem(s: Shelf): Boolean = {
    (s match {
      case Stands(_,t)=>theMergedSectionHasOneVerdictPerItem(t)
      case _=>true
    }) && flagSize(keeps(s))==shelfSize(s)
  }.ensuring((r: Boolean)=>r)
  def withoutGroupsEverySectionIsUnchanged(s: Shelf): Boolean = {
    require(noDrops(s))
    (s match {
      case Stands(_,t)=>withoutGroupsEverySectionIsUnchanged(t)
      case _=>true
    }) && allOn(keeps(s))
  }.ensuring((r: Boolean)=>r)

  // ---- merging the items of a field book: when ----
  def aMergeIsNeverDueBeforeTheGoalIsMet(met: Criteria, lessons: Criteria, hasMerge: Boolean, busy: Boolean, waitOver: Boolean): Boolean = {
    require(!allMet(met))
    !mergeDue(met,lessons,hasMerge,busy,waitOver)
  }.ensuring((r: Boolean)=>r)
  def aMergeIsNeverDueWithoutAGoal(lessons: Criteria, hasMerge: Boolean, busy: Boolean, waitOver: Boolean): Boolean = {
    !mergeDue(End(),lessons,hasMerge,busy,waitOver)
  }.ensuring((r: Boolean)=>r)
  def aMergeIsNeverDueBeforeEveryLessonsFileExists(met: Criteria, lessons: Criteria, hasMerge: Boolean, busy: Boolean, waitOver: Boolean): Boolean = {
    require(!allMet(lessons))
    !mergeDue(met,lessons,hasMerge,busy,waitOver)
  }.ensuring((r: Boolean)=>r)
  def aMergeIsNeverDueTwice(met: Criteria, lessons: Criteria, busy: Boolean, waitOver: Boolean): Boolean = {
    !mergeDue(met,lessons,true,busy,waitOver)
  }.ensuring((r: Boolean)=>r)
  def aMergeNeverStartsWhileTheLearnerIsServed(met: Criteria, lessons: Criteria, hasMerge: Boolean, waitOver: Boolean): Boolean = {
    !mergeDue(met,lessons,hasMerge,true,waitOver)
  }.ensuring((r: Boolean)=>r)
  def aMergeWaitsOutItsBackoff(met: Criteria, lessons: Criteria, hasMerge: Boolean, busy: Boolean): Boolean = {
    !mergeDue(met,lessons,hasMerge,busy,false)
  }.ensuring((r: Boolean)=>r)
  def aMergeIsDueOnceEverythingHolds(met: Criteria, lessons: Criteria): Boolean = {
    require(met!=End() && allMet(met) && allMet(lessons))
    mergeDue(met,lessons,false,false,true)
  }.ensuring((r: Boolean)=>r)
  def aBookWithFewerThanTwoItemsInEverySectionAsksNothing(lessons: BigInt, errors: BigInt, terms: BigInt): Boolean = {
    require(lessons<2 && errors<2 && terms<2)
    !worthAsking(lessons,errors,terms)
  }.ensuring((r: Boolean)=>r)
  def aSectionWithTwoItemsIsWorthAsking(lessons: BigInt, errors: BigInt, terms: BigInt): Boolean = {
    require(lessons>=2 || errors>=2 || terms>=2)
    worthAsking(lessons,errors,terms)
  }.ensuring((r: Boolean)=>r)
}
