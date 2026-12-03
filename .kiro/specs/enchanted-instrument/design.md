# Design Document

## Overview

The Enchanted Instrument milestone reworks the product route (`/`, `?slice`) without replacing the engine. Three small, pure, Tone-free modules are added alongside the existing `src/audio/slice/music.ts`:

- **`seed.ts`** — the authored Seed_Phrase, its Slots, and Original/Mine resolution.
- **`guitarPart.ts`** — the authored Guitar_Part, its Pickup, mid-loop entry alignment, and ending adaptation.
- **`guide.ts`** — one pure function that produces both the Guide_Marks shown on the keys and the pitch that will sound, so the two can never disagree.

`SliceEngine` gains a small amount of new state (a resolved motif source instead of a captured take, a `guitarPart` toggle alongside `guitar`, Slot/Chosen_Note bookkeeping, cast charge from two input sources) but keeps its scheduling model: one `Tone.Transport.scheduleRepeat('16n')` loop, a `Plan` consumed by `bookBar`/`eventsAt`, and the bounded `vis` event queue. `Slice.tsx` and `LivingPage.tsx` are restructured for the unified layout and the Cast_Affordance, but the canvas drawing loop, waveform read, and particle/ripple system are reused, not rewritten.

The free-play capture path (`beginTake`/`takeNoteOn`/`closeTake`, `echoes`, `ANSWER_CYCLE`) stays in `music.ts` for the existing tests and for non-default routes; the product route stops calling `inscribe()`/`echoes()` and instead starts from the Seed_Phrase and schedules the Guitar_Part.

## Architecture

```mermaid
flowchart TB
    subgraph "Pure rules (Tone-free, src/audio/slice/)"
        seed[seed.ts<br/>Seed_Phrase, Slots, resolveMelody]
        guitarPart[guitarPart.ts<br/>Guitar_Part, Pickup, entry alignment, ending adaptation]
        guide[guide.ts<br/>guideAndSound]
        music[music.ts<br/>harmony, Plan, bookBar, eventsAt<br/>existing: echoes/takes kept for compat]
    end
    subgraph "Engine (src/audio/slice/engine.ts)"
        SliceEngine
    end
    subgraph "UI (src/ui/)"
        Slice[Slice.tsx]
        LivingPage[slice/LivingPage.tsx]
    end
    seed --> SliceEngine
    guitarPart --> SliceEngine
    guide --> SliceEngine
    music --> SliceEngine
    SliceEngine -->|state, vis queue| Slice
    SliceEngine -->|state, vis queue, waveform| LivingPage
    Slice -->|noteOn/off, nextSlot, replace,<br/>setOriginal, keepMelody,<br/>setGroove, setGuitarPart,<br/>cast charge| SliceEngine
```

**Why additive, not a rewrite:** Requirement 7 requires the 282 existing tests to keep passing and the scheduling, Tone-free/React-free boundaries, and bar-boundary quantization rules to be unchanged. The new modules plug into the same `Plan`/`bookBar` seam that `motif`/`guitar` already use, so `eventsAt` keeps being the single place that turns a `Plan` into sound.

## Components and Interfaces

### `src/audio/slice/seed.ts`

```ts
export interface SeedSlot {
  /** Index into SEED_PHRASE.notes. */
  noteIndex: number;
  /** Chord sounding at this slot's position (for Guide_Marks). */
  chord: Chord;
}
export interface SeedPhrase {
  /** At most two bars (<= 32 steps), authored like a MotifNote[]: pos/len in steps, starting key. */
  notes: MotifNote[];
  /** 3–4 of the notes above, by index, that the user may personalize. */
  slots: number[];
}
export const SEED_PHRASE: SeedPhrase; // authored content, written during implementation

/** A Slot's replacement: a key index (0–7), or undefined if never replaced. */
export type Replacements = Partial<Record<number, number>>;

/** Original: the unmodified Seed_Phrase. Mine: the Seed_Phrase with all replacements applied to pitch only. */
export function resolveMelody(mode: 'original' | 'mine', replacements: Replacements): MotifNote[];

/** Cycles the Chosen_Note slot index forward (dir=1) or back (dir=-1), wrapping. */
export function cycleSlot(current: number, dir: 1 | -1, slotCount: number): number;
```

