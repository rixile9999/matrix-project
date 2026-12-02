package study

/** Runtime domain model: the very same source is verified on the JVM and linked by Scala.js. */
object Core {
  sealed abstract class Stage
  case class Unseen() extends Stage     // new, never shown
  case class MustShow() extends Stage   // missed: shown next
  case class Waiting() extends Stage    // waits to be asked
  case class Learned() extends Stage    // enough correct answers
  case class Card(id: BigInt, group: BigInt, target: BigInt, correct: BigInt, stage: Stage,
                  lag: BigInt, ready: BigInt, shown: BigInt, lines: BigInt = 1)
  sealed abstract class Deck
  case class Empty() extends Deck
  case class More(card: Card, tail: Deck) extends Deck
  // `judge` is who gave the first verdict; `changed` says the final verdict differs from it.
  case class Attempt(serial: BigInt, card: BigInt, ok: Boolean, judge: Int, answer: String, ms: BigInt,
                     shown: BigInt, reason: String, changed: Boolean)
  sealed abstract class History
  case class End() extends History
  case class Entry(attempt: Attempt, tail: History) extends History
  // Phases: ready, show (timed), review (after an incorrect verdict; `pick` is the verdict chosen there, false = incorrect),
  //         test, grading, self-judge, complete, saving, save failed, done.
  sealed abstract class Phase
  case class Ready() extends Phase
  case class Showing() extends Phase
  case class Reviewing(pick: Boolean) extends Phase
  case class Answering() extends Phase
  case class Grading() extends Phase
  case class SelfJudging() extends Phase
  case class Complete() extends Phase
  case class Saving() extends Phase
  case class SaveFailed() extends Phase
  case class Done() extends Phase
  def isReviewing(p: Phase): Boolean = p match { case Reviewing(_) => true; case _ => false }
  def activePhase(p: Phase): Boolean = p == Showing() || isReviewing(p) || p == Answering() || p == Grading() || p == SelfJudging()
  case class Base(deck: Deck, phase: Phase, active: BigInt, tick: BigInt, serial: BigInt,
                  lastGroup: BigInt, reviewRun: BigInt, history: History, since: BigInt,
                  answer: String, elapsed: BigInt, speed: BigInt)
  sealed abstract class Undo
  case class NoUndo() extends Undo
  case class CanUndo(before: Base, original: Boolean, reason: String, finalOk: Boolean, judge: Int) extends Undo
  case class State(base: Base, undo: Undo)

  sealed abstract class Keys
  case class NoKeys() extends Keys
  case class Key(id: BigInt, tail: Keys) extends Keys
  def keys(d: Deck): Keys = d match { case Empty() => NoKeys(); case More(c,t) => Key(c.id,keys(t)) }
  def updatesOnly(before: Deck, after: Deck, id: BigInt): Boolean = (before, after) match {
    case (Empty(), Empty()) => true
    case (More(a,t), More(b,u)) => a.id == b.id && (a.id == id || a == b) && updatesOnly(t,u,id)
    case _ => false
  }
  def headSerial(h: History): BigInt = h match { case End() => BigInt(0); case Entry(a,_) => a.serial }
  def lastCard(h: History): BigInt = h match { case End() => BigInt(-1); case Entry(a,_) => a.card }

  def cardValid(c: Card): Boolean = c.id >= 0 && c.group >= 0 &&
    (c.target == 1 || c.target == 3) && c.correct >= 0 && c.correct <= c.target &&
    ((c.stage == Learned()) == (c.correct == c.target)) &&
    (c.stage != Unseen() || (c.target == 3 && c.correct == 0)) &&
    c.lines >= 1 && c.lag >= 1 && c.lag <= 4 && c.ready >= 0 && c.shown >= 0

  def deckValid(d: Deck): Boolean = d match {
    case Empty() => true
    case More(c, t) => cardValid(c) && deckValid(t)
  }
  def contains(d: Deck, id: BigInt): Boolean = d match {
    case Empty() => false
    case More(c, t) => c.id == id || contains(t, id)
  }
  def sameKeysContain(a: Deck, b: Deck, id: BigInt): Boolean = {
    require(keys(a) == keys(b))
    (a,b) match {
      case (More(_,tail),More(_,other)) => sameKeysContain(tail,other,id)
      case _ => true
    }
    contains(a,id) == contains(b,id)
  }.ensuring((result: Boolean) => result)

