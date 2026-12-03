# Implementation Plan: Enchanted Instrument

## Overview

Tasks are ordered by launch priority: setup, the three pure modules with their property tests, engine integration, UI, visuals, test migration, verification, the owner's manual gate, then stretch. Each task fits one session. Pure modules live in `src/audio/slice/` and stay free of `tone` and `react` imports.

Working rules for every task:
- Run checks as separate single commands, one per call: `npm.cmd run typecheck`, then `npm.cmd test`, then `npm.cmd run build`. Never chain them, never run watch mode (`npm.cmd test` is already `vitest run`; for a single file use `npx.cmd vitest run src/audio/slice/seed.test.ts`).
- Do not launch a browser or browser automation. The owner does all manual browser and listening checks (Task 12).
- Commit locally after each verified checkpoint with `git add <specific files>` then `git commit -m "<message>"`. Never push or deploy.
- Do not edit `docs/PRD.md`, `requirements.md`, `design.md` or `.config.kiro`.
- Property tests use `fast-check` with `{ numRuns: 100 }` or more, are tagged `Feature: enchanted-instrument, Property N: <text>`, and assert only musical invariants.
- Existing tests that break because of behaviour this spec replaces (design.md migration table) are left for Task 9 and listed in the task log. Any other failing test is a regression to fix at once.

## Tasks

- [x] 1. Setup and steering
  - [x] 1.1 Add `fast-check` as a dev dependency
    - Run `npm.cmd install --save-dev fast-check`, then confirm it appears in `devDependencies` in `package.json` and `package-lock.json` is updated.
    - Run `npm.cmd test` once to confirm the existing 282 tests still pass.
    - _Requirements: 9.3, 9.4, 9.6_
  - [x] 1.2 Add the two short steering additions
    - Append at most 10 lines to `.kiro/steering/tech.md`: `seed.ts`, `guitarPart.ts` and `guide.ts` are pure, Tone-free, React-free modules like `music.ts`; the product route's authored Guitar_Part replaces the generated echo, which remains for other routes.
    - Append at most 10 lines to `.kiro/steering/product.md`: the default route's journey is Create → Build (groove, guitar) → Cast → Replay, from a fixed Seed_Phrase personalized one note at a time; Colour and Bass are not part of this milestone's route.
    - Do not touch `docs/PRD.md`.
    - _Requirements: 9.2_
  - [x] 1.3 Create the task log
    - Create `.kiro/specs/enchanted-instrument/task-log.md` with sections "Replaced tests (7.3)", "Originality assertions (3.5, 4.6)" and "Owner gate results". It starts empty and is filled by later tasks.
    - _Requirements: 3.5, 7.3, 9.1_

- [x] 2. Seed phrase module (`src/audio/slice/seed.ts`)
  - [x] 2.1 Author the Seed_Phrase and implement `resolveMelody` and `cycleSlot`
    - Read `music.ts` first for `MotifNote`, `Chord`, the four loop chords, `KEYS` and `fitPitch`.
    - Author `SEED_PHRASE`: at most two bars (≤ 32 steps), original to this project, 3–4 `slots`, first note a Chord_Tone of the first sounding chord, last note a Chord_Tone of the last sounding chord. Use melodic shape, a held note and at least one rest so it sounds like an idea, not a scale.
    - Implement `resolveMelody(mode, replacements)` as one map that changes `key` only, and `cycleSlot(current, dir, slotCount)`. Export `SeedSlot` chord lookup so the UI can ask which chord each Slot sits on.
    - Record the originality assertion (authored by the owner or the agent, no borrowed tune) in the task log.
    - **Owner listening review gate G1** happens in Task 12. Keep the phrase in one clearly named constant so it is easy to revise after listening.
    - _Requirements: 3.3, 3.5, 3.6, 3.7, 3.9, 3.11, 3.13_
  - [x] 2.2 Write unit tests for the Seed_Phrase shape
    - Create `src/audio/slice/seed.test.ts`: ≤ 2 bars, 3–4 slots, slots reference valid notes, first and last notes are Chord_Tones, `resolveMelody('original', {})` equals the authored notes.
    - _Requirements: 3.5, 3.6, 3.7_
  - [x] 2.3 Write property test for slot cycling
    - **Property 1: Slot cycling wraps and never touches phrase data**
    - **Validates: Requirements 3.9**
  - [x] 2.4 Write property test for replacement
    - **Property 2: Replacement changes only the chosen Slot's pitch**
    - **Validates: Requirements 3.11**
  - [x] 2.5 Write property test for Original and Mine
    - **Property 3: Original and Mine are a stable round trip over Replacements**
    - **Validates: Requirements 3.12, 3.13**

