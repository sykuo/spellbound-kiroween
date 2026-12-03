/**
 * Melodic house experiment (?edm): musical rules and the phrase library. Pure, no Tone.js.
 *
 * 122 BPM, straight sixteenths, 4-bar loop, one chord per bar: Am7 | Fmaj7 | Cmaj7 | G(add9),
 * an uplifting vi–IV–I–V in C major / A minor (the same scale as the lo-fi set, so the phrase
 * rules are shared unchanged). Provisional, pending listening.
 */
import type { Chord } from '../lofi/harmony';
import { mod } from '../lofi/harmony';
import type { ChordPhrase, MelodyNote, MelodyPhrase, Phrase, PhraseHarmony, VoiceToken } from '../lofi-keys/phrases';
import type { Bank } from '../lofi-keys/phrases';

export const BPM = 122;
export const BARS = 4;

export const PROGRESSION: Chord[] = [
  { name: 'Am7', root: 9, tones: [9, 0, 4, 7, 11], voicing: [57, 60, 64, 67], bassRoot: 45 },
  { name: 'Fmaj7', root: 5, tones: [5, 9, 0, 4, 7], voicing: [53, 57, 60, 64], bassRoot: 41 },
  { name: 'Cmaj7', root: 0, tones: [0, 4, 7, 11, 2], voicing: [55, 60, 64, 67], bassRoot: 48 },
  { name: 'Gadd9', root: 7, tones: [7, 11, 2, 9, 4], voicing: [55, 59, 62, 69], bassRoot: 43 },
];
export const chordAt = (bar: number): Chord => PROGRESSION[mod(Math.floor(bar), BARS)];

/** Phrase-voice voicings (synth stabs and arps): bright, close, smooth voice leading. */
const VOICING: { voicing: [number, number, number, number]; root: number }[] = [
  { voicing: [60, 64, 67, 69], root: 57 }, // Am7:   C E G A
  { voicing: [60, 64, 65, 69], root: 53 }, // Fmaj7: C E F A
  { voicing: [60, 64, 67, 71], root: 48 }, // Cmaj7: C E G B
  { voicing: [59, 62, 67, 69], root: 55 }, // Gadd9: B D G A
];

export const EDM_HARMONY: PhraseHarmony = { chordAt, voicing: (bar) => VOICING[mod(Math.floor(bar), BARS)], swing: 0 };

// ───────────────────────── Backing patterns (steps 0–15 per bar) ─────────────────────────

export interface Hit {
  step: number;
  note: number;
  dur: number; // steps
  vel: number;
}

/** Rolling off-beat house bass: root on every "and", an octave jump to push into the next bar. */
export function bassBar(bar: number): Hit[] {
  const r = chordAt(bar).bassRoot;
  const out: Hit[] = [2, 6, 10].map((step) => ({ step, note: r, dur: 1.6, vel: step === 2 ? 0.9 : 0.8 }));
  out.push({ step: 14, note: mod(bar, 2) === 1 ? r + 12 : r, dur: 1.6, vel: 0.85 });
  out.push({ step: 15, note: r + 7, dur: 0.8, vel: 0.5 });
  return out;
}

export type DrumKind = 'kick' | 'clap' | 'hat' | 'open' | 'shaker';
export interface DrumHit {
  step: number;
  kind: DrumKind;
  vel: number;
}

/** Four-on-the-floor: kick every beat, clap on 2 and 4, open hat on the off-beats, soft 16th shaker. */
export function drumBar(bar: number): DrumHit[] {
  const out: DrumHit[] = [];
  for (let s = 0; s < 16; s++) {
    if (s % 4 === 0) out.push({ step: s, kind: 'kick', vel: 0.95 });
    if (s === 4 || s === 12) out.push({ step: s, kind: 'clap', vel: 0.8 });
    if (s % 4 === 2) out.push({ step: s, kind: 'open', vel: 0.55 });
    else out.push({ step: s, kind: 'shaker', vel: s % 2 ? 0.28 : 0.4 });
  }
  if (mod(bar, 4) === 3) out.push({ step: 15, kind: 'clap', vel: 0.45 }); // a small push into the loop top
  return out.sort((a, b) => a.step - b.step);
}

/** Backing arp: the chord voicing climbing in sixteenths, one octave up on the second half. */
export function arpBar(bar: number): Hit[] {
  const v = chordAt(bar).voicing;
  const order = [0, 1, 2, 3, 1, 2, 3, 2];
  return Array.from({ length: 16 }, (_, s) => ({
    step: s,
    note: v[order[s % 8]] + (s >= 8 ? 12 : 0),
    dur: 0.8,
    vel: s % 4 === 0 ? 0.6 : 0.42,
  }));
}