  def get(d: Deck, id: BigInt): Card = {
    require(deckValid(d) && contains(d, id))
    d match {
      case Empty() => assert(false); Card(0, 0, 1, 0, Waiting(), 1, 0, 0)
      case More(c, t) => if (c.id == id) c else get(t, id)
    }
  }.ensuring(c => cardValid(c) && c.id == id)

  def replace(d: Deck, c: Card): Deck = {
    require(deckValid(d) && cardValid(c))
    d match {
      case Empty() => Empty()
      case More(h, t) => More(if (h.id == c.id) c else h, replace(t, c))
    }
  }.ensuring(r => deckValid(r) && keys(r) == keys(d) && updatesOnly(d,r,c.id))

  def count(h: History): BigInt = (h match {
    case End() => BigInt(0)
    case Entry(_, t) => 1 + count(t)
  }).ensuring(_ >= 0)

  def historyValid(h: History): Boolean = h match {
    case End() => true
    case Entry(a, t) => a.serial > headSerial(t) && a.serial > 0 && a.card >= 0 && a.ms >= 0 && a.shown >= 0 &&
      a.judge >= 0 && a.judge <= 2 && historyValid(t)
  }
  def baseValid(b: Base): Boolean = deckValid(b.deck) && historyValid(b.history) &&
    b.tick >= 0 && b.serial >= 0 && b.reviewRun >= 0 &&
    b.serial >= headSerial(b.history) && ((b.phase != Grading() && b.phase != SelfJudging()) || b.serial > headSerial(b.history)) &&
    b.since >= 0 && b.elapsed >= 0 && b.speed >= 3000 && b.speed <= 15000 &&
    (if (activePhase(b.phase)) contains(b.deck, b.active) else b.active == -1)

  // The review phase and its data belong together: there the verdict is open and incorrect, on the card on screen; a timed show has no such undo.
  def valid(s: State): Boolean = baseValid(s.base) && (s.undo match {
    case NoUndo() => !isReviewing(s.base.phase)
    case CanUndo(b, _, _, last, judge) => baseValid(b) && (b.phase == Grading() || b.phase == SelfJudging()) &&
      keys(s.base.deck) == keys(b.deck) && count(s.base.history) == count(b.history) + 1 && judge >= 0 && judge <= 2 &&
      (s.base.phase match {
        case Reviewing(_) => !last && b.active == s.base.active
        case Showing() => last || b.active != s.base.active
        case _ => true
      })
  })

  // Finder returns an existing key or -1. An exclusion is a preference, not a constraint.
  def find(d: Deck, stage: Stage, now: BigInt, dueOnly: Boolean, avoid: BigInt): BigInt = {
    require(deckValid(d))
    d match {
      case Empty() => BigInt(-1)
      case More(c, t) =>
        if (c.stage == stage && (!dueOnly || c.ready <= now) && c.group != avoid) c.id
        else find(t, stage, now, dueOnly, avoid)
    }
  }.ensuring(id => id == -1 || contains(d, id))

  def preferred(d: Deck, stage: Stage, now: BigInt, dueOnly: Boolean, avoid: BigInt): BigInt = {
    require(deckValid(d))
    val id = find(d, stage, now, dueOnly, avoid)
    if (id >= 0) id else find(d, stage, now, dueOnly, BigInt(-1))
  }.ensuring(id => id == -1 || contains(d, id))

  def hasStage(d: Deck, stage: Stage): Boolean = d match {
    case Empty() => false
    case More(c, t) => c.stage == stage || hasStage(t, stage)
  }
  def unfinished(d: Deck): Boolean = hasStage(d, Unseen()) || hasStage(d, MustShow()) || hasStage(d, Waiting())

