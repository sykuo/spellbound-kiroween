/**
 * The authored Guitar_Part (pure, no Tone.js, no React). One original clean-electric figure over the four-bar loop
 * (Aadd9 · E/G# · C#m7 · Bsus4 B), 64 sixteenth steps. It never reads the Melody: its only Melody-dependent input
 * is the ending chord passed once to `adaptEnding`.
 *
 * The idea: a three-note hook that leans up to a held B (bar 1), answers lower and shorter (bar 2), climbs higher
 * with a chromatic colour tone (bar 3), then goes quiet under two muted ghost notes and lifts into a ringing B that
 * leads back round to the hook. Space is part of the part: the longest rest is eight steps.
 */
import type { Chord } from '../signature/score';
import { mod } from '../signature/score';
import { chordAt, onBeat } from './music';
import type { Articulation, Ctx } from './music';

/** A chord-relative pitch (0 = chord root, 1 = next chord tone up, …) or an absolute MIDI pitch. */
export type GuitarPitch = { rel: number } | { abs: number };
export interface GuitarNote {
  /** Step within the 64-step (4-bar) authored phrase. */
  pos: number;
  pitch: GuitarPitch;
  /** Length in steps. */
  len: number;
  art: Articulation;
  vel: number;
}
export interface GuitarPart {
  notes: GuitarNote[];
  /** At most one beat (4 steps) long; plays once when the part is added. */
  pickup: GuitarNote[];
}

export const GUITAR_LOW = 52;
export const GUITAR_HIGH = 85;
export const PART_STEPS = 64;

const r = (rel: number) => ({ rel });
const a = (abs: number) => ({ abs });

/** The authored part, kept in one constant so it is easy to revise after listening (gate G3). */
export const GUITAR_PART: GuitarPart = {
  notes: [
    // bar 1 · Aadd9: the hook, E – F# – A, leaning up to a held B
    { pos: 0, pitch: r(3), len: 2, art: 'lift', vel: 0.78 },
    { pos: 3, pitch: a(66), len: 1, art: 'lift', vel: 0.6 },
    { pos: 6, pitch: a(69), len: 1, art: 'lift', vel: 0.68 },
    { pos: 8, pitch: r(5), len: 4, art: 'ring', vel: 0.88 },
    // bar 2 · E/G#: the answer, lower and shorter, then a muted ghost
    { pos: 20, pitch: r(4), len: 2, art: 'lift', vel: 0.72 },
    { pos: 22, pitch: a(66), len: 1, art: 'lift', vel: 0.58 },
    { pos: 24, pitch: r(3), len: 2, art: 'lift', vel: 0.74 },
    { pos: 30, pitch: a(59), len: 0.5, art: 'mute', vel: 0.36 },
    // bar 3 · C#m7: the hook climbs, with a D# colour tone
    { pos: 32, pitch: r(5), len: 2, art: 'lift', vel: 0.74 },
    { pos: 35, pitch: a(75), len: 1, art: 'lift', vel: 0.6 },
    { pos: 40, pitch: r(3), len: 2, art: 'lift', vel: 0.78 },
    { pos: 46, pitch: a(64), len: 0.5, art: 'mute', vel: 0.34 },
    // bar 4 · Bsus4 B: one ghost, then a lift into a ringing B
    { pos: 54, pitch: a(59), len: 0.5, art: 'mute', vel: 0.36 },
    { pos: 58, pitch: r(2), len: 2, art: 'lift', vel: 0.66 },
    { pos: 60, pitch: r(3), len: 4, art: 'ring', vel: 0.84 },
  ],
  // a short rising question (two notes, one beat) that plays once when the guitar is added
  pickup: [
    { pos: 0, pitch: r(2), len: 1, art: 'lift', vel: 0.6 },
    { pos: 2, pitch: r(3), len: 2, art: 'ring', vel: 0.74 },
  ],
};

/** The chord's tones as semitone offsets above its root, ascending (root first). */
function intervals(chord: Chord): number[] {
  const root = chord.tones[0];
  return [...new Set(chord.tones.map((t) => mod(t - root, 12)))].sort((x, y) => x - y);
}

/** Moves a pitch by whole octaves into the guitar's range, then clamps as a last resort. */
function fitRange(midi: number): number {
  let m = midi;
  while (m < GUITAR_LOW) m += 12;
  while (m > GUITAR_HIGH) m -= 12;
  return Math.max(GUITAR_LOW, Math.min(GUITAR_HIGH, m));
}

/** Resolves a note's pitch against `chord` (rel: counting chord tones up from the root, the lowest root at or above 52). */
export function resolvePitch(pitch: GuitarPitch, chord: Chord): number {
  if ('abs' in pitch) return fitRange(pitch.abs);
  const iv = intervals(chord);
  const root = GUITAR_LOW + mod(chord.tones[0] - GUITAR_LOW, 12);
  const oct = Math.floor(pitch.rel / iv.length);
  return fitRange(root + 12 * oct + iv[mod(pitch.rel, iv.length)]);
}

/** Resolves a GuitarNote's pitch against the chord sounding at absolute step `at`, within 52–85. */
export function guitarPitchAt(note: GuitarNote, at: number, c: Ctx): number {
  return resolvePitch(note.pitch, chordAt(at, c));
}

/** The phrase-relative entry position (0–63) for a part toggled on at absolute step `at`. */
export function guitarEntryPos(at: number): number {
  return mod(Math.round(at), PART_STEPS);
}

/** True if the note starts on a beat of the phrase. */
export const startsOnBeat = (note: GuitarNote) => onBeat(note.pos);

/** Every in-range MIDI pitch whose pitch class belongs to the chord, ascending. */
function inRangeTones(chord: Chord): number[] {
  const out: number[] = [];
  for (let m = GUITAR_LOW; m <= GUITAR_HIGH; m++) if (chord.tones.includes(mod(m, 12))) out.push(m);
  return out;
}

/**
 * Adapts the part's final note so it sounds a chord tone of `endingChord` within 52–85: the closest to the
 * authored pitch (resolved against the loop's last chord), the lower one on an exact tie. Other notes are untouched.
 */
export function adaptEnding(part: GuitarPart, endingChord: Chord, loopLastChord?: Chord): GuitarPart {
  if (!part.notes.length) return part;
  let li = 0;
  part.notes.forEach((n, i) => {
    if (n.pos >= part.notes[li].pos) li = i;
  });
  const last = part.notes[li];
  const authored = resolvePitch(last.pitch, loopLastChord ?? chordAt(last.pos, { R: null, Rel: null, ending: 'resolve', hold: null, last: null, mood: 'moonlit' }));
  let best = authored;
  let bestD = Infinity;
  for (const m of inRangeTones(endingChord)) {
    const d = Math.abs(m - authored);
    if (d < bestD) {
      best = m;
      bestD = d;
    }
  }
  return { ...part, notes: part.notes.map((n, i) => (i === li ? { ...n, pitch: { abs: best } } : n)) };
}
