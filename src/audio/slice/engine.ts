/**
 * ?slice engine: one per-sixteenth Transport callback asks the pure rules (music.ts) what starts at
 * that step and plays it on the signature instruments (SignatureDemo: sampled piano and guitar,
 * synthesized pad, lead, bass and drums, one shared reverb and delay). Temporary proof of concept.
 *
 * Live notes and taps are stamped at the *heard* time (what the player was listening to when they
 * pressed), so a take is placed where it was meant. Takes are closed by the scheduler when they reach
 * their end, so the first repeat starts exactly on time.
 *
 * Visuals: every event played is also appended (as a small record with its audio time) to a bounded
 * queue the canvas reads at its own pace. Nothing is added to the audio graph for the visuals; the
 * waveform comes from the analyser the output meter already has.
 */
import * as Tone from 'tone';
import { heardTime } from '../live-timing';
import { SignatureDemo } from '../signature/demo';
import { anchoredTaps, captureState, fallbackStart, keptNotes, type CaptureState } from './create';
import { guideAndSound } from './guide';
import { MoodVoices } from './moodVoices';
import { WavCapture } from '../capture';
import { GUITAR_PART, guitarPitchAt, type GuitarNote } from './guitarPart';
import { SEED_PHRASE, cycleSlot, exampleMelody as bookMelody, resolveMelody, type Replacements } from './seed';
import {
  BAR,
  BPM,
  KEYS,
  MAX_GATHER,
  MIN_GATHER,
  NOTE_VEL,
  DEFAULT_GROOVE_TAPS,
  HAUNTED_GROOVE_TAPS,
  OFF,
  S16,
  beatTap,
  beginBeat,
  beginTake,
  chordAt,
  closeBeat,
  closeTake,
  ctxOf,
  emptyPlan,
  endStep,
  eventsAt,
  finalBarOf,
  isOn,
  journeyPlan,
  onBeat,
  takeNoteOff,
  takeNoteOn,
  type BassStyle,
  type Beat,
  type BeatTake,
  type Decision,
  type Motif,
  type Mood,
  type SpellName,
  type Ending,
  type MotifNote,
  type Plan,
  type SliceEvent,
  type Take,
  type Timing,
} from './music';

export type EngineMode = 'live' | 'journey' | 'ending' | 'stopped';
/** What the user built, in order, as it stood when the song rose. */
export interface Story {
  order: Decision[];
  /** A guitar of either kind was playing. */
  guitar: boolean;
  /** The guitar was the authored Guitar_Part (not the older generated echo). */
  guitarPart: boolean;
  /** Which Groove was in use (null when none). */
  groove: 'default' | 'tapped' | null;
  /** The tapped beat's taps (null unless `groove` is 'tapped'). */
  taps: number[] | null;
  /** How many bars the cast gathered for (including the breath). */
  gatherBars: number;
}
/** One thing the canvas can show, with the audio time it is heard. */
export type VisualEvent = { seq: number; t: number } & (SliceEvent | { type: 'live'; key: number } | { type: 'tap' });
const VIS_MAX = 320;
/** Seconds of the final chord's tail kept after the song's end in the saved file (the reverb decays in about 3.4 s). */
export const SONG_TAIL = 4;
/** Guitar tails (seconds after a note is let go): a ringing note, and a fretted note lifted off. */
const GUITAR_RING = 1.4;
const GUITAR_LIFT = 0.3;
/** Your phrase's level while you make a beat: soft, silent, or full (M cycles). */
export const MELODY_LEVELS = [0.35, 0, 1];

function heardNow() {
  const raw = Tone.getContext().rawContext as AudioContext;
  return heardTime(raw.currentTime, raw.outputLatency ?? 0, raw.baseLatency ?? 0);
}
/** The audio time being heard now (for the canvas). */
export const heardAudioTime = heardNow;

export class SliceEngine {
  readonly demo = new SignatureDemo();
  plan: Plan = emptyPlan();
  /** Waiting for the first note of a phrase take. */
  armed = false;
  take: Take | null = null;
  /** The last closed take: a note stamped before its end (but heard after the scheduler closed it) still joins it. */
  private lastTake: Take | null = null;
  beatTake: BeatTake | null = null;
  private lastBeat: BeatTake | null = null;
  /** The order layers were first added in. */
  private order: Decision[] = [];
  story: Story | null = null;
  mode: EngineMode = 'stopped';
  /** Visual events, oldest first (bounded). */
  readonly vis: VisualEvent[] = [];
  private seq = 0;
  private cursor = -1;
  private held = new Map<number, number>();
  private listeners = new Set<() => void>();
  onEnd: () => void = () => {};

  /** Each grimoire's own melody voice and the haunted cellos (created once the demo's graph exists). */
  private voices!: MoodVoices;

