/**
 * Sketch 2 (?sound, "New sketch"): an original 16-bar piece in E major at 125 BPM, toward Worlds-era
 * electropop: intimate piano first, then guitar, bass and beat, a lift, and a payoff where the same
 * hook returns bigger. Pure data, no Tone.js; played by the same engine as the first demo.
 *
 * Written note by note (not generated) so every phrase is a decision:
 *   The hook (bars 1–2) starts after a silent downbeat, rises to a long, off-beat G#, falls back and
 *   ties over the bar line; the answer (3–4) begins the same way, then reaches higher and hangs.
 *   Bars 5–8 repeat the call (recognisable) and answer differently (it climbs to the leading tone).
 *   Bars 9–12 climb in short cells that the guitar answers, then everything stops for a breath.
 *   Bars 13–16: the same hook, but its high note lands ON the downbeat with the full band; the answer
 *   reaches the highest note of the piece; bar 16 turns to A minor (borrowed), so the melody's C falls
 *   a half step to B over the final E: the emotional turn is harmonic, not a riser.
 *
 * Harmony: | Aadd9 | E/G# | C#m7 | Bsus4 B | (twice) | F#m7 | G#m7 | Aadd9 | Bsus4 | Aadd9 | E/G# | C#m7 | Am(add9) | E(add9)
 * All pitches are MIDI at real pitch (C4 = 60).
 */
import type { Arrangement, Chord, DrumEvent, DrumKind, Mode, NoteEvent, Piece } from './score';
import { mod, wobble } from './score';

export const SKETCH_BPM = 125;
export const SKETCH_BARS = 16;
export const SKETCH_END = SKETCH_BARS * 16;
/** E major, plus C natural (from the borrowed A minor in bar 16). */
export const SKETCH_SCALE = [4, 6, 8, 9, 11, 1, 3];

const C = (name: string, tones: number[], bass: number, left: number[], pad: number[], arp: number[]): Chord => ({ name, tones, bass, left, right: [], pad, arp });
// `left`: piano left hand (root low, then a dyad); `arp`: the guitar's chord shape, low to high.
export const A9 = C('Aadd9', [9, 1, 4, 11], 45, [45, 59, 61], [57, 61, 64, 71], [57, 61, 64, 71]);
export const E_GS = C('E/G#', [4, 8, 11], 44, [44, 59, 64], [56, 59, 64, 68], [56, 59, 64, 68]);
export const CSM7 = C('C#m7', [1, 4, 8, 11], 49, [37, 56, 59], [61, 64, 68, 71], [56, 61, 64, 71]);
export const BSUS = C('Bsus4', [11, 4, 6], 47, [35, 54, 64], [59, 64, 66, 71], [59, 64, 66, 71]);
export const B = C('B', [11, 3, 6], 47, [35, 54, 63], [59, 63, 66, 71], [59, 63, 66, 71]);
export const FSM7 = C('F#m7', [6, 9, 1, 4], 42, [42, 57, 64], [57, 61, 64, 69], [54, 61, 64, 69]);
export const GSM7 = C('G#m7', [8, 11, 3, 6], 44, [44, 59, 66], [59, 63, 66, 71], [56, 63, 66, 71]);
const AM9 = C('Am(add9)', [9, 0, 4, 11], 45, [45, 60, 64], [57, 60, 64, 71], [57, 60, 64, 71]);
export const E9 = C('E(add9)', [4, 8, 11, 6], 40, [40, 59, 66, 68], [56, 59, 64, 66, 68], [52, 59, 64, 68, 71]);