`resolveMelody` is the single place that applies a `Replacements` map to `SEED_PHRASE.notes`: it maps over the notes, and for a note at a slot index with a stored replacement, swaps `key` only — `pos`, `len`, `vel` are copied unchanged from the authored note. `'original'` ignores `replacements` entirely. This satisfies 3.11 and 3.13 by construction (one map, one branch), rather than by two independent code paths that could drift apart.

The engine stores `replacements: Replacements` and `mode: 'original' | 'mine'` outside `Plan` (alongside `story`), and sets `plan.motif = { notes: resolveMelody(mode, replacements), origin: 0, from: 0 }` whenever either changes, at the next bar boundary (3.13). Everything downstream (`motifHits`, `motifEvents`, `lastIndex`, `ctxOf`) is unchanged — it already treats `plan.motif.notes` as the melody, so Mine's event list is stable across repeats "for free": it is pure data, and the existing per-step scheduling (`motifHits`) always re-reads the same array.

### `src/audio/slice/guitarPart.ts`

```ts
/** A chord-relative pitch (0 = chord root, 1 = next chord tone up, …) or an absolute MIDI pitch. */
export type GuitarPitch = { rel: number } | { abs: number };
export interface GuitarNote {
  /** Step within the 64-step (4-bar) authored phrase. */
  pos: number;
  pitch: GuitarPitch;
  len: number;
  art: Articulation;
  vel: number;
}
export interface GuitarPart {
  notes: GuitarNote[];
  /** At most one beat (4 steps) long; plays once when the part is added. */
  pickup: GuitarNote[];
}
export const GUITAR_PART: GuitarPart; // authored content, written during implementation

/** Resolves a GuitarNote's pitch against the chord sounding at absolute step `at`, clamped to 52–85. */
export function guitarPitchAt(note: GuitarNote, at: number, c: Ctx): number;

/** The phrase-relative entry position (0–63) to start playing from, for a part toggled on at absolute step `at`. */
export function guitarEntryPos(at: number): number;

/**
 * Adapts GUITAR_PART's final note so its sounded pitch is a Chord_Tone of `endingChord` within 52–85,
 * choosing the closest to the originally authored pitch (lower on an exact tie). All other notes unchanged.
 */
export function adaptEnding(part: GuitarPart, endingChord: Chord): GuitarPart;
```

Design rules baked into `GUITAR_PART` (checked by shape tests, since it is one fixed fixture — 4.6/4.7):
- 1–4 bars (16–64 steps), density under half of its sixteenth positions, at least one rest of a beat or more.
- Every note landing on a beat (`onBeat(pos)`) is authored as `{ rel: n }` so it is a Chord_Tone by construction at any harmonic context (4.8); off-beat notes may use `{ abs: midi }` for character, still clamped into 52–85 by `guitarPitchAt`.
- No reference to Melody notes anywhere in `guitarPart.ts` (4.10) — its only Melody-dependent input is the single ending note/chord passed into `adaptEnding`, called once by the engine when the ending's final chord is known.

**Mid-loop entry (4.11).** `guitarEntryPos(at)` returns `mod(at, 64)`: the phrase position whose authored content matches the arrangement's current position in the loop. The engine, on toggling the guitar part on at bar `B` (the next bar boundary), schedules the Pickup at the next beat and sets the part's phase origin so that step `B*BAR` plays `GUITAR_PART` content for position `guitarEntryPos(B*BAR)`, not position 0 — this mirrors how `motifHits`/`originAt` already align a restarted motif to a rise/release boundary, generalized to an entry at an arbitrary bar.

