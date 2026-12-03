# Audio licenses

Date checked: 2026-11-07.

## Original set (`darkfantasy-synth`)

All audio is **synthesized in the browser** with Tone.js (MIT licensed). No external audio assets.

## Hybrid set (`hybrid-dark`) — samples

**Source:** [Versilian Community Sample Library (VCSL)](https://github.com/sgossner/VCSL) by Versilian Studios LLC, pinned to commit `c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e`.
**License:** [CC0 1.0 Universal](https://github.com/sgossner/VCSL/blob/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/LICENSE) (full LICENSE file read; the README also states use "for any purpose… even make commercial software… no credit"). Redistribution in this public repo and web app is permitted. Attribution is not required; we credit VCSL as a courtesy in the app.

Files are produced by `npm run prepare-samples` (`scripts/prepare-samples.mjs`): downloaded from the pinned commit, mixed to mono, trimmed, faded, normalized, written as 16-bit WAV. All sources were 44.1 kHz stereo 16-bit.

| Output (`public/audio/hybrid-dark/`) | VCSL source path |
|---|---|
| `harp/{A2,C3,E3,G3,B3,D4,F4,A4,C5,E5,G5,B5}.wav` | `Chordophones/Composite Chordophones/Concert Harp/KSHarp_<note>_mf1.wav` (C3: `KSHarp_C3_mf3.wav`) |
| `perc/timp1.wav` | `Membranophones/Struck Membranophones/Timpani 1/Hit/Timpani1_Hit_v3_rr3_Sum.wav` |
| `perc/timp2.wav` … `timp5.wav` | `…/Timpani 1/Hit/Timpani{2..5}_Hit_v3_rr1_Sum.wav` |
| `perc/timp-roll.wav` | `…/Timpani 1/Roll/Timpani2_Roll_v5_rr1_Sum.wav` |
| `perc/bd-soft.wav`, `perc/bd-hard.wav` | `Membranophones/Struck Membranophones/Bass Drum 1/BDrumNew_hit_v5_rr1_Sum.wav`, `…_v7_rr1_Sum.wav` |
| `perc/frame-low.wav`, `frame-low-muted.wav` | `Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v3_rr1_Sum.wav`, `HDrumL_HitMuted_v3_rr1_Sum.wav` |
| `perc/frame-high.wav`, `frame-high-muted.wav` | `…/Frame Drum/HDrumS_Hit_v3_rr1_Sum.wav`, `HDrumS_HitMuted_v3_rr1_Sum.wav` |
| `perc/cymbal-swell.wav` | `Idiophones/Struck Idiophones/Suspended Cymbal 1/susCymb1_cresc_2s.wav` |
| `perc/gong.wav` | `Idiophones/Struck Idiophones/Gong 1/gong_mf.wav` |

The exact per-file source, duration and measured pitch are also in `src/audio/sets/hybrid-dark/samples.gen.ts`.

### Considered, not used
- **tonejs-instruments** samples are CC-BY 3.0 (per its LICENSE.md). Its harp comes from VSCO2 (Versilian), the same recordings available as CC0 in VCSL, so VCSL is used directly.
- **Salamander Grand Piano** (CC-BY 3.0): not needed for this experiment.

## Signature sound: piano (the product route) and guitar (the `?sound` demo only) — samples

Date checked: 2026-11-27. Produced by `node scripts/prepare-signature-samples.mjs` (downloaded from the pinned commits, mono, trimmed, faded, normalized per note, 16-bit WAV; every file's pitch verified against its note). Manifest with per-file source, duration and measured pitch: `src/audio/signature/samples.gen.ts`. 40 files, 13.3 MB.

**Piano** — `public/audio/signature/piano/{36,39,42,45,48,52,56,60,64,68,72,76,80,84}-{soft,strong}.wav`
- **Source:** Versilian Community Sample Library (VCSL), `Chordophones/Zithers/Grand Piano, Kawai/Sustains/GPiano_sus_<note>_{v2,v4}_rr1_Player.wav`, commit `c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e` (same pinned commit and licence check as the hybrid set above).
- **License:** CC0 1.0. Attribution not required; credited in the demo as a courtesy.
- **Note:** VCSL names these files one octave low (file "C4" sounds C5); the prepared files are named by real pitch.

**Guitar** — `public/audio/signature/guitar/{52,55,58,61,64,67,70,73,76,79,82,85}.wav`
- **Source:** Karoryfer Samples, *Black And Green Guitars* (green Gretsch Anniversary, recorded by Brian Wood), `Samples/green/ord/twang_<note>_mf_rr1.wav`, [sfzinstruments/karoryfer.black-and-green-guitars](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars) commit `b3b3249d37dc977a1a297bd2dc053e6d9b6b805c`.
- **License:** [CC0 1.0 Universal](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars/blob/b3b3249d37dc977a1a297bd2dc053e6d9b6b805c/LICENSE) (full LICENSE file read at the pinned commit; the readme also states "Royalty-free for all commercial and non-commercial use. Copyright 2022 Karoryfer Lecolds."). Attribution not required; credited in the demo.
- **Notes:** file names are one octave high (file "e4" sounds E3); prepared files are named by real pitch. The recordings sit up to 12 cents sharp in the low register; each file is retuned by its measured amount (`retunedCents` in the manifest).

**Synthesized (not samples):** pad, lead, bass, drums, riser, impact — Tone.js in the browser.

### Considered, not used (this demo)
- **tonejs-instruments** `guitar-electric` (CC-BY 3.0): its source is Karoryfer, available directly as CC0, so the original was used.
- **Salamander Grand Piano** (CC-BY 3.0) and other sfzinstruments pianos: VCSL's Kawai is CC0 and already in our pinned pipeline.

## Cinematic reference (`?reference`) — samples

Date checked: 2026-11-07. Produced by `node scripts/prepare-cinematic-samples.mjs` (mono, trimmed, faded, levelled, 16-bit WAV; every file's pitch measured and named by real pitch). Manifest: `src/audio/slice/cinematicSamples.gen.ts`. 24 files, 5.55 MB, in `public/audio/cinematic/`.

**Violins** — `violins/{55,57,62,66,69,72,76,79,83,86}.wav` and **Celli** — `celli/{40,43,47,50,53,57,60,64}.wav`
- **Source:** VSCO 2 Community Edition by Versilian Studios, `Strings/Violin Section/susVib/VlnEns_susVib_<note>_v1.wav` and `Strings/Cello Section/susvib/susvib_<note>_v1_1.wav`, [sgossner/VSCO-2-CE](https://github.com/sgossner/VSCO-2-CE) commit `440300901dfe9275fd84e0b7763af1f8443ae62e`.
- **License:** [CC0 1.0 Universal](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE) (full LICENSE file read at the pinned commit). Attribution not required.
- **Note:** file names are one octave low (file "A2" sounds A3). Violin `B2_v1` was left out: it measured two octaves off its name.

**Bells (vibraphone, soft mallets)** — `bells/{71,74,77,81,84,88}.wav`
- **Source:** VCSL, `Idiophones/Struck Idiophones/Vibraphone/Soft Mallets/Vibes_soft_<note>_v1_rr1_Main.wav`, commit `c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e` (same pinned commit and licence check as above).
- **License:** CC0 1.0. Attribution not required.
- **Note:** file names are one octave low (file "A4" sounds A5).

## Rule for future assets
Record file, source URL, license, attribution required, and date checked. CC0 or properly attributed CC-BY only; $0 budget.
