# Requirements Document

## Introduction

The Enchanted Instrument milestone reworks the product route `/` (also `?slice`, `src/ui/Slice.tsx`, `src/audio/slice/engine.ts`, `src/audio/slice/music.ts`, `src/ui/slice/LivingPage.tsx`) so that a beginner can open the grimoire, hear a beautiful melodic idea, deliberately change one note of it, layer a groove and guitar, and cast the rise, in about 90 seconds. It is the last product milestone before the Kiroween 2026 Costume Contest deadline (about 6 days). It reuses the existing engine, instruments, harmony (E major, 125 BPM, four-bar loop Aadd9 · E/G# · C#m7 · Bsus4–B), tapped beat, rise/release/afterglow and Resolve/Float endings.

### Brief audit (time-boxed)

| Judging dimension | Current state | Gap this milestone closes |
| --- | --- | --- |
| Potential Impact | Beginner music-making is compelling, but making a melody from silence is the main barrier. | Guided melody with one chosen note at a time (Requirement 3). |
| Technological Implementation | Strong: sample-accurate engine, balanced sampled piano, pure tested rules. Weak: generated guitar. | One authored, expressive guitar with immediate feedback (Requirement 4). |
| Design | Weakest: fragmented layout, decorative centrepiece, too many controls. | Unified instrument and staged disclosure (Requirements 1, 2). |
| Innovation | Gesture-cast rise and authored-harmony guardrails are distinctive but under-communicated. | A discoverable cast on the Instrument, visibly tied to the composition (Requirements 5, 6). |
| Presentation | No on-screen credits, prototype history, no clean 60–90 s demo path. | Credits and a clean demo path (Requirement 8). |

Kiro usage today: steering (`product.md`, `tech.md`), many specs, Vitest tests. Not yet used: agent hooks, property-based tests (no `fast-check` dependency), MCP or Powers. This milestone adds a task workflow, property-based tests for musical invariants, and an evaluated agent hook (Requirement 9). MCP and Powers stay out of scope.

### Problems reported from manual testing

A. The interface is fragmented. B. Discovery feels like a checklist. C. Melody creation is too hard, and automatic note replacement is hard to understand. D. The guitar is mechanical and slow to be heard. E. Casting is not connected to the composition and is hard to find.

### Success criteria

| Time from first load | Outcome |
| --- | --- |
| 5 s | A new user understands the central interaction and where to click first. |
| 15 s | After one click, the user hears a beautiful idea and sees one note offered for change. |
| 60 s | A recognizable, personalized arrangement is developing. |
| 90 s | The user completes a satisfying cast. |

Criteria marked **[Automated]** are proven by Vitest (unit or property-based) or by build and type checks. Criteria marked **[Manual listening]** or **[Manual visual]** can only be judged by a person and are never claimed as automatically proven. The owner's batched listening session is the single human input needed (see Manual Review Checklist).

### Launch blockers and stretch goals

Every criterion is a **Blocker** unless the table lists it as **Stretch**. Cut Stretch items first; never ship with a Blocker failing.

| Requirement / criteria | Class | Notes |
| --- | --- | --- |
| 1 (all) Unified instrument | Blocker | |
| 2.1–2.6, 2.10 Staged disclosure and revisit | Blocker | |
| 2.7–2.9 Audible layer roles and intensity | Blocker | Manual listening gate |
| 3 (all) Audio unlock and guided melody | Blocker | Highest priority |
| 4.1–4.3, 4.5 Default Groove, Tapped_Beat, Keep/Retry/Skip | Blocker | |
| 4.4 Default-versus-tapped comparison polish | Stretch | |
| 4.6–4.13, 4.15, 4.16 One expressive Guitar_Part with immediate feedback | Blocker | |
| 4.14 Second contrasting Guitar_Part and switching | Stretch | Only if it adds real variety |
| 5 (all) Discoverable cast on the Instrument | Blocker | |
| 6.1–6.9, 6.11 Event-driven visuals | Blocker | |
| 6.10 Reduced-motion refinements | Stretch | Basic reduced-motion handling already exists |
| 7 (all) Reliability and reversibility | Blocker | |
| 8 (all) Credits and demo path | Blocker | |
| 9.1–9.6, 9.8 Kiro usage, property tests | Blocker | |
| 9.7 Agent hook | Stretch | |

**Launch acceptance gates (all Manual, all Blockers):**

1. G1 Seed melody quality: the owner judges the Seed_Phrase beautiful (3.3).
2. G2 Personalization feels authored: the owner judges that changing one note is obvious and audibly theirs (3.18).
3. G3 Guitar expressive: the owner judges the Guitar_Part expressive and heard at once when added (4.15).
4. G4 Cast satisfying: the owner judges the cast satisfying and connected to their melody (5.13).
5. G5 First-time clarity: a first-time user understands the central interaction within 5 seconds (8.4), and the owner, playing as a first-time user, reaches a cast within 90 seconds of first load (8.3).

### Out of scope

New music-creation models, Musical Conversation (`?slice&answer`), generative AI or external APIs, new instruments, DAW or advanced editing, a piano roll, note editor or sequencer, an audio-engine rewrite, expensive graphics technology (heavy shaders, blur, large particle systems, renderer rewrite), export, accounts, social features, new routes or competing prototypes, push and deploy.

### Proposed PRD edits (not applied; owner approval required)

1. §3 Discover/Keep: state that the journey starts from a short authored melodic idea the user personalizes one note at a time, with free play still available.
2. §3 Bass and §9h Phase 2: note that this milestone ships the default-route journey as Create → Build (groove, guitar) → Cast → Replay, and that the Colour and Bass stages are not part of it.
3. §7: add an on-screen credits line to Must ship.

## Glossary

- **Spellbound_App**: The product route `/` (and `?slice`) rendered by `Slice.tsx`.
- **Entrance**: The first screen, showing the closed grimoire and one control labelled "Open the grimoire".
- **Audio_Gesture**: The user's activation of the Entrance control, which unlocks browser audio.
- **Instrument**: The single unified musical centrepiece of the interface: the playing surface, its feedback marks, the keyboard keys and the Cast_Affordance, drawn together.
- **Stage**: One of Create, Build, Cast, Replay.
- **Seed_Phrase**: One fixed, short, original melodic idea (at most two bars) authored as data, fitting the four-bar loop harmony.
- **Chord_Tone**: A pitch belonging to the chord sounding at the moment a note starts.
- **Slot**: One of three to four authored Seed_Phrase notes that the user may personalize. A Slot has an authored start position, length and chord.
- **Chosen_Note**: The one Slot currently highlighted on the Instrument. Exactly one Slot is the Chosen_Note while Mine is selected in the Create Stage.
- **Replacement**: A user-selected pitch for a Slot. It changes only that Slot's pitch.
- **Original**: The unmodified Seed_Phrase, and the mode that plays it.
- **Mine**: The Seed_Phrase with all Replacements applied, and the mode that plays it.
- **Melody**: The phrase currently kept for later Stages: Mine, or the Seed_Phrase when no Replacements exist.
- **Guide_Marks**: Visual indications on the Instrument of which keys sound compatible pitches for the Chosen_Note's chord, each shown at the pitch that will actually sound.
- **Groove**: The authored default rhythm layer (kick, backbeat, hats, bass) that plays without any user programming.
- **Tapped_Beat**: A rhythm made from the user's taps using the existing tap interaction.
- **Guitar_Part**: The authored guitar phrase (one to four bars) tied to the loop harmony, using the existing guitar samples and ring/lift/mute articulations.
- **Pickup**: A short authored guitar flourish (at most one beat long) that plays when the Guitar_Part is added.
- **Layer**: Melody, Groove or Guitar_Part, as a contribution to the arrangement.
- **Layer_Indicator**: A small secondary mark on the Instrument group for a completed Layer.
- **Cast_Affordance**: A visible, interactive glowing upward mark at the foot of the Instrument, shown in the Cast Stage.
- **Cast_Interaction**: Pressing the Cast_Affordance and drawing upward, or holding the ↑ key. It starts and drives the Rise.
- **Rise**: The existing gathering, breath, release and afterglow sequence.
- **Mark**: A persistent or pulsing visual element on the Instrument caused by a real audio event.
- **Event_Queue**: The existing bounded queue of visual event records produced by the scheduler (`SliceEngine.vis`).
- **Music_Rules**: The pure, Tone-free modules in `src/audio/slice/`.
- **Engine**: `SliceEngine`.

## Requirements

### Requirement 1: Unified instrument interface

**User Story:** As a beginner, I want one place to look and play, so that I do not scan the screen to find what to do next.

#### Acceptance Criteria

1. THE Spellbound_App SHALL render exactly one Instrument as the only primary centrepiece, with the playing keys and the Marks they cause inside a single bounding region and no other element of the Spellbound_App placed between the keys and the Marks. **[Manual visual]**
2. THE Spellbound_App SHALL place the controls for the current Stage inside the same visual group as the Instrument, adjacent to the Instrument (guideline: within 48 px of the Instrument's bounding edge at 1440×900). **[Manual visual]**
3. WHILE a Layer is complete, THE Spellbound_App SHALL show that Layer as a Layer_Indicator whose rendered area is smaller than the area of the current Stage's controls combined, and which carries no highlight reserved for the next step. **[Manual visual]**
4. THE Spellbound_App SHALL show exactly one highlighted next step at any time from the end of the Entrance until the user leaves the page. **[Manual visual]**
5. THE Spellbound_App SHALL show at most one on-screen instruction line at a time, and SHALL NOT show the same instruction text in a second location. **[Manual visual]**
6. THE Spellbound_App SHALL contain none of the words "bar", "BPM", "quantize", "low-pass", "delay", "track" or "loop" (case-insensitive, whole word) in any main-UI user-visible string. **[Automated]** (a test over the user-visible string table, excluding the optional fine-tune area)
7. WHEN the viewport is 1440×900, THE Spellbound_App SHALL show the whole Instrument, the current Stage controls and the highlighted next step without page scrolling, in every Stage. **[Manual visual]**
8. WHEN the viewport is 1280×720, THE Spellbound_App SHALL show the whole Instrument, the current Stage controls and the highlighted next step without page scrolling, in every Stage. **[Manual visual]**
9. THE Spellbound_App SHALL use the existing dark-fantasy look, and SHALL NOT present dashboard cards (separate bordered panels holding unrelated groups of controls) or a DAW-style layout (a timeline, mixer strips or a track list). **[Manual visual]**
10. WHEN the Stage changes, THE Spellbound_App SHALL show only the controls of the new Stage, SHALL remove the controls of the previous Stage, and SHALL keep the Melody visible throughout the change. **[Manual visual]**

### Requirement 2: Staged progressive disclosure and revisiting

**User Story:** As a beginner, I want each step to change the music clearly and to return to an earlier choice, so that the journey feels like discovery and not a checklist.

#### Acceptance Criteria

1. WHEN the Audio_Gesture completes, THE Spellbound_App SHALL start in the Create Stage, show the Melody controls, and show no Build or Cast controls. **[Manual visual]**
2. WHEN the user keeps the Melody, THE Spellbound_App SHALL move to the Build Stage, show the Groove control, and keep the Guitar_Part and Cast controls hidden. **[Manual visual]**
3. WHEN the user keeps or skips the Groove, THE Spellbound_App SHALL hide the Groove control, show the Guitar_Part control, and keep the Cast controls hidden. **[Manual visual]**
4. WHEN the user keeps or skips the Guitar_Part, THE Spellbound_App SHALL move to the Cast Stage and show the Cast_Affordance as the way to start the Rise. **[Manual visual]**
5. WHEN the Rise ends, THE Spellbound_App SHALL move to the Replay Stage and show the user's creation as the centrepiece, with Replay and Create again as the only two actions. **[Manual visual]**
6. WHEN the user adds or removes a Layer, THE Engine SHALL apply the change at the next bar boundary and not before it, using the existing quantization rules. The Pickup (4.11) is the one authored exception: WHEN the Pickup is added, THE Engine SHALL start it at the next beat boundary and not before it. **[Automated]**
7. WHEN a Layer is added, THE Spellbound_App SHALL produce an audible change in the arrangement that a listener can identify as that Layer. **[Manual listening]**
8. THE Spellbound_App SHALL give each Layer a distinct audible role, and SHALL NOT play the Groove or Guitar_Part at full intensity at the moment it is added. **[Manual listening]**
9. WHILE the Stage advances from Create to Cast, THE Spellbound_App SHALL increase arrangement intensity at each Stage transition, so that the Cast Stage is the most intense point before the Rise. **[Manual listening]**
10. WHEN the user selects a Layer_Indicator before the Cast_Interaction begins, THE Spellbound_App SHALL show only that Layer's controls (Melody: Create controls; Groove: tap controls; Guitar_Part: guitar controls) in place of the current Stage's controls, SHALL keep the music playing, and WHEN the user keeps or skips there, SHALL return to the Stage the user left. **[Automated]** (state check) / **[Manual visual]** (only one control group visible)

### Requirement 3: Audio unlock and guided melody personalization

**User Story:** As a beginner, I want to hear a beautiful melodic idea after one obvious click and change one highlighted note of it, so that I can see and hear my own authorship without knowing what to play.

#### Acceptance Criteria

1. THE Spellbound_App SHALL attempt no audio (no audio context creation, no `Tone.start()`, no scheduled sound) before the Audio_Gesture. **[Automated]** (check that audio start is reachable only from the Entrance control handler)
2. THE Entrance SHALL show one clearly labelled control, "Open the grimoire", as the only highlighted next step, so that the single gesture is obvious. **[Manual visual]**
3. WHEN the Audio_Gesture completes, THE Engine SHALL start playing the Seed_Phrase over the loop harmony at the next bar boundary, with no further user input. **[Automated]** (scheduled start time falls on a bar boundary) / the beauty of the result is gate G1 **[Manual listening]**
4. IF audio fails to unlock, THEN THE Spellbound_App SHALL show the existing audio error with a retry control (see 7.7).
5. THE Seed_Phrase SHALL be authored data of at most two bars, original to this project. **[Automated]** (length check; originality is a human assertion recorded in the task log)
6. THE Seed_Phrase SHALL start on a Chord_Tone of its first sounding chord and end on a Chord_Tone of its last sounding chord. **[Automated]** (property test)
7. THE Seed_Phrase SHALL define three to four Slots, each a Seed_Phrase note with an authored start position, length and chord. **[Automated]** (shape check)
8. WHILE Mine is selected in the Create Stage, THE Instrument SHALL highlight exactly one Slot as the Chosen_Note, starting with the first Slot, and SHALL show Guide_Marks for that Slot's chord. WHILE Original is selected, THE Instrument SHALL hide the Guide_Marks together with the Chosen_Note highlight, and WHEN Mine is reselected, THE Instrument SHALL show both again. **[Manual visual]** (the Chosen_Note selection state is **[Automated]**)
9. WHEN the user activates the next or previous control (on-screen buttons or the → and ← keys), THE Engine SHALL move the Chosen_Note to the next or previous Slot, cycling from the last Slot to the first and the reverse, and SHALL leave the Seed_Phrase and all Replacements unchanged. **[Automated]**
10. WHEN the user plays a key while a Chosen_Note exists, THE Engine SHALL sound that key within 50 ms of the key press, and SHALL store a Replacement that sets the Chosen_Note Slot's pitch to the pitch sounded. **[Automated]** (storage) / **[Manual listening]** (latency)
11. WHEN a Replacement is stored, THE Engine SHALL change only that Slot's pitch and SHALL leave the start position and length of every note unchanged. **[Automated]** (property test: for any Slot, key and prior state, only the chosen Slot's pitch differs; note count, starts and lengths are identical)
12. WHEN the Melody next reaches the Chosen_Note's position after a Replacement while Mine is selected, THE Engine SHALL play the Replacement pitch in context with the harmony, and SHALL play it on every later repeat until the user chooses Retry. **[Automated]** (property test: Mine's event list is identical across repeats)
13. WHEN the user selects Original, THE Engine SHALL, from the next bar boundary, play the unmodified Seed_Phrase, SHALL retain all Replacements, and SHALL hide the Chosen_Note highlight. WHEN the user selects Mine, THE Engine SHALL, from the next bar boundary, play the Seed_Phrase with all retained Replacements and SHALL show the Chosen_Note highlight. **[Automated]** (property test: Original's event list equals the Seed_Phrase for any Replacements; Mine restores them)
14. WHEN the user plays a key while no Chosen_Note exists (Original selected, or any Stage other than Create), THE Engine SHALL sound the key and SHALL NOT store a Replacement. **[Automated]**
15. WHEN the user chooses Retry, THE Engine SHALL discard all Replacements, SHALL keep the Seed_Phrase playing without a gap longer than one bar, and SHALL reset the Chosen_Note to the first Slot. **[Automated]**
16. WHEN the user keeps the Melody, THE Engine SHALL use the Melody as the phrase for all later Stages, the Rise and the ending, using the unmodified Seed_Phrase when no Replacements exist. **[Automated]**
17. THE Engine SHALL sound for each key exactly the pitch that the Guide_Marks computation shows for that key and the Chosen_Note's chord, by using the same pure function for both, so that no pitch is altered after the user has seen the guide. Keys whose pitch would clash SHALL be shown at the adjusted pitch that will sound, and THE Engine SHALL NOT sound an on-beat pitch that is a half step above a Chord_Tone. **[Automated]** (property test over all eight keys × all four chords: sounded pitch equals shown pitch; no clashing on-beat pitch)
18. WHEN the owner replaces one or two Slots, THE owner SHALL judge that the change is obvious, audibly theirs, still pleasant, and inviting another try (gate G2). **[Manual listening]**
19. WHILE the Create Stage is active, THE Spellbound_App SHALL keep all eight keys playable, and SHALL present no piano roll, note editor, step sequencer or choice among preset melodies. **[Automated]** (eight keys) / **[Manual visual]** (absence of editors)

### Requirement 4: Rewarding layers: Groove and one expressive Guitar_Part

**User Story:** As a beginner, I want a good groove and a guitar with character that I hear at once, so that each added layer makes the song feel more mine.

#### Acceptance Criteria

1. WHEN the Build Stage shows the Groove, THE Engine SHALL start playing the default Groove (kick, backbeat, hats, bass) at the next bar boundary, with no user input other than reaching that stage. **[Automated]** (Groove events scheduled from the next bar start)
2. WHEN the user completes the existing one-bar tap interaction, THE Engine SHALL store the taps as a Tapped_Beat of exactly one bar and, from the next bar boundary, SHALL play it as the Groove kick pattern, repeating each bar. The Engine SHALL keep the default backbeat, hats and bass playing. **[Automated]** (event list check)
3. IF the tap interaction ends with zero taps, THEN THE Engine SHALL discard it, SHALL keep the previous Groove playing, and THE Spellbound_App SHALL show that no beat was recorded. **[Automated]** (state check) / **[Manual visual]** (the indication)
4. WHILE a Tapped_Beat exists, THE Spellbound_App SHALL let the user switch between the default Groove and the Tapped_Beat, and THE Engine SHALL apply each switch at the next bar boundary without stopping or restarting the music. **[Automated]** (state switch and bar-boundary timing); the audible comparison is **[Manual listening]**
5. WHEN the user chooses Keep, Retry or Skip for the Groove, THE Spellbound_App SHALL apply that choice at the next bar boundary. Keep SHALL retain the current Groove. Retry SHALL reopen the tap interaction while the current Groove keeps playing. Skip SHALL remove the Groove Layer. **[Automated]**
6. THE Engine SHALL define one Guitar_Part as authored data of one to four bars, original to this project. **[Automated]** (shape check)
7. THE Engine SHALL include at least one rest in the Guitar_Part and SHALL place notes on fewer than half of its sixteenth-note positions. **[Automated]** (property test)
8. THE Engine SHALL select Guitar_Part pitches so that each note starting on a beat is a Chord_Tone of the chord sounding at its start. **[Automated]** (property test)
9. THE Engine SHALL keep every Guitar_Part pitch within MIDI 52 to 85. **[Automated]**
10. THE Guitar_Part module SHALL accept no Melody notes as input material for its notes, so that the Guitar_Part never mechanically echoes the Melody. The only Melody-dependent input SHALL be the Melody's last note or final chord, used for the ending in 4.12. **[Automated]** (signature check)
11. WHEN the user adds the Guitar_Part, THE Engine SHALL play the Pickup at the next beat, and SHALL start the Guitar_Part at the next bar boundary at the phrase position that matches the current position in the four-bar loop, so that it sounds in tune with the harmony without waiting for the loop start. **[Automated]** (start-time and phrase-position check; time from add to first guitar sound at most one beat)
12. WHERE the Melody's last note differs from the Guitar_Part's authored ending, THE Engine SHALL change only the Guitar_Part's final note, to a Chord_Tone of the ending chord within MIDI 52 to 85. WHEN several Chord_Tones of the ending chord lie within MIDI 52 to 85, THE Engine SHALL choose the one closest in pitch to the originally authored final note, and the lower of two equally close Chord_Tones. **[Automated]**
13. THE Guitar_Part SHALL use only the existing ring, lift and mute articulations and the existing guitar samples. **[Automated]** (no new asset files; `docs/audio-licenses.md` unchanged)
14. WHERE a second contrasting Guitar_Part exists, THE Spellbound_App SHALL offer a switch between the two, and THE Engine SHALL apply it at the next bar boundary. The second Guitar_Part SHALL meet 4.6 to 4.13. **[Automated]** (**Stretch**)
15. WHEN the owner adds the Guitar_Part and listens over the full four-bar loop, THE owner SHALL judge that guitar sound arrives promptly, that the part is expressive and intentional, with audible silence between phrases, and not mechanical (gate G3). **[Manual listening]**
16. WHEN the user removes a Layer (Skip, or removing the Guitar_Part), THE Engine SHALL stop that Layer's new notes at the next bar boundary and SHALL leave the other Layers' scheduled events unchanged. **[Automated]** (property test over add/remove sequences: remaining Layers' event lists are unchanged)

### Requirement 5: Discoverable cast on the Instrument

**User Story:** As a beginner, I want to see exactly where and how to start the cast, so that the climax feels like my own gesture.

#### Acceptance Criteria

1. WHILE the Stage is Cast, THE Instrument SHALL show the Cast_Affordance inside its own bounds, and THE Spellbound_App SHALL show no separate casting panel or side-panel Cast button. **[Manual visual]**
2. WHILE the Stage is Cast and before the Cast_Interaction begins, THE Spellbound_App SHALL show one instruction line adjacent to the Cast_Affordance that tells the user to press the glowing mark and draw upward, or hold the ↑ key. THE Spellbound_App SHALL hide the line once the Cast_Interaction begins. **[Manual visual]**
3. THE Spellbound_App SHALL accept exactly two ways to start and drive the Rise: pressing the Cast_Affordance and drawing upward, and holding the ↑ key. **[Automated]**
4. THE Spellbound_App SHALL NOT respond to the R key or the ↓ key. **[Automated]**
5. WHEN the Cast_Interaction begins, THE Engine SHALL start the gathering at the next bar boundary using the existing Rise infrastructure. **[Automated]** (existing tests)
6. WHILE the Cast_Interaction is held, THE Engine SHALL set the charge from 0 to 1 in proportion to the upward drag distance or the ↑ hold time, and SHALL drive the gathering energy from that charge. WHILE both the upward drag and the ↑ hold are active, THE Engine SHALL set the charge to the maximum of the charge contributions of the two inputs, so that neither input is ignored and switching between them causes no jump in charge. **[Automated]**
7. IF the user releases the Cast_Interaction before the charge reaches 1, THEN THE Engine SHALL hold the charge reached and SHALL NOT start the release; THE user SHALL be able to continue the gesture from the Cast_Affordance. IF no full charge is reached within the existing maximum gathering length, THEN THE Engine SHALL release by itself (existing behaviour). **[Automated]**
8. WHEN the charge reaches 1, THE Engine SHALL start the breath and then the 8-bar release and 4-bar afterglow using the existing sequence. **[Automated]** (existing tests)
9. THE Spellbound_App SHALL keep the existing Resolve and Float endings and SHALL add no new ending or casting mechanic.
10. WHEN the ending is chosen, THE Engine SHALL select a final chord that contains the Melody's last note. **[Automated]** (existing property: final chord contains held note)
11. WHILE the Rise gathers, THE Engine SHALL increase the audible energy of the Layers the user chose and SHALL NOT introduce Layers the user did not choose. **[Automated]** (event-list check); the felt build is **[Manual listening]**
12. WHEN the release lands, THE Engine SHALL play the user's Melody and the Layers the user chose. **[Automated]**
13. WHEN the owner casts a rise on their own composition, THE owner SHALL judge the cast a satisfying climax that feels connected to that composition (gate G4). **[Manual listening]**

### Requirement 6: Visual feedback tied to real audio events

**User Story:** As a beginner, I want the picture to react to what I play, so that I see the cause of every sound.

#### Acceptance Criteria

1. WHEN a Melody note event is heard, THE Instrument SHALL add a persistent Mark at the position and key of that note within 50 ms of the event's audio time, and SHALL keep the Mark while that note remains in the Melody. **[Automated]** (Mark created from a queue record; Mark replaced when a Replacement changes the note)
2. WHEN a Groove kick or snare event is heard, THE Instrument SHALL start a pulse within 50 ms of the event's audio time, and the pulse SHALL end within 400 ms of starting. **[Automated]** (pulse start time compared with the record's audio time)
3. WHEN a Guitar_Part or Pickup note event is heard, THE Instrument SHALL show a Mark that differs from Melody Marks in both shape and colour. **[Manual visual]**
4. WHEN a Layer is added, THE Instrument SHALL show that Layer's Marks as its events are heard, and SHALL keep all existing Marks visible. **[Automated]** (Mark count after adding a Layer is at least the count before)
5. WHILE the Rise gathers, THE Instrument SHALL change its appearance in proportion to the cast charge, from 0% to 100%. **[Manual visual]**
6. WHEN the Rise release lands, THE Instrument SHALL show a release state that differs from both the gathering state and the idle state, and SHALL return to the idle state within 2 seconds. **[Manual visual]**
7. THE Spellbound_App SHALL read Marks only from the Event_Queue and the existing waveform analyser, and SHALL add no audio nodes. **[Automated]** (import/structure check)
8. THE Spellbound_App SHALL limit live particles to 160 and SHALL use no blur, shadow filters or shaders. **[Automated]** (source check)
9. IF the Event_Queue is full, THEN THE Spellbound_App SHALL discard the oldest record and SHALL keep rendering without error. **[Automated]**
10. WHERE the user prefers reduced motion, THE Spellbound_App SHALL show no particles, ripples or moving rim, and SHALL still show Marks and pulses as static changes. **[Automated]** (source check) (**Stretch** for refinements beyond existing handling)
11. WHEN the owner plays each Layer, THE owner SHALL be able to name which sound caused each visual change. **[Manual visual]**

### Requirement 7: Reliability and reversibility

**User Story:** As the owner, I want the existing engine to keep working, so that the demo does not break.

#### Acceptance Criteria

1. THE Spellbound_App SHALL schedule all musical timing through `Tone.Transport` only, with zero occurrences of `setInterval` or `setTimeout` used for musical timing in `src/audio/slice/`. **[Automated]**
2. THE Spellbound_App SHALL keep Music_Rules free of Tone.js and React imports, with zero import statements from `tone` or `react` in any Music_Rules module under `src/audio/slice/`. **[Automated]**
3. WHEN `npm test` runs, THE test suite SHALL pass all 282 existing tests with zero failures, zero skipped tests and no existing test deleted or weakened to make it pass, except tests of behaviour this spec explicitly replaces (automatic nearest-sixteenth personalization, R key, side-panel Cast button), which SHALL be replaced by tests of the new behaviour and listed in the task log. **[Automated]**
4. WHEN `npm run build` runs, THE build SHALL exit with code 0 and report zero TypeScript errors under the strict compiler settings. **[Automated]**
5. THE milestone SHALL add zero new routes, zero new instruments, zero new audio asset files and zero network requests to a back end. **[Automated]** (compared against the starting commit)
6. THE milestone SHALL be committed locally in small commits on the current branch and SHALL NOT be pushed or deployed. (Process rule, checked by the owner.)
7. IF the audio fails to start, THEN THE Spellbound_App SHALL show the existing audio error message with a retry control, SHALL keep the rest of the interface visible, and SHALL start audio when retry is activated and the failure cause has cleared. **[Manual visual]**

### Requirement 8: Presentation and demo path

**User Story:** As a judge, I want a clean 60–90 second demo with visible credits, so that I can see the whole journey quickly.

#### Acceptance Criteria

1. WHILE the Spellbound_App is displayed, THE Spellbound_App SHALL show a credits line that names the sampled piano as "VCSL" with license "CC0" and the sampled guitar as "Karoryfer" with license "CC0", with text no larger than the smallest body text in the main UI, outside the Instrument's bounds and overlapping no interactive control. **[Manual visual]**
2. THE Spellbound_App SHALL contain no user-visible main-UI text that includes the words "prototype", "experiment", "milestone" or "phase", or that describes earlier versions of the app. **[Automated]** (case-insensitive string table check)
3. WHEN the owner, playing as a first-time user without reading documentation, completes the journey, THE owner SHALL reach a cast within 90 seconds of first load (gate G5). **[Manual listening]** (timed run)
4. WHEN the owner and, if available, one other person first see the page, THE owner and that person SHALL confirm the central interaction and the first click are clear within 5 seconds (gate G5). **[Manual visual]**

### Requirement 9: Kiro usage

**User Story:** As the contest entrant, I want the work to show good use of Kiro, so that the process is traceable.

#### Acceptance Criteria

1. THE repository SHALL include, for this spec, a requirements document, a design document and a tasks document, and the tasks document SHALL list every task with a status of not started, in progress or done. **[Manual visual]**
2. WHEN a constraint is agreed in this spec, THE repository SHALL record it as a short addition (at most 10 lines) to `.kiro/steering/product.md` or `.kiro/steering/tech.md`, and `docs/PRD.md` SHALL remain unedited by this spec's tasks. **[Manual visual]**
3. THE repository SHALL list `fast-check` as a dev dependency in `package.json` and SHALL include at least one Vitest property-based test for each **[Automated]** invariant group in Requirements 3, 4 and 5 (Slot replacement and Original/Mine, note and chord compatibility, phrase boundaries, Layer toggling). **[Automated]**
4. THE property-based tests SHALL run with at least 100 generated cases each, and `npm test` SHALL pass with them included. **[Automated]**
5. THE property-based tests SHALL assert only musical invariants over Music_Rules and Layer state and SHALL NOT assert subjective sound quality. **[Automated]**
6. IF a property-based test fails, THEN THE test run SHALL report the failing seed and the shrunk counterexample so the failure can be replayed. **[Automated]**
7. WHERE an agent hook is judged useful, THE repository SHALL include exactly one hook that, on save of a file in `src/audio/slice/`, runs the type check and the Music_Rules tests once (not in watch mode). **[Manual visual]** (**Stretch**)
8. THE design document SHALL record the hook evaluation and decision (included or not included, with the reason), whether or not a hook is added. **[Manual visual]**

## Manual Review Checklist (owner, one batched session)

1. Visual: first load shows only the "Open the grimoire" control; no sound before the click (3.1, 3.2).
2. Listen: Seed_Phrase is beautiful and original-sounding (3.3, 3.5; gate G1).
3. Listen and visual: one note is highlighted; ←/→ moves it; playing a key sounds at once and is heard in the next repeat; Original/Mine and Retry behave as described; Guide_Marks match what sounds (3.8–3.18; gate G2).
4. Listen: adding each Layer is clearly audible and intensity builds (2.7–2.9).
5. Listen: default Groove and Tapped_Beat comparison (4.4, **Stretch**).
6. Listen: the guitar is heard at the next beat via the Pickup, joins in tune, has personality and silence (4.11, 4.15; gate G3). Second part only if built (4.14, **Stretch**).
7. Visual: revisiting a completed Layer shows only that Layer's controls (2.10).
8. Listen and visual: the cast affordance and prompt are findable; the cast is satisfying and uses the user's Melody (5.1, 5.2, 5.13; gate G4).
9. Visual: layout at 1440×900 and 1280×720, one next step, Marks, credits (Requirements 1, 6, 8).
10. Timed run: 5 s, 15 s, 60 s, 90 s success criteria (8.3, 8.4; gate G5).

## Resolved decisions (owner-approved)

- Stage names stay the plain labels Create, Build, Cast, Replay, with ritual wording only in secondary text.
- One authored Guitar_Part ships; a second contrasting part is a Stretch goal, built only if it adds real variety.
- One fixed Seed_Phrase, to keep the 15-second experience reliable.
