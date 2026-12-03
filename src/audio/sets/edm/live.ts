/**
 * Performance slice set (?perform): the melodic house sounds arranged as looping parts.
 * Each part is a sound option of an engine role, so joining, swapping and leaving use the
 * engine's bar-quantized add/remove and swap, and every part stays on the one Transport.
 *   Rhythm  → percussion (Pulse | Groove) and bass (Bass)
 *   Harmony → atmosphere (Stabs | Sparkle | Bounce | Wash)
 *   Lead    → melody (Hook | Climb)
 * Flourishes are one-shot phrases on separate voices (the phrase player).
 */
import * as Tone from 'tone';
import type { Layer, LayerFactory, LayerRole, LoopSet } from '../../layer';
import type { PhraseStyle, PhraseVoice } from '../../phrase-player';
import { rampParam } from '../../spells';
import type { Bank, Phrase } from '../lofi-keys/phrases';
import type { LofiFx } from '../lofi/fx';
import { Timeline, barLayer } from '../lofi/util';
import { BIG_CHORD, BOUNCE_LOOP, CLIMB_LOOP, HOME, HOOK_LOOP, SPARKLE_LOOP, STABS_LOOP, loopNotesInBar } from './loops';
import { RINGS, partNote, resolveNote, type Loop, type Part } from './create';
import { expressVel, looseness } from './groove';
import {
  BLOOM_DOUBLE_VEL,
  CHOP_LEN,
  bloomChord,
  chopActive,
  chopNotesAt,
  chopPlan,
  endChop,
  loopNotesInStep,
  nextGridStep,
  resumeNotes,
  spanActive,
  type ChopPlan,
  type Span,
  type StepNote,
} from './perform';
import { bassVoice2, bloomVoices, groove2, lead2, pad2, stabs2, type BloomVoices } from './sound2';
import { mod } from '../lofi/harmony';
import { BARS, BPM, EDM_HARMONY } from './music';
import { DUCK, playPhrases } from './play';
import { bass, bassVoice, createEdmFx, drumsWith, lead, mix, pad, stabs } from './sound';

const S16 = 60 / BPM / 4;

/** While a lead flourish plays, the Lead loop rests (call and response, no pile-up). Used by ?perform. */
export const leadRest = new Timeline(false);

/**
 * Where each looping part's cycle began (a transport bar), so a 2-bar part that joins on any bar
 * starts from its beginning instead of waiting for an even bar. Default 0 = the original behaviour.
 */
const entry: Partial<Record<LayerRole, Timeline<number>>> = { atmosphere: new Timeline(0), melody: new Timeline(0) };

/** A part of `role` joins (or is swapped in) at audio time `at`, which is a bar line: its cycle starts there. */
export function alignPart(role: LayerRole, at: number) {
  const tl = entry[role];
  if (!tl) return;
  const tr = Tone.getTransport();
  tl.set(Math.round(tr.getTicksAtTime(at) / (tr.PPQ * 4)), at);
}

/** Gains a played phrase can lower, so the looping family steps back while the phrase sounds. */
const duckGains: Record<'atmosphere' | 'melody', Set<Tone.Gain>> = { atmosphere: new Set(), melody: new Set() };

/** While a played phrase of `bank` sounds (audio times `from`–`to`), its looping family steps back. */
export function duckFor(bank: Bank, from: number, to: number) {
  const { role, level } = DUCK[bank];
  for (const g of duckGains[role]) {
    rampParam(g.gain, from, from + 0.03, level);
    rampParam(g.gain, to, to + 0.25, 1);
  }
}

/** Display only: every note a played phrase sounds, at its exact audio time. */
type NoteListener = (bank: Bank, midi: number, vel: number, time: number, dur: number) => void;
const noteListeners = new Set<NoteListener>();
export function onPhraseNote(l: NoteListener) {
  noteListeners.add(l);
  return () => {
    noteListeners.delete(l);
  };
}

/**
 * Mix balance (clean profile): Harmony and Lead measured about 18 dB below the drums (?diag),
 * so summoning them was barely audible. Raise them; the original profile keeps the first balance.
 */