**Ending adaptation (4.12).** `adaptEnding` walks `endingChord.tones` for pitches in 52–85, picks the one with the smallest absolute distance to the originally authored pitch (resolved once against the loop's last chord), and on an exact tie picks the lower pitch. It returns a new `GuitarPart` whose `notes` differ from the input only in the final note.

### `src/audio/slice/guide.ts`

```ts
/** For the given key (0–7) and chord, the pitch that will sound if played on-beat vs off-beat, plus whether it is shown as a Guide_Mark for this chord (a note is "guided" when it is a Chord_Tone or resolves to one via fitPitch). */
export interface Guide {
  sounded: number;
  guided: boolean;
}
export function guideAndSound(key: number, chord: Chord, onBeat: boolean): Guide;
```

`guideAndSound` is a thin, total wrapper around the existing `fitPitch(KEYS[key], chord, onBeat)`: `sounded` is exactly `fitPitch(...)`'s result, and `guided` is true whenever the pitch class sounded is a Chord_Tone (it always is, by `fitPitch`'s half-step correction — see Property 6). The engine's `noteOn` and the Create Stage's Guide_Marks rendering both call `guideAndSound`, so the mark shown for a key is computed by the exact function that decides what plays (3.17). No behavior of `fitPitch` changes; `guide.ts` only prevents the UI from recomputing pitch its own way.

### Engine changes (`src/audio/slice/engine.ts`)

- New fields: `mode: 'original' | 'mine'`, `replacements: Replacements`, `chosenSlot: number` (index into `SEED_PHRASE.slots`), `groove: { tapped: number[] | null; using: 'default' | 'tapped' }`, `plan.guitarPart: Toggle` (parallel to the existing `plan.guitar`, which stays only for non-default routes/tests).
- `begin()` now seeds `plan.motif` from `resolveMelody('mine', {})` immediately (3.3) instead of starting empty and waiting for a captured take; the Seed_Phrase plays from the first bar boundary after the Audio_Gesture with zero further input.
- `nextSlot(dir)` / `replaceChosenSlot(key)`: pure cycling via `cycleSlot`, and `guideAndSound`-sourced pitch written into `replacements`, respectively. Both re-derive `plan.motif` via `resolveMelody`.
- `setMode('original' | 'mine')`: swaps `mode`, re-derives `plan.motif` at the next bar boundary (reusing the same `muted`-until-boundary mechanism `inscribe()` already uses to avoid a glitch), independent of `replacements`.
- `keepMelody()`: equivalent to today's `keepPhrase()` but with no "previous take" to restore — Keep simply stops offering Retry and moves the Stage on; the resolved Mine (or Seed_Phrase if `replacements` is empty) becomes `story`'s melody for the Rise and ending, matching current `journey()`/`ctxOf()` usage.
- `setGroove(using)`: like today's beat Keep/Retry/Skip but operating on two fixed sources (default tap pattern = existing `BOOK_TAPS`, tapped = `closeBeat(beatTake)`), reusing `makeBeat`/`tap`/`keepBeat`/`retryBeat`/`dropBeat` verbatim — only the initial state changes (a default groove plays before any tap, instead of silence).
- `setGuitarPart(on)`: mirrors `setGuitar` (bar-boundary `Toggle`, `story.order` bookkeeping) but also schedules the Pickup at `nextBeat()` (a new helper returning the next 4-step boundary, parallel to `nextBar()`) and sets a `guitarPartOrigin` used by `bookBar` to compute `guitarEntryPos`.
- `bookBar` (in `music.ts`) is given a thin new branch: where it currently calls `answers(...)` under `if (guitar) ...`, a parallel `if (plan.guitarPart.on) playGuitarPart(...)` resolves `GUITAR_PART`/`adaptEnding(...)` notes via `guitarPitchAt` instead of `echoes`. The default product route only ever sets `guitarPart`, never `guitar`; `answers`/`echoes` remain reachable (and tested) for `?slice&answer`-style routes and the existing test suite.
- Cast: `setCharge` keeps its existing signature and 0.98-threshold-triggers-`completeCast` behavior; `startCast`/`gathering`/`canCast`/`completeCast` are unchanged. The two input sources (drag, ↑ hold) are combined in the UI layer (`Slice.tsx`), not the engine — the engine only ever receives one combined `v`, preserving 5.6's "neither input is ignored" as a property of the caller (see Correctness Properties).

