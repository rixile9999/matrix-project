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

  // ---- what an event adds to the day's note ----
  def aSubmissionVerdictQuestionOrExampleHasNoEntryOfItsOwn(e: Event): Boolean = {
    require(e==Submitted() || e==Judged() || e==Asked() || e==ExampleSaved())
    entryFor(e)==NoEntry()
  }.ensuring((r: Boolean)=>r)
  def aDrillOrRecallIsOneCompactLine(e: Event): Boolean = {
    require(e==Drilled() || e==Recalled())
    entryFor(e)==CompactLine()
  }.ensuring((r: Boolean)=>r)
  def theEndOfASessionListsTheUnfinished(): Boolean = {
    entryFor(SessionEnded())==ProgressLines()
  }.ensuring((r: Boolean)=>r)
  def writtenLessonsAreOneBlock(): Boolean = {
    entryFor(LessonsWritten())==LessonsBlock()
  }.ensuring((r: Boolean)=>r)
  def aSolvedProblemIsNeverListedAsInProgress(worked: Boolean): Boolean = {
    !progressLine(worked,true)
  }.ensuring((r: Boolean)=>r)
  def anUntouchedProblemIsNeverListedAsInProgress(passed: Boolean): Boolean = {
    !progressLine(false,passed)
  }.ensuring((r: Boolean)=>r)
  def aWorkedUnsolvedProblemIsListed(): Boolean = {
    progressLine(true,false)
  }.ensuring((r: Boolean)=>r)
}