export const SKETCH_PROGRESSION: { step: number; chord: Chord }[] = [
  { step: 0, chord: A9 }, { step: 16, chord: E_GS }, { step: 32, chord: CSM7 }, { step: 48, chord: BSUS }, { step: 56, chord: B },
  { step: 64, chord: A9 }, { step: 80, chord: E_GS }, { step: 96, chord: CSM7 }, { step: 112, chord: BSUS }, { step: 120, chord: B },
  { step: 128, chord: FSM7 }, { step: 144, chord: GSM7 }, { step: 160, chord: A9 }, { step: 176, chord: BSUS },
  { step: 192, chord: A9 }, { step: 208, chord: E_GS }, { step: 224, chord: CSM7 }, { step: 240, chord: AM9 },
  { step: SKETCH_END, chord: E9 },
];
export function sketchChordAt(step: number): Chord {
  let c = SKETCH_PROGRESSION[0].chord;
  for (const p of SKETCH_PROGRESSION) if (p.step <= step) c = p.chord;
  return c;
}
const SEGS = SKETCH_PROGRESSION.map((p, i) => ({ start: p.step, end: SKETCH_PROGRESSION[i + 1]?.step ?? p.step + 16, chord: p.chord }));

/** The melody: [step, pitch, length in steps]. */
export const SKETCH_MELODY: [number, number, number][] = [
  // 1–2 the hook (call): silent downbeat, up to a long off-beat G#, fall, tie over the bar line; a small rising reply
  [2, 76, 2], [4, 78, 2], [6, 80, 6], [12, 78, 2], [14, 76, 6],
  [24, 71, 2], [26, 73, 2], [28, 76, 4],
  // 3–4 the answer: starts like the call, then reaches B and hangs on A over the sus chord
  [34, 76, 2], [36, 78, 2], [38, 80, 4], [42, 83, 4], [46, 81, 6], [52, 80, 2], [54, 78, 6],
  // 5–6 the call again, unchanged
  [66, 76, 2], [68, 78, 2], [70, 80, 6], [76, 78, 2], [78, 76, 6],
  [88, 71, 2], [90, 73, 2], [92, 76, 4],
  // 7–8 a different answer: it falls, then climbs to the leading tone and waits
  [98, 76, 2], [100, 78, 2], [102, 80, 4], [106, 78, 2], [108, 76, 2], [110, 73, 4], [116, 71, 2], [118, 73, 2], [120, 75, 6],
  // 9–11 the climb, in short cells with room for the guitar to answer
  [130, 73, 2], [132, 76, 2], [134, 78, 4],
  [146, 75, 2], [148, 78, 2], [150, 80, 4],
  [162, 76, 2], [164, 80, 2], [166, 81, 4], [170, 80, 2], [172, 78, 2], [174, 76, 2],
  // 12 a held note, then a breath, then a pickup
  [176, 78, 4], [190, 76, 1], [191, 78, 1],
  // 13–14 the hook again, its high note now on the downbeat
  [192, 80, 10], [202, 78, 2], [204, 76, 8],
  [216, 71, 2], [218, 73, 2], [220, 76, 4],
  // 15–16 the highest reach, then the turn: C falls to B over the final chord
  [226, 76, 2], [228, 78, 2], [230, 80, 4], [234, 83, 2], [236, 85, 4],
  [240, 83, 6], [246, 81, 2], [248, 76, 4], [252, 72, 4],
  [SKETCH_END, 71, 16],
];

/** The bass, written out: anticipations into each bar, passing notes, eighths for the payoff. */
export const SKETCH_BASS: [number, number, number][] = [
  [64, 45, 6], [72, 45, 4], [78, 44, 8],
  [88, 44, 3], [92, 47, 2], [94, 49, 8],
  [104, 49, 3], [108, 52, 2], [110, 47, 6],
  [116, 47, 3], [120, 47, 4], [124, 49, 2], [126, 42, 8],
  [136, 42, 4], [140, 42, 2], [142, 44, 2],
  [144, 44, 8], [152, 44, 4], [156, 44, 2], [158, 45, 2],
  ...[160, 162, 164, 166, 168, 170].map((s) => [s, 45, 1.6] as [number, number, number]), [172, 47, 2], [174, 47, 2],
  [176, 47, 8],
  ...[192, 194, 196, 198, 200, 202, 204].map((s) => [s, 45, 1.6] as [number, number, number]), [206, 57, 1.6],
  ...[208, 210, 212, 214, 216, 218, 220].map((s) => [s, 44, 1.6] as [number, number, number]), [222, 47, 1.6],
  ...[224, 226, 228, 230, 232, 234, 236].map((s) => [s, 49, 1.6] as [number, number, number]), [238, 47, 1.6],
  [240, 45, 4], [244, 45, 4], [248, 45, 4], [252, 40, 4],
  [SKETCH_END, 40, 16],
];

