package study

/** Decision rules of the learning server. They run on plain facts: text parsing, files, processes and HTTP stay in JavaScript.
  * An append-only learner log cannot take a wrong write back, so what is written is decided here and proved in ServerLaws. */
object Server {
  // ---- grading verdict ----
  /** Facts read from one test run. Counts come from the output lines; `passed`/`total` are the last k/n summary line. */
  case class Facts(exitZero: Boolean, passLines: BigInt, failLines: BigInt, hasSummary: Boolean, passed: BigInt, total: BigInt,
                   isScala: Boolean, errAnswer: Boolean, errTests: Boolean, verified: Boolean)
  sealed abstract class Counts
  case class NoCounts() extends Counts
  case class Known(passed: BigInt, total: BigInt) extends Counts
  sealed abstract class Reason
  case class Inconsistent() extends Reason
  case class NoResults() extends Reason
  sealed abstract class Verdict
  case class Pass(counts: Counts) extends Verdict
  case class Fail(counts: Counts) extends Verdict
  case class Unavailable(reason: Reason) extends Verdict

  /** Counts read from text are never negative. */
  def valid(f: Facts): Boolean = f.passLines>=0 && f.failLines>=0 && f.passed>=0 && f.total>=0
  def counts(f: Facts): Counts =
    if(f.hasSummary)Known(f.passed,f.total)
    else if(f.passLines+f.failLines>0)Known(f.passLines,f.passLines+f.failLines)
    else NoCounts()
  def failedCase(f: Facts): Boolean = f.failLines>0
  def shortSummary(f: Facts): Boolean = f.hasSummary && f.passed<f.total
  /** A verified problem's tests compile against its reference answer, so an error inside them comes from the learner's interface. */
  def compileFault(f: Facts): Boolean = f.isScala && !f.exitZero && (f.errAnswer || (f.verified && f.errTests))
  def consistent(f: Facts): Boolean = !f.hasSummary || (f.passed==f.total && f.total>0)
  def verdict(f: Facts): Verdict =
    if(failedCase(f) || shortSummary(f) || compileFault(f))Fail(counts(f))
    else if(f.exitZero && consistent(f))Pass(counts(f))
    else Unavailable(if(f.exitZero)Inconsistent() else NoResults())

  // ---- what to record for a saved answer ----
  /** The review file beside an answer. `OwnVerdict`: our executed grading of this exact answer with a pass or fail verdict. */
  sealed abstract class Review
  case class NoReview() extends Review
  case class OwnVerdict() extends Review
  case class OwnOther() extends Review
  case class Foreign() extends Review
  /** `NotRun`: the tests were not run (a review exists, or there are no tests). */
  sealed abstract class Run
  case class NotRun() extends Run
  case class Ran(verdict: Verdict) extends Run
  sealed abstract class Show
  case class ShowExisting() extends Show
  case class ShowOutcome() extends Show
  case class ShowUnavailable() extends Show
  case class ShowNothing() extends Show
  case class Record(writeReview: Boolean, appendLog: Boolean, show: Show)

  def needsRun(review: Review, hasTests: Boolean): Boolean = review==NoReview() && hasTests
  def graded(run: Run): Boolean = run match {
    case Ran(Pass(_))=>true
    case Ran(Fail(_))=>true
    case _=>false
  }
  def record(review: Review, logged: Boolean, hasTests: Boolean, run: Run): Record =
    if(review!=NoReview())Record(false,review==OwnVerdict() && !logged,ShowExisting())
    else if(!hasTests)Record(false,false,ShowNothing())
    else if(graded(run))Record(true,!logged,ShowOutcome())
    else Record(false,false,ShowUnavailable())

  // ---- which tests file grades a problem ----
  sealed abstract class Tests
  case class NoTests() extends Tests
  case class ScalaTests() extends Tests
  case class PythonTests() extends Tests
  def chooseTests(scalaFile: Boolean, pythonFile: Boolean, keyScala: Boolean, keyPython: Boolean, proposal: Boolean): Tests =
    if(proposal)NoTests()
    else if(scalaFile && pythonFile)(if(keyScala)ScalaTests() else if(keyPython)PythonTests() else NoTests())
    else if(scalaFile)ScalaTests()
    else if(pythonFile)PythonTests()
    else NoTests()

