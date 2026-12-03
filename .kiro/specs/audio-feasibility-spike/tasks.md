# Tasks — Audio Feasibility Spike

Budget: ~6 h agent work, ~2 h owner time. 👤 = needs the owner.

- [x] 1. Scaffold Vite + React + TS + Tone.js; GitHub Pages deploy workflow (R7)
  - Public URL serving a blank page with a Start button.
  - 👤 Enable GitHub Pages (Source: GitHub Actions) in repo settings.
- [x] 2. Audio engine core (R1.1, R2, R3, R5, R6)
  - `Layer` / `LoopSet` interfaces, engine with shared Transport, per-layer chain (volume, mute, gate), bar-quantized `setActive`, `Tone.start()` on click.
  - Test with placeholder layers (simple tone per role) to prove sync before music work.
- [x] 3. Dark-fantasy synth loop set v1 (R1)
  - Four layers per the musical spec; seamless 8-bar loop.
  - 👤 **Listening session #1** (~30 min): checklist in design.md. Collect notes.
- [~] 4. Spells: Veil + Echo (R4)
  - Parameter mapping, ramped changes, per-layer controls in harness.
  - Tune ranges per layer; one iteration round on music + spells from owner notes.
  - 👤 **Listening session #2** (~20 min).
- [x] 5. Minimal harness UI (R7)
  - Start, layer toggle/volume/mute, Veil/Echo sliders, bar counter. Unstyled.
- [ ] 6. Prove replaceability (R5)
  - Add one sample-backed layer (`Tone.Player` synced to Transport, CC0 one-shot/loop or a generated WAV) swapped in via config. Record in `docs/audio-licenses.md` (R8).
- [ ] 7. Sync verification (A1–A3)
  - Offline-render script: loop-boundary continuity; solo-layer identical with/without others; spell isolation.
  - Browser soak (10 min, random toggling) by agent where possible; owner confirms by ear.
- [ ] 8. Decision record (R8, R9)
  - Write `docs/audio-licenses.md` and `docs/decisions/0002-audio-spike-result.md`.
  - 👤 Final verdict (~15 min): go / iterate / switch to samples. Test Chrome + Safari.
- [ ] 9. If go: draft the next spec ("Core composition & spell interaction") from the spike's lessons. Do not start it before approval.

**Stop rule:** if the owner's verdict after Task 4 is "not worth continuing" for synths, pause and execute the sample fallback plan (needs owner-supplied stems) rather than polishing further.
