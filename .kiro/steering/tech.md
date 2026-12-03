---
inclusion: always
---

# Spellbound — Technical Steering

## Stack
- React + TypeScript + Vite, Tone.js for audio. Static site only (no back end). Free hosting (GitHub Pages or similar).
- Change the stack only for a compelling, documented reason.

## Audio architecture principles
- **Engine is separate from UI and from content.** `src/audio/` has no React imports; UI talks to it through a small typed API.
- **Layers are pluggable.** Every layer implements one `Layer` interface (see the audio-feasibility-spike design). Synth-backed and sample-backed layers are interchangeable; a "loop set" is data plus layer factories.
- **Roles hold variants.** Each role (melody, bass, percussion, atmosphere) has one or more sound variants, each a `Layer`. All variants share the set's BPM, key and loop length. Swapping a sound is a per-variant gain crossfade at the next bar, with no restart. Only the selected variant triggers notes (`Layer.setPlaying`), and unselected ones are detached once their tails decay, to save CPU. Volume, mute and spells belong to the role, so they carry over a swap (see the composition-variety design; kept in the private development repository).
- **One clock.** All timing goes through `Tone.Transport`; never `setInterval`/`setTimeout` for musical timing.
- **Layers run continuously; add/remove is a gain gate** quantized to a bar boundary, so layers cannot drift or restart.
- **Set-level parameters (Mood, Energy).** A loop set may declare parameters. The engine quantizes changes to a bar boundary and passes the exact audio time to the set. Layers read the shared state (chord, energy) *at note time*, so changes are sample-accurate and every layer stays harmonically compatible. Musical rules live in pure, Tone-free modules so they can be unit-tested.
- **Musical state is data.** A `MusicalState` (mood, energy, and per layer: active, variant, volume, muted, veil, echo) is plain serializable JSON. The engine can read it (`getState`) and apply it at an exact audio time (`applyState`).
- **Schedule just-in-time.** Future automation is scheduled about one bar ahead with `Transport.scheduleOnce`, never a whole performance in advance, because gain and param changes cancel later scheduled values.
- **Per-layer chains.** Each layer owns its own volume, mute and spell chain (Veil, Echo). Spells must never affect other layers.
- **Audio starts only after a user gesture** (`Tone.start()`).

## Conventions
- Strict TypeScript. Small modules. No premature abstraction beyond the Layer interface.
- Tests only where they de-risk audio timing/sync, or when explicitly requested. Hackathon scope: don't add test suites by default.
- Assets live in `public/audio/<set-id>/`, with licenses recorded in `docs/audio-licenses.md`. Samples are produced by a reproducible script (`npm run prepare-samples`) from pinned source URLs, trimmed and kept small. Only CC0 or attributed CC-BY assets are committed.
- Tests run with Vitest (`npm test`). Use them for pure musical rules and timing logic, not UI.

## Enchanted Instrument milestone (spec: `enchanted-instrument`)
- `src/audio/slice/seed.ts`, `create.ts`, `guitarPart.ts` and `guide.ts` are pure modules: Tone-free and React-free, like `music.ts`, and unit/property-testable.
- On the product route, the authored Guitar_Part replaces the generated echo. The generated echo remains for the other routes.