  // ---- submit ----
  /** `sameId`: an answer file already carries this request id (`sameBody`: its body is the draft). `latestSame`: the latest answer is a
    * web answer with the draft's exact body; `unchanged`: the problem is as it was then (or that answer recorded none). `logged`: an
    * `answered` line with this request id exists. */
  case class SubmitFacts(sameId: Boolean, sameBody: Boolean, latestSame: Boolean, unchanged: Boolean, logged: Boolean)
  sealed abstract class Plan
  case class Conflict() extends Plan
  case class Proceed(writeFile: Boolean, appendAnswered: Boolean, repeated: Boolean) extends Plan
  def repeat(f: SubmitFacts): Boolean = f.latestSame && f.unchanged
  def submit(f: SubmitFacts): Plan =
    if(f.sameId)(if(f.sameBody)Proceed(false,!f.logged,false) else Conflict())
    else if(repeat(f))Proceed(false,false,true)
    else Proceed(true,!f.logged,false)
  def writesFile(p: Plan): Boolean = p match {
    case Proceed(w,_,_)=>w
    case _=>false
  }
  def appendsAnswered(p: Plan): Boolean = p match {
    case Proceed(_,a,_)=>a
    case _=>false
  }
  def repeated(p: Plan): Boolean = p match {
    case Proceed(_,_,r)=>r
    case _=>false
  }

  // ---- "I don't know" reply to a subproblem request ----
  sealed abstract class Route
  case class Descend() extends Route
  case class FactReply() extends Route
  case class Reject() extends Route
  def route(hasSubproblem: Boolean, hasFact: Boolean): Route =
    if(hasSubproblem)Descend() else if(hasFact)FactReply() else Reject()

  // ---- learning goal: criteria bound to tested problems ----
  /** One entry per criterion, in the order they should be attempted: `met` is whether an executed passing run is on record for its problem. */
  sealed abstract class Criteria
  case class End() extends Criteria
  case class Item(met: Boolean, tail: Criteria) extends Criteria
  def size(c: Criteria): BigInt = {
    c match {
      case End()=>BigInt(0)
      case Item(_,t)=>1+size(t)
    }
  }.ensuring((n: BigInt)=>n>=0)
  def allMet(c: Criteria): Boolean = c match {
    case End()=>true
    case Item(m,t)=>m && allMet(t)
  }
  def nth(c: Criteria, k: BigInt): Boolean = c match {
    case End()=>false
    case Item(m,t)=>if(k<=0)m else nth(t,k-1)
  }
  def prefixMet(c: Criteria, k: BigInt): Boolean = c match {
    case End()=>true
    case Item(m,t)=>k<=0 || (m && prefixMet(t,k-1))
  }
  /** Index of the first criterion without a passing run. The `End` branch cannot be reached under the precondition. */
  def firstUnmet(c: Criteria): BigInt = {
    require(!allMet(c))
    c match {
      case End()=>BigInt(-1)
      case Item(m,t)=>if(m)1+firstUnmet(t) else BigInt(0)
    }
  }
  sealed abstract class Goal
  case class NoGoal() extends Goal
  case class Pursuing(next: BigInt) extends Goal
  case class Mastered() extends Goal
  def goalOf(c: Criteria): Goal = c match {
    case End()=>NoGoal()
    case _=>if(allMet(c))Mastered() else Pursuing(firstUnmet(c))
  }

  // ---- what comes next ----
  /** `passed`: an executed passing run of this very problem is on record. `child`: its parent problem exists. */
  sealed abstract class Move
  case class Stay() extends Move
  case class Return() extends Move
  case class Advance(index: BigInt) extends Move
  case class Done() extends Move
  def nextStep(passed: Boolean, child: Boolean, proposal: Boolean, goal: Goal): Move =
    if(proposal || !passed)Stay()
    else if(child)Return()
    else goal match {
      case Pursuing(k)=>Advance(k)
      case Mastered()=>Done()
      case NoGoal()=>Stay()
    }