- [x] 3. Guide module (`src/audio/slice/guide.ts`)
  - [x] 3.1 Implement `guideAndSound`
    - A thin total wrapper over `fitPitch(KEYS[key], chord, onBeat)`, returning `{ sounded, guided }`. Do not change `fitPitch`.
    - _Requirements: 3.8, 3.17_
  - [x] 3.2 Write property test for guide and sounded pitch
    - Create `src/audio/slice/guide.test.ts`. Cover all 8 keys × the loop's four chords (A9, E_GS, CSM7, BSUS, B as named in `music.ts`) × both `onBeat` values.
    - **Property 4: Guide and sounded pitch always agree, and no on-beat clash**
    - **Validates: Requirements 3.17**

- [x] 4. Guitar part module (`src/audio/slice/guitarPart.ts`)
  - [x] 4.1 Author the Guitar_Part and implement its functions
    - Read `music.ts` for `Articulation`, `Ctx`, `echoes` and how `bookBar` places guitar events.
    - Author `GUITAR_PART` (1–4 bars, original) and a `pickup` of at most 4 steps. Beat-position notes use `{ rel }` pitches; density under half of the sixteenth positions; at least one rest of 4+ steps; use only ring, lift and mute articulations. Give it character: held notes, a lift into a phrase end, silence between phrases.
    - Implement `guitarPitchAt` (clamped 52–85), `guitarEntryPos` (`mod(at, 64)`) and `adaptEnding` (closest in-range Chord_Tone to the authored final pitch, lower on a tie, only the final note changes).
    - The module must not accept Melody notes. The only Melody-dependent input is the ending chord passed to `adaptEnding`.
    - Add no sample files and leave `docs/audio-licenses.md` unchanged. Record the originality assertion in the task log.
    - **Owner listening review gate G3** happens in Task 12.
    - _Requirements: 4.6, 4.7, 4.8, 4.9, 4.10, 4.11, 4.12, 4.13_
  - [x] 4.2 Write unit tests for the Guitar_Part shape
    - Create `src/audio/slice/guitarPart.test.ts`: 1–4 bars, density < 50%, a rest ≥ 4 steps, authored pitches in 52–85, pickup ≤ 4 steps, only allowed articulations, `adaptEnding` tie-break built explicitly, and a signature check that no function takes `MotifNote[]`.
    - _Requirements: 4.6, 4.7, 4.9, 4.10, 4.12, 4.13_
  - [x] 4.3 Write property test for beat notes, density and range
    - **Property 5: Guitar_Part on-beat notes are chord tones, off-beat notes rest-sparse, and pitches stay in range**
    - **Validates: Requirements 4.7, 4.8, 4.9**
  - [x] 4.4 Write property test for ending adaptation
    - Generate ending chords from the existing `FINAL` chord table.
    - **Property 6: Ending adaptation picks the closest in-range chord tone, ties low, touches only the final note**
    - **Validates: Requirements 4.12**
  - [x] 4.5 Write property test for mid-loop entry
    - **Property 7: Mid-loop guitar entry aligns to the current phrase position**
    - **Validates: Requirements 4.11**

