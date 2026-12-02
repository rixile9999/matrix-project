// One entry per property: {name, property, file, edits:[[from,to]]}. `file` is relative to frontend/; each `from` must match exactly once.
// The run on the edited copy must report `property` as violated.
const correctEnsuring='a.judge == judge && a.changed == (ok != original)';
// Postconditions of `decide` and `correct` that pin where a miss goes; lifted where a mutant deliberately sends it elsewhere.
const missGoesToReviewDecide='else (r.phase == Reviewing(false) && r.active == b.active))';
const missGoesToReviewCorrect='(ok || r.base.phase == Reviewing(false)) &&';
const showingHasNoSuchUndo='case Showing() => last || b.active != s.base.active';
const learnedMissEnsuring='r.correct == (if (ok && c.correct < c.target) c.correct + 1 else if (!ok && c.correct == c.target) c.correct - 1 else c.correct) &&';
export default [
  {name:'review-keeps-a-deadline',property:'reviewNoDeadline',file:'shared/Tea.scala',edits:[['if(b.phase==Showing()) {','if(b.phase==Showing() || isReviewing(b.phase)) {']]},
  // The product's own `actionSafe` postcondition forbids this, so it is lifted too; otherwise `update` throws before the property can look.
  {name:'expire-leaves-the-review-screen',property:'expireOnReviewDoesNothing',file:'shared/Tea.scala',edits:[
    ['case Expire() if deadline(r)>=0 && at>=deadline(r) =>','case Expire() if isReviewing(b.phase) || (deadline(r)>=0 && at>=deadline(r)) =>'],
    ['if(b.phase==Showing())move(m,r,Core.shown(r.state,at))else save(m,r,at)','if(b.phase==Showing() || isReviewing(b.phase))move(m,r,Core.shown(r.state,at))else save(m,r,at)'],
    ['case Active(r) if deadline(r)<0 || at<deadline(r) => t==Transition(m,NothingToDo())','case Active(r) if (deadline(r)<0 || at<deadline(r)) && !isReviewing(r.state.base.phase) => t==Transition(m,NothingToDo())']]},
  {name:'pick-corrects-the-attempt',property:'pickChangesOnlyThePick',file:'shared/Tea.scala',edits:[['case Correct(serial,ok) if isReviewing(b.phase) =>','case Correct(serial,ok) if false =>']]},
  {name:'continue-ignores-the-pick',property:'continueFixesVerdictToPick',file:'shared/Tea.scala',edits:[['case Reviewing(true) => applyPick(r,at)','case Reviewing(true) => Core.shown(r.state,at)']]},
  // `correct`'s own postcondition states the first judge and `changed`, so that clause is lifted in these two.
  {name:'change-credits-the-changer',property:'changedVerdictKeepsFirstJudge',file:'shared/Core.scala',edits:[['decide(before, ok, judge, reason, ok != original, at)','decide(before, ok, 2, reason, ok != original, at)'],[correctEnsuring,'true']]},
  {name:'change-back-stays-changed',property:'changingBackRestoresAttempt',file:'shared/Core.scala',edits:[['decide(before, ok, judge, reason, ok != original, at)','decide(before, ok, judge, reason, true, at)'],[correctEnsuring,'true']]},
  {name:'agent-miss-counts-as-a-hit',property:'agentIncorrectGoesToReview',file:'shared/Core.scala',edits:[['      val ok = result == 1\n','      val ok = result == 1 || judge == 1\n']]},
  {name:'learner-miss-counts-as-a-hit',property:'selfIncorrectGoesToReview',file:'shared/Core.scala',edits:[['decide(s.base, ok, 2, "", false, at)','decide(s.base, true, 2, "", false, at)']]},
  {name:'flip-leaves-the-card-learned',property:'flipToIncorrectGoesToReview',file:'shared/Core.scala',edits:[['replace(b.deck, scored(c, ok, b.tick + 1))','replace(b.deck, scored(c, ok || changed, b.tick + 1))'],['if (ok) advance(next, at)','if (ok || changed) advance(next, at)'],[missGoesToReviewDecide,'else true)'],[missGoesToReviewCorrect,'true &&']]},
  {name:'session-ends-with-a-card-waiting',property:'endsExactlyWhenAllLearned',file:'shared/Core.scala',edits:[['else if (!unfinished(b.deck)) BigInt(-1)','else if (!hasStage(b.deck, Unseen()) && !hasStage(b.deck, MustShow())) BigInt(-1)']]},
  {name:'last-card-asked-again',property:'answeredCardNotAskedAgain',file:'shared/Core.scala',edits:[['val filler = oldest(b.deck, Learned(), last)','val filler = oldest(b.deck, Learned(), BigInt(-1))'],['val waiting = oldest(b.deck, Waiting(), last)','val waiting = oldest(b.deck, Waiting(), BigInt(-1))']]},
  {name:'miss-is-not-shown',property:'missCostsAtMostOneCredit',file:'shared/Core.scala',edits:[['else if (!ok) c.copy(stage = MustShow(), lag = 1, shown = 0)','else if (!ok) c.copy(stage = Waiting(), lag = 1, shown = 0)']]},
  // A hit that costs credit contradicts `scored`'s own postcondition about credit, so that clause is lifted too.
  {name:'filler-hit-costs-credit',property:'fillerHitChangesNothing',file:'shared/Core.scala',edits:[['if (ok) c.copy(ready = tick)','if (ok) c.copy(correct = c.correct - 1, stage = Waiting(), ready = tick)'],[learnedMissEnsuring,'true &&']]},
  {name:'waiting-card-is-shown',property:'a1ShownCardIsUnlearned',file:'shared/Core.scala',edits:[['val show = c.stage == Unseen() || c.stage == MustShow()','val show = c.stage == Unseen() || c.stage == MustShow() || c.stage == Waiting()']]},
  {name:'attempt-time-is-off',property:'a3AttemptBuiltFromBefore',file:'shared/Core.scala',edits:[['b.answer, b.elapsed, c.shown, reason, changed)','b.answer, b.elapsed + 1, c.shown, reason, changed)']]},
  {name:'deck-repeats-a-card',property:'a4DistinctIds',file:'shared/Tea.scala',edits:[['Run(Core.initial(deck,speed,at)','Run(Core.initial(deck match {case More(c,t)=>More(c,More(c,t));case other=>other},speed,at)']]},
  {name:'hit-is-due-at-once',property:'a5AnsweredWaitingCardNotDue',file:'shared/Core.scala',edits:[['lag = lag, ready = tick + lag, shown = 0)','lag = lag, ready = 0, shown = 0)']]},
  {name:'learner-miss-skips-the-review',property:'reviewPhaseMatchesData',file:'shared/Core.scala',edits:[['if (ok) advance(next, at)','if (ok || judge == 2) advance(next, at)'],[missGoesToReviewDecide,'else true)'],[missGoesToReviewCorrect,'true &&'],[showingHasNoSuchUndo,'case Showing() => true']]},
  {name:'end-session-drops-the-pick',property:'endSessionAppliesPick',file:'shared/Tea.scala',edits:[['Core.quit(if(b.phase==Reviewing(true))applyPick(r,at)else r.state,at)','Core.quit(r.state,at)']]},
  // `feedback`'s own postcondition ties `held` to the phase, so that clause is lifted.
  {name:'verdict-held-is-inverted',property:'feedbackHeldOnReview',file:'shared/Tea.scala',edits:[['original,ok,reason,review,','original,ok,reason,!review,'],['contains(r.state.base.deck,card) && review==isReviewing(r.state.base.phase) &&','contains(r.state.base.deck,card) &&'],['(review || (yes.enabled==Core.canCorrect(r.state,serial,true) && no.enabled==Core.canCorrect(r.state,serial,false)))','true']]},
  // `scored`'s own postcondition pins the credit of a hit, so that clause is lifted.
  {name:'hit-adds-no-credit',property:'hitAddsOneCreditAndLearnsAtTarget',file:'shared/Core.scala',edits:[['c.copy(correct = n, stage = if (n == c.target) Learned() else Waiting(),','c.copy(correct = c.correct, stage = Waiting(),'],[learnedMissEnsuring,'true &&']]},
  {name:'miss-leaves-a-card-to-show',property:'a2NoMustShowWhileWaiting',file:'shared/Core.scala',edits:[['if (forced >= 0) forced\n    else if (fresh >= 0 && b.reviewRun >= 2) fresh','if (forced >= 0 && due < 0) forced\n    else if (fresh >= 0 && b.reviewRun >= 2) fresh'],['val next = b.copy(deck = replace(b.deck, shownCard(c, b.tick + 1, ms)),','val next = b.copy(deck = if (isReviewing(b.phase)) b.deck else replace(b.deck, shownCard(c, b.tick + 1, ms)),']]},
];