export const SKETCH_SECTIONS = [
  { from: 0, to: 64, name: 'Alone' },
  { from: 64, to: 128, name: 'Together' },
  { from: 128, to: 192, name: 'Rising' },
  { from: 192, to: SKETCH_END, name: 'Home' },
];
const ENERGY = [0.46, 0.47, 0.48, 0.5, 0.54, 0.55, 0.56, 0.58, 0.6, 0.63, 0.66, 0.62, 0.8, 0.8, 0.84, 0.72, 0.6];
const energyAt = (step: number) => ENERGY[Math.min(SKETCH_BARS, Math.floor(step / 16))];
const clampVel = (v: number) => Math.max(0.05, Math.min(1, v));
const ev = (step: number, midi: number, dur: number, vel: number, offset = 0, part: NoteEvent['part'] = 'harmony'): NoteEvent => ({ step, midi, dur, vel: clampVel(vel), offset, part });

/** Melody with phrasing: long notes and arrivals a little stronger, pickups lighter, a few ms of looseness. */
export function sketchMelody(): NoteEvent[] {
  return SKETCH_MELODY.map(([s, m, d], i) => {
    const prev = SKETCH_MELODY[i - 1];
    const pickup = d <= 1 || (prev && s - (prev[0] + prev[2]) >= 2 && d <= 2); // first note after a rest, or a quick lead-in
    const v = energyAt(s) + (d >= 6 ? 0.06 : 0) + (s % 4 === 0 ? 0.03 : 0) - (pickup ? 0.06 : 0);
    return ev(s, m, d, v, 0.005 * wobble(s, m), 'melody');
  });
}

/** Piano left hand: light and rhythmic first, a pulse in the climb, octaves under the payoff. */
export function sketchLeftHand(): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const { start, end, chord } of SEGS) {
    const len = end - start;
    const [root, ...dyad] = chord.left;
    const E = energyAt(start);
    if (start >= SKETCH_END) {
      chord.left.forEach((m, i) => out.push(ev(start, m, 16, 0.55, i * 0.03)));
      continue;
    }
    if (start === 176) {
      // the breath: one chord, then silence
      chord.left.forEach((m, i) => out.push(ev(start, m, 8, 0.5, i * 0.02)));
      continue;
    }
    if (start < 128) {
      out.push(ev(start, root, Math.min(len, 10), E * 0.85));
      const push = len >= 16 ? [6, 10] : [4];
      for (const p of push) if (start + p < end) dyad.forEach((m) => out.push(ev(start + p, m, 3, E * (start < 64 ? 0.6 : 0.7))));
      if (start >= 64 && len >= 16) dyad.forEach((m) => out.push(ev(start + 14, m, 2, E * 0.5)));
    } else if (start < 192) {
      out.push(ev(start, root, len, E * 0.85));
      for (let s = start; s < end; s += 4) dyad.forEach((m) => out.push(ev(s, m, 3, E * 0.62 + 0.03 * ((s - start) / 4))));
    } else {
      // payoff: root and octave, on beat one and the "and" of two; half-time in the minor bar
      const hits = chord === AM9 ? [0, 8] : [0, 6, 12];
      for (const h of hits) {
        out.push(ev(start + h, root, h === 0 ? 6 : 4, 0.72));
        out.push(ev(start + h, root + 12, h === 0 ? 6 : 4, 0.6));
        if (h === 0) dyad.forEach((m) => out.push(ev(start, m, 8, 0.58)));
      }
    }
  }
  return out;
}