  // ---- a smaller problem is published only if it can be graded ----
  /** `requested`: the learner asked and the problem can have a graded child. `screened`: every field passed the text check.
    * `solutionPassed`: the reference solution passed every generated case. `stubFailed`: a body-less stub failed them. */
  def publishChild(requested: Boolean, screened: Boolean, solutionPassed: Boolean, stubFailed: Boolean): Boolean =
    requested && screened && solutionPassed && stubFailed

  // ---- which model and effort a coach request may run with ----
  /** Facts about one request, read against the server's own catalogue. `modelListed`: the provider lists that model; `effortSupported`:
    * that listed model supports the effort. Both are false when the model or effort is not given. */
  case class AgentFacts(providerKnown: Boolean, modelGiven: Boolean, modelListed: Boolean, effortGiven: Boolean, effortSupported: Boolean)
  def modelOk(f: AgentFacts): Boolean = !f.modelGiven || f.modelListed
  def effortOk(f: AgentFacts): Boolean = !f.effortGiven || (f.modelGiven && f.effortSupported)
  def acceptsAgent(f: AgentFacts): Boolean = f.providerKnown && modelOk(f) && effortOk(f)

  // ---- where an item of the day's notes goes ----
  /** What an item is. `Executed`: a record of an executed result (the output of an executed grading). `Logged`: a fact the log records.
    * `Generated`: material a coach wrote. `unsolvedAnswer`: the problem is still unsolved and the item contains text of its answer.
    * `code`: it has an example to run. `screened`: that text passed the generated-code screen. `checked`: result comments that can be
    * checked. `ran`/`compiled`: it was run and its program compiled. `held`: how many of the checks held. */
  sealed abstract class NoteItem
  case class Executed() extends NoteItem
  case class Logged() extends NoteItem
  case class Generated(unsolvedAnswer: Boolean, code: Boolean, screened: Boolean, checked: BigInt, ran: Boolean, compiled: Boolean, held: BigInt) extends NoteItem
  /** A lesson, error or term the coach wrote from a passed problem. `example.unsolvedAnswer` means its example defines a name the problem
    * asks for (solved or not: a lesson never carries a problem's answer). `recorded`: an error's message occurs in a recorded executed
    * output (always true for a lesson or a term). */
  case class Taught(recorded: Boolean, example: Generated) extends NoteItem
  sealed abstract class Place
  case class Canonical() extends Place
  case class Pending() extends Place
  case class Nowhere() extends Place

  /** Only screened code with something to check, which is not an unsolved problem's answer, is ever executed. */
  def mayRun(g: Generated): Boolean = g.code && g.screened && g.checked>0 && !g.unsolvedAnswer
  /** Verified: it was executed, compiled, and every one of at least one checked result held. */
  def verified(g: Generated): Boolean = mayRun(g) && g.ran && g.compiled && g.held==g.checked
  /** A taught item is run only if it is recorded and its example may run. */
  def mayRunTaught(t: Taught): Boolean = t.recorded && mayRun(t.example)
  def place(i: NoteItem): Place = i match {
    case Executed()=>Canonical()
    case Logged()=>Canonical()
    case g: Generated=>if(g.unsolvedAnswer)Nowhere() else if(verified(g))Canonical() else Pending()
    case t: Taught=>if(t.example.unsolvedAnswer)Nowhere() else if(!t.recorded)Nowhere() else if(verified(t.example))Canonical() else Pending()
  }

  // ---- the lessons of a passed problem ----
  /** `passed`: an executed passing run of this problem is on record. `root`: not a child, not a proposal. `hasLessons`: its lessons file
    * exists or a job on it is already waiting. */
  def lessonsDue(passed: Boolean, root: Boolean, hasLessons: Boolean): Boolean = passed && root && !hasLessons