- [x] 5. Checkpoint A: pure modules verified
  - Run `npm.cmd run typecheck`, then `npm.cmd test`, as two separate commands. Ensure all tests pass, ask the user if questions arise.
  - Commit locally: `git add package.json package-lock.json .kiro/steering src/audio/slice/seed.ts src/audio/slice/seed.test.ts src/audio/slice/guide.ts src/audio/slice/guide.test.ts src/audio/slice/guitarPart.ts src/audio/slice/guitarPart.test.ts .kiro/specs/enchanted-instrument` then `git commit -m "Add seed, guide and guitar part modules with property tests"`.

- [x] 6. Engine integration (`src/audio/slice/music.ts`, `engine.ts`)
  - [x] 6.1 Add `Plan.guitarPart` and the `bookBar` branch
    - In `music.ts`, add `guitarPart: Toggle` to `Plan` (default off), and a parallel branch in `bookBar` that resolves `GUITAR_PART` notes via `guitarPitchAt` from the entry position, applies `adaptEnding` once the ending chord is known, and leaves the `guitar`/`echoes` path untouched. Follow the existing `originAt`/`motifHits` alignment pattern rather than inventing a new one.
    - Keep `music.ts` free of `tone` and `react` imports.
    - _Requirements: 4.6, 4.8, 4.10, 4.11, 4.12, 4.16, 7.2_
  - [x] 6.2 Write property test for layer independence
    - Add to `src/audio/slice/music.test.ts` (or a new `layers.test.ts` if that file is crowded). Generate plan pairs that differ in one toggle and diff `eventsAt` over a full four-bar loop.
    - **Property 8: Layer toggles are independent**
    - **Validates: Requirements 4.16**
  - [x] 6.3 Seed the melody and add Slot, mode and Keep behaviour in `engine.ts`
    - `begin()` seeds `plan.motif` from `resolveMelody('mine', {})` so the Seed_Phrase starts at the next bar boundary after the Audio_Gesture. Audio start stays reachable only from the Entrance control handler.
    - Add `mode`, `replacements`, `chosenSlot` and methods `nextSlot(dir)`, `replaceChosenSlot(key)`, `setMode(mode)`, `retryMelody()`, `keepMelody()`. A key press sounds through `guideAndSound` and stores a Replacement only while a Chosen_Note exists (Mine, Create Stage). Mode and Retry changes apply at the next bar boundary using the existing muted-until-boundary approach, with no gap longer than one bar.
    - Keep `resolveMelody` the only place that builds `plan.motif` for the product route; Melody feeds `story`, the Rise and the ending.
    - _Requirements: 3.1, 3.3, 3.8, 3.9, 3.10, 3.12, 3.13, 3.14, 3.15, 3.16, 3.17_
  - [x] 6.4 Add the default Groove and Groove switching
    - A default Groove (existing `BOOK_TAPS` kick pattern, backbeat, hats, bass) starts at the next bar boundary when the Build Stage shows the Groove. Add `setGroove(using)` for default versus tapped. Reuse `makeBeat`, `tap`, `keepBeat`, `retryBeat` and `dropBeat`. A zero-tap result keeps the previous Groove and sets an observable "no beat recorded" flag. Keep, Retry and Skip apply at the next bar boundary.
    - _Requirements: 4.1, 4.2, 4.3, 4.5_
  - [x] 6.5 Add `setGuitarPart` with Pickup and mid-loop entry
    - Mirror `setGuitar`: bar-boundary toggle and `story.order` bookkeeping. Add a `nextBeat()` helper, schedule the Pickup at the next beat, and set the part origin so the first bar after entry plays `guitarEntryPos(at)` content. Removal stops new notes at the next bar boundary without touching other Layers. The default route never sets `plan.guitar`.
    - _Requirements: 2.6, 4.11, 4.16_
  - [x] 6.6 Write unit tests for engine behaviour
    - Add `src/audio/slice/enchanted.test.ts`, following the patterns the existing engine tests use for avoiding a real audio context. Cover: product route starts from `SEED_PHRASE` and no audio is created before the gesture (3.1, 3.3); Create → Build → Cast transition state (2.1–2.4); layer add/remove at the bar boundary and the Pickup at the next beat (2.6, 4.11); revisit state returns to the Stage left (2.10); key press with and without a Chosen_Note (3.10, 3.14); Retry resets Replacements and the Chosen_Note (3.15); zero-tap Groove keeps the previous Groove (4.3); Keep/Retry/Skip timing (4.5); Keep uses Mine, or the Seed_Phrase when empty (3.16).
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.6, 2.10, 3.1, 3.3, 3.10, 3.14, 3.15, 3.16, 4.3, 4.5, 4.11_
  - [x] 6.7 Add `combineCharge` and restrict casting to two inputs
    - Add a pure exported `combineCharge(drag, held)` returning the max, used each frame in `Slice.tsx` in place of additive drift. The engine keeps its single-value `setCharge`. Release-before-full holds the charge reached.
    - _Requirements: 5.3, 5.6, 5.7_
  - [ ]* 6.8 Write property test for combined cast charge
    - **Property 9: Combined cast charge is the max of its two sources and has no discontinuity at the switch point**
    - **Validates: Requirements 5.6**
  - [ ]* 6.9 Write property test for the ending chord
    - Extend the existing "final chord contains held note" pattern to the seed and replacement path.
    - **Property 10: The final chord always contains the Melody's last note**
    - **Validates: Requirements 5.10**