  async load() {
    // the product never plays the guitar (its step is set aside), so its recordings are not downloaded
    await this.demo.load({ guitar: false });
    this.voices = new MoodVoices(this.demo);
    // saving the song needs an AudioWorklet; without one the rest works and the Save button is not offered
    await this.capture.init(this.demo.output);
    // the cast's star chime: a small bell, in the mix's own reverb and echo
    this.chime = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 3,
      modulationIndex: 9,
      oscillator: { type: 'sine' },
      modulation: { type: 'sine' },
      envelope: { attack: 0.002, decay: 0.7, sustain: 0, release: 0.9 },
      modulationEnvelope: { attack: 0.002, decay: 0.25, sustain: 0, release: 0.3 },
    } as Partial<Tone.FMSynthOptions>);
    this.chime.maxPolyphony = 10;
    this.chime.volume.value = -10;
    this.chime.connect(this.demo.addBus(0.6, 0.45, 0.22));
    await Tone.loaded();
    // Draw drops a callback that runs more than its expiration late (0.25 s by default): a busy frame could then
    // lose the song's end and leave the page stuck on the cast. Allow it to run late instead.
    Tone.getDraw().expiration = 5;
    this.demo.setTempo(BPM);
    this.demo.setLevel(0.85);
  }

  subscribe(f: () => void) {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }
  private emit() {
    this.listeners.forEach((f) => f());
  }
  private emitAt(time: number) {
    Tone.getDraw().schedule(() => this.emit(), time);
  }
  private visual(t: number, e: SliceEvent | { type: 'live'; key: number } | { type: 'tap' }) {
    this.vis.push({ seq: ++this.seq, t, ...e } as VisualEvent);
    if (this.vis.length > VIS_MAX) this.vis.splice(0, this.vis.length - VIS_MAX);
  }

  /** The step being heard now (fractional; negative before the start). */
  heardStep(): number {
    if (this.mode === 'stopped') return -1;
    const heard = heardNow();
    // until the transport's scheduled start is heard, the previous run's last position is still in the timeline:
    // report "not started" instead, so nothing reads the old song's end as this one's
    if (heard < this.startsAt) return -1;
    const tr = Tone.getTransport();
    return tr.getTicksAtTime(Math.max(0, heard)) / (tr.PPQ / 4);
  }
  /** The audio time the current run's transport starts (see start()). */
  private startsAt = 0;
  /** The next bar the scheduler has not started yet. */
  nextBar(): number {
    return Math.floor(Math.max(this.cursor, this.heardStep()) / BAR) + 1;
  }

  // ── transport ──

  private start(plan: Plan, mode: EngineMode, fromStep = 0) {
    const tr = Tone.getTransport();
    tr.stop();
    tr.cancel(0);
    this.demo.releaseEverything();
    this.voices?.releaseAll();
    this.plan = plan;
    this.mode = mode;
    this.cursor = fromStep - 1;
    tr.bpm.value = BPM;
    const tick = tr.PPQ / 4;
    const from = `${Math.round(fromStep * tick)}i`;
    tr.position = from;
    tr.scheduleRepeat((time) => this.step(Math.round(tr.getTicksAtTime(time) / tick), time), '16n', 0);
    this.startsAt = Tone.now() + 0.12;
    tr.start(this.startsAt, from);
    this.emit();
  }

  private stopTransport() {
    const tr = Tone.getTransport();
    tr.stop();
    tr.cancel(0);
    const now = Tone.now();
    this.demo.padShape(320, 0, now, now + 0.3);
    this.mode = 'stopped';
    this.cursor = -1;
  }

  /** Begin: the foundation, with nothing made yet. */
  begin() {
    this.resetTrying();
    this.armed = false;
    this.take = this.lastTake = null;
    this.beatTake = this.lastBeat = null;
    this.order = [];
    this.story = null;
    this.mode_ = 'mine';
    this.replacements = {};
    this.chosenSlot = 0;
    this.creating = true;
    this.pendingGroove = null;
    this.noBeatRecorded = false;
    this.melodyKept = false;
    this.pendingNotes = null;
    this.exampleMelody = false;
    this.pendingBass = null;
    this.shine = 1;
    this.castGrades = { perfect: 0, great: 0, good: 0 };
    this.songTake++;
    this.capture.cancel();
    this.songWav = null;
    const plan = emptyPlan();
    // the chosen grimoire's foundation plays alone; the book listens for the user's own melody (the first note
    // starts the take), and the captured phrase is gently tidied towards the beat. No spells yet.
    plan.timing = 'tidied';
    plan.mood = this.mood;
    this.previewing = null;
    this.demo.setLevel(0.85);
    this.demo.setMelodySpells(false, false, Tone.now());
    this.start(plan, 'live');
    // free play first: the keys sound over the foundation and nothing records until the user asks (arm())
    this.armed = false;
    this.emit();
  }

  /** From free play: listen for the user's melody (their next note starts the recording). */
  arm() {
    if (!this.creating || this.mode !== 'live' || this.take) return;
    this.armed = true;
    this.plan.motif = null;
    this.plan.muted = false;
    this.exampleMelody = false;
    this.emit();
  }

  /** A bass style waiting for the next bar line. */
  private pendingBass: BassStyle | null = null;
  /** The bass style heard now, or the one about to land. */
  get bassStyle(): BassStyle {
    return this.pendingBass ?? this.plan.bassStyle;
  }
  /** True while a new bass style waits for the next bar line. */
  get bassPending() {
    return this.pendingBass !== null;
  }
  /** Choose how the bass moves (Build); it changes on the next bar line, the music never stops. */
  setBassStyle(style: BassStyle) {
    if (this.mode !== 'live' || this.plan.riseBar !== null || this.creating) return;
    this.pendingBass = style === this.plan.bassStyle ? null : style;
    this.emit();
  }

  private step(step: number, time: number) {
    this.cursor = step;
    if (step % BAR === 0 && this.pendingNotes) this.applyPending();
    if (step % BAR === 0 && this.pendingBass) {
      this.plan.bassStyle = this.pendingBass;
      this.pendingBass = null;
      this.emitAt(time);
    }
    if (step % BAR === 0 && this.pendingGroove) {
      const using = this.pendingGroove;
      this.pendingGroove = null;
      if (!this.plan.beatMode && this.canUseGroove(using)) {
        this.plan.grooveUsing = using;
        this.emitAt(time);
      }
    }
    if (this.take && step >= this.take.end) {
      // the phrase take is over: it plays back from here, for you to keep or try again
      this.plan.motif = closeTake(this.take);
      this.plan.muted = false;
      this.lastTake = this.take;
      this.take = null;
      this.armed = false;
      this.phraseReview = true;
      this.emitAt(time);
    }
    if (this.beatTake && step >= this.beatTake.end) {
      // the beat take is over: your taps play back as a groove from this bar, for you to keep or try again
      // the user's taps become the kick and the bass rhythm, always anchored on the downbeat so the groove holds
      this.plan.beat = { taps: anchoredTaps(closeBeat(this.beatTake)), at: Math.floor(step / BAR) };
      this.plan.beatMuted = false;
      this.lastBeat = this.beatTake;
      this.beatTake = null;
      if (!this.plan.beatMode) this.commitBeat();
      this.emitAt(time);
    }
    const { riseBar: R, releaseBar: Rel } = this.plan;
    if (step % BAR === 0 && R !== null && Rel === null && Math.floor(step / BAR) >= R + MAX_GATHER - 1) {
      // nobody finished the cast: it releases by itself (this bar is the breath)
      this.plan.releaseBar = Math.floor(step / BAR) + 1;
      this.plan.charge = 1;
      if (this.story) this.story.gatherBars = this.plan.releaseBar - R;
      this.emitAt(time);
    }
    this.playPickup(step, time);
    for (const e of eventsAt(step, this.plan)) this.play(e, time);
  }

  private play(e: SliceEvent, time: number) {
    const d = this.demo;
    if (e.type === 'note') {
      const t = time + e.offset;
      const dur = e.dur * S16;
      // the user's melody (and its Shimmer) plays on the melody's own path, where Veil and Echo apply
      // the user's melody plays in the grimoire's own voice (piano, bowed violins or bells); Shimmer's octave stays
      // on the piano, so it never pushes the bells out of their range
      if (e.inst === 'piano' && e.motif && e.shimmer) d.melodyNote(e.midi, t, dur, e.vel);
      else if (e.inst === 'piano' && e.motif) this.voices.melody(this.plan.mood, e.midi, t, dur, e.vel);
      else if (e.inst === 'piano') d.pianoNote(e.midi, t, dur, e.vel);
      else if (e.inst === 'cello') this.voices.cellos(e.midi, t, dur, e.vel);
      else if (e.inst === 'guitar') d.guitarNote(e.midi, t, dur, e.vel, e.art === 'mute', e.art === 'lift' ? GUITAR_LIFT : e.art === 'ring' ? GUITAR_RING : undefined);
      else if (e.inst === 'pad') d.padNote(e.midi, t, dur, e.vel);
      else if (e.inst === 'lead') d.leadNote(e.midi, t, dur, e.vel);
      else d.bassNote(e.midi, t, dur, e.vel);
      if (e.inst !== 'pad') this.visual(t, e);
    } else if (e.type === 'drum') {
      d.drum(e.kind, time + e.offset, e.vel);
      this.visual(time + e.offset, e);
    } else if (e.type === 'pad') d.padShape(e.cutoff, e.level, time, time + Math.max(0.02, e.over * S16));
    else if (e.type === 'pump') d.pumpBeat(time);
    else if (e.type === 'chord') this.visual(time, e);
    else {
      // a replay that played to its end becomes the song file, once the last chord's tail has rung out. This is
      // counted on the audio clock, so it completes even while the page is hidden (animation frames pause there)
      if (this.mode === 'journey' && this.capture.recording) this.finishSong(time);
      Tone.getDraw().schedule(() => this.endSong(), time);
    }
  }
  /** The song has played to its end: stop and tell the page (idempotent). */
  private endSong() {
    if (this.mode === 'stopped') return;
    this.stopTransport();
    this.emit();
    this.onEnd();
  }
  /**
   * The page's fallback for a missed end (the end callback is dropped if the page was hidden too long): once the
   * heard position is a bar past the song's end, end it now.
   */
  endIfOver(heard: number) {
    const rel = this.plan.releaseBar;
    if (this.mode !== 'journey' || rel === null || this.paused) return;
    if (heard > endStep(rel) + BAR) this.endSong();
  }

  // ── playing ──

  noteOn(key: number) {
    if (this.held.has(key) || this.mode === 'stopped') return;
    const h = this.heardStep();
    const chord = chordAt(Math.max(0, Math.floor(h)), ctxOf(this.plan));
    const midi = guideAndSound(key, chord, onBeat(h)).sounded;
    const now = Tone.immediate();
    this.voices.liveOn(this.plan.mood, midi, now, NOTE_VEL);
    this.visual(now, { type: 'live', key });
    this.held.set(key, midi);
    if (this.mode !== 'live') return;
    if (this.take) takeNoteOn(this.take, h, key);
    else if (this.armed) {
      this.take = beginTake(h, key);
      this.emit();
      return;
    } else if (this.lastTake && h < this.lastTake.end) takeNoteOn(this.lastTake, h, key);
    this.emit();
  }

  noteOff(key: number) {
    const midi = this.held.get(key);
    if (midi === undefined) return;
    this.held.delete(key);
    this.voices.liveOff(this.plan.mood, midi, Tone.immediate());
    const h = this.heardStep();
    if (this.take) takeNoteOff(this.take, h, key);
    if (this.lastTake) takeNoteOff(this.lastTake, h, key);
    this.emit();
  }

  releaseAll() {
    for (const k of [...this.held.keys()]) this.noteOff(k);
  }

  // ── making a beat ──

  /** The beat you had before you started making a new one (it returns if you drop the new one). */
  private savedBeat: Beat | null = null;
  /** A Groove switch waiting for the next bar line. */
  private pendingGroove: 'default' | 'tapped' | null = null;
  /** True after a Keep with no taps: the previous Groove carried on. Cleared by the next make or tap. */
  noBeatRecorded = false;

  /** Which Groove is in use now (null when there is none). */
  get grooveUsing(): 'default' | 'tapped' | null {
    if (this.plan.groove && this.plan.grooveUsing === 'default') return 'default';
    return this.plan.beat ? 'tapped' : null;
  }
  get hasTappedGroove() {
    return !!this.plan.beat && !this.plan.beatMode;
  }
  private canUseGroove(using: 'default' | 'tapped') {
    return using === 'default' ? !!this.plan.groove : !!this.plan.beat;
  }

  /** The Build Stage shows the Groove: the default one starts at the next bar line (a no-op if one already exists). */
  startGroove() {
    if (this.mode !== 'live' || this.plan.riseBar !== null || this.plan.groove) return;
    // each grimoire's ready rhythm: four on the floor, except the Requiem's slow, heavy two-step
    this.plan.groove = { taps: this.plan.mood === 'haunted' ? HAUNTED_GROOVE_TAPS : DEFAULT_GROOVE_TAPS, at: this.nextBar() };
    this.plan.grooveUsing = this.plan.beat ? 'tapped' : 'default';
    if (!this.order.includes('beat')) this.order.push('beat');
    this.emit();
  }

  /** Switch between the default and the tapped Groove at the next bar line; the music never stops. */
  setGroove(using: 'default' | 'tapped') {
    if (this.mode !== 'live' || this.plan.beatMode || !this.canUseGroove(using)) return;
    if (this.plan.grooveUsing === using && !this.pendingGroove) return;
    this.pendingGroove = using;
    this.emit();
  }

  get canMakeBeat() {
    return this.mode === 'live' && !!this.plan.motif && this.plan.riseBar === null;
  }

  /**
   * Start making a beat: your current beat steps aside for a steady pulse and your phrase gets softer, so the
   * rhythm is your own decision rather than something to match. Nothing is recorded until you tap.
   */
  makeBeat() {
    if (!this.canMakeBeat || this.plan.beatMode) return;
    this.keepPhrase();
    if (this.armed || this.take) this.cancel();
    this.savedBeat = this.plan.beat;
    this.plan.beat = null;
    this.pendingGroove = null;
    this.noBeatRecorded = false;
    this.plan.beatMode = true;
    // the melody stays at full strength: the user taps along with their own tune and the groove under it
    this.plan.melodyLevel = 1;
    this.beatTake = this.lastBeat = null;
    this.emit();
  }

  /**
   * A tap on the drum: heard at once. While making a beat, the first tap starts one bar of taps; then the
   * beat plays back with the band. Outside it, a tap opens the beat-making (and is heard, not recorded).
   */
  tap() {
    if (this.mode === 'stopped') return;
    const now = Tone.immediate();
    this.demo.drum('kick', now, 0.85);
    this.visual(now, { type: 'tap' });
    // the first tap opens the beat-making and is already part of the new beat
    if (!this.plan.beatMode) {
      if (!this.canMakeBeat) return;
      this.makeBeat();
    }
    const h = this.heardStep();
    if (this.beatTake && beatTap(this.beatTake, h)) return this.emit();
    if (this.lastBeat && h < this.lastBeat.end && this.plan.beat) {
      // heard inside the take that just closed: it belongs there
      beatTap(this.lastBeat, h);
      this.plan.beat = { ...this.plan.beat, taps: anchoredTaps(closeBeat(this.lastBeat)) };
      return this.emit();
    }
    // a new try: the tried beat (if any) stops at once, and the pulse carries on under your taps
    this.beatTake = beginBeat(h);
    this.plan.beat = null;
    this.emit();
  }

  /** The tried beat, playing back (not yet kept). */
  get beatDraft() {
    return this.plan.beatMode ? this.plan.beat : null;
  }

  /** Keep the tried beat: it stays, and your phrase comes back to full. */
  keepBeat() {
    if (!this.plan.beatMode) return;
    if (!this.plan.beat) {
      // no taps: nothing to keep, the previous Groove carries on
      this.dropBeat();
      this.noBeatRecorded = true;
      return this.emit();
    }
    this.commitBeat();
    this.emit();
  }
  private commitBeat() {
    this.plan.beatMode = false;
    this.plan.melodyLevel = 1;
    if (this.plan.beat) this.plan.grooveUsing = 'tapped';
    this.savedBeat = null;
    this.beatTake = null;
    if (this.plan.beat && !this.order.includes('beat')) this.order.push('beat');
  }

  /** Try again: forget this try (the pulse returns at once); your next tap starts a new one. */
  retryBeat() {
    if (!this.plan.beatMode) return;
    this.beatTake = this.lastBeat = null;
    this.plan.beat = null;
    this.emit();
  }

  /** Stop making a beat: the beat you had (if any) returns, and your phrase comes back to full. */
  dropBeat() {
    if (!this.plan.beatMode) return;
    this.beatTake = this.lastBeat = null;
    this.plan.beat = this.savedBeat ? { ...this.savedBeat, at: 0 } : null;
    this.savedBeat = null;
    this.plan.beatMode = false;
    this.plan.melodyLevel = 1;
    // the default Groove kept playing while the beat was tapped, so it simply carries on
    this.emit();
  }

  /** Was there a kept beat before this one was started (Esc goes back to it)? */
  get hadBeat() {
    return !!this.savedBeat;
  }
  setMelodyLevel(v: number) {
    if (!this.plan.beatMode) return;
    this.plan.melodyLevel = v;
    this.emit();
  }
  /** While making a beat: your phrase soft, silent, or full. */
  cycleMelodyLevel() {
    if (!this.plan.beatMode) return;
    const i = MELODY_LEVELS.indexOf(this.plan.melodyLevel);
    this.plan.melodyLevel = MELODY_LEVELS[(i + 1) % MELODY_LEVELS.length];
    this.emit();
  }

  /** Remove the beat (it stops from the next bar). */
  clearBeat() {
    if (this.plan.riseBar !== null || this.plan.beatMode) return;
    this.beatTake = this.lastBeat = null;
    this.plan.beat = null;
    this.plan.grooveUsing = this.plan.groove ? 'default' : 'tapped';
    this.pendingGroove = null;
    this.plan.beatMuted = false;
    this.order = this.order.filter((d) => d !== 'beat');
    this.emit();
  }

  // ── the phrase: keep or try again ──

  /** A phrase just taken is playing back, waiting for Keep or Try again. */
  phraseReview = false;
  /** The phrase you had before the new take (it returns if you drop the new one). */
  private prevMotif: Motif | null = null;

  keepPhrase() {
    if (!this.phraseReview) return;
    this.phraseReview = false;
    this.prevMotif = null;
    this.emit();
  }
  /** Try the phrase again: listening at once; your next note starts it. */
  retryPhrase() {
    if (!this.phraseReview) return;
    this.phraseReview = false;
    this.inscribe(true);
  }
  /** Drop the new phrase: the one before it returns (or the page is empty again). */
  dropPhrase() {
    if (!this.phraseReview) return;
    this.phraseReview = false;
    this.plan.motif = this.prevMotif;
    this.prevMotif = null;
    this.lastTake = null;
    this.emit();
  }

  // ── the seed melody: Slot, mode, Keep ──

  private mode_: 'original' | 'mine' = 'mine';
  /** Original plays the Seed_Phrase as authored; Mine plays it with your replacements. */
  get melodyMode() {
    return this.mode_;
  }
  replacements: Replacements = {};
  /** The Chosen_Note: an index into SEED_PHRASE.slots. */
  chosenSlot = 0;
  /** True from begin() until Keep: key presses may replace the Chosen_Note. */
  creating = false;
  /** True once the Melody is kept (it feeds Build, the Rise and the ending). */
  melodyKept = false;
  /** Notes waiting for the next bar boundary (a mode or Retry change). */
  private pendingNotes: MotifNote[] | null = null;

  get slotCount() {
    return SEED_PHRASE.slots.length;
  }
  /**
   * True when a key press would replace the Chosen_Note. The default route now records the user's own melody
   * instead, so slot editing is retired there (the seed stays as the "play me one" fallback).
   */
  get slotArmed() {
    return false;
  }
  private setNotes(notes: MotifNote[]) {
    const m = this.plan.motif;
    this.plan.motif = m ? { ...m, notes } : { notes, origin: 0, from: 0 };
  }
  private applyPending() {
    if (!this.pendingNotes) return;
    this.setNotes(this.pendingNotes);
    this.pendingNotes = null;
    this.emit();
  }
  /** Move the Chosen_Note forward (1) or back (-1), wrapping. */
  nextSlot(dir: 1 | -1) {
    this.chosenSlot = cycleSlot(this.chosenSlot, dir, this.slotCount);
    this.emit();
  }
  /**
   * While a Chosen_Note is armed, a pressed key replaces its pitch: the motif's notes are rebuilt (key only; timing and
   * length unchanged) so the next repeat plays it. Returns whether a replacement was made.
   */
  replaceChosenSlot(key: number): boolean {
    if (!this.slotArmed) return false;
    this.replacements = { ...this.replacements, [this.chosenSlot]: Math.max(0, Math.min(KEYS.length - 1, Math.round(key))) };
    this.pendingNotes = null;
    this.setNotes(resolveMelody('mine', this.replacements));
    this.emit();
    return true;
  }
  /** Original or Mine; the change lands at the next bar boundary. Replacements are kept. */
  setMode(mode: 'original' | 'mine') {
    if (this.melodyKept) return;
    this.mode_ = mode;
    this.pendingNotes = resolveMelody(mode, this.replacements);
    this.emit();
  }
  /** Where the melody capture is (Create stage): listening for the first note, recording, or playing round. */
  get captureState(): CaptureState {
    return captureState({ armed: this.armed, recording: !!this.take, hasMelody: !!this.plan.motif && !this.plan.muted });
  }
  /** Retry: forget the melody (it stops at once) and listen again; the foundation carries on. */
  retryMelody() {
    if (!this.creating || this.mode !== 'live') return;
    this.pendingNotes = null;
    this.phraseReview = false;
    this.prevMotif = null;
    this.take = this.lastTake = null;
    this.plan.motif = null;
    this.plan.muted = false;
    this.armed = true;
    this.exampleMelody = false;
    this.emit();
  }
  /** True while the melody is the book's example (chosen, or kept with nothing played), not the user's own. */
  exampleMelody = false;
  /** The example melody: for someone who would rather not play, the book's own melody plays round from the next even bar line. */
  useSeedMelody() {
    if (!this.creating || this.mode !== 'live') return;
    this.exampleMelody = true;
    const at = fallbackStart(this.nextBar());
    this.take = this.lastTake = null;
    this.armed = false;
    this.prevMotif = null;
    // each grimoire has its own example, written for its chords and its feeling
    this.plan.motif = { notes: bookMelody(this.plan.mood), origin: at, from: at };
    this.plan.muted = false;
    this.phraseReview = true;
    this.emit();
  }
  /**
   * Keep: the melody playing round (the user's, or the book's when nothing was played) becomes the Melody for
   * Build, the Rise and the ending. Ignored while a take is still recording.
   */
  keepMelody() {
    if (!this.creating || this.take) return;
    this.pendingNotes = null;
    if (!this.plan.motif || !this.plan.motif.notes.length || this.plan.muted) {
      const at = fallbackStart(this.nextBar());
      this.plan.motif = { notes: keptNotes(this.plan.motif?.notes, bookMelody(this.plan.mood)), origin: at, from: at };
      this.exampleMelody = true;
    }
    this.plan.muted = false;
    this.armed = false;
    this.phraseReview = false;
    this.prevMotif = null;
    this.lastTake = null;
    // Create is done: the melody keeps playing round and Build follows
    this.releaseAll();
    this.creating = false;
    this.melodyKept = true;
    this.emit();
  }
  /** The Melody as it plays now. */
  /**
   * Back from Build to Create: the kept melody plays round again, ready to Keep again or Retry; the rhythm made in
   * Build is set aside (a new one is tapped after the next Keep). The music never stops. Only before the cast.
   */
  backToCreate() {
    if (this.creating || this.mode !== 'live' || this.plan.riseBar !== null || !this.plan.motif) return;
    this.releaseAll();
    this.beatTake = this.lastBeat = null;
    this.savedBeat = null;
    this.pendingGroove = null;
    this.noBeatRecorded = false;
    this.plan.beat = null;
    this.plan.groove = null;
    this.plan.beatMode = false;
    this.plan.beatMuted = false;
    this.plan.grooveUsing = 'tapped';
    this.plan.melodyLevel = 1;
    this.order = this.order.filter((d) => d !== 'beat');
    this.take = this.lastTake = null;
    this.armed = false;
    this.plan.muted = false;
    this.phraseReview = true;
    this.melodyKept = false;
    this.creating = true;
    this.emit();
  }
  melody(): MotifNote[] {
    return this.plan.motif?.notes ?? [];
  }

  // ── capture ──

  get recording() {
    return !!this.take;
  }

  /** Arm a phrase take: the next note begins it. The current motif rests meanwhile (Cancel brings it back). */
  inscribe(retry = false) {
    if (this.mode !== 'live' || this.plan.riseBar !== null) return;
    if (this.plan.beatMode) this.keepBeat();
    if (!retry) {
      this.phraseReview = false;
      this.prevMotif = this.plan.motif;
    }
    this.take = null;
    this.armed = true;
    this.plan.muted = !!this.plan.motif;
    this.emit();
  }
  /** Discard the take in progress (phrase or beat); the next touch starts a new one. */
  startOver() {
    if (this.beatTake) {
      this.beatTake = null;
      this.emit();
    }
    if (!this.armed && !this.take) return;
    this.take = null;
    this.armed = true;
    this.emit();
  }
  /** Stop taking; the previous phrase and beat (if any) return. */
  cancel() {
    if (this.beatTake) {
      this.beatTake = null;
      this.plan.beatMuted = false;
    }
    this.take = null;
    this.armed = false;
    this.plan.muted = false;
    this.emit();
  }

  setTiming(t: Timing) {
    this.plan.timing = t;
    this.emit();
  }
  setEnding(e: Ending) {
    this.plan.ending = e;
    this.emit();
  }

  // ── the guitar ──

  /** Switch the guitar's answers at the next bar; returns the step it lands on. */
  setGuitar(on: boolean): number {
    this.keepPhrase();
    const bar = this.nextBar();
    const cur = isOn(this.plan.guitar, bar - 1);
    this.plan.guitar = cur === on ? { on, at: 0 } : { on, at: bar };
    if (on && !this.order.includes('guitar')) this.order.push('guitar');
    if (!on) this.order = this.order.filter((d) => d !== 'guitar');
    this.emit();
    return (cur === on ? 0 : bar) * BAR;
  }
  guitarOn() {
    return isOn(this.plan.guitar, this.nextBar());
  }
  guitarLandsAt() {
    return this.plan.guitar.at * BAR;
  }

  // ── the authored Guitar_Part ──

  /** Pickup notes waiting for their step (consumed by the Transport-driven step loop). */
  private pendingPickup: { step: number; note: GuitarNote }[] = [];
  private pickupStep: number | null = null;

  /** The first beat (a multiple of 4 steps) the scheduler has not started yet. */
  nextBeat(): number {
    return (Math.floor(Math.max(this.cursor, this.heardStep()) / 4) + 1) * 4;
  }

  /**
   * Add or remove the authored Guitar_Part at the next bar line; returns the step it lands on (0 when nothing changes).
   * Adding also plays the Pickup from the next beat, voiced against the chord sounding then. bookBar aligns the
   * part by loop position, so entering at the bar line already plays the matching phrase bar. When the next beat is
   * itself the bar line the part enters there, so the Pickup is skipped (it would double the part's first notes).
   */
  setGuitarPart(on: boolean): number {
    this.keepPhrase();
    const bar = this.nextBar();
    const cur = isOn(this.plan.guitarPart, bar - 1);
    this.plan.guitarPart = cur === on ? { on, at: 0 } : { on, at: bar };
    if (on && !this.order.includes('guitar')) this.order.push('guitar');
    if (!on) this.order = this.order.filter((d) => d !== 'guitar');
    this.pendingPickup = [];
    this.pickupStep = null;
    if (on && cur !== on) {
      const beat = this.nextBeat();
      if (beat < bar * BAR) {
        this.pickupStep = beat;
        this.pendingPickup = GUITAR_PART.pickup.map((note) => ({ step: beat + note.pos, note }));
      }
    }
    this.emit();
    return (cur === on ? 0 : bar) * BAR;
  }
  /** Whether the Guitar_Part plays from the next bar the scheduler starts. */
  guitarPartOn() {
    return isOn(this.plan.guitarPart, this.nextBar());
  }
  /** The step the Guitar_Part's change lands on (a bar line). */
  guitarPartLandsAt() {
    return this.plan.guitarPart.at * BAR;
  }
  /** The step the Pickup starts on, while it is still to come (null otherwise). */
  guitarPickupAt() {
    return this.pendingPickup.length ? this.pickupStep : null;
  }

  private playPickup(step: number, time: number) {
    if (!this.pendingPickup.length) return;
    const c = ctxOf(this.plan);
    const rest: typeof this.pendingPickup = [];
    for (const p of this.pendingPickup) {
      if (p.step > step) rest.push(p);
      else if (p.step === step)
        this.play({ type: 'note', inst: 'guitar', midi: guitarPitchAt(p.note, step, c), dur: p.note.len, vel: p.note.vel * 0.8, offset: 0, art: p.note.art }, time);
    }
    this.pendingPickup = rest;
  }

  // ── the cast (the Rise) ──

  get canCast() {
    return this.mode === 'live' && !!this.plan.motif && this.plan.releaseBar === null;
  }
  get gathering() {
    return this.plan.riseBar !== null && this.plan.releaseBar === null;
  }

  /** Begin the cast: the gathering starts at the next bar. Returns its first step (or -1). */
  startCast(): number {
    if (!this.canCast) return -1;
    if (this.plan.riseBar !== null) return this.plan.riseBar * BAR;
    // casting keeps what you are trying: a phrase playing back, and a beat if you tapped one
    this.keepPhrase();
    if (this.plan.beatMode) this.keepBeat();
    this.cancel();
    const R = this.nextBar();
    const echo = isOn(this.plan.guitar, R);
    const part = isOn(this.plan.guitarPart, R);
    const guitar = echo || part;
    const groove = this.grooveUsing;
    const taps = groove === 'tapped' ? (this.plan.beat?.taps ?? null) : null;
    // a Groove that is in use counts as a 'beat' decision even if it was never pushed (e.g. restored state)
    const order = this.order.filter((d) => (d === 'guitar' ? guitar : !!groove));
    if (groove && !order.includes('beat')) order.push('beat');
    this.story = { order, guitar, guitarPart: part, groove, taps, gatherBars: 4 };
    this.plan.guitar = { on: echo, at: 0 };
    this.plan.guitarPart = { on: part, at: 0 };
    if (this.plan.beat) this.plan.beat = { ...this.plan.beat, at: Math.min(this.plan.beat.at, R) };
    this.plan.riseBar = R;
    this.emit();
    return R * BAR;
  }

  /**
   * The energy drawn up so far (0–1). The pad follows it at once; everything else follows from the next
   * step the scheduler plays. Reaching the top completes the cast. The value is absolute and is held when
   * the input is released before full (nothing here lowers it); callers combine drag and held ↑ with
   * `combineCharge` (cast.ts). Only the max-gather self-release completes a cast without input.
   */
  setCharge(v: number) {
    if (!this.gathering && this.startCast() < 0) return;
    const c = Math.max(0, Math.min(1, v));
    // always keep the value (small steps add up: R and a held ↑ move it a little every frame); only the pad
    // ramp and the screen refresh are thinned out
    this.plan.charge = c;
    if (c >= 0.98) {
      this.shapePad(c);
      return this.completeCast();
    }
    if (Math.abs(c - this.padCharge) >= 0.01) {
      this.shapePad(c);
      this.emit();
    }
  }
  private padCharge = -1;
  private shapePad(c: number) {
    this.padCharge = c;
    const now = Tone.now();
    this.demo.padShape(500 + 2600 * c, 0.35 + 0.45 * c, now, now + 0.12);
  }

  /** The cast is complete: the next bar breathes, and the release lands on the bar after (at least two bars in). */
  completeCast() {
    const R = this.plan.riseBar;
    if (R === null || this.plan.releaseBar !== null) return;
    const rel = Math.max(this.nextBar() + 1, R + MIN_GATHER);
    this.plan.releaseBar = rel;
    this.plan.charge = 1;
    if (this.story) this.story.gatherBars = rel - R;
    this.emit();
  }

  motifNotes(): MotifNote[] {
    return this.plan.motif?.notes ?? [];
  }

  /** Replay from the beginning: the phrase alone, then each layer in the order it was added, then the cast. */
  journey() {
    const m = this.plan.motif;
    const s = this.story;
    if (!m || !s) return;
    this.releaseAll();
    this.vis.length = 0;
    const { mood, spells, bassStyle } = this.plan;
    this.songTake++;
    this.start(journeyPlan(m.notes, this.plan.timing, s.order, s.taps, this.plan.ending, s.gatherBars, { guitarPart: s.guitarPart, groove: s.groove, mood, spells, bassStyle }), 'journey');
    // every replay is recorded as it plays, so the finished song can be saved as soon as it has played through.
    // The recording begins just before the song's first moment (the transport starts 0.12 s ahead), so nothing that
    // was sounding before it is kept.
    this.capture.start(Tone.now() + 0.1);
    // the spells the user cast stay on their melody in the replay, from the first note
    this.demo.setMelodySpells(spells.veil, spells.echo, Tone.now());
  }

  // ── the grimoire (mood) and the spells ──

  /** The grimoire chosen at the start; begin() builds the piece on it. */
  mood: Mood = 'moonlit';
  /** The grimoire whose whisper is playing (hover on the choosing page), or null. */
  previewing: Mood | null = null;

  /** A whisper of a grimoire: its foundation alone, quietly, from the top. Audio must already be unlocked. */
  preview(mood: Mood) {
    if (this.previewing === mood && this.mode !== 'stopped') return;
    this.previewing = mood;
    this.demo.setLevel(0.5);
    this.demo.setMelodySpells(false, false, Tone.now());
    this.start({ ...emptyPlan(), mood }, 'live');
  }
  stopPreview() {
    if (this.previewing === null) return;
    this.previewing = null;
    this.stopTransport();
    this.demo.releaseEverything();
    this.voices?.releaseAll();
    this.emit();
  }

  /** Cast or lift a spell on the melody. Shimmer applies from the next note; Veil and Echo land on the next beat. */
  setSpell(name: SpellName, on: boolean) {
    if (this.mode !== 'live' || this.plan.riseBar !== null || this.creating) return;
    this.plan.spells = { ...this.plan.spells, [name]: on };
    if (name !== 'shimmer') {
      const tr = Tone.getTransport();
      const { veil, echo } = this.plan.spells;
      tr.scheduleOnce((t) => this.demo.setMelodySpells(veil, echo, t), `${Math.round(this.nextBeat() * (tr.PPQ / 4))}i`);
    }
    this.emit();
  }
  get anySpell() {
    return this.plan.spells.veil || this.plan.spells.echo || this.plan.spells.shimmer;
  }

  /** Replay just the ending (the afterglow and the final chord) with this ending. */
  hearEnding(ending: Ending) {
    const rel = this.plan.releaseBar;
    if (rel === null || !this.plan.motif) return;
    this.releaseAll();
    this.vis.length = 0;
    this.start({ ...this.plan, ending }, 'ending', (finalBarOf(rel) - 4) * BAR);
  }

  /** Back to the page: the phrase, the beat and the guitar as they were, playing again from the top. */
  /** Forget anything half-tried (a phrase playing back, a beat being made). */
  private resetTrying() {
    this.phraseReview = false;
    this.prevMotif = null;
    this.savedBeat = null;
  }

  returnToPage() {
    const m = this.plan.motif;
    const s = this.story;
    this.resetTrying();
    this.armed = false;
    this.take = this.lastTake = null;
    this.beatTake = this.lastBeat = null;
    this.order = s ? [...s.order] : [];
    this.vis.length = 0;
    this.start(
      {
        ...emptyPlan(),
        mood: this.plan.mood,
        spells: { ...this.plan.spells },
        bassStyle: this.plan.bassStyle,
        motif: m ? { notes: m.notes, origin: 0, from: 0 } : null,
        timing: this.plan.timing,
        ending: this.plan.ending,
        guitar: s?.guitar && !s.guitarPart ? { on: true, at: 0 } : OFF,
        guitarPart: s?.guitarPart ? { on: true, at: 0 } : OFF,
        groove: s?.groove === 'default' ? { taps: DEFAULT_GROOVE_TAPS, at: 0 } : null,
        grooveUsing: s?.groove === 'default' ? 'default' : 'tapped',
        beat: s?.taps ? { taps: s.taps, at: 0 } : null,
      },
      'live',
    );
    this.story = null;
  }

  /** The output's current waveform (from the meter's own analyser; no extra audio nodes). */
  waveform(): Float32Array | null {
    const a = (this.demo.meter as unknown as { _analyser?: { getValue(): Float32Array | Float32Array[] } })._analyser;
    if (!a) return null;
    const v = a.getValue();
    return Array.isArray(v) ? v[0] : v;
  }

  // ── the finished song: pause, mute, and the saved file ──

  /** Records each replay as it plays (see capture.ts). */
  readonly capture = new WavCapture();
  /** The last replay that played to its end, as a WAV file (null until one has). */
  songWav: Blob | null = null;
  /** Counts replays, so a finished recording is only kept if no newer replay has started meanwhile. */
  private songTake = 0;
  /** `endTime`: the audio time the song ends. The file keeps SONG_TAIL seconds after it (the reverb dies away). */
  private finishSong(endTime: number) {
    const take = this.songTake;
    const raw = Tone.getContext().rawContext as AudioContext;
    void this.capture.finishAfter(Math.max(0, endTime - raw.currentTime) + SONG_TAIL).then((wav) => {
      if (take !== this.songTake || !wav) return;
      this.songWav = wav;
      this.emit();
    });
  }
  /** How brightly the cast spell shines (0–1): the average timing of the stars caught. */
  shine = 1;
  /** The timing calls of the cast, for the recap. */
  castGrades = { perfect: 0, great: 0, good: 0 };
  private chime: Tone.PolySynth<Tone.FMSynth> | null = null;
  /**
   * A caught star rings at once: star by star the chime climbs the E major pentatonic (it fits every chord of
   * the cast). A perfect catch adds a bright octave just after; a good one is softer.
   */
  catchChime(star: number, grade: 'begin' | 'perfect' | 'great' | 'good') {
    const c = this.chime;
    if (!c) return;
    const midi = [76, 78, 80, 83, 88][Math.max(0, Math.min(4, star))];
    const t = Tone.immediate();
    const vel = grade === 'good' ? 0.4 : grade === 'great' ? 0.65 : 0.8;
    c.triggerAttackRelease(Tone.Frequency(midi, 'midi').toFrequency(), 0.5, t, vel);
    if (grade === 'perfect') {
      c.triggerAttackRelease(Tone.Frequency(midi + 12, 'midi').toFrequency(), 0.6, t + 0.07, 0.5);
    }
  }
  /** True while a replay is paused. */
  get paused() {
    return this.mode === 'journey' && Tone.getTransport().state === 'paused';
  }
  /** Pause the replay where it is (the recording holds too, so the saved file has no gap). */
  pause() {
    if (this.mode !== 'journey' || this.paused) return;
    Tone.getTransport().pause();
    this.releaseAll();
    this.demo.releaseEverything();
    this.voices?.releaseAll();
    this.capture.hold(true);
    this.emit();
  }
  resume() {
    if (!this.paused) return;
    Tone.getTransport().start('+0.05');
    this.capture.hold(false);
    this.emit();
  }
  /** The music's sound on or off (the guide's voice and the saved file are not affected). */
  muted = false;
  setMuted(on: boolean) {
    this.muted = on;
    this.demo.setOutputMuted(on);
    this.emit();
  }

  stop() {
    // a replay stopped before its end is not a finished song: its recording is dropped
    this.songTake++;
    this.capture.cancel();
    this.releaseAll();
    this.stopTransport();
    this.demo.releaseEverything();
    this.voices?.releaseAll();
    this.emit();
  }

  dispose() {
    this.stop();
    this.listeners.clear();
    this.voices?.dispose();
    this.chime?.dispose();
    this.demo.dispose();
  }
}