const lift = (clean: number) => (mix.profile === 'clean' ? clean : 1);
function leveled(factory: LayerFactory, gain: () => number, duck?: 'atmosphere' | 'melody'): LayerFactory {
  return async () => {
    const inner = await factory();
    const ducker = new Tone.Gain(1);
    const output = new Tone.Gain(gain());
    inner.output.chain(ducker, output);
    if (duck) duckGains[duck].add(ducker);
    return {
      role: inner.role,
      output,
      start: () => inner.start(),
      setPlaying: (on, time) => inner.setPlaying(on, time),
      dispose: () => {
        if (duck) duckGains[duck].delete(ducker);
        inner.dispose();
        ducker.dispose();
        output.dispose();
      },
    };
  };
}
const HARMONY_LIFT = () => lift(3); // about +9.5 dB
const LEAD_LIFT = () => lift(3.2); // about +10 dB

/** A looping phrase as a layer, played on one of the existing phrase voices. */
function phraseLoop(role: LayerRole, phrase: Phrase, voice: (dest: Tone.InputNode) => Promise<PhraseVoice>, rest?: Timeline<boolean>): LayerFactory {
  return async () => {
    const out = new Tone.Gain(1);
    const v = await voice(out);
    return barLayer(
      role,
      out,
      (time, bar) => {
        if (rest?.at(time)) return;
        const from = entry[role]?.at(time) ?? 0;
        for (const n of loopNotesInBar(phrase, bar, EDM_HARMONY, from)) v.play(n.midi, time + (n.step - bar * 16) * S16 + n.delay, n.dur * S16, n.vel);
      },
      [v],
    );
  };
}

let fx: LofiFx | undefined;
let flourish: { chords: PhraseVoice; melody: PhraseVoice } | undefined;
let phraseEcho: Tone.FeedbackDelay | undefined;

/** Hold-to-echo for played phrases: trails follow what the player plays while held. */
export function setPhraseEcho(on: boolean) {
  phraseEcho?.wet.rampTo(on ? 0.45 : 0, 0.06);
}

export const liveSet: LoopSet = {
  id: 'edm-live',
  label: 'Melodic house performance',
  bpm: BPM,
  bars: BARS,
  glue: true,
  layers: {
    percussion: [
      { id: 'pulse', label: 'Pulse', create: drumsWith(['kick', 'shaker']) },
      { id: 'groove', label: 'Groove', create: drumsWith() },
    ],
    bass: [{ id: 'bass', label: 'Bass', create: bass }],
    atmosphere: [
      { id: 'stabs', label: 'Stabs', create: leveled(phraseLoop('atmosphere', STABS_LOOP, stabs), HARMONY_LIFT, 'atmosphere') },
      { id: 'sparkle', label: 'Sparkle', create: leveled(phraseLoop('atmosphere', SPARKLE_LOOP, stabs), HARMONY_LIFT, 'atmosphere') },
      { id: 'bounce', label: 'Bounce', create: leveled(phraseLoop('atmosphere', BOUNCE_LOOP, stabs), HARMONY_LIFT, 'atmosphere') },
      { id: 'wash', label: 'Wash', create: leveled(pad, () => lift(2.5), 'atmosphere') },
    ],
    melody: [
      { id: 'hook', label: 'Hook', create: leveled(phraseLoop('melody', HOOK_LOOP, lead, leadRest), LEAD_LIFT, 'melody') },
      { id: 'climb', label: 'Climb', create: leveled(phraseLoop('melody', CLIMB_LOOP, lead, leadRest), LEAD_LIFT, 'melody') },
    ],
  },
  init() {
    leadRest.reset(false);
    entry.atmosphere?.reset(0);
    entry.melody?.reset(0);
  },
  async createMasterFx() {
    fx = await createEdmFx();
    return fx;
  },
  async createCues(dest) {
    if (flourish) Object.values(flourish).forEach((v) => v.dispose());
    phraseEcho?.dispose();
    // Momentary Echo on what the player plays (?play). Fully dry (wet 0) unless held.
    phraseEcho = new Tone.FeedbackDelay({ delayTime: 3 * S16, feedback: 0.45, wet: 0 }).connect(dest);
    const chordsOut = new Tone.Gain(HARMONY_LIFT()).connect(phraseEcho);
    const melodyOut = new Tone.Gain(LEAD_LIFT()).connect(phraseEcho);
    const [chords, melody] = await Promise.all([stabs(chordsOut), lead(melodyOut)]);
    // Report every played note (display only), so the rune can answer each one.
    const told = (bank: Bank, v: PhraseVoice): PhraseVoice => ({
      play: (midi, time, dur, vel) => {
        v.play(midi, time, dur, vel);
        noteListeners.forEach((l) => l(bank, midi, vel, time, dur));
      },
      releaseAll: (time) => v.releaseAll(time),
      dispose: () => v.dispose(),
    });
    flourish = { chords: told('chords', chords), melody: told('melody', melody) };
  },
};