  /** The lessons job starts only when it is due, nothing learner-facing is in flight and its wait after a failure is over. */
  def lessonsStart(due: Boolean, busy: Boolean, waitOver: Boolean): Boolean = due && !busy && waitOver

  // ---- what an event adds to the day's note ----
  /** `SessionEnded` is an old record that is no longer written; it adds nothing. `DayClosed` is the first poll after a day is over. */
  sealed abstract class Event
  case class Submitted() extends Event
  case class Judged() extends Event
  case class Asked() extends Event
  case class ExampleSaved() extends Event
  case class Drilled() extends Event
  case class Recalled() extends Event
  case class SessionEnded() extends Event
  case class DayClosed() extends Event
  case class LessonsWritten() extends Event
  sealed abstract class Entry
  case class NoEntry() extends Entry
  case class CompactLine() extends Entry
  case class ProgressLines() extends Entry
  case class LessonsBlock() extends Entry
  def entryFor(e: Event): Entry = e match {
    case Drilled()=>CompactLine()
    case Recalled()=>CompactLine()
    case DayClosed()=>ProgressLines()
    case LessonsWritten()=>LessonsBlock()
    case _=>NoEntry()
  }
  /** Days are whole numbers. On day `day` a problem worked on that day is listed as still in progress while no executed pass is on record
    * for it on or before that day; `passDay` is the day of its first pass (read only when `hasPass`). Today is never closed. */
  def progressLine(today: BigInt, day: BigInt, worked: Boolean, hasPass: Boolean, passDay: BigInt): Boolean =
    day<today && worked && !(hasPass && passDay<=day)

  // ---- uploading a local file to Notion ----
  /** `content` and `sent` identify the local content and the content last uploaded. Due once Notion is configured, the content differs,
    * it has stayed unchanged for the settle time and the wait after a failure is over. */
  def uploadDue(configured: Boolean, content: String, sent: String, settled: Boolean, waitOver: Boolean): Boolean =
    configured && content!=sent && settled && waitOver

  // ---- what the note line shows ----
  /** `paused`: processing stopped on an error. `writing`: lessons or a note are being written or wait to be. `uploading`: an upload is
    * in flight or queued. `failed`: an item failed and waits. `unconfigured`: an item waits for Notion and Notion is not configured. */
  case class StatusFacts(paused: Boolean, writing: Boolean, uploading: Boolean, failed: Boolean, unconfigured: Boolean)
  sealed abstract class Shown
  case class Idle() extends Shown
  case class Working() extends Shown
  case class Uploading() extends Shown
  case class Retrying() extends Shown
  case class Unconfigured() extends Shown
  case class Paused() extends Shown
  def shown(f: StatusFacts): Shown =
    if(f.paused)Paused()
    else if(f.writing)Working()
    else if(f.uploading)Uploading()
    else if(f.failed)Retrying()
    else if(f.unconfigured)Unconfigured()
    else Idle()