- [x] 7. Checkpoint B: engine verified
  - Run `npm.cmd run typecheck`, then `npm.cmd test`, as separate commands. Only tests listed in design.md's migration table may fail; list them in the task log. Ensure all other tests pass, ask the user if questions arise.
  - Commit locally: `git add src/audio/slice .kiro/specs/enchanted-instrument` then `git commit -m "Integrate seed melody, groove and guitar part into engine"`.

- [x] 8. UI: unified Instrument (`src/ui/Slice.tsx`, `src/ui/slice/LivingPage.tsx`, `src/ui/slice.css`)
  - [x] 8.1 Restructure to one `sl-instrument` layout
    - Remove the left and right asides and the `Arc` strip from the primary view. Stack the Instrument canvas, the keys strip and one `sl-controls` strip in a single group, sized with `clamp()` against `100vh` so it fits 1440×900 and 1280×720 without scroll. Keep one `sl-hint` line. Keep the dark-fantasy look; no cards, no timeline.
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.7, 1.8, 1.9, 1.10_
  - [x] 8.2 Create Stage controls
    - Highlight the Chosen_Note Slot on the Instrument and draw Guide_Marks on the keys from `guideAndSound` at the pitch that will sound. Provide ← / → keys and on-screen prev/next, Original/Mine, Keep and Retry. Hide Guide_Marks and the Chosen_Note highlight in Original and restore them in Mine. Keep all eight keys playable and add no editor.
    - _Requirements: 3.8, 3.9, 3.13, 3.15, 3.19_
  - [x] 8.3 Build Stage controls, Layer_Indicators and revisit
    - Show the Groove controls (tap, default/tapped switch, Keep, Retry, Skip) then the guitar controls (add, Keep, Skip), one group at a time. Render completed Layers as small Layer_Indicator marks around the Instrument, smaller than the stage controls, with no next-step highlight. Selecting one sets `revisiting` to show only that Layer's controls, music continues, and Keep or Skip returns to the Stage left.
    - _Requirements: 1.3, 2.2, 2.3, 2.4, 2.10, 4.2, 4.4, 4.5_
  - [x] 8.4 Cast_Affordance, ↑ key and removals
    - In `LivingPage`, draw a glowing handle at the Instrument's foot and make it the only pointer hit target for the drag-to-charge gesture while the Stage is Cast. Show the single instruction line next to it only while casting has not begun. Use `combineCharge` each frame. Delete the `R` key handler, the `↓` handling and the side Cast button.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.9_
  - [x] 8.5 Replay Stage, credits line and wording
    - Replay shows the user's creation as the centrepiece with only Replay and Create again. Add `sl-credits` outside the Instrument bounds: "VCSL" (CC0) piano and "Karoryfer" (CC0) guitar, in text no larger than the smallest body text. Remove any main-UI text containing "prototype", "experiment", "milestone" or "phase", and any of "bar", "BPM", "quantize", "low-pass", "delay", "track", "loop". Keep all user-visible strings in one exported table that tests can read.
    - _Requirements: 1.6, 2.5, 8.1, 8.2_
  - [x] 8.6 Write automated string and source checks
    - Add `src/ui/slice/ui-rules.test.ts` using file reads (no rendering): the string table has none of the forbidden words (1.6, 8.2); `src/audio/slice/` has no `setInterval`/`setTimeout` and no `tone` or `react` imports in the pure modules (7.1, 7.2); `MAX_PARTICLES <= 160` and no blur, shadow or shader (6.8); no `'r'` key case and no `arrowdown` handler (5.4); audio start is only referenced from the Entrance handler (3.1).
    - _Requirements: 1.6, 3.1, 5.3, 5.4, 6.8, 7.1, 7.2, 8.2_

