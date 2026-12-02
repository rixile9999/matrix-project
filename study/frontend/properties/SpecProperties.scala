package study
import Core.*
import Tea.*

// Properties of the drill session, stated from the rules R1-R8 and checked on generated reachable sessions.
// Version for the typed model: Stage is Unseen / MustShow / Waiting / Learned; the review screen is the phase Reviewing(pick);
// Showing() is only the timed show of a card. Tea.Run has no `pick`.
// Each property takes a reachable model and the clock at that moment. None: the rule says nothing about this state.
// Some(true): holds. Some(false): violated. An exception counts as a violation (no defensive code).
// A1-A5 (reachability facts) are properties of their own; the others do not assume them, except where a comment says so.
object SpecProperties {

  private def runOf(m: Model): Option[Run] = m.screen match { case Active(r) => Some(r); case _ => None }

  private def isReviewing(s: State): Boolean = s.base.phase match { case Reviewing(_) => true; case _ => false }
  private def pickOf(s: State): Option[Boolean] = s.base.phase match { case Reviewing(p) => Some(p); case _ => None }

  // The review screen is the phase. Gives the serial under review, read from the undo record.
  private def reviewSerial(s: State): Option[BigInt] = s.base.phase match {
    case Reviewing(_) => s.undo match { case CanUndo(b, _, _, _, _) => Some(b.serial); case NoUndo() => None }
    case _ => None
  }

  private def send(m: Model, a: Action, at: BigInt): Model = update(m, Ui(m.epoch, m.revision, a), at).model

  private def cardsOf(d: Deck): List[Card] = d match { case Empty() => Nil; case More(c, t) => c :: cardsOf(t) }

  // Some card other than `avoid` is in that stage (own helper; Core.hasOther no longer exists).
  private def hasOtherIn(d: Deck, stage: Stage, avoid: BigInt): Boolean = cardsOf(d).exists(c => c.id != avoid && c.stage == stage)

  private def onRun(m: Model)(f: Run => Option[Boolean]): Option[Boolean] = runOf(m).flatMap(f)
  private def onReview(m: Model)(f: (Run, BigInt) => Option[Boolean]): Option[Boolean] =
    runOf(m).flatMap(r => reviewSerial(r.state).flatMap(sr => f(r, sr)))

