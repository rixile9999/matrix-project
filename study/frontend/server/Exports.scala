package study

import scala.scalajs.js
import scala.scalajs.js.annotation.JSExportTopLevel
import Server.*

/** Thin JavaScript facade over the verified server rules: converts plain JS values to the ADTs and back, decides nothing.
  * Unknown strings throw instead of being guessed. */
object Exports {
  @js.native trait VerdictFacts extends js.Object {
    val exitZero: Boolean = js.native
    val passLines: Int = js.native
    val failLines: Int = js.native
    val hasSummary: Boolean = js.native
    val passed: String = js.native
    val total: String = js.native
    val isScala: Boolean = js.native
    val errAnswer: Boolean = js.native
    val errTests: Boolean = js.native
    val verified: Boolean = js.native
  }
  @js.native trait RecordFacts extends js.Object {
    val review: String = js.native
    val logged: Boolean = js.native
    val hasTests: Boolean = js.native
    val run: String = js.native
  }
  @js.native trait TestsFacts extends js.Object {
    val scalaFile: Boolean = js.native
    val pythonFile: Boolean = js.native
    val keyScala: Boolean = js.native
    val keyPython: Boolean = js.native
    val proposal: Boolean = js.native
  }
  @js.native trait SubmitInput extends js.Object {
    val sameId: Boolean = js.native
    val sameBody: Boolean = js.native
    val latestSame: Boolean = js.native
    val unchanged: Boolean = js.native
    val logged: Boolean = js.native
  }
  @js.native trait RouteFacts extends js.Object {
    val hasSubproblem: Boolean = js.native
    val hasFact: Boolean = js.native
  }

  @js.native trait StandingFacts extends js.Object {
    val met: js.Array[Boolean] = js.native
    val passed: Boolean = js.native
    val child: Boolean = js.native
    val proposal: Boolean = js.native
  }
  @js.native trait PublishFacts extends js.Object {
    val requested: Boolean = js.native
    val screened: Boolean = js.native
    val solutionPassed: Boolean = js.native
    val stubFailed: Boolean = js.native
  }

  @js.native trait AgentInput extends js.Object {
    val providerKnown: Boolean = js.native
    val modelGiven: Boolean = js.native
    val modelListed: Boolean = js.native
    val effortGiven: Boolean = js.native
    val effortSupported: Boolean = js.native
  }

  @js.native trait ItemFacts extends js.Object {
    val kind: String = js.native
    val unsolvedAnswer: Boolean = js.native
    val code: Boolean = js.native
    val screened: Boolean = js.native
    val checked: Int = js.native
    val ran: Boolean = js.native
    val compiled: Boolean = js.native
    val held: Int = js.native
    val recorded: js.UndefOr[Boolean] = js.native
  }
  @js.native trait LessonFacts extends js.Object {
    val passed: Boolean = js.native
    val root: Boolean = js.native
    val hasLessons: Boolean = js.native
  }
  @js.native trait ProgressFacts extends js.Object {
    val worked: Boolean = js.native
    val passed: Boolean = js.native
  }

  private def count(c: Counts, pick: Known => BigInt): js.Any = c match {
    case k: Known=>pick(k).toString.toDouble
    case _=>null
  }
  private def reviewOf(name: String): Review = name match {
    case "none"=>NoReview()
    case "own"=>OwnVerdict()
    case "own-other"=>OwnOther()
    case "foreign"=>Foreign()
    case other=>throw new IllegalArgumentException("unknown review state: "+other)
  }
  private def runOf(name: String): Run = name match {
    case "not-run"=>NotRun()
    case "pass"=>Ran(Pass(NoCounts()))
    case "fail"=>Ran(Fail(NoCounts()))
    case "unavailable"=>Ran(Unavailable(NoResults()))
    case other=>throw new IllegalArgumentException("unknown run outcome: "+other)
  }

  /** {verdict: 'pass'|'fail'|'unavailable', passed, total (number|null), reason: ''|'inconsistent'|'no-results'} */
  @JSExportTopLevel("gradeVerdict")
  def gradeVerdict(f: VerdictFacts): js.Object = {
    val facts=Facts(f.exitZero,BigInt(f.passLines),BigInt(f.failLines),f.hasSummary,BigInt(f.passed),BigInt(f.total),f.isScala,f.errAnswer,f.errTests,f.verified)
    verdict(facts) match {
      case Pass(c)=>js.Dynamic.literal(verdict="pass",passed=count(c,_.passed),total=count(c,_.total),reason="")
      case Fail(c)=>js.Dynamic.literal(verdict="fail",passed=count(c,_.passed),total=count(c,_.total),reason="")
      case Unavailable(Inconsistent())=>js.Dynamic.literal(verdict="unavailable",passed=null,total=null,reason="inconsistent")
      case Unavailable(NoResults())=>js.Dynamic.literal(verdict="unavailable",passed=null,total=null,reason="no-results")
    }
  }

  /** review: 'none'|'own'|'own-other'|'foreign'; run: 'not-run'|'pass'|'fail'|'unavailable'. */
  @JSExportTopLevel("needsRun")
  def needsRunOf(review: String, hasTests: Boolean): Boolean = needsRun(reviewOf(review),hasTests)

  /** {writeReview, appendLog, show: 'existing'|'outcome'|'unavailable'|'nothing'} */
  @JSExportTopLevel("reviewPlan")
  def reviewPlan(f: RecordFacts): js.Object = {
    val r=record(reviewOf(f.review),f.logged,f.hasTests,runOf(f.run))
    val show=r.show match {
      case ShowExisting()=>"existing"
      case ShowOutcome()=>"outcome"
      case ShowUnavailable()=>"unavailable"
      case ShowNothing()=>"nothing"
    }
    js.Dynamic.literal(writeReview=r.writeReview,appendLog=r.appendLog,show=show)
  }