  // The card of the stage that was asked longest ago (smallest `ready`, first in the deck on a tie), never the avoided one; or -1.
  def oldest(d: Deck, stage: Stage, avoid: BigInt): BigInt = {
    require(deckValid(d))
    d match {
      case Empty() => BigInt(-1)
      case More(c, t) =>
        val rest = oldest(t, stage, avoid)
        if (c.stage != stage || c.id == avoid) rest
        else if (rest == -1) c.id
        else if (c.ready <= get(t, rest).ready) c.id
        else rest
    }
  }.ensuring(id => id == -1 || (contains(d, id) && id != avoid))

  // Order: forced, a fresh card after two reviews, due, fresh; then, while something is unfinished, a filler (the learned card
  // asked longest ago), else the waiting card asked longest ago. The card just answered is passed over unless it is the only one.
  def choose(b: Base): BigInt = {
    require(baseValid(b))
    val forced = preferred(b.deck, MustShow(), b.tick, false, BigInt(-1))
    val due = preferred(b.deck, Waiting(), b.tick, true, b.lastGroup)
    val fresh = preferred(b.deck, Unseen(), b.tick, false, b.lastGroup)
    if (forced >= 0) forced
    else if (fresh >= 0 && b.reviewRun >= 2) fresh
    else if (due >= 0) due
    else if (fresh >= 0) fresh
    else if (!unfinished(b.deck)) BigInt(-1)
    else {
      val last = lastCard(b.history)
      val filler = oldest(b.deck, Learned(), last)
      if (filler >= 0) filler
      else {
        val waiting = oldest(b.deck, Waiting(), last)
        if (waiting >= 0) waiting else oldest(b.deck, Waiting(), BigInt(-1))
      }
    }
  }.ensuring(id => id == -1 || contains(b.deck, id))

  def advance(b: Base, at: BigInt): Base = {
    require(baseValid(b) && at >= 0)
    val id = choose(b)
    if (id == -1) b.copy(phase = Complete(), active = -1, since = at)
    else {
      val c = get(b.deck, id)
      val show = c.stage == Unseen() || c.stage == MustShow()
      b.copy(phase = if (show) Showing() else Answering(), active = id, since = at,
        reviewRun = if (c.stage == Unseen()) BigInt(0) else b.reviewRun)
    }
  }.ensuring(r => baseValid(r) && r.history == b.history && r.deck == b.deck && (r.phase == Showing() || r.phase == Answering() || r.phase == Complete()))

  def initial(d: Deck, speed: BigInt, at: BigInt): State = {
    require(deckValid(d) && speed >= 3000 && speed <= 15000 && at >= 0)
    State(advance(Base(d, Ready(), -1, 0, 0, -1, 0, End(), at, "", 0, speed), at), NoUndo())
  }.ensuring(r => valid(r) && keys(r.base.deck) == keys(d))

  def shownCard(c: Card, tick: BigInt, ms: BigInt): Card = {
    require(cardValid(c) && c.stage != Learned() && tick >= 0 && ms >= 0)
    c.copy(stage = Waiting(), ready = tick + c.lag, shown = ms)
  }.ensuring(cardValid)

  def shown(s: State, at: BigInt): State = {
    require(valid(s) && at >= 0)
    val b = s.base
    if (b.phase != Showing() && !isReviewing(b.phase)) s
    else {
      val c = get(b.deck, b.active)
      if (c.stage == Learned()) s
      else {
        val ms = if (at >= b.since) at - b.since else BigInt(0)
        val next = b.copy(deck = replace(b.deck, shownCard(c, b.tick + 1, ms)),
          phase = Ready(), active = -1, tick = b.tick + 1, lastGroup = c.group)
        State(advance(next, at), NoUndo())
      }
    }
  }.ensuring(r => valid(r) && keys(r.base.deck) == keys(s.base.deck))

  def submit(s: State, answer: String, at: BigInt): State = {
    require(valid(s) && at >= 0)
    val b = s.base
    if (b.phase != Answering()) s
    else State(b.copy(phase = Grading(), serial = b.serial + 1, answer = answer,
      elapsed = if (at >= b.since) at - b.since else BigInt(0)), NoUndo())
  }.ensuring(r => valid(r) && keys(r.base.deck) == keys(s.base.deck) && r.base.history == s.base.history &&
    (if(s.base.phase==Answering()) r.base.phase==Grading() && r.base.active==s.base.active &&
      r.base.serial==s.base.serial+1 && r.base.answer==answer else r==s))