  val all: List[(String, (Tea.Model, BigInt) => Option[Boolean])] = List(

    // R1a: the review screen has no clock.
    // Must fail if: deadline returns a time limit (or anything but "none") on the review screen.
    ("reviewNoDeadline", (m, at) => onReview(m)((r, _) => Some(deadline(r) == BigInt(-1)))),

    // R1b: a deadline event arriving on the review screen changes nothing.
    // Must fail if: Expire on the review screen advances, times out the card, or even bumps the model / asks for an effect.
    ("expireOnReviewDoesNothing", (m, at) => onReview(m) { (_, _) =>
      val t = update(m, Ui(m.epoch, m.revision, Expire()), at)
      Some(t.model == m && t.effect == NothingToDo())
    }),

    // R2: choosing a verdict on the review screen (any number of times, either way) changes only the choice (the pick in the phase).
    // Must fail if: a pick touches anything but the pick (attempts, credit, stage, history, deck), the last pick does not win,
    // or a pick leaves the review screen.
    ("pickChangesOnlyThePick", (m, at) => onReview(m) { (r, sr) =>
      def withPick(ok: Boolean): State = r.state.copy(base = r.state.base.copy(phase = Reviewing(ok)))
      def step(mm: Model, ok: Boolean): Option[Model] = {
        val m1 = send(mm, Correct(sr, ok), at)
        runOf(m1).filter(r1 => r1.state == withPick(ok) && pickOf(r1.state) == Some(ok) && reviewSerial(r1.state) == Some(sr)).map(_ => m1)
      }
      val res = for {
        m1 <- step(m, true)
        m2 <- step(m1, false)
        m3 <- step(m2, false)
        _ <- step(m3, true)
      } yield true
      Some(res.isDefined)
    }),

    // R3: Continue on the review screen fixes the verdict to the pick, keeps the attempt count, touches no other attempt,
    // and the verdict can no longer be changed.
    // Must fail if: Continue ignores the pick, rewrites another attempt, adds/removes an attempt, or leaves the verdict changeable.
    ("continueFixesVerdictToPick", (m, at) => onReview(m) { (r, sr) =>
      (r.state.base.history, pickOf(r.state)) match {
        case (Entry(a, rest), Some(p)) =>
          val m2 = send(m, Continue(), at)
          Some(runOf(m2) match {
            case Some(r2) =>
              (r2.state.base.history match {
                case Entry(a2, rest2) =>
                  a2.ok == p && a2.serial == a.serial && a2.card == a.card && rest2 == rest &&
                    count(r2.state.base.history) == count(r.state.base.history)
                case End() => false
              }) && r2.state.undo == NoUndo() && !isReviewing(r2.state) &&
                correct(r2.state, sr, true, at) == r2.state && correct(r2.state, sr, false, at) == r2.state
            case None => false
          })
        case _ => Some(false)
      }
    }),

    // R3b: ending the session on the review screen applies the pick exactly as Continue does before the session ends.
    // The first EndSession may only ask (the review screen stays, pick untouched); the second one ends. Compared with Continue on the same model:
    // same history (so the newest attempt has ok == pick), no undo left, same credit on the answered card.
    // Must fail if: ending the session on the review screen drops the pick (keeps the standing verdict), leaves the verdict changeable,
    // or leaves the review screen in place.
    // None when the first EndSession already leaves the Active screen (the history is not visible then).
    ("endSessionAppliesPick", (m, at) => onReview(m) { (r, _) =>
      (r.state.base.history, pickOf(r.state), runOf(send(m, Continue(), at))) match {
        case (Entry(a, _), Some(p), Some(rc)) =>
          val m1 = send(m, EndSession(), at)
          runOf(m1) match {
            case None => None
            case Some(r1) =>
              val (endM, kept) =
                if (isReviewing(r1.state)) (runOf(send(m1, EndSession(), at)), pickOf(r1.state) == Some(p) && r1.state.base.history == r.state.base.history)
                else (Some(r1), true)
              endM match {
                case None => None
                case Some(re) =>
                  def credit(x: Run): Option[BigInt] = cardsOf(x.state.base.deck).find(_.id == a.card).map(_.correct)
                  Some(kept && !isReviewing(re.state) && re.state.undo == NoUndo() &&
                    re.state.base.history == rc.state.base.history &&
                    (re.state.base.history match { case Entry(a2, _) => a2.ok == p; case End() => false }) &&
                    credit(re) == credit(rc))
              }
          }
        case _ => None
      }
    }),

    // R4a: a changed verdict keeps who judged first; `changed` is true exactly when final differs from first.
    // Must fail if: a change sets judge to the learner/changer, sets `changed` on every change, or overwrites the first verdict.
    // Speaks about any state with a changeable verdict (review screen or right after an automatic advance).
    ("changedVerdictKeepsFirstJudge", (m, at) => onRun(m) { r =>
      val s = r.state
      (s.undo, s.base.history) match {
        case (CanUndo(b, o, _, fo, j), Entry(_, _)) if canCorrect(s, b.serial, !fo) =>
          val ok = !fo
          val s2 = correct(s, b.serial, ok, at)
          Some((s2.undo match {
            case CanUndo(_, o2, _, f2, j2) => o2 == o && j2 == j && f2 == ok
            case NoUndo() => false
          }) && (s2.base.history match {
            case Entry(a2, _) => a2.judge == j && a2.ok == ok && a2.changed == (ok != o)
            case End() => false
          }))
        case _ => None
      }
    }),

    // R4b: changing a verdict back makes the attempt identical to one never touched.
    // Must fail if: changing back leaves `changed` true or a different reason/judge/ok, or the change-back is refused.
    // Speaks about untouched attempts only (final == first verdict, not changed); A3 is a property of its own below.
    ("changingBackRestoresAttempt", (m, at) => onRun(m) { r =>
      val s = r.state
      (s.undo, s.base.history) match {
        case (CanUndo(b, o, _, fo, _), Entry(a, _)) if fo == o && !a.changed && a.ok == o && a.serial == b.serial && canCorrect(s, b.serial, !o) =>
          val s1 = correct(s, b.serial, !o, at)
          val s2 = correct(s1, b.serial, o, at)
          Some(canCorrect(s1, b.serial, o) && s2.base.history == s.base.history && (s2.undo match {
            case CanUndo(_, o2, _, f2, _) => o2 == o && f2 == o
            case NoUndo() => false
          }))
        case _ => None
      }
    }),

    // R5a: an incorrect verdict from the grading agent always leads to the review screen of that card, with the pick standing at "incorrect".
    // Must fail if: an incorrect agent verdict advances without a review screen, lands on another card/serial, or starts with the pick at "correct".
    ("agentIncorrectGoesToReview", (m, at) => onRun(m) { r =>
      r.state.base.phase match {
        case Grading() =>
          val serial = r.state.base.serial
          Some(Seq(0, 1).forall { judge =>
            val m2 = update(m, Graded(m.epoch, r.request, serial, 0, judge, "r"), at).model
            runOf(m2).exists(r2 => reviewSerial(r2.state) == Some(serial) && pickOf(r2.state) == Some(false) && r2.state.base.active == r.state.base.active)
          })
        case _ => None
      }
    }),

    // R5b: an incorrect first verdict from the learner always leads to the review screen of that card, with the pick at "incorrect".
    // Must fail if: a learner's "incorrect" is handled like a correct one, or no review screen follows.
    ("selfIncorrectGoesToReview", (m, at) => onRun(m) { r =>
      r.state.base.phase match {
        case SelfJudging() =>
          val m2 = send(m, Judge(false), at)
          Some(runOf(m2).exists(r2 => reviewSerial(r2.state) == Some(r.state.base.serial) && pickOf(r2.state) == Some(false) && r2.state.base.active == r.state.base.active))
        case _ => None
      }
    }),

    // R5c: changing a correct verdict to incorrect before the learner has done anything else leads to the review screen of that card.
    // Must fail if: the flip edits the attempt but leaves the learner on the next card.
    ("flipToIncorrectGoesToReview", (m, at) => onRun(m) { r =>
      r.state.undo match {
        case CanUndo(b, _, _, true, _) =>
          val m2 = send(m, Correct(b.serial, false), at)
          Some(runOf(m2).exists(r2 => reviewSerial(r2.state) == Some(b.serial) && pickOf(r2.state) == Some(false) && r2.state.base.active == b.active))
        case _ => None
      }
    }),

    // R5d (replaces the held-predicate comparison): the review phase and its data agree in both directions.
    // Reviewing <=> a changeable verdict standing at "incorrect" for the card on screen (CanUndo, finalOk false, before.active == active).
    // Must fail if: Reviewing is entered or kept for a correct verdict, or an incorrect changeable verdict of the card on screen is not on the review screen.
    ("reviewPhaseMatchesData", (m, at) => onRun(m) { r =>
      val s = r.state
      val data = s.undo match { case CanUndo(b, _, _, fo, _) => !fo && b.active == s.base.active; case NoUndo() => false }
      Some(isReviewing(s) == data)
    }),

    // R5e: the screen's verdict offer says "held" exactly on the review screen.
    // Must fail if: Verdict.held is true off the review screen or false on it (or the review screen offers no verdict).
    ("feedbackHeldOnReview", (m, at) => onRun(m) { r =>
      val rev = isReviewing(r.state)
      Some(feedback(m) match {
        case v: Verdict => v.held == rev
        case _ => !rev
      })
    }),

    // R6: a session ends exactly when every card is learned; the chooser says "nothing to ask" only then.
    // Must fail if: choose reports -1 with an unfinished card left, or does not when all are learned.
    ("endsExactlyWhenAllLearned", (m, at) => onRun(m) { r =>
      val b = r.state.base
      if (baseValid(b)) Some((choose(b) == BigInt(-1)) == !unfinished(b.deck)) else None
    }),

    // R7: the card just answered is not asked again at once while another waiting/learned card exists.
    // Observed after the automatic advance (CanUndo with a correct verdict, next card being asked): the card on screen is not the answered card.
    // Must fail if: the next card is the answered one although another waiting/learned card existed.
    // None unless the answered card is waiting or learned and another waiting/learned card exists (a missed card is shown, not asked: R8).
    ("answeredCardNotAskedAgain", (m, at) => onRun(m) { r =>
      val s = r.state
      (s.undo, s.base.history, s.base.phase) match {
        case (CanUndo(_, _, _, true, _), Entry(a, _), Answering()) =>
          val st = cardsOf(s.base.deck).find(_.id == a.card).map(_.stage)
          if ((st == Some(Waiting()) || st == Some(Learned())) &&
              (hasOtherIn(s.base.deck, Waiting(), a.card) || hasOtherIn(s.base.deck, Learned(), a.card)))
            Some(s.base.active != a.card)
          else None
        case _ => None
      }
    }),

    // R8a: a miss costs at most one credit, and the missed card is shown next (MustShow), learned or not; no credit lost on a card not yet learned.
    // Must fail if: a miss does not send the card to MustShow, costs two credits, or costs a credit on a card not yet learned.
    ("missCostsAtMostOneCredit", (m, at) => onRun(m) { r =>
      val b = r.state.base
      Some(cardsOf(b.deck).filter(cardValid).forall { c =>
        val c2 = scored(c, false, b.tick)
        c2.stage == MustShow() && c2.correct <= c.correct && c2.correct >= c.correct - 1 && (c.stage == Learned() || c2.correct == c.correct)
      })
    }),

    // R8b: a hit on an already learned card (filler) changes neither its credit nor that it is learned.
    // Must fail if: a filler hit adds or removes credit or moves the card out of Learned.
    ("fillerHitChangesNothing", (m, at) => onRun(m) { r =>
      val b = r.state.base
      Some(cardsOf(b.deck).filter(c => cardValid(c) && c.stage == Learned()).forall { c =>
        val c2 = scored(c, true, b.tick)
        c2.stage == Learned() && c2.correct == c.correct
      })
    }),

    // R8c: a hit on an unlearned card that is asked (Waiting) adds exactly one credit, and the card is learned exactly when its credit reaches its target.
    // Must fail if: a hit adds two credits or none, a card is learned before the target is reached, or is not learned when it is reached.
    // Speaks about cards whose credit is still below the target (the only cards a hit can be asked of).
    ("hitAddsOneCreditAndLearnsAtTarget", (m, at) => onRun(m) { r =>
      val b = r.state.base
      val cs = cardsOf(b.deck).filter(c => cardValid(c) && c.stage == Waiting() && c.correct < c.target)
      if (cs.isEmpty) None
      else Some(cs.forall { c =>
        val c2 = scored(c, true, b.tick)
        c2.correct == c.correct + 1 && ((c2.correct == c.target) == (c2.stage == Learned()))
      })
    }),

    // A1: a card is only ever on screen as shown (timed show or review) while it is Unseen or MustShow.
    // Must fail if: a learned or waiting card is put on screen as "shown".
    ("a1ShownCardIsUnlearned", (m, at) => onRun(m) { r =>
      val b = r.state.base
      val shownNow = b.phase match { case Showing() | Reviewing(_) => true; case _ => false }
      if (shownNow) Some(cardsOf(b.deck).exists(c => c.id == b.active && (c.stage == Unseen() || c.stage == MustShow()))) else None
    }),

    // A2: while an answer waits for its verdict (Grading, SelfJudging, and `before` of a CanUndo) no card is MustShow.
    // Must fail if: a miss leaves a MustShow card pending behind another answer.
    ("a2NoMustShowWhileWaiting", (m, at) => onRun(m) { r =>
      val s = r.state
      val waiting = s.base.phase match { case Grading() | SelfJudging() => true; case _ => false }
      val undoOk = s.undo match { case CanUndo(b, _, _, _, _) => Some(!hasStage(b.deck, MustShow())); case NoUndo() => None }
      if (waiting || undoOk.isDefined) Some((!waiting || !hasStage(s.base.deck, MustShow())) && undoOk.getOrElse(true)) else None
    }),

    // A3: the newest attempt of a CanUndo is the one built from `before`.
    // Must fail if: the attempt's card/serial/answer/ms/reason/shown disagree with `before` and the undo record.
    ("a3AttemptBuiltFromBefore", (m, at) => onRun(m) { r =>
      (r.state.undo, r.state.base.history) match {
        case (CanUndo(b, _, reason, _, _), Entry(a, _)) =>
          Some(a.card == b.active && a.serial == b.serial && a.answer == b.answer && a.ms == b.elapsed && a.reason == reason &&
            cardsOf(b.deck).find(_.id == b.active).exists(c => c.shown == a.shown))
        case _ => None
      }
    }),

    // A4: card ids in a deck are distinct.
    // Must fail if: a deck holds two cards with the same id.
    ("a4DistinctIds", (m, at) => onRun(m) { r =>
      val ids = cardsOf(r.state.base.deck).map(_.id)
      Some(ids.distinct.size == ids.size)
    }),

    // A5: a waiting answered card is not yet due: after a hit its ready is beyond the tick at which it was answered.
    // Must fail if: a hit leaves a waiting card due at once (lag 0).
    ("a5AnsweredWaitingCardNotDue", (m, at) => onRun(m) { r =>
      (r.state.undo, r.state.base.history) match {
        case (CanUndo(b, _, _, true, _), Entry(a, _)) =>
          cardsOf(r.state.base.deck).find(_.id == a.card) match {
            case Some(c) if c.stage == Waiting() => Some(c.ready > b.tick)
            case _ => None
          }
        case _ => None
      }
    })
  )
}