- [x] 9. Visuals tied to real audio events
  - [x] 9.1 Melody, Groove and guitar Marks
    - In `LivingPage`, add persistent Melody Marks at the note's position and key from the Event_Queue (replaced when a Replacement changes the note), a kick and snare pulse that ends within 400 ms, and a distinct shape and colour for guitar part and Pickup events. Keep existing Marks when a Layer is added. Add no audio nodes; read only the Event_Queue and the existing analyser. Keep the oldest-record discard on overflow.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.7, 6.9_
  - [x] 9.2 Cast charge appearance and release state
    - Make the Instrument's appearance scale with charge from 0 to 100%, add a release state distinct from gathering and idle that returns to idle within 2 seconds. Keep the particle limit, no blur, shadow or shader, and the reduced-motion behaviour that already exists.
    - _Requirements: 6.5, 6.6, 6.8, 6.10_
  - [x] 9.3 Write unit tests for Mark logic
    - Extract the Mark and pulse bookkeeping from `LivingPage` into a small pure helper if it is not already testable, then test: a Mark is created from a queue record, replaced on Replacement, Mark count never drops when a Layer is added, a pulse starts within 50 ms of the record's audio time, and queue overflow discards the oldest record without error.
    - _Requirements: 6.1, 6.2, 6.4, 6.9_

- [x] 10. Migration of replaced tests (Requirement 7.3)
  - [x] 10.1 Replace tests of replaced behaviour and log them
    - For each test that fails only because of the three behaviours in design.md's migration table (capture-driven product-route melody, `R` key and side Cast button, generated guitar echo on the default route), replace it with a test of the new behaviour. Do not delete or weaken any other test, and do not delete `echoes`, `beginTake`, `closeTake` or `ANSWER_CYCLE`.
    - Add the replaced test names, the reason, and the replacement test names to "Replaced tests (7.3)" in `task-log.md`.
    - _Requirements: 7.3_

