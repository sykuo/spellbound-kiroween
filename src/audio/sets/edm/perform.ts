/**
 * Live transformations of the player's own loops (?create): Chop and Bloom. Pure, no Tone.js.
 * Everything is counted in Transport sixteenths ("steps"), so a hold can start and end on any
 * eighth note and every repeat stays on the beat.
 *
 * Chop  – hold to repeat the eighth note of your melody you just heard, on every eighth, until
 *         release; then the loop carries on where it would have been (it never stopped underneath).
 * Bloom – hold to open the chord above your track (its full colour, extensions included, high and
 *         soft) and double your own melody an octave up; release lets it fade.
 */
import { mod } from '../lofi/harmony';
import { TAKE_STEPS, type Loop } from './create';
import { chordAt } from './music';

/** Chop repeats an eighth note (two sixteenths). */
export const CHOP_LEN = 2;

/** The first step on a `grid` (in steps) at or after `steps`. */
export const nextGridStep = (steps: number, grid: number) => Math.ceil(steps / grid - 1e-9) * grid;

/** A note to sound within one step: `offset` 0–1 into the step, `ring` in steps. */
export interface StepNote {
  index: number;
  pad: number;
  offset: number;
  ring: number;
  vel: number;
}

/** The loop's notes whose onset falls in absolute step `k` (k to k+1). */
export function loopNotesInStep(loop: Loop, k: number, vel = 0.8): StepNote[] {
  const pos = mod(k - loop.startBar * 16, TAKE_STEPS);
  const out: StepNote[] = [];
  loop.notes.forEach((n, index) => {
    if (n.step >= pos && n.step < pos + 1) out.push({ index, pad: n.pad, offset: n.step - pos, ring: loop.rings[index], vel });
  });
  return out;
}

/**
 * Notes of the loop still ringing as step `k` begins (they started earlier): played again from `k`
 * for what is left of them, so returning from a Chop doesn't leave a hole.
 */
export function resumeNotes(loop: Loop, k: number, vel = 0.7): StepNote[] {
  const pos = mod(k - loop.startBar * 16, TAKE_STEPS);
  const out: StepNote[] = [];
  loop.notes.forEach((n, index) => {
    const since = mod(pos - n.step, TAKE_STEPS);
    const left = loop.rings[index] - since;
    if (since > 0 && left > 0.5) out.push({ index, pad: n.pad, offset: 0, ring: left, vel });
  });
  return out;
}

export interface ChopPlan {
  /** First step of the repeat (on an eighth). */
  from: number;
  /** First step back to normal (Infinity while held). */
  until: number;
  /** Where in the loop (0–31) the repeated eighth starts, for display. */
  at: number;
  notes: { index: number; pad: number; at: number; ring: number }[];
}

/**
 * The fragment to repeat from step `from`: the eighth just heard before it, or, if that was a
 * rest, the latest eighth of the loop that has a note in it. Null if the loop has no notes.
 */
export function chopPlan(loop: Loop, from: number): ChopPlan | null {
  if (!loop.notes.length) return null;
  const pos = mod(from - loop.startBar * 16, TAKE_STEPS);
  for (let back = 1; back <= TAKE_STEPS / CHOP_LEN; back++) {
    const at = mod(pos - back * CHOP_LEN, TAKE_STEPS);
    const notes = loop.notes
      .map((n, index) => ({ index, pad: n.pad, at: n.step - at, ring: loop.rings[index] }))
      .filter((n) => n.at >= 0 && n.at < CHOP_LEN);
    if (notes.length) return { from, until: Infinity, at, notes };
  }
  return null;
}

export const chopActive = (p: ChopPlan | null, k: number) => !!p && k >= p.from && k < p.until;

/**
 * What the Chop sounds at step `k`: the fragment's notes, re-struck every eighth, each cut to fit
 * inside its repeat (no overlaps, no pile-up), accents alternating so it grooves.
 */
export function chopNotesAt(p: ChopPlan, k: number, vel = 0.82): StepNote[] {
  if (!chopActive(p, k)) return [];
  const local = mod(k - p.from, CHOP_LEN);
  const repeat = Math.floor((k - p.from) / CHOP_LEN);
  const accent = repeat % 2 === 0 ? 1 : 0.78;
  return p.notes
    .filter((n) => n.at >= local && n.at < local + 1)
    .map((n) => ({ index: n.index, pad: n.pad, offset: n.at - local, ring: Math.max(0.25, Math.min(n.ring, CHOP_LEN - n.at) * 0.85), vel: vel * accent }));
}

/** Release a Chop: back to the loop on the next eighth, after at least one full repeat. */
export function endChop(p: ChopPlan, nowStep: number): ChopPlan {
  return { ...p, until: Math.max(nextGridStep(nowStep, CHOP_LEN), p.from + CHOP_LEN) };
}

export interface Span {
  from: number;
  until: number;
}
export const spanActive = (s: Span | null, k: number) => !!s && k >= s.from && k < s.until;

/**
 * Bloom's chord at `bar`: every tone of the chord, its colour note (the 9th or 6th) included,
 * placed high (G4 to F6) and in order, so it opens above the melody rather than muddying the bass.
 */
export function bloomChord(bar: number): number[] {
  const tones = chordAt(bar).tones;
  const out = tones.map((pc) => {
    let m = 67 + mod(pc - 67, 12); // the first note of this pitch class at or above G4
    if (m < 67) m += 12;
    return m;
  });
  // spread: the colour note an octave up, so the chord rings open rather than clustered
  out[out.length - 1] += 12;
  return [...new Set(out)].sort((a, b) => a - b);
}

/** Bloom's octave-up doubling of a melody note, softer than the note itself. */
export const BLOOM_DOUBLE_VEL = 0.38;