  /** 'scala' | 'python' | 'none' */
  @JSExportTopLevel("chooseTests")
  def chooseTestsOf(f: TestsFacts): String = chooseTests(f.scalaFile,f.pythonFile,f.keyScala,f.keyPython,f.proposal) match {
    case ScalaTests()=>"scala"
    case PythonTests()=>"python"
    case NoTests()=>"none"
  }

  /** {conflict, writeFile, appendAnswered, repeated} */
  @JSExportTopLevel("submitPlan")
  def submitPlan(f: SubmitInput): js.Object = submit(SubmitFacts(f.sameId,f.sameBody,f.latestSame,f.unchanged,f.logged)) match {
    case Conflict()=>js.Dynamic.literal(conflict=true,writeFile=false,appendAnswered=false,repeated=false)
    case Proceed(w,a,r)=>js.Dynamic.literal(conflict=false,writeFile=w,appendAnswered=a,repeated=r)
  }

  /** 'descend' | 'fact' | 'reject' */
  @JSExportTopLevel("replyRoute")
  def replyRoute(f: RouteFacts): String = route(f.hasSubproblem,f.hasFact) match {
    case Descend()=>"descend"
    case FactReply()=>"fact"
    case Reject()=>"reject"
  }

  /** {status: ''|'in_progress'|'mastered', move: 'stay'|'return'|'advance'|'done', index: number (-1 unless advancing)} */
  @JSExportTopLevel("learningStanding")
  def learningStanding(f: StandingFacts): js.Object = {
    val criteria=f.met.toList.foldRight(End(): Criteria)((met,rest)=>Item(met,rest))
    val goal=goalOf(criteria)
    val status=goal match {
      case NoGoal()=>""
      case Pursuing(_)=>"in_progress"
      case Mastered()=>"mastered"
    }
    nextStep(f.passed,f.child,f.proposal,goal) match {
      case Stay()=>js.Dynamic.literal(status=status,move="stay",index= -1)
      case Return()=>js.Dynamic.literal(status=status,move="return",index= -1)
      case Advance(k)=>js.Dynamic.literal(status=status,move="advance",index=k.toString.toDouble)
      case Done()=>js.Dynamic.literal(status=status,move="done",index= -1)
    }
  }

  @JSExportTopLevel("publishesChild")
  def publishesChild(f: PublishFacts): Boolean = publishChild(f.requested,f.screened,f.solutionPassed,f.stubFailed)

  /** Whether a request's provider, model and effort may reach a coach process. */
  @JSExportTopLevel("acceptsAgent")
  def acceptsAgentOf(f: AgentInput): Boolean = acceptsAgent(AgentFacts(f.providerKnown,f.modelGiven,f.modelListed,f.effortGiven,f.effortSupported))

  private def generatedOf(f: ItemFacts): Generated = Generated(f.unsolvedAnswer,f.code,f.screened,BigInt(f.checked),f.ran,f.compiled,BigInt(f.held))

  private def itemOf(f: ItemFacts): NoteItem = f.kind match {
    case "executed"=>Executed()
    case "logged"=>Logged()
    case "generated"=>generatedOf(f)
    case "taught"=>Taught(f.recorded.getOrElse(throw new IllegalArgumentException("a taught item needs 'recorded'")),generatedOf(f))
    case other=>throw new IllegalArgumentException("unknown note item: "+other)
  }

  /** kind: 'executed'|'logged'|'generated'|'taught' (a taught item also needs `recorded`). Returns 'canonical' | 'pending' | 'nowhere'. */
  @JSExportTopLevel("noteHome")
  def noteHome(f: ItemFacts): String = place(itemOf(f)) match {
    case Canonical()=>"canonical"
    case Pending()=>"pending"
    case Nowhere()=>"nowhere"
  }

  /** Whether a generated example may be executed at all (before it is). */
  @JSExportTopLevel("exampleMayRun")
  def exampleMayRun(f: ItemFacts): Boolean = itemOf(f) match {
    case g: Generated=>mayRun(g)
    case t: Taught=>mayRunTaught(t)
    case _=>false
  }

  /** Whether the problem's lessons are to be written now. */
  @JSExportTopLevel("lessonsAreDue")
  def lessonsAreDue(f: LessonFacts): Boolean = lessonsDue(f.passed,f.root,f.hasLessons)

  private def eventOf(kind: String): Event = kind match {
    case "submitted"=>Submitted()
    case "judged"=>Judged()
    case "asked"=>Asked()
    case "example"=>ExampleSaved()
    case "drilled"=>Drilled()
    case "recalled"=>Recalled()
    case "session-ended"=>SessionEnded()
    case "lessons"=>LessonsWritten()
    case other=>throw new IllegalArgumentException("unknown note event: "+other)
  }

  /** kind: 'submitted'|'judged'|'asked'|'example'|'drilled'|'recalled'|'session-ended'|'lessons'. Returns 'none'|'line'|'progress'|'lessons'. */
  @JSExportTopLevel("noteEntry")
  def noteEntry(kind: String): String = entryFor(eventOf(kind)) match {
    case NoEntry()=>"none"
    case CompactLine()=>"line"
    case ProgressLines()=>"progress"
    case LessonsBlock()=>"lessons"
  }

  /** Whether a problem worked on that day is listed as still in progress. */
  @JSExportTopLevel("progressListed")
  def progressListed(f: ProgressFacts): Boolean = progressLine(f.worked,f.passed)
}