/** Pad: the chord voicing held for the bar. */
export const padBar = (bar: number): Hit[] => chordAt(bar).voicing.map((note) => ({ step: 0, note, dur: 16, vel: 0.55 }));

// ───────────────────────── Phrase library ─────────────────────────

const ALL: VoiceToken[] = [0, 1, 2, 3];

export const EDM_CHORDS: ChordPhrase[] = [
  {
    key: 'a',
    bank: 'chords',
    name: 'Offbeat Stabs',
    bars: 1,
    hits: [0.5, 1.5, 2.5, 3.5].map((at) => ({ at, dur: 0.3, voices: ['R', ...ALL], vel: 0.72, roll: 0.002 })),
  },
  {
    key: 's',
    bank: 'chords',
    name: 'Sparkle Arp',
    bars: 2,
    hits: ([0, 1, 2, 'T', 0, 1, 2, 'T', 0, 1, 2, 'T', 1, 2, 'T', 2] as VoiceToken[])
      .concat(['T', 2, 1, 0, 'T', 2, 1, 0, 'T', 2, 1, 0, 2, 1, 0, 'R'] as VoiceToken[])
      .map((v, i) => ({ at: i * 0.25, dur: 0.22, voices: [v], vel: i % 4 === 0 ? 0.7 : 0.5 })),
  },
  {
    key: 'd',
    bank: 'chords',
    name: 'Bounce',
    bars: 1,
    // 3-3-2: the catchy pop push
    hits: [
      { at: 0, dur: 0.6, voices: ['R', ...ALL], vel: 0.75 },
      { at: 0.75, dur: 0.6, voices: ALL, vel: 0.6 },
      { at: 1.5, dur: 0.4, voices: ALL, vel: 0.62 },
      { at: 2, dur: 0.6, voices: ['R', ...ALL], vel: 0.72 },
      { at: 2.75, dur: 0.6, voices: ALL, vel: 0.58 },
      { at: 3.5, dur: 0.4, voices: ALL, vel: 0.62 },
    ],
  },
  {
    key: 'f',
    bank: 'chords',
    name: 'Big Chord',
    bars: 2,
    hits: [
      { at: 0, dur: 4, voices: ['R', ...ALL, 'T'], vel: 0.68, roll: 0.008 },
      { at: 4, dur: 4, voices: ['R', ...ALL, 'T'], vel: 0.64, roll: 0.008 },
    ],
  },
];

const m = (at: number, dur: number, deg: number, vel: number, extra: Partial<MelodyNote> = {}): MelodyNote => ({ at, dur, deg, vel, ...extra });
const LAND = { land: true };

export const EDM_MELODIES: MelodyPhrase[] = [
  {
    key: 'a',
    bank: 'melody',
    name: 'Hook',
    bars: 1,
    notes: [m(0, 0.5, 2, 0.72), m(0.75, 0.5, 2, 0.6), m(1.5, 0.5, 4, 0.78), m(2, 0.25, 5, 0.6), m(2.5, 0.5, 4, 0.66), m(3, 1, 2, 0.7, LAND)],
  },
  {
    key: 's',
    bank: 'melody',
    name: 'Answer',
    bars: 1,
    notes: [m(0.5, 0.5, 4, 0.62), m(1, 0.5, 5, 0.66), m(1.5, 0.5, 7, 0.78), m(2.5, 0.5, 5, 0.6), m(3, 1, 4, 0.7, LAND)],
  },
  {
    key: 'd',
    bank: 'melody',
    name: 'Climb',
    bars: 2,
    notes: [
      ...[0, 1, 2, 4, 2, 4, 5, 7].map((deg, i) => m(i * 0.5, 0.5, deg, 0.55 + i * 0.03)),
      m(4, 1.5, 7, 0.8, LAND),
      m(5.5, 0.5, 6, 0.6),
      m(6, 2, 4, 0.7, LAND),
    ],
  },
  {
    key: 'f',
    bank: 'melody',
    name: 'Home',
    bars: 2,
    notes: [m(0, 0.5, 7, 0.72), m(0.5, 0.5, 6, 0.6), m(1, 0.5, 4, 0.66), m(1.5, 0.5, 2, 0.6), m(2, 1, 4, 0.68), m(3, 0.5, 2, 0.56), m(3.5, 0.5, 1, 0.56), m(4, 3, 0, 0.72, { home: true })],
  },
];

export const EDM_PHRASES: Record<Bank, Phrase[]> = { chords: EDM_CHORDS, melody: EDM_MELODIES };