  def scored(c: Card, ok: Boolean, tick: BigInt): Card = {
    require(cardValid(c) && tick >= 0)
    // A learned card is asked again as a filler: a hit only stamps when it was asked, a miss costs one credit and shows it next.
    if (c.correct == c.target) { if (ok) c.copy(ready = tick) else c.copy(correct = c.correct - 1, stage = MustShow(), lag = 1, shown = 0) }
    else if (!ok) c.copy(stage = MustShow(), lag = 1, shown = 0)
    else {
      val n = c.correct + 1
      val lag = if (n == 1) BigInt(2) else BigInt(4)
      c.copy(correct = n, stage = if (n == c.target) Learned() else Waiting(),
        lag = lag, ready = tick + lag, shown = 0)
    }
  }.ensuring(r => cardValid(r) && r.target == c.target && r.id == c.id && r.correct == (if (ok && c.correct < c.target) c.correct + 1 else if (!ok && c.correct == c.target) c.correct - 1 else c.correct) &&
    (r.stage == Learned()) == (r.correct == r.target))

  def recent(h: History, remaining: BigInt): BigInt = {
    require(remaining >= 0)
    if (remaining == 0) BigInt(0)
    else h match {
      case End() => BigInt(0)
      case Entry(a, t) => (if (a.ok) BigInt(1) else BigInt(0)) + recent(t, remaining - 1)
    }
  }.ensuring(r => r >= 0 && r <= remaining)

  def adapt(speed: BigInt, h: History): BigInt = {
    require(speed >= 3000 && speed <= 15000)
    val n = count(h)
    val window = if (n < 10) n else BigInt(10)
    val correct = recent(h, window)
    val raw = if (n >= 5 && n % 5 == 0) {
      if (correct * 10 >= window * 9) speed * 85 / 100
      else if (correct * 4 < window * 3) speed * 115 / 100 else speed
    } else speed
    if (raw < 3000) BigInt(3000) else if (raw > 15000) BigInt(15000) else raw
  }.ensuring(r => r >= 3000 && r <= 15000)

  def decide(b: Base, ok: Boolean, judge: Int, reason: String, changed: Boolean, at: BigInt): Base = {
    require(baseValid(b) && (b.phase == Grading() || b.phase == SelfJudging()) && judge >= 0 && judge <= 2 && at >= 0)
    val c = get(b.deck, b.active)
    val h = Entry(Attempt(b.serial, c.id, ok, judge, b.answer, b.elapsed, c.shown, reason, changed), b.history)
    val next = b.copy(deck = replace(b.deck, scored(c, ok, b.tick + 1)), phase = Ready(), active = -1,
      tick = b.tick + 1, reviewRun = b.reviewRun + (if (c.target == 1) BigInt(1) else BigInt(0)),
      lastGroup = c.group, history = h, speed = adapt(b.speed, h))
    // A miss is shown again at once, on the review screen of that card; a hit moves on to the next card.
    if (ok) advance(next, at)
    else {
      sameKeysContain(b.deck, next.deck, c.id)
      next.copy(phase = Reviewing(false), active = c.id, since = at)
    }
  }.ensuring(r => baseValid(r) && (if (ok) (r.phase == Showing() || r.phase == Answering() || r.phase == Complete())
      else (r.phase == Reviewing(false) && r.active == b.active)) && keys(r.deck) == keys(b.deck) && updatesOnly(b.deck,r.deck,b.active) && count(r.history) == count(b.history) + 1 &&
    (r.history match { case Entry(a,t) => t == b.history && a.serial == b.serial && a.card == b.active && a.ok == ok && a.judge == judge && a.answer == b.answer && a.changed == changed; case End() => false }))

  // Result kind: 0 false, 1 true, 2 unavailable. Judge: 0 normalized match, 1 agent, 2 self.
  def grade(s: State, serial: BigInt, result: Int, judge: Int, reason: String, at: BigInt): State = {
    require(valid(s) && at >= 0 && result >= 0 && result <= 2 && judge >= 0 && judge <= 1)
    val b = s.base
    if (b.phase != Grading() || b.serial != serial) s
    else if (result == 2) State(b.copy(phase = SelfJudging()), NoUndo())
    else {
      val ok = result == 1
      State(decide(b, ok, judge, reason, false, at), CanUndo(b, ok, reason, ok, judge))
    }
  }.ensuring(r => valid(r) && keys(r.base.deck) == keys(s.base.deck) && (if (s.base.phase != Grading() || s.base.serial != serial) r == s else if (result < 2) r.base.phase != Grading() else true))