  // ---- merging the items of a field book that state the same rule ----
  /** What the coach may do is choose among existing items: it names them by number (1-based, in book order, per section) and the
    * server maps the numbers to keys. A number that names no item of the section (a reference into another section, a word that is
    * no number) reaches these rules as 0. No text of the coach reaches the book. */
  sealed abstract class Ids
  case class NoIds() extends Ids
  case class Id(n: BigInt, rest: Ids) extends Ids
  def has(l: Ids, x: BigInt): Boolean = l match {
    case NoIds()=>false
    case Id(n,r)=>n==x || has(r,x)
  }
  def within(l: Ids, count: BigInt): Boolean = l match {
    case NoIds()=>true
    case Id(n,r)=>n>=1 && n<=count && within(r,count)
  }
  def repeats(l: Ids): Boolean = l match {
    case NoIds()=>false
    case Id(n,r)=>has(r,n) || repeats(r)
  }
  def meets(a: Ids, b: Ids): Boolean = a match {
    case NoIds()=>false
    case Id(n,r)=>has(b,n) || meets(r,b)
  }
  def join(a: Ids, b: Ids): Ids = a match {
    case NoIds()=>b
    case Id(n,r)=>Id(n,join(r,b))
  }
  /** `count`: how many items the section has. `used`: the items of the groups accepted before. */
  def groupOk(count: BigInt, used: Ids, keep: BigInt, drops: Ids): Boolean =
    drops!=NoIds() && keep>=1 && keep<=count && within(drops,count) && !has(drops,keep) && !repeats(drops) && !has(used,keep) && !meets(drops,used)
  /** The items taken after one more group: an accepted group takes every item it names, a rejected one takes nothing. */
  def claimed(count: BigInt, used: Ids, keep: BigInt, drops: Ids): Ids =
    if(groupOk(count,used,keep,drops))Id(keep,join(drops,used)) else used
  sealed abstract class Groups
  case class NoGroups() extends Groups
  case class Group(keep: BigInt, drops: Ids, rest: Groups) extends Groups
  sealed abstract class Flags
  case class NoFlags() extends Flags
  case class Flag(on: Boolean, rest: Flags) extends Flags
  /** One verdict per proposed group, in order. */
  def accepted(count: BigInt, used: Ids, g: Groups): Flags = g match {
    case NoGroups()=>NoFlags()
    case Group(k,d,r)=>Flag(groupOk(count,used,k,d),accepted(count,claimed(count,used,k,d),r))
  }

  /** Facts about one item of the book, read against the stored groups (keys, not numbers). `drop`: a group lists it as a drop. `keeper`: a
    * group names it as keeper. `keeperHere`: the keeper of its group is in the book. `keeperDropped`: that keeper is itself listed as a drop. */
  case class Stand(drop: Boolean, keeper: Boolean, keeperHere: Boolean, keeperDropped: Boolean)
  def leftOut(s: Stand): Boolean = s.drop && !s.keeper && s.keeperHere && !s.keeperDropped
  sealed abstract class Shelf
  case class NoStands() extends Shelf
  case class Stands(s: Stand, rest: Shelf) extends Shelf
  /** One verdict per item of a section, in book order: `true` stays, `false` is left out. */
  def keeps(s: Shelf): Flags = s match {
    case NoStands()=>NoFlags()
    case Stands(h,t)=>Flag(!leftOut(h),keeps(t))
  }
  def shelfSize(s: Shelf): BigInt = {
    s match {
      case NoStands()=>BigInt(0)
      case Stands(_,t)=>1+shelfSize(t)
    }
  }.ensuring((n: BigInt)=>n>=0)
  def flagSize(f: Flags): BigInt = {
    f match {
      case NoFlags()=>BigInt(0)
      case Flag(_,t)=>1+flagSize(t)
    }
  }.ensuring((n: BigInt)=>n>=0)
  def allOn(f: Flags): Boolean = f match {
    case NoFlags()=>true
    case Flag(on,t)=>on && allOn(t)
  }
  def noDrops(s: Shelf): Boolean = s match {
    case NoStands()=>true
    case Stands(h,t)=> !h.drop && noDrops(t)
  }

  // ---- when the merge of a field's book is due, and whether it needs the coach ----
  /** `met`: per criterion of the field's goal, an executed pass of its problem is on record. `lessons`: per criterion, its lessons file
    * exists. `hasMerge`: the merge file exists. Due once the goal is complete, every lessons file is there, nothing is merged yet, nothing
    * learner-facing is in flight and the wait after a failure is over. */
  def mergeDue(met: Criteria, lessons: Criteria, hasMerge: Boolean, busy: Boolean, waitOver: Boolean): Boolean =
    met!=End() && allMet(met) && allMet(lessons) && !hasMerge && !busy && waitOver
  /** A section needs a second item before two of its items can say the same. */
  def askable(count: BigInt): Boolean = count>=2
  def worthAsking(lessons: BigInt, errors: BigInt, terms: BigInt): Boolean = askable(lessons) || askable(errors) || askable(terms)
}
