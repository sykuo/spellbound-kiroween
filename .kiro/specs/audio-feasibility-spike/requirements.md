# Requirements — Audio Feasibility Spike

Traces to PRD §9. Goal: prove (or kill) the musical + technical core with a bare-minimum prototype before any grimoire/canvas work. Not shipped UI.

## Glossary
- **Layer** — one of Melody, Bass, Percussion, Atmosphere.
- **Active** — audible (gain gate open). Inactive layers keep running silently on the clock.
- **Spell** — Veil (low-pass) or Echo (delay) applied to one layer.

## Requirements

### R1 — Four synchronized layers
**Story:** As a listener, I want one cohesive dark-fantasy/electronic loop split into four layers.
1. Four layers play from a single shared clock at one BPM/key/loop length.
2. Each layer sounds acceptable solo; all four together sound cohesive.
3. Loop is seamless: no click, gap, or rhythmic hiccup at the loop point.

### R2 — Progressive build
**Story:** As a listener, I want to start with one layer and add or remove others.
1. Playback starts with exactly one chosen layer active.
2. Toggling a layer takes effect on the next bar boundary (fade ≤ ~50 ms).
3. Removing and re-adding a layer never restarts or shifts playback of any layer.
4. Layers stay aligned over ≥ 10 minutes of continuous looping with repeated toggling.

### R3 — Independent mix controls
1. Each layer has its own volume slider and mute toggle.
2. Changing one layer's controls does not change any other layer's level.

### R4 — Spells
1. **Veil**: per-layer low-pass filter with a single intensity control; clearly audible darkening/muffling at full intensity, transparent at zero.
2. **Echo**: per-layer tempo-synced feedback delay with a single intensity control; clearly audible repeats at full intensity, transparent at zero.
3. Spell changes are click-free (parameters ramp).
4. A spell on one layer has no audible effect on other layers.

### R5 — Replaceable layers
1. Engine code depends only on a `Layer` interface, never on a concrete sound.
2. A layer can be swapped at runtime (or by config) for a different implementation (synth or sample) without changes to the engine, mixer, or spell code. Demonstrated by swapping at least one layer.

### R6 — Autoplay compliance
1. Audio begins only after an explicit user click ("Start").

### R7 — Minimal harness
1. A single plain page: Start button, BPM/bar display, and per layer: toggle, volume, mute, Veil, Echo.
2. Deployed to a free public URL so the product owner can listen on their own device with no setup.

### R8 — Licensing
1. Every audio asset used (if any) has its source, license, and attribution recorded in `docs/audio-licenses.md`. No unlicensed audio.
2. If no external assets are used, the file states that all audio is synthesized in-browser.

### R9 — Go/No-Go decision record
1. The spike ends with a short `docs/decisions/0002-audio-spike-result.md` recording: approach chosen, listening verdict, known issues, and go/no-go.

## Out of scope
Grimoire, visual canvas, animation, spell visuals, saving/sharing, extra loop sets, mobile, additional spells, analytics, natural-language input.

## Acceptance (maps to PRD §9)
- A1: One layer alone, then three more join with no audible drift. (R2)
- A2: Remove/reintroduce a layer: no restart or desync. (R2)
- A3: Veil/Echo on one layer leaves the others unchanged. (R4)
- A4: Product owner listens and records a verdict (R9) using the checklist in `design.md`.
