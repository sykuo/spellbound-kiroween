# Spellbound

**Make music feel like magic.** Spellbound is a dark-fantasy music instrument for people who have never made music. You choose a grimoire, play a short melody of your own, give it a heartbeat, enchant it, and cast it as a spell. Spellbound keeps every note in tune and in time, so nothing you play can sound wrong. At the end your spell is yours to keep as a sound file.

A Kiroween 2026 entry. Desktop browser, sound on, about two minutes from start to finished song.

**Live demo:** https://sykuo.github.io/spellbound-kiroween/

## The journey

1. **Begin.** One press unlocks the browser's audio.
2. **Choose a grimoire.** Three books, each with its own feeling and instrument. Rest on one to hear its whisper; choosing it swings the book open.
   - *Lunara's Lament* (wistful): your melody on piano, under moonlight.
   - *The Hollow Requiem* (haunted): bowed violins over cellos and a far-off toll; dark and slow, even at its climax.
   - *Solenne's Ascent* (radiant): bright bells over rippling, rising notes.
3. **Create.** Play freely on the eight keys **A–K** to learn the book's voice, then press Record and play a short phrase. It loops back to you: Keep it, or Retry. Each key is in the song's key, and a note that would clash with the chord on a beat is eased to fit. Each grimoire also offers its own example melody.
4. **Build.** Tap the drum (or Space) in any rhythm; your taps become the kick and the bass follows them. Or take the book's ready rhythm.
5. **Enchant** (optional). Cast spells on your melody: **Veil** (dark and distant), **Echo** (each note calls back), **Shimmer** (a bright octave rung with each note).
6. **Cast.** Join a constellation of five stars. The first tap begins the spell; each later star has a ring closing onto it in time with the music, and every catch is judged *Perfect*, *Great* or *Good* with a chime. Your timing sets how brightly the spell shines. The music gathers, takes a breath, releases, and settles to its last note.
7. **Replay.** See your spell: its grimoire, its enchantments, and a **personal sigil** built from what you made (your melody as a mirrored seal, your rhythm as its ring). **Inscribe my spell**: name it, and the song plays while it is written into a **WAV file** named after it, which opens on almost any computer or phone.

Throughout, the circle on the left is a **summoning circle** that fills as you go: your melody carved as runes, your rhythm as an inner ring of stars, each enchantment's mark. **Vesper**, a small hooded spirit, gives one short line of guidance per step. She speaks (a soft wordless babble) only on the grimoire page; her voice can be silenced. A "Back" link returns one step at any time before the cast.

**Keys:** A–K play · Enter keep / continue · Caps Lock or Backspace retry (pressed twice when it would replace what you made) · Space tap, catch a star, or pause the replay · ↑ catch a star · Esc ready rhythm / stop · 1–3 choose a grimoire or a spell · M mute the replay · V silence Vesper · N start over.

## Run it locally

Requires Node 18 or later (the deploy workflow uses Node 22).

```sh
npm install
npm run dev        # http://localhost:5173/
npm run typecheck  # TypeScript, strict
npm test           # Vitest, single run
npm run build      # static site in dist/
npm run preview    # serve the built site
```

Stack: React, TypeScript, Vite and Tone.js. A static site with no back end. The first load downloads about 17 MB of audio samples.

## How it works

- **The user decides, Spellbound handles correctness.** Every grimoire is in E major at one shared tempo, built on its own chord loop. Musical rules live in pure, unit-tested modules (`src/audio/slice/music.ts`, `create.ts`, `guide.ts`, `seed.ts`).
- **One clock.** All musical timing runs through Tone.js's Transport; the page only reads where the music is.
- **Saving.** The finished mix is recorded by a small AudioWorklet as the song plays, then encoded as 16-bit stereo WAV in the browser (`src/audio/capture.ts`, `src/audio/wav.ts`).
- **Visuals.** The circle is one 2D canvas drawn from the real music (`src/ui/slice/LivingPage.tsx`); the constellation and sigil are SVG (`src/ui/Slice.tsx`, `src/ui/slice/sigil.ts`).

## How Kiro was used

Spellbound was built in the Kiro IDE by one person working with Kiro's agent, in short sessions over about three weeks of the submission period.

- **Steering.** Two steering files in `.kiro/steering/` set the rules every task followed: `product.md` (the product principles, the $0 asset budget, no music-production jargon in the UI, the owner's limited time, never silently deciding open questions) and `tech.md` (the audio architecture: one clock, pluggable layers, pure Tone-free music rules, tests where they reduce timing risk).
- **Spec-driven milestones.** The early, riskier work was specified before it was built: requirements, a design and a task list per milestone. This public repository includes two representative specs, unedited: `.kiro/specs/audio-feasibility-spike` (the first milestone, proving the audio engine) and `.kiro/specs/enchanted-instrument` (the milestone that became today's product route, with its task log). Four further milestone specs (sound choices, a hybrid sound experiment, pages, a lo-fi experiment) and an exploration note were also written and are kept in the private development repository with the rest of the history.
- **Propose, approve, build.** Later product work was iterative. The owner played the build, reported what felt wrong (often with a screenshot); Kiro proposed options with a recommendation; the owner approved one; Kiro built it, ran the checks and committed locally. Because the agent cannot hear audio or see the screen, it never judged music or visuals itself: every sound and look was approved by ear and eye. Ideas that didn't work were removed, not kept: a user-played bassline, a bass-style picker, an ending choice, auto-replay and hold-to-cast casting.
- **Tests.** About 420 Vitest tests guard the musical rules and timing: chord-fitting of every key in every grimoire, the bass and cast timing, the sigil, the WAV encoder and the keyboard safeguards. Several are **property-based tests** written with fast-check (for example, that toggling one layer never changes another layer's notes, and that visual pulses start within 50 ms of the sound).
- **Documents as the source of truth.** During development, product intent lived in a PRD that the steering file pulled into every task, every reversal was recorded in a decision log, and a release audit checked the build before publication. Those working documents are private; the specs above still refer to the PRD by name.
- **This repository** is a clean public release copy of the final application (one commit, no development history); the full history is kept privately.

No Kiro agent hooks, MCP servers or custom agents were used.

## Licences and credits

- **Code:** MIT, see [`LICENSE`](LICENSE).
- **Audio:** every sample is CC0 (VCSL piano and vibraphone, VSCO 2 Community Edition strings). Sources and pinned versions: [`docs/audio-licenses.md`](docs/audio-licenses.md).
- **Font:** Cormorant Garamond, SIL Open Font License 1.1.
- Full list: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Experiments (not the product)

Earlier prototypes remain on their own query routes for reference (for example `?live`, `?classic`, `?lofi`, `?reference`; see `src/ui/App.tsx`). They are not part of the submission, and the tests still cover their musical rules. `?riff` needs locally imported guitar recordings that are not in the repository and is a dev-server-only listening test; its notes mention a design document that is kept privately.
