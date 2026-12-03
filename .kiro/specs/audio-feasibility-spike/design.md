# Design — Audio Feasibility Spike

## 1. Audio sourcing decision

| | A. Curated loops/stems | B. Tone.js synthesized |
|---|---|---|
| Peak quality | Highest, if a matched set exists | Medium–good; depends on patch design |
| Speed | Slow: need *stems* sharing BPM/key/loop length. Most free packs ship full tracks or unrelated loops | Fast: one clock, one key, by construction |
| Sync/loop risk | Real: encoder padding, non-bar-length files, tempo mismatch | Minimal: notes scheduled on Transport |
| Licensing | Per-asset review, attribution, redistribution terms | None |
| Spell fit | Fine | Fine; also lets Echo/Veil be tuned to the material |
| Human cost | You must find/approve/possibly edit stems | You listen and give feedback |
| Replaceability | Native | Same interface; swap in samples later |

**Recommendation: B first, behind a `Layer` interface, with A as the planned fallback and upgrade path.** It's the only option that reliably yields four mutually compatible, perfectly-looping layers within the time budget, and it carries no licensing risk. Its real risk is *sound design*, which we de-risk by listening early (Task 3) rather than assuming.

Fallback trigger: if after one iteration round (Task 4) the owner judges the synth result "not worth continuing", switch to A, using the sample-backed `Layer` implementation built in Task 6 (small).

### Candidate external sources (A), not yet vetted
Found via search; **licenses not verified. Check each page before use.**
- [kmontesdev: 7 fantasy tracks (CC0)](https://kmontesdev.itch.io/7-fantasy-music-tracks): states CC0, but full tracks, not stems.
- [Torone: Dark Fantasy loops pack](https://torone.itch.io/music-loops-pack-1-dark-fantasy): 4 loops; terms unchecked, probably not matched stems.
- [alkakrab: dark fantasy tracks](https://alkakrab.itch.io/6-dark-fantasy-boss-battle-tracks), [Lisette Amago](https://lisetteamago.itch.io/free-dark-fantasy-music): terms unchecked.
- OpenGameArt / freesound (CC0 filter): good for *one-shots* (drum hits, textures) that could enrich synth layers.

Reality check: none appear to be a matched four-stem set. Full tracks could be split with open-source stem separation (e.g. Demucs), but that gives audible artifacts, and the derived files inherit the source license. That is fallback-of-the-fallback only. The best option-A outcome is stems the owner makes or already owns.

## 2. Musical spec (proposed; tweak after first listen)
- **90 BPM, D minor (natural/harmonic minor flavor), 8 bars (~21.3 s) in 4/4.** Progression: Dm | Dm | Bb | Bb | Gm | Gm | A | A (the A major dominant adds the dark-fantasy pull).
- **Melody**: sparse bell/pluck arpeggio line, FM or Pluck-style synth, bit of reverb. Lots of rests (leaves room for Echo).
- **Bass**: sub sine + filtered saw, root notes with a slow rhythmic pattern.
- **Percussion**: synthesized low "taiko" toms + kick, clap/snare on 3, ticking hats; light sidechain-style duck is a stretch.
- **Atmosphere**: slow detuned pad on chord tones + filtered noise swell + a high shimmering texture.
- Shared light reverb send for cohesion (not a spell; it does not violate R4.4 since it is identical for all layers and never altered by spells).
- Starting layer is configurable. Default: Atmosphere (most sustained); the owner may prefer Melody or Percussion.

## 3. Architecture

```
src/
  audio/
    engine.ts        // start(), transport, layer registry, setActive(), master bus
    layer.ts         // Layer interface + LayerChain (volume/mute/veil/echo)
    spells.ts        // veil + echo parameter mapping/ramping
    sets/
      darkfantasy-synth/  // layer factories + music data (notes, BPM, key)
  ui/ App.tsx, LayerRow.tsx   // throwaway harness
```

```ts
type LayerRole = 'melody' | 'bass' | 'percussion' | 'atmosphere';

interface Layer {
  readonly role: LayerRole;
  readonly output: Tone.ToneAudioNode; // dry layer signal; nothing else is exposed
  start(): void;                       // schedule on Transport (loops forever)
  dispose(): void;
}
type LayerFactory = (ctx: { bpm: number; bars: number }) => Promise<Layer>; // async to allow sample loading

interface LoopSet { id: string; bpm: number; bars: number; layers: Record<LayerRole, LayerFactory>; }
```

Per-layer signal chain (built by the engine, identical for every layer, so spells cannot leak):

```
layer.output → Filter(lowpass, Veil) → FeedbackDelay(Echo, wet 0..) → Volume → Gain(gate: active & !mute) → Master → (limiter) → Destination
                        └─ (optional) layer's own reverb send to shared Reverb bus
```

Key design decisions:
1. **All layers run continuously from the same Transport position; "add/remove" opens or closes the gate gain.** Eliminates start/stop drift and restart bugs by construction. Gate changes are scheduled at the next bar (`Transport.nextSubdivision('1m')`) with a ~30 ms ramp.
2. **Veil**: lowpass, rolloff −24 dB, frequency maps intensity 0→1 exponentially from ~18 kHz to ~300 Hz, small Q bump (~2). Ramp 80 ms.
3. **Echo**: `FeedbackDelay` at dotted-eighth, feedback ≈ 0.45, wet maps 0→~0.6. Ramp 80 ms. Delay is post-Veil, so Veil also darkens repeats (musically nice, still per-layer).
4. **Sample-backed layers (fallback)** use `Tone.Player` with `.sync().start(0)`, WAV/OGG pre-trimmed to exactly `bars` long; looped by the Transport, not `player.loop`.
5. Muted/inactive layers still burn CPU; fine for 4 layers.
6. Tone.js is imported dynamically-safe; no globals. UI never touches Tone nodes.

## 4. Risks and tests

| Risk | Test |
|---|---|
| Synth music sounds amateur | **Listening session (owner, ~30 min)** at Task 3 with a checklist; one iteration round max before fallback decision |
| Loop-point click / hiccup | Listen over 5+ loops; Tone.Offline render of 2 loops, compare waveforms at the boundary for discontinuity (script, Task 7) |
| Drift/desync over time (Tone Transport+Players issue [#626](https://github.com/Tonejs/Tone.js/issues/626) reports drift with synced Players) | 10-minute soak with automated random toggling; offline render check that solo layer output is identical whether or not other layers are active |
| Spell leaks to other layers | Offline render: apply spell on layer X, assert other layers' signals unchanged |
| Echo/Veil inaudible on some layers (e.g. Echo on sustained pad, Veil on already-dark bass) | Listening checklist per layer × spell; tune ranges per layer if needed (per-layer spell scaling is allowed) |
| Autoplay blocked | Start button calls `Tone.start()`; test in Chrome + Safari + Firefox |
| CPU glitches (reverb, 4 synth voices) | Check on owner's laptop; reduce polyphony / reverb size; fall back to pre-rendered synth layers (render via Tone.Offline once at load → buffers) |
| Safari quirks | Test one pass in Safari; prefer WAV/M4A for samples |

Note: I cannot hear audio. Timing/sync are verified programmatically (offline renders); musical quality needs the owner's ears.

### Owner listening checklist (for R9)
1. Does any layer solo sound good enough to keep?
2. Do 4 layers together sound like one piece, not a toy?
3. Does adding layer-by-layer feel like building?
4. Veil on each layer: obvious and pleasant?  Echo on each layer: obvious and pleasant?
5. Any click, gap, drift, or glitch?  Verdict: go / iterate / switch to samples.