/** The live phrase keys 1–8 on the same voices; tight timing judged against the heard beat. */
export const playStyle: PhraseStyle = {
  bpm: BPM,
  phrases: playPhrases(),
  harmony: EDM_HARMONY,
  lateness: 0,
  graceSeconds: 0.1,
  heardTiming: true,
  pickup: true,
  voice: (bank) => flourish?.[bank],
};

export const liveFx = () => fx;

/** Flourish keys: 1 = Big Chord (on the next beat), 2 = Home (on the next bar; the Lead loop rests meanwhile). */
export const flourishStyle: PhraseStyle = {
  bpm: BPM,
  phrases: {
    chords: [{ ...BIG_CHORD, key: '1' as never }],
    melody: [{ ...HOME, key: '2' as never }],
  },
  harmony: EDM_HARMONY,
  lateness: 0,
  voice: (bank) => flourish?.[bank],
};

// ───────────────────────── ?create: the player's own melody and bass ─────────────────────────

/** Each part's loop over time (null = silent). Read at note time, so swaps land exactly. */
export const myLoops: Record<Part, Timeline<Loop | null>> = { melody: new Timeline<Loop | null>(null), bass: new Timeline<Loop | null>(null) };
export const myLoop = myLoops.melody;
type LoopNoteListener = (part: Part, index: number, pad: number) => void;
const loopNoteListeners = new Set<LoopNoteListener>();
/** Display only: each note of the player's loops, when it is heard. */
export function onLoopNote(l: LoopNoteListener) {
  loopNoteListeners.add(l);
  return () => {
    loopNoteListeners.delete(l);
  };
}

/** Which sound profile the live keys use ('current' = the sound before this milestone). */
export type SoundProfile = 'current' | 'new';
let profile: SoundProfile = 'current';
export const setSoundProfile = (p: SoundProfile) => {
  profile = p;
};

/**
 * While the player plays an instrument live, its own loop steps back (bass: one bass at a time, no
 * low-end pile-up; melody: a new idea is heard over the old one), and returns a bar after they stop.
 */
const loopDucks: Record<Part, Set<Tone.Gain>> = { melody: new Set(), bass: new Set() };
const DUCK_LEVEL: Record<Part, number> = { melody: 0.35, bass: 0.15 };
let liveVoices: { lead: PhraseVoice; bass: PhraseVoice; bass2: PhraseVoice; lead2: PhraseVoice } | undefined;
let bloomV: BloomVoices | undefined;

// ── performance state (read by the step callbacks; counted in Transport sixteenths) ──
let chop: ChopPlan | null = null;
let bloom: Span | null = null;
const stepAt = (time: number) => {
  const tr = Tone.getTransport();
  return Math.round(tr.getTicksAtTime(time) / (tr.PPQ / 4));
};
/** The first step whose callback hasn't run yet (the scheduler works a little ahead of the clock). */
function horizonStep(): number {
  const tr = Tone.getTransport();
  const t = Tone.immediate() + Tone.getContext().lookAhead + 0.05;
  return Math.max(0, tr.getTicksAtTime(t)) / (tr.PPQ / 4);
}

/** Hold Chop: repeat the eighth of your melody just heard, from the next eighth. Returns the plan (for display) or null. */
export function startChop(): ChopPlan | null {
  if (chop && chop.until === Infinity) return chop; // already held
  const loop = myLoops.melody.at(Tone.now());
  if (!loop) return null;
  chop = chopPlan(loop, nextGridStep(horizonStep(), CHOP_LEN));
  return chop;
}
export function stopChop() {
  if (chop && chop.until === Infinity) chop = endChop(chop, horizonStep());
}
/** Hold Bloom: open the chord and double the melody from the next sixteenth; release lets it fade. */
export function startBloom() {
  if (bloom && bloom.until === Infinity) return;
  bloom = { from: nextGridStep(horizonStep(), 1), until: Infinity };
}
export function stopBloom() {
  if (bloom && bloom.until === Infinity) bloom = { ...bloom, until: Math.max(nextGridStep(horizonStep(), 1), bloom.from + 1) };
}
/** Clear both (closing, or the engine restarting). */
export function resetPerformance() {
  chop = null;
  bloom = null;
}