- [x] 11. Checkpoint C: full verification
  - [x] 11.1 Typecheck
    - Run `npm.cmd run typecheck` alone. Fix all errors.
    - _Requirements: 7.4_
  - [x] 11.2 Tests
    - Run `npm.cmd test` alone. All tests must pass with zero failures and zero skipped, including the property tests at ≥ 100 runs. On a property failure, record the printed seed and shrunk counterexample, and fix the code or the generator.
    - _Requirements: 7.3, 9.3, 9.4, 9.6_
  - [x] 11.3 Build and scope checks
    - Run `npm.cmd run build` alone. Then run `git diff --stat <starting commit>` and confirm no new routes, no new files under `public/audio`, and `docs/audio-licenses.md` and `docs/PRD.md` unchanged.
    - _Requirements: 7.4, 7.5, 4.13, 9.2_
  - [x] 11.4 Commit the verified work locally
    - `git add src .kiro/specs/enchanted-instrument package.json package-lock.json` then `git commit -m "Unify instrument UI, add cast affordance and event-driven visuals"`. Do not push or deploy.
    - _Requirements: 7.6_

  - [x] 11.5 Repair the unfinished UX polish pass (owner request, no new redesign)
    - Context: uncommitted edits exist in `src/ui/Slice.tsx`, `src/ui/slice/LivingPage.tsx` and `src/ui/slice/strings.ts` (Progress component with four steps, numbered slot dots, change confirmation, `sl-at-{create|build|cast|replay}` class, canvas layer marks, cast converge/breath/release rays, Replay crown). The CSS was never written and none of it has been typechecked. Run `git diff` first to see the pending work.
    - Owner-observed problems: browser-default ordered list at the top ("1. Createshaping your melody", "2. Buildnext"); slot numbers 1-4 overlap beneath the keyboard; too many competing markings inside the instrument make editing hard to understand.
    - In `src/ui/slice.css`: style `.sl-progress` and its `li.done/.now/.next/.later`, `.sl-sigil`, `.sl-step-text`, `.sl-step-name`, `.sl-step-sub`, `.sl-step-chips`. Remove default list styling (`list-style: none`, no padding/margin, no numbers). Use intentional spacing between name and subtitle, a clear current step, a quiet done state and dimmed later steps. Restrained gold and warm ivory, no neon, no gradients, no blur. Fix numbered slot navigation (`.sl-slot-dots` and its children) so digits never overlap (about 16-18px each, gap, centred digit, clear active state). Add light `sl-at-cast` and `sl-at-replay` emphasis only if needed. Remove unused `.sl-chapters` rules. Everything must fit 1440x900 and 1280x720 without scroll.
    - Simplify Create's hierarchy: one prominent instruction (the `sl-hint` line); the current editable note clearly identified; the keyboard stays the obvious interaction. Do not show the same numbers or instructions in several places: on the canvas keep one marker for the chosen note and drop the numbered seals on the other editable notes (or make them much fainter, unnumbered); keep numbers only in the slot navigation.
    - In `LivingPage.tsx`, reduce low-value annotations that compete with the active note: remove the A-K key letters drawn on the canvas, remove the guide dots on fitting keys, and remove or greatly fade the melody connecting line during Create (it may stay as the gilded closed line on Replay). Keep the audio-reactive feedback (layer marks, kick seal, snare spokes, guitar band, cast converge/breath/release rays, Replay crown) and keep the visible response when a note changes (burst ring, MINE colour vs faint original ghost).
    - Preserve melody behaviour, Original/Mine, Retry, Keep, free play, the left/right arrows and stage progression. Do not modify anything in `src/audio/`. Add no new visual features, dependencies, routes, shaders or blur. Keep reduced motion working.
    - Respect `src/ui/slice/ui-rules.test.ts` (forbidden words, `MAX_PARTICLES <= 160`, no `shadowBlur`/`shadowColor`/`ctx.filter`, `Tone.start(` once, `.begin(` exactly twice).
    - Verify as separate single commands: `npm.cmd run typecheck`, then `npm.cmd test`, then `npm.cmd run build`. Fix all failures. Layout at 1440x900 and 1280x720: reason about it from the CSS (`clamp()`/`vh` sizing). A bounded headless check is allowed only with a hard timeout; otherwise state it was not visually checked.
    - Commit locally by name only: `git add src/ui/Slice.tsx src/ui/slice/LivingPage.tsx src/ui/slice.css src/ui/slice/strings.ts` then `git commit -m "Repair polish pass: style progress and slot navigation, simplify Create markings"`. Never push or deploy.
    - Report: files changed, what was removed from the canvas, test count, build result, and whether a visual check was done.
    - _Requirements: 1.1, 1.2, 1.4, 1.6, 3.8, 3.9, 6.8, 6.10_