### UI changes (`src/ui/Slice.tsx`, `src/ui/slice/LivingPage.tsx`, `src/ui/slice.css`)

**Layout.** The `<aside className="sl-left">` (Your song) and `<aside className="sl-right">` (Stage controls) are removed from the primary view. A single `<div className="sl-instrument">` wraps, top to bottom: the Instrument canvas (`LivingPage`), the keys strip (`<footer className="sl-keys">`, unchanged markup), and a new `<div className="sl-controls">` holding only the current Stage's compact control strip (Create: next/prev + Original/Mine + Keep/Retry; Build: groove tap/keep/skip, then guitar add/keep/skip; Cast: nothing but the affordance and its instruction line, both inside the Instrument). Completed-Layer indicators move from the `sl-left` aside into small marks positioned on/around the Instrument's bounding box (reusing the existing `Layer` component's on/off/text logic, re-skinned to render as a ring of small marks rather than a list) — selecting one opens that Layer's controls in place of the current Stage's strip (2.10) via a `revisiting: Decision | 'melody' | null` piece of UI state that, when set, substitutes the controls region only; the music keeps playing untouched. The `Arc` progress strip is removed from the primary view (its information — where in the Rise we are — is folded into the Instrument's existing charge-proportional appearance, 6.5). One instruction line (`sl-hint`) and one credits line (`sl-credits`, new, outside the Instrument's bounds, body-text size or smaller) are kept as the only two pieces of always-present text, satisfying 1.5 and 8.1. At 1440×900 and at 1280×720 the three blocks (Instrument+keys, controls strip, hint+credits) must fit in the viewport height without scroll; `slice.css` adds a `clamp()`-based size scale (canvas size, key height, control strip padding) keyed to `100vh` rather than fixed pixel heights, checked manually at both sizes (1.7, 1.8).

**Cast_Affordance.** `LivingPage` adds a drawable glowing handle anchored at the foot of the Instrument (bottom-center of the canvas, outside the rim but inside the canvas's own bounding box) that is the exclusive hit-target for the existing `pointerdown`/`pointermove` drag-to-charge gesture (today's gesture starts anywhere on the canvas — 5.1 confines the Cast_Affordance's hit area to that handle while the Stage is Cast; outside Cast, pointer events keep doing whatever Create/Build already do with pointer input on the keys). The instruction line ("press and draw upward, or hold ↑") is shown adjacent to the handle only `while (stage === 'cast' && !gesture && charge === 0)`, satisfying 5.2. The `R` key handler (`r: () => !inReplay() && autoCast()`) and the `↓`-key branch of the existing `arrowup|arrowdown` handler are deleted; `↑` keeps working as today via `keyCast.current`. The `castHandlers.onCharge` combination of drag and held-↑ already happens by the existing per-frame loop (`x.setCharge(x.plan.charge + rate * dt)` is additive to the engine's last value, and `onCharge` from the pointer drag calls `setCharge` with an absolute value); the design changes this to compute `max(dragCharge, heldCharge)` explicitly each frame (a small pure helper `combineCharge(drag, held)` in `Slice.tsx`) instead of relying on additive drift, which is what Property 7 needs to hold.

**Visuals.** `LivingPage`'s existing Mark/pulse/ripple machinery is reused unchanged for Melody and Groove events; a new Mark shape/colour is added for `guitarPart`/`pickup` events (distinguishing them from the existing guitar-echo Marks used elsewhere), reading `vis` entries exactly as today — no new audio nodes, no change to `MAX_PARTICLES`/`DPR_CAP`/reduced-motion handling (6.7–6.10 are satisfied by not touching that code).

## Data Models

```mermaid
classDiagram
    class SeedPhrase {
      MotifNote[] notes
      number[] slots
    }
    class Replacements {
      Partial~Record~number, number~~
    }
    class GuitarPart {
      GuitarNote[] notes
      GuitarNote[] pickup
    }
    class GuitarNote {
      number pos
      GuitarPitch pitch
      number len
      Articulation art
      number vel
    }
    class Plan {
      Motif motif
      Toggle guitar
      Toggle guitarPart
      Beat beat
      ...
    }
    SeedPhrase --> Replacements : resolveMelody()
    GuitarPart --> GuitarNote
    Plan --> "0..1" GuitarPart : via guitarPart toggle + GUITAR_PART const
```

`Replacements` and `mode` live on `SliceEngine`, not inside `Plan`, mirroring how `story`/`order` already live outside `Plan` — `Plan` stays "everything the scheduler needs for this instant," derived fresh from engine state at each change, which is the existing design pattern for `motif`/`guitar`/`beat`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

**Property reflection.** The prework identified several candidate properties that collapse into one another:
- 3.12 ("Mine replays identically") is subsumed by the engine's existing per-step purity (`motifHits` reads `plan.motif.notes`, which `resolveMelody` returns as plain stable data) plus Property 2 below (replacement affects only pitch) — no separate property is needed; it is covered as a corollary and exercised by the existing `motifHits`/`eventsAt` determinism already tested in `music.test.ts`.
- 3.13 (Original/Mine round trip) and 3.11 (replacement changes only pitch) are kept as two properties because they exercise different inputs (mode switching vs. replacement application), but both are proved against the same `resolveMelody` function, so a single shared generator (random `Replacements`) is reused.
- 2.6/4.11's bar-boundary quantization for existing Toggles is already covered by `music.test.ts`'s `Toggle`/`isOn` tests; only the new mid-loop phrase-alignment behavior (`guitarEntryPos`) is novel and gets its own property (Property 8).
- 4.16 (removing a Layer leaves others unchanged) generalizes the existing `guitar`-toggle independence already implicit in `bookBar`'s per-layer `if` branches; it is restated once, covering both `beat` and `guitarPart` toggles together, rather than as separate properties per layer.

### Property 1: Slot cycling wraps and never touches phrase data

*For any* slot count of 3 or 4, any starting slot index in range, and any sequence of next/previous moves, `cycleSlot` always returns an index within range, wraps from the last index to the first (and the reverse), and is called without ever mutating `SEED_PHRASE` or any `Replacements` map (verified by snapshotting both before and after each call).

**Validates: Requirements 3.9**

### Property 2: Replacement changes only the chosen Slot's pitch

*For any* seed phrase note list, any slot index, any key 0–7, and any prior `Replacements` map, resolving the melody after storing a new replacement for that slot yields a note list with the same length, and the same `pos`, `len` and `vel` for every note as before the replacement; only the targeted slot's `key` differs (and only if the new key differs from what it resolved to before).

**Validates: Requirements 3.11**

### Property 3: Original and Mine are a stable round trip over Replacements

*For any* `Replacements` map, `resolveMelody('original', replacements)` always equals `SEED_PHRASE.notes` with `key` only (ignoring pos/len/vel equality trivially, since original is independent of replacements), and `resolveMelody('mine', replacements)` always equals the Seed_Phrase with every slot's `key` overridden by its entry in `replacements` where present and left authored otherwise; switching `'mine' → 'original' → 'mine'` with no change to `replacements` in between returns to the same Mine result each time.

**Validates: Requirements 3.12, 3.13**

### Property 4: Guide and sounded pitch always agree, and no on-beat clash

*For all* 8 keys, all chords reachable in the loop (`A9`, `E_GS`, `CSM7`, `BSUS`, `B`) and both `onBeat` values, `guideAndSound(key, chord, onBeat).sounded` equals `fitPitch(KEYS[key], chord, onBeat)` exactly, and no returned `sounded` pitch class is a half step above a Chord_Tone of `chord` when `onBeat` is true.

**Validates: Requirements 3.17**

### Property 5: Guitar_Part on-beat notes are chord tones, off-beat notes rest-sparse, and pitches stay in range

*For all* steps `at` in the 4-bar loop and all four loop chords, for every `GUITAR_PART` note whose authored `pos` (mod 64) lands on a beat, `guitarPitchAt(note, at, c)` is a Chord_Tone of the chord sounding at `at`; for every note in `GUITAR_PART.notes`, `guitarPitchAt(...)` is within MIDI 52–85; and the count of occupied sixteenth positions across the part's 64 steps is less than 32, with at least one rest of 4 or more consecutive empty steps.

**Validates: Requirements 4.7, 4.8, 4.9**

### Property 6: Ending adaptation picks the closest in-range chord tone, ties low, touches only the final note

*For any* ending chord and any originally authored final-note pitch, `adaptEnding(GUITAR_PART, endingChord).notes` differs from `GUITAR_PART.notes` in at most the final note; the adapted final note's sounded pitch is a Chord_Tone of `endingChord` within 52–85; among all in-range Chord_Tones of `endingChord`, it is the one with the smallest absolute distance to the originally authored pitch, and on an exact tie between two equally close tones, the lower one is chosen.

**Validates: Requirements 4.12**

### Property 7: Mid-loop guitar entry aligns to the current phrase position

*For any* absolute step `at` at which the guitar part is toggled on, `guitarEntryPos(at)` equals `mod(at, 64)`, so the content played immediately after entry matches what the same phrase position would play if the part had been running continuously from step 0 — entering mid-loop never restarts the phrase at its own beginning.

**Validates: Requirements 4.11**

### Property 8: Layer toggles are independent

*For any* `Plan` and any pair of layer toggles among `{ beat, guitarPart }`, the scheduled events attributable to a layer that is `on` in both of two plans differing only in the other layer's toggle are identical between the two plans (same inst, midi/kind, dur, vel, offset for every event at every step across one full 4-bar loop).

**Validates: Requirements 4.16**

### Property 9: Combined cast charge is the max of its two sources and has no discontinuity at the switch point

*For any* drag-derived charge value `a` in [0, 1] and held-key-derived charge value `b` in [0, 1], `combineCharge(a, b)` equals `Math.max(a, b)`; and for any value `v`, `combineCharge(v, v)` equals `v` (so switching which input is "active" while they are momentarily equal produces no jump).

**Validates: Requirements 5.6**

### Property 10: The final chord always contains the Melody's last note

*For any* `Replacements` map, either `mode`, and either `Ending`, resolving the melody, computing its last note via `lastIndex`/`fitPitch` against the loop's final chord context, and calling `finalChord` on the resulting `Ctx` yields a chord whose `tones` include that last note's pitch class.

**Validates: Requirements 5.10**

## Error Handling

- **Audio unlock failure (3.4, 7.7):** unchanged from today — `Slice.tsx`'s `open()` catch branch sets `phase = 'error'` and shows the existing retry control; `seed.ts`/`guitarPart.ts`/`guide.ts` are pure and cannot throw on valid engine state, so no new error paths are introduced by this milestone. `begin()` continues to be the only place that starts the Transport, after `Tone.start()` has already resolved.
- **Empty or invalid `Replacements` entries:** `resolveMelody` treats a missing map entry as "use the authored key," so a cleared or never-set replacement is not an error state — Retry (3.15) clears the whole map and resets `chosenSlot` to 0 without needing to validate partial state.
- **Guitar part toggled with no active Rise context:** `guitarPitchAt`/`adaptEnding` receive a `Ctx`; outside a Rise, `c.last` is `null` and `adaptEnding` is simply not called (the authored final note plays as-is) until the engine knows the ending's chord, matching how `ctxOf` already only computes `last` once a release exists.
- **Zero-tap groove retry (4.3):** unchanged behavior, reusing `dropBeat`'s existing "discard and keep previous" path; the UI shows the existing no-beat-recorded indication.
- **`vis` queue overflow (6.9):** unchanged — the existing bounded `splice` discard behavior in `SliceEngine.visual` is reused for the new `guitarPart`/pickup events; no new overflow path.

## Migration / compatibility note (Requirement 7.3)

Tests replaced, and why:

| Existing test / behavior | Why it's replaced | Replacement |
| --- | --- | --- |
| Tests of automatic nearest-sixteenth personalization via the capture path (`inscribe`/`beginTake`/`closeTake` driving the Create Stage's melody) | Requirement 3 replaces free-play capture-and-tidy as the product route's melody source with the authored Seed_Phrase and slot Replacement (3.3–3.19); the capture machinery itself (`beginTake`, `closeTake`, `tidyPos`) is kept in `music.ts` for other routes and is not deleted, so its existing unit tests keep passing unchanged | New property tests for `resolveMelody`/`cycleSlot`/`guideAndSound` (Properties 1–4) plus an example test asserting the product route starts from `SEED_PHRASE`, not an empty motif |
| Tests of the `R` key starting an automatic cast, and of a side-panel Cast button | Requirement 5.3/5.4 restrict casting to drawing on the Cast_Affordance or holding ↑ only | New example tests asserting the `r` keydown handler is absent and that `↓` is a no-op during Cast; existing ↑-hold and pointer-drag tests are kept since that mechanism is reused, not replaced |
| Any assertion that the product route's guitar layer is generated from `echoes(motif.notes)` | Requirement 4 replaces the generated echo with the authored `GUITAR_PART` for the default route (4.6–4.13); `echoes`/`ANSWER_CYCLE` remain in `music.ts`, exercised by the existing `music.test.ts` suite, for compatibility and other routes | New property tests for `guitarPitchAt`/`adaptEnding`/`guitarEntryPos` (Properties 5–7) plus an example test asserting the default route's `Plan.guitarPart` is used, not `Plan.guitar` |

No other existing test is touched. `echoes`, `takeStart`/`beginTake`/`closeTake`, `ANSWER_CYCLE`, and every harmony/section/scheduling function in `music.ts` keep their current signatures and behavior, satisfying "no existing test deleted or weakened to make it pass" for everything outside the three listed exceptions.

## Testing Strategy

**Unit tests** (Vitest, example-based):
- `seed.ts`: `SEED_PHRASE` shape (3–4 slots, ≤ 2 bars, starts/ends on a Chord_Tone of its first/last chord — 3.5–3.7), `resolveMelody('original', {})` equals the authored notes verbatim.
- `guitarPart.ts`: `GUITAR_PART` shape (1–4 bars, density < 50%, ≥ 1 rest ≥ 4 steps — 4.6/4.7), every note's authored pitch within 52–85 before adaptation, the tie-break case for `adaptEnding` constructed explicitly (two chord tones equally distant from the authored pitch).
- Engine: Create/Build/Cast Stage transition example tests (2.1–2.5), revisiting a completed Layer shows only that Layer's controls and leaves playback running (2.10, state half; the single-visible-group half is manual), Pickup scheduled within one beat of toggling the guitar part on (4.11 timing half), zero-tap groove retry discards and keeps the previous groove (4.3).
- UI: a string-table test over all main-UI user-visible strings asserting the absence of "bar", "BPM", "quantize", "low-pass", "delay", "track", "loop" (1.6) and of "prototype", "experiment", "milestone", "phase" (8.2); a source-level check that `src/audio/slice/**` contains zero `setInterval`/`setTimeout` and zero `tone`/`react` imports (7.1, 7.2); a source-level check for `MAX_PARTICLES <= 160` and no blur/shadow/shader usage (6.8).

**Property-based tests** (`fast-check`, ≥ 100 runs each, one test per property above, tagged `Feature: enchanted-instrument, Property N: <text>`):
- Properties 1–4 cover `seed.ts`/`guide.ts` against generated slot indices, key choices, replacement maps, and the loop's four chords.
- Properties 5–7 cover `guitarPart.ts` against generated step positions and ending chords (generated from the existing `FINAL` chord table, so only musically valid endings are exercised).
- Property 8 covers layer independence by generating random `Plan` pairs that differ only in one toggle and diffing `eventsAt` output across a full loop.
- Property 9 covers `combineCharge` directly.
- Property 10 generalizes the existing "final chord contains held note" pattern already present in `cast.test.ts`/`music.test.ts` to the seed/replacement-driven melody path.

**Manual listening/visual gates** (owner, one batched session, per the Manual Review Checklist in requirements.md): G1–G5 and all `[Manual listening]`/`[Manual visual]` criteria. These are never claimed as automated; the task list marks them as owner sign-off steps, not Vitest tasks.

**No UI component tests.** Per the tech steering ("tests only where they de-risk audio timing/sync, or when explicitly requested") and the hackathon scope, layout and visual criteria are verified by the manual checklist and by the two source-level string/structure checks above, not by component rendering tests.

## Kiro usage

**Agent hook evaluation (9.7, 9.8).** Evaluated: a hook that on save of a file under `src/audio/slice/**` runs `tsc --noEmit` and the focused Vitest suite (`vitest run src/audio/slice`) once, not in watch mode. **Decision: include it, marked Stretch.** Reasoning: the new pure modules are exactly the kind of code the steering flags for property-based testing and where a regression would be silent until manual listening — a fast, non-interactive save hook catches type and invariant breaks within the ~5-day build without costing any of the owner's 12 hours of hands-on time. It is Stretch because it's pure process tooling with no effect on the shippable demo if skipped, and must not block implementation time if it proves fiddly to wire up (per `createHook`'s `PostFileSave` trigger, matcher `^src/audio/slice/`).

**Steering additions (9.2), to make once this design is approved — each ≤ 10 lines:**
- `tech.md`: note that `src/audio/slice/seed.ts`, `guitarPart.ts` and `guide.ts` are pure modules following the same Tone-free/React-free rule as `music.ts`, and that the product route's Guitar_Part replaces the generated echo (which remains for other routes).
- `product.md`: note that the default route's journey is Create → Build (groove, guitar) → Cast → Replay, authored from a fixed Seed_Phrase personalized one note at a time, and that Colour/Bass (§3 of the PRD) are not part of this milestone's route.

`docs/PRD.md` is not edited by this spec's tasks (9.2); the Proposed PRD edits listed in requirements.md remain owner-approval items, tracked separately.

**Property-based testing dependency (9.3, 9.4, 9.5, 9.6):** `fast-check` is added as a dev dependency. Each property test runs ≥ 100 cases, asserts only the musical/structural invariants above (never subjective sound quality), and on failure reports fast-check's shrunk counterexample and seed so it can be replayed — this is `fast-check`'s default failure reporting, used as-is rather than built from scratch.

## Risks

- **Authored content quality is not guaranteed by any test.** `SEED_PHRASE` and `GUITAR_PART` passing every shape/property check says nothing about whether they sound beautiful or expressive (gates G1–G3). This is inherent to the product goal and is why the Manual Review Checklist exists; the risk is scheduling risk (the owner's authoring/listening time), not a design gap.
- **Mid-loop guitar entry (4.11) is the trickiest timing change.** It requires `bookBar` to read from a non-zero phrase offset the first bar a toggle lands, while every later bar continues from the authored phrase's own 64-step cycle — the existing `originAt`/`motifHits` pattern for motif realignment on Rise/release is the closest precedent and should be followed exactly rather than reinvented, to avoid a second alignment bug class.
- **Removing the side `aside` panels changes a fair amount of `slice.css`.** Because `tsc`/Vitest cannot verify "looks unified" or "fits in 900px without scrolling," this work leans entirely on the two manual-visual gates (1.7, 1.8) and should be checked at both viewport sizes before the owner's batched session, not after.
- **Time budget.** This is a ~5-day build against the milestone's "last product milestone before the deadline" framing; Stretch items (4.14 second guitar part, 4.4 default/tapped A-B polish, 9.7 hook, 6.10 reduced-motion refinements) should be the first cut if any of the Blocker items (seed/guide/guitarPart modules, unified layout, Cast_Affordance) run long.