/** A layer driven by a Transport callback on every sixteenth, so a hold can change what plays on any eighth. */
function stepLayer(role: LayerRole, output: Tone.ToneAudioNode, onStep: (time: number, step: number) => void, disposables: { dispose(): unknown }[]): Layer {
  const playing = new Timeline(true);
  let id: number | undefined;
  return {
    role,
    output,
    start() {
      id = Tone.getTransport().scheduleRepeat((time) => {
        if (playing.at(time)) onStep(time, stepAt(time));
      }, '16n', 0);
    },
    setPlaying(on, time) {
      playing.set(on, time);
    },
    dispose() {
      if (id !== undefined) Tone.getTransport().clear(id);
      disposables.forEach((d) => d.dispose());
      output.dispose();
    },
  };
}

/**
 * A player's loop as a layer, in the current or the new sound: every note re-pitched to the chord
 * it falls on. The melody also answers Chop (its own notes, repeated) and Bloom (an octave double).
 * The new sound adds dynamics from where each note falls and a few milliseconds of looseness;
 * which notes play, and when, never change.
 */
function myPart(part: Part, sound: SoundProfile): LayerFactory {
  return async () => {
    const out = new Tone.Gain(1);
    let pump: ((time: number) => void) | undefined;
    let v: PhraseVoice;
    const duck = new Tone.Gain(1).connect(out);
    loopDucks[part].add(duck);
    if (part === 'bass') {
      const b = sound === 'new' ? await bassVoice2(duck) : await bassVoice(duck);
      pump = b.pump;
      v = b;
    } else v = sound === 'new' ? await lead2(duck) : await lead(duck);
    const plain = part === 'bass' ? 0.9 : 0.8;
    let wasChopping = false;
    const layer = stepLayer(
      part,
      out,
      (time, k) => {
        const loop = myLoops[part].at(time);
        if (!loop) {
          wasChopping = false;
          return;
        }
        if (pump && mod(k, 16) === 0) pump(time);
        const chopping = part === 'melody' && chopActive(chop, k);
        let notes: StepNote[];
        if (chopping) notes = chopNotesAt(chop!, k);
        else {
          notes = loopNotesInStep(loop, k, plain).map((n) => (sound === 'new' ? { ...n, vel: expressVel(loop.notes, n.index, loop.rings) * (part === 'bass' ? 1 : 0.92) } : n));
          if (wasChopping) notes = [...resumeNotes(loop, k), ...notes];
        }
        wasChopping = chopping;
        const bar = Math.floor(k / 16);
        const blooming = part === 'melody' && spanActive(bloom, k);
        for (const n of notes) {
          const loose = sound === 'new' && !chopping && n.offset > 0 ? looseness(n.index, loop.notes[n.index]?.step ?? 0) : 0;
          const t = time + n.offset * S16 + loose;
          const written = partNote(part, n.pad, bar, mod(k, 16) + n.offset);
          const midi = !chopping && n.index === loop.resolve ? resolveNote(written, bar) : written;
          v.play(midi, t, n.ring * S16, n.vel);
          if (blooming) bloomV?.bell(midi + 12, t, n.ring * S16 * 1.5, n.vel * BLOOM_DOUBLE_VEL);
          Tone.getDraw().schedule(() => loopNoteListeners.forEach((l) => l(part, n.index, n.pad)), t);
        }
      },
      [v],
    );
    return {
      ...layer,
      dispose: () => {
        loopDucks[part].delete(duck);
        layer.dispose();
        duck.dispose();
      },
    };
  };
}

/**
 * Play pad `pad` of `part` now on its live voice (pooled or monophonic synths; no nodes are created
 * per press). Fixed-length notes, so a lost key release can never leave a note hanging.
 */
export function playMyNote(pad: number, vel = 0.85, part: Part = 'melody') {
  const v = part === 'bass' ? (profile === 'new' ? liveVoices?.bass2 : liveVoices?.bass) : profile === 'new' ? liveVoices?.lead2 : liveVoices?.lead;
  if (!v) return;
  const t = Tone.immediate() + 0.005;
  const tr = Tone.getTransport();
  const steps = Math.max(0, tr.getTicksAtTime(t)) / (tr.PPQ / 4);
  const bar = Math.floor(steps / 16);
  const dur = RINGS[part] * S16;
  v.play(partNote(part, pad, bar, steps - bar * 16), t, dur, vel);
  const back = t + 16 * S16; // a bar after the last live note
  for (const d of loopDucks[part]) {
    rampParam(d.gain, t, t + 0.03, DUCK_LEVEL[part]);
    rampParam(d.gain, back, back + 0.4, 1);
  }
}

