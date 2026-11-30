---
name: verify-study-tea
description: Verify study's Scala TEA update, effects, view controls and frozen save retries whenever shared Scala, browser wiring or verification/build settings change.
---

# Verify study TEA

Use the repository's Stainless compiler plugin on actual shared runtime source. Do not replace it with a hand-written TLA+ model or duplicate implementation. All commands below run from `study/`.

## Coverage and ownership

- `frontend/shared/Core.scala`: immutable learning state, ADT phases, attempt history, correction and learning progress.
- `frontend/shared/Tea.scala`: the only application-state owner; `update` processes `Msg`, returns one `Effect`, and `present` produces the view and bound button messages. `feedback`, `accepts`, `actionSafe`, `effectValid`, and `freeze` are security/safety-sensitive specification points.
- `frontend/verification/Laws.scala` and `TeaLaws.scala`: universal properties of those actual functions.
- `frontend/browser/Main.scala`: `dispatch` alone installs the model returned by `update`. `execute` interprets effects. DOM, JSON, clocks, HTTP and metadata caches are unverified boundaries.
- `frontend/build.mjs`, `frontend/stainless.conf`, and both `project.scala` files: pinned toolchains, verification/build gate and source/artifact hashes.

The four mutation-checked promises are: stale UI events cannot act; a correction button names the displayed attempt; retry payloads remain unchanged; an in-flight save cannot issue another persistence effect. Violations can edit another answer or duplicate/change stored learning history.

## Check a change

1. Read `study/README.md`, the affected contracts, `frontend/VERIFICATION.md`, and the actual runtime call site. Preserve learning policy unless the user authorized a change.
2. Run `node frontend/build.mjs`. All verification conditions must be valid, with zero invalid and zero unknown; compiler errors, missing reports and timeouts fail the gate. Do not add `assume`, `@extern`, `@ignore`, `@dropVCs`, narrower verification filters or weakened premises to make a result pass.
3. Inspect `.build/verification.log` and `.build/manifest.json` inside `frontend/`. A valid report proves the stated contracts under their preconditions, not all requirements. The same shared source must be used for Scala.js; compiler correctness is trusted.
4. Run `node frontend/verification/mutations.mjs` when the four guards/contracts or the verification pipeline change. This mutates isolated temporary copies and requires an actual `invalid` counterexample for each broken variant, not a compiler error or timeout. It never edits the checkout or browser artifact. Inspect `.build/mutations.json` and `mutation-*.log`.
5. Run `node frontend/build.mjs --if-needed` to confirm the untouched source/artifact hashes after mutation checks. Run `pnpm -C frontend test` for changes to browser wiring; it uses temporary records and simulated external grading. Run `node --test drill/test/` for Node boundaries/launcher changes. Retain unverified JS tests; do not remove them merely because Scala code is verified.
6. Explain a counterexample as the user's event sequence. Fix the runtime if the requirement is right. If a requirement changes intentionally, revise the contract and the mutation that guards it together. No new pure-function example tests are needed for already-proved properties; use boundary integration checks for real DOM/HTTP behavior.

## Reproducibility and sync

Baseline Git commit: `93d796b05328f0af7b9732f00bbb392f34d3347f`.
The implementation was developed after that baseline. Identify the containing revision with `git log -1 -- frontend/shared frontend/browser`; the exact verified source hashes are recorded in `frontend/.build/manifest.json` and `frontend/.build/mutations.json`. These local reports are regenerated, not committed. Rerun the commands above after changes and report the containing commit only after confirming source-to-proof correspondence.

Latest completed run: 534/534 valid conditions; all thirteen broken variants rejected with counterexamples. These are historical results; regenerate evidence for the current source.

No finite event bound is imposed on the stated pure contracts. Browser runtime behavior, resource exhaustion, filesystem atomicity under power loss, JS FSRS numerical correctness, and real grader accuracy are outside the proof.

Workflow source: pstack `create-formal-verification-skill`. For later maintenance use its `maintain-formal-verification-skill` workflow, retaining this project's direct-source Stainless checks.

## Coach workspace

`frontend/shared/Coach.scala` is the pure state owner for `/learn`; `CoachUI.scala` interprets its effects. Build verification includes `CoachLaws.scala`. Mutation checks also reject stale coach replies and broken parent-frame restoration. Run `node --test coach/test/` for CLI/HTTP/Markdown changes and `pnpm -C frontend test` for browser wiring. Proposals remain unverified but accept answer submissions in their own `.proposal.answer*.md` namespace. `proposalAllowsSubmission` must allow a nonempty answer while idle; submission must preserve the answer, problem and parent stack while marking only the captured submission as saved. The submission-remains-dirty mutation must reject requiring a separate draft save before returning. The proposal-blocked-submit mutation restores the old bug and must yield a counterexample. A real provider smoke check must use temporary learning files; it does not establish grading accuracy.

Notes: `CoachLaws` also checks note-reply isolation, background-observation isolation, dirty-note preservation and stale-observation rejection. Markdown rendering is an unverified DOM boundary (`Markdown.scala`). Keep raw HTML disabled and KaTeX trust false. Run `coach/test/notes.test.mjs` and `frontend/test/notes.test.mjs` and `coach/test/auto-notes.test.mjs` for note/Notion changes; mock remote writes rather than altering real Notion pages in tests.

Automatic notes run in `coach/auto-notes.mjs`, outside Stainless. Preserve event deduplication, frozen sync retries, source MD and independent local saves when Notion fails. The note mutations must reject overwriting dirty note edits and accepting stale observations; manual review/save approval is no longer the product policy.

Work history: the `Work` object in `shared/Coach.scala` owns pure time accounting and explicit stuck-question routing. `browser/WorkUI.scala` owns the unverified clock readings, browser outbox, DOM status and HTTP delivery; `coach/work.mjs` owns Markdown replay and checkpoint selection. Keep `coach/test/work.test.mjs`, the work HTTP checks and `frontend/test/work.test.mjs`. The working-clock-frozen, coach-wait-charges-solving-time and stuck-remains-chat mutations must produce counterexamples. A recorded edit is evidence, never a proof of learner intent. Do not claim browser storage or model diagnostics are Stainless-verified.
