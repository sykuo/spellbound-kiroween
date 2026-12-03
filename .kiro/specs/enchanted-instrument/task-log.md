# Enchanted Instrument: Task Log

Filled in by later tasks. Entries are added, not rewritten.

## Replaced tests (7.3)

Filled by Task 7 (list of expected migration-table failures) and Task 10.1.

| Replaced test | Reason (migration-table behaviour) | Replacement test |
| --- | --- | --- |
| _None. No existing test needed replacing (Task 10.1, full run: 25 files, 334 tests, all passed, exit 0)._ | The three migration-table behaviours (capture-driven product-route melody, `R` key and side Cast button, generated guitar echo on the default route) were replaced additively. The old capture/echo code (`echoes`, `beginTake`, `closeTake`, `ANSWER_CYCLE`) stays in `music.ts`/`engine.ts` for the other routes, so its tests still hold. | New behaviour is covered by new tests: the `seed.ts`, `guide.ts` and `guitarPart.ts` property tests, `layers.test.ts`, `engineBehaviour.test.ts` and `src/ui/slice/ui-rules.test.ts`. |

## Originality assertions (3.5, 4.6)

Human assertions that authored content is original to this project, with no borrowed tune. Filled by Tasks 2.1 and 4.1.

| Content | Author (owner or agent) | Assertion | Date |
| --- | --- | --- | --- |
| `SEED_PHRASE` (seed.ts) | Agent (Kiro) | Composed from scratch for this project over Aadd9 · E/G# using only the eight keys; no existing tune was copied or adapted. Owner listening gate G1 still applies. | 2026 (Task 2.1) |
| `GUITAR_PART` and pickup (guitarPart.ts) | Agent (Kiro) | Composed from scratch for this project (hook figure, held B, ghost notes, closing lift). No borrowed tune, riff or transcription; no Melody input. | 2025 (task 4.1) |

## Owner gate results

Filled by Task 12.1. Record pass/fail and notes for each.

| Gate | Requirement | Result | Notes |
| --- | --- | --- | --- |
| G1 Seed melody beautiful | 3.3 | _pending_ | |
| G2 Personalization audibly theirs | 3.18 | _pending_ | |
| G3 Guitar expressive, heard at once | 4.15 | _pending_ | |
| G4 Cast satisfying, tied to their melody | 5.13 | _pending_ | |
| G5 Clear in 5 seconds, cast within 90 seconds | 8.3, 8.4 | _pending_ | |
| Other checks (2.7–2.9, 2.10, 1.1–1.9, 6.11, 8.1, 7.7) | | _pending_ | |

## Checkpoint A (Task 5)

Pure modules verified: `npx tsc --noEmit` exit 0; `npx vitest run` 22 files, 309 tests passed. The guitarPart source check uses a Vite `?raw` import (typed by `src/raw.d.ts`) instead of `node:fs`.

## Checkpoint B (Task 7)

- Typecheck (`tsc --noEmit`): exit 0.
- Tests (`vitest run`): 24 files, 323 tests, all passed (exit 0), including the new `engineBehaviour.test.ts` and `layers.test.ts`.
- No tests from the design.md migration table failed at this checkpoint, so nothing was added to "Replaced tests (7.3)".

## Checkpoint C (Task 11)

- Typecheck (`tsc --noEmit`): exit 0.
- Tests (`npm.cmd test`): 26 files, 340 tests passed, 0 failed, 0 skipped.
- Build (`npm.cmd run build`): exit 0 (1084 modules; only the existing chunk-size warning, 757 kB JS).
- Scope (`git diff ce721e3`): `src/ui/App.tsx` unchanged (no new routes). No added or changed files under `public/audio` (none tracked-diff, none untracked). `docs/audio-licenses.md` and `docs/PRD.md` unchanged. The changes are limited to the spec files, steering docs, `package.json`/lock, `src/audio/slice/*`, `src/raw.d.ts`, `src/ui/Slice.tsx`, `src/ui/slice.css` and `src/ui/slice/*`.