/** Display only: whether Chop / Bloom are sounding now, and where the chopped eighth sits in the loop. */
export function performanceNow(): { chop: ChopPlan | null; bloom: boolean } {
  const k = Math.floor(Math.max(0, Tone.getTransport().getTicksAtTime(Tone.now())) / (Tone.getTransport().PPQ / 4));
  return { chop: chopActive(chop, k) ? chop : null, bloom: spanActive(bloom, k) };
}

/**
 * ?create: the live set with the player's own Melody and Bass as the Lead and Bass roles (the preset
 * bass pattern is not offered here: the bassline is the player's). Engine mute, Veil and Echo apply.
 */
export const createSet: LoopSet = {
  ...liveSet,
  id: 'edm-create',
  label: 'Melodic house: your melody and bass',
  // Each part in two sounds for the A/B: id = current, id + '2' = new. Swapping is a variant swap on
  // the next bar, so the recordings, the clock and the chords carry straight on.
  layers: {
    percussion: [
      ...liveSet.layers.percussion,
      { id: 'pulse2', label: 'Pulse (new)', create: groove2(true) },
      { id: 'groove2', label: 'Groove (new)', create: groove2(false) },
    ],
    bass: [
      { id: 'mine', label: 'Your bass', create: myPart('bass', 'current') },
      { id: 'mine2', label: 'Your bass (new)', create: myPart('bass', 'new') },
    ],
    atmosphere: [
      ...liveSet.layers.atmosphere.filter((v) => v.id !== 'sparkle'),
      { id: 'stabs2', label: 'Stabs (new)', create: leveled(phraseLoop('atmosphere', STABS_LOOP, stabs2), HARMONY_LIFT, 'atmosphere') },
      { id: 'bounce2', label: 'Bounce (new)', create: leveled(phraseLoop('atmosphere', BOUNCE_LOOP, stabs2), HARMONY_LIFT, 'atmosphere') },
      { id: 'wash2', label: 'Wash (new)', create: leveled(pad2, () => lift(2.5), 'atmosphere') },
    ],
    melody: [
      { id: 'mine', label: 'Your melody', create: leveled(myPart('melody', 'current'), LEAD_LIFT) },
      { id: 'mine2', label: 'Your melody (new)', create: leveled(myPart('melody', 'new'), LEAD_LIFT) },
    ],
  },
  init() {
    liveSet.init?.();
    myLoops.melody.reset(null);
    myLoops.bass.reset(null);
    resetPerformance();
  },
  // Only the live voices ?create plays (not the older routes' flourish stabs and echo: each extra
  // reverb runs on the audio thread all the time).
  async createCues(dest) {
    if (liveVoices) Object.values(liveVoices).forEach((v) => v.dispose());
    bloomV?.dispose();
    const leadOut = new Tone.Gain(LEAD_LIFT()).connect(dest);
    const lead2Out = new Tone.Gain(LEAD_LIFT()).connect(dest);
    const [leadV, bassV, bass2V, lead2V, bl] = await Promise.all([lead(leadOut), bassVoice(dest), bassVoice2(dest), lead2(lead2Out), bloomVoices(dest)]);
    liveVoices = {
      lead: { ...leadV, dispose: () => (leadV.dispose(), leadOut.dispose()) },
      bass: bassV,
      bass2: bass2V,
      lead2: { ...lead2V, dispose: () => (lead2V.dispose(), lead2Out.dispose()) },
    };
    bloomV = bl;
    // Bloom's chord: opens from the next sixteenth after a hold, follows each new chord on the bar,
    // and releases (a long, soft fade) when the hold ends.
    let was = false;
    Tone.getTransport().scheduleRepeat(
      (time) => {
        const k = stepAt(time);
        const on = spanActive(bloom, k);
        if (on && (!was || mod(k, 16) === 0)) bloomV?.setChord(bloomChord(Math.floor(k / 16)), time);
        if (!on && was) bloomV?.releaseChord(time);
        was = on;
      },
      '16n',
      0,
    );
  },
};