/** In the payoff the piano plays the hook in octaves (the doubling an octave below, softer). */
export const sketchOctaves = (): NoteEvent[] =>
  sketchMelody()
    .filter((e) => e.step >= 192 && e.step < SKETCH_END)
    .map((e) => ({ ...e, midi: e.midi - 12, vel: clampVel(e.vel * 0.72), part: 'double' as const }));

/** Guitar: short replies in the rests, muted-sounding pulses, then strummed eighths in the payoff. */
export function sketchGuitar(): NoteEvent[] {
  const out: NoteEvent[] = [];
  const reply = (notes: [number, number][], vel: number) => notes.forEach(([s, m]) => out.push(ev(s, m, 2, vel, 0.004 * wobble(s, m), 'harmony')));
  // answers in the melody's rests
  reply([[20, 59], [22, 61]], 0.5);
  reply([[60, 66], [62, 71]], 0.5);
  reply([[126, 66]], 0.5);
  reply([[140, 64], [142, 66], [156, 66], [158, 68]], 0.55);
  const strum = (s: number, shape: number[], dur: number, vel: number, up = false) => {
    const notes = up ? [...shape].reverse().slice(0, 3) : shape;
    notes.forEach((m, i) => out.push(ev(s, m, dur, vel * (1 - i * 0.04), i * (up ? 0.009 : 0.014))));
  };
  for (const { start, end, chord } of SEGS) {
    if (start >= SKETCH_END) {
      strum(start, chord.arp, 16, 0.5);
      continue;
    }
    const shape = chord.arp;
    if (start >= 64 && start < 128) {
      // muted-sounding pulses: very short, two notes, syncopated
      for (const p of [2, 6, 7, 10, 14]) if (start + p < end) [shape[1], shape[2]].forEach((m) => out.push(ev(start + p, m, 0.5, p === 7 ? 0.3 : 0.42)));
    } else if (start >= 128 && start < 160) strum(start, shape, 8, 0.32);
    else if (start >= 160 && start < 176) for (let s = start; s < end; s += 2) [shape[1], shape[2]].forEach((m) => out.push(ev(s, m, 0.5, 0.3 + 0.2 * ((s - start) / 16))));
    else if (start === 176) strum(start, shape, 8, 0.45);
    else if (start >= 192) {
      if (chord === AM9) {
        strum(start, shape, 6, 0.55);
        strum(start + 8, shape, 6, 0.45);
      } else for (const [p, up] of [[0, false], [4, false], [6, true], [10, true], [12, false], [14, true]] as const) if (start + p < end) strum(start + p, shape, 1.5, up ? 0.4 : 0.56, up);
    }
  }
  return out.sort((a, b) => a.step - b.step);
}

export const sketchBass = (): NoteEvent[] => SKETCH_BASS.map(([s, m, d]) => ev(s, m, d, s >= 192 && s < 240 ? (s % 4 === 0 ? 0.82 : 0.68) : 0.68));

export const sketchPad = (): NoteEvent[] => SEGS.filter((s) => s.start >= 64).flatMap(({ start, end, chord }) => chord.pad.map((m) => ev(start, m, end - start - 0.25, start >= 192 ? 0.45 : 0.36)));

/** The lead: a quiet synth layer under the piano's hook in the payoff, for sustain and width. */
export const sketchLead = (): NoteEvent[] => sketchMelody().filter((e) => e.step >= 192).map((e) => ({ ...e, vel: clampVel(e.vel * 0.5) }));