- [ ] 12. Owner manual listening and UX gate (requires the owner)
  - [~] 12.1 Run the batched session from the Manual Review Checklist
    - The owner runs `npm.cmd run dev` and works through the ten checklist items in requirements.md in one session, at 1440×900 and 1280×720. No agent or automation may stand in for this task.
    - Gates: G1 Seed melody beautiful (3.3); G2 personalization audibly theirs (3.18); G3 guitar expressive and heard at once (4.15); G4 cast satisfying and connected to their melody (5.13); G5 first-time clarity in 5 seconds and a cast within 90 seconds (8.3, 8.4).
    - Also confirm: layer roles audible and intensity builds (2.7–2.9), Marks nameable (6.11), revisit shows one control group (2.10), layout at both sizes (1.1–1.9), credits visible (8.1), audio-failure retry (7.7).
    - Record results in "Owner gate results" in `task-log.md`. If a gate fails, revise the authored constant (`SEED_PHRASE` or `GUITAR_PART`) or the UI item, rerun Checkpoint C and repeat the failed check.
    - _Requirements: 1.1, 1.2, 1.3, 1.7, 1.8, 2.7, 2.8, 2.9, 3.18, 4.15, 5.13, 6.11, 7.7, 8.1, 8.3, 8.4_

- [ ] 13. Stretch (cut first; none blocks launch)
  - [ ]* 13.1 Second contrasting Guitar_Part and switching
    - Only if the owner says it adds real variety. Author a second part meeting 4.6–4.13, add a bar-boundary switch, and extend Properties 5–7 to cover both parts.
    - _Requirements: 4.14_
  - [ ]* 13.2 Default versus tapped Groove comparison polish
    - Smooth the switch UI and indicate which Groove is playing; keep the bar-boundary rule.
    - _Requirements: 4.4_
  - [ ]* 13.3 Agent hook for the slice rules
    - Use `createHook` to add exactly one `PostFileSave` hook, matcher `^src/audio/slice/`, running `npm.cmd run typecheck` and `npx.cmd vitest run src/audio/slice` once (not watch mode). The design already records the decision.
    - _Requirements: 9.7, 9.8_
  - [ ]* 13.4 Reduced-motion refinements
    - With reduced motion, show Marks and pulses as static changes and no particles, ripples or moving rim, beyond what already exists. Extend the source check in `ui-rules.test.ts`.
    - _Requirements: 6.10_

## Notes

- Tasks marked `*` are optional. Optional property tests (6.8, 6.9) are not launch-critical; Requirement 9.3 is still met by the required Properties 1–8, which cover Slot replacement and Original/Mine, note and chord compatibility, phrase boundaries and Layer toggling.
- Tasks 2.1 and 4.1 write authored musical content. Passing tests does not show it sounds good; only the owner's listening in Task 12 does.
- Owner input needed: Task 12 only (one batched session), plus optional spot-listening after 2.1 and 4.1 if the owner wants to catch problems early.
- Cut order if time runs short: 13.x, then 6.8 and 6.9, then 9.2 refinements.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["2.1", "3.1", "4.1"] },
    { "id": 2, "tasks": ["2.2", "3.2", "4.2"] },
    { "id": 3, "tasks": ["2.3", "4.3"] },
    { "id": 4, "tasks": ["2.4", "4.4"] },
    { "id": 5, "tasks": ["2.5", "4.5", "6.1"] },
    { "id": 6, "tasks": ["6.2", "6.3"] },
    { "id": 7, "tasks": ["6.4"] },
    { "id": 8, "tasks": ["6.5"] },
    { "id": 9, "tasks": ["6.6", "6.7"] },
    { "id": 10, "tasks": ["6.8", "6.9", "8.1"] },
    { "id": 11, "tasks": ["8.2"] },
    { "id": 12, "tasks": ["8.3"] },
    { "id": 13, "tasks": ["8.4"] },
    { "id": 14, "tasks": ["8.5", "9.1"] },
    { "id": 15, "tasks": ["8.6", "9.2"] },
    { "id": 16, "tasks": ["9.3", "10.1"] },
    { "id": 17, "tasks": ["11.1"] },
    { "id": 18, "tasks": ["11.2"] },
    { "id": 19, "tasks": ["11.3"] },
    { "id": 20, "tasks": ["11.4", "11.5"] },
    { "id": 21, "tasks": ["12.1"] },
    { "id": 22, "tasks": ["13.1", "13.2", "13.3", "13.4"] }
  ]
}
```