  def selfJudge(s: State, ok: Boolean, at: BigInt): State = {
    require(valid(s) && at >= 0)
    if (s.base.phase != SelfJudging()) s
    else State(decide(s.base, ok, 2, "", false, at), CanUndo(s.base, ok, "", ok, 2))
  }.ensuring(r => valid(r) && keys(r.base.deck) == keys(s.base.deck))

  // The first interaction with the next card commits the preceding verdict.
  def commit(s: State): State = {
    require(valid(s) && !isReviewing(s.base.phase))
    State(s.base, NoUndo())
  }.ensuring(r => valid(r) && r.base == s.base && r.undo == NoUndo())

  // The serial of the attempt whose verdict is open.
  def heldSerial(s: State): BigInt = s.undo match { case CanUndo(before, _, _, _, _) => before.serial; case NoUndo() => BigInt(0) }

  def canCorrect(s: State, serial: BigInt, ok: Boolean): Boolean =
    (s.base.phase == Showing() || isReviewing(s.base.phase) || s.base.phase == Answering() || s.base.phase == Complete()) && (s.undo match {
      case CanUndo(before, _, _, last, _) => before.serial == serial && last != ok
      case NoUndo() => false
    })

  // Explicit verdict + attempt identity: duplicate or stale clicks cannot toggle another attempt.
  def correct(s: State, serial: BigInt, ok: Boolean, at: BigInt): State = {
    require(valid(s) && at >= 0)
    if (!canCorrect(s, serial, ok)) s
    else s.undo match {
      case NoUndo() => s
      case CanUndo(before, original, reason, _, judge) =>
        State(decide(before, ok, judge, reason, ok != original, at), CanUndo(before, original, reason, ok, judge))
    }
  }.ensuring(r => valid(r) && keys(r.base.deck) == keys(s.base.deck) && count(r.base.history) == count(s.base.history) &&
    !canCorrect(r, serial, ok) && (if (!canCorrect(s, serial, ok)) r == s else
      (s.undo match {
        case CanUndo(before, original, reason, _, judge) =>
          r.undo == CanUndo(before, original, reason, ok, judge) && (ok || r.base.phase == Reviewing(false)) && (!ok || !isReviewing(r.base.phase)) &&
          (r.base.history match {
            case Entry(a,t) => t == before.history && a.serial == serial && a.card == before.active && a.ok == ok && a.answer == before.answer && a.judge == judge && a.changed == (ok != original)
            case End() => false
          })
        case NoUndo() => false
      })))

  def quit(s: State, at: BigInt): State = {
    require(valid(s) && at >= 0)
    val b = s.base
    if (b.phase != Showing() && !isReviewing(b.phase) && b.phase != Answering() && b.phase != SelfJudging()) s
    else State(b.copy(phase = Complete(), active = -1, since = at), NoUndo())
  }.ensuring(r => valid(r) && keys(r.base.deck) == keys(s.base.deck) && r.base.history == s.base.history)

  def save(s: State): State = {
    require(valid(s))
    if (s.base.phase != Complete() && s.base.phase != SaveFailed()) s
    else State(s.base.copy(phase = if (count(s.base.history) == 0) Done() else Saving()), NoUndo())
  }.ensuring(r => valid(r) && keys(r.base.deck) == keys(s.base.deck) && r.base.history == s.base.history && (if (s.base.phase == Saving()) r == s else true))

  def saved(s: State, serial: BigInt, success: Boolean): State = {
    require(valid(s))
    if (s.base.phase != Saving() || s.base.serial != serial) s
    else State(s.base.copy(phase = if (success) Done() else SaveFailed()), NoUndo())
  }.ensuring(r => valid(r) && keys(r.base.deck) == keys(s.base.deck) && r.base.history == s.base.history)
}