/** Drums: none at first, a half-time groove, a climb that thins and stops, the full beat, then breathing room. */
export function sketchDrums(): DrumEvent[] {
  const out: DrumEvent[] = [];
  const d = (step: number, kind: DrumKind, vel: number) => out.push({ step, kind, vel: clampVel(vel) });
  for (let bar = 4; bar < 8; bar++) {
    const b = bar * 16;
    d(b, 'kick', 0.8);
    d(b + 10, 'kick', 0.6);
    d(b + 8, 'snare', 0.55);
    for (let s = 0; s < 16; s += 2) d(b + s, 'hat', s % 4 === 2 ? 0.28 : 0.2);
    for (let s = 1; s < 16; s += 2) d(b + s, 'shaker', 0.12);
  }
  d(126, 'snare', 0.35);
  d(127, 'snare', 0.45);
  for (let bar = 8; bar < 11; bar++) {
    const b = bar * 16;
    d(b, 'kick', 0.75);
    if (bar === 10) d(b + 10, 'kick', 0.6);
    d(b + 8, 'snare', 0.55);
    for (let s = 0; s < 16; s++) d(b + s, 'hat', 0.12 + 0.2 * ((bar - 8) * 16 + s) / 48);
  }
  d(176, 'kick', 0.75);
  for (let s = 0; s < 6; s += 2) d(176 + s, 'hat', 0.2); // then silence: the breath
  d(191, 'snare', 0.5);
  for (let bar = 12; bar < 15; bar++) {
    const b = bar * 16;
    for (let s = 0; s < 16; s += 4) d(b + s, 'kick', 0.95);
    d(b + 4, 'clap', 0.75);
    d(b + 12, 'clap', 0.75);
    for (let s = 2; s < 16; s += 4) d(b + s, 'open', 0.36);
    for (let s = 1; s < 16; s += 2) d(b + s, 'hat', 0.18);
  }
  d(192, 'crash', 0.45);
  d(240, 'kick', 0.85);
  d(248, 'kick', 0.7);
  d(248, 'clap', 0.6);
  for (let s = 0; s < 16; s += 2) d(240 + s, 'hat', 0.2);
  d(254, 'snare', 0.4);
  d(255, 'snare', 0.5);
  d(SKETCH_END, 'kick', 0.85);
  d(SKETCH_END, 'crash', 0.4);
  return out.sort((a, b) => a.step - b.step);
}

const EMPTY = { piano: [], guitar: [], pad: [], bass: [], lead: [] };

/** "Full": the arranged sketch. "Piano": the piano part alone (hook, left hand, octaves). */
export function sketchArrangement(mode: Mode): Arrangement {
  const piano = [...sketchMelody(), ...sketchLeftHand(), ...sketchOctaves()];
  if (mode === 'piano') return { notes: { ...EMPTY, piano }, drums: [], riser: null, pumpFrom: null };
  return { notes: { piano, guitar: sketchGuitar(), pad: sketchPad(), bass: sketchBass(), lead: sketchLead() }, drums: sketchDrums(), riser: null, pumpFrom: 192 };
}

/** Pad brightness and level: it enters in bar 5, warms through the climb, dips for the breath, opens at the payoff. */
export function sketchPadCutoff(step: number): number {
  if (step < 64) return 500;
  if (step < 128) return 600 + 500 * ((step - 64) / 64);
  if (step < 192) return 1100 + 1700 * ((step - 128) / 64);
  return 4200;
}
export function sketchPadLevel(step: number): number {
  if (step < 64) return 0;
  if (step < 128) return 0.4;
  if (step < 184) return 0.4 + 0.35 * ((step - 128) / 56);
  if (step < 192) return 0.45;
  if (step < 240) return 1;
  return 0.8;
}

export const SKETCH_PIECE: Piece = {
  id: 'sketch',
  bpm: SKETCH_BPM,
  endStep: SKETCH_END,
  tailSec: 4,
  sections: SKETCH_SECTIONS,
  arrangement: sketchArrangement,
  padCutoff: sketchPadCutoff,
  padLevel: sketchPadLevel,
  // from one ?measure run (RMS after the limiter): full −13.1, piano −17.9 dB, both brought to −15 dB
  modeGain: { full: 0.8, piano: 1.39 },
};

/** A note belongs to the chord at `step`, or (for anticipations and passing notes) to the next chord. */
export function fitsHarmony(midi: number, step: number): boolean {
  const pc = mod(midi, 12);
  if (sketchChordAt(step).tones.includes(pc)) return true;
  const next = SKETCH_PROGRESSION.find((p) => p.step > step);
  return !!next && next.chord.tones.includes(pc);
}
