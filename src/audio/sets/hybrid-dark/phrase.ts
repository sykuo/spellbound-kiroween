/**
 * Play → Capture → Polish → Loop (Milestone 6 experiment). Pure rules, no Tone.js.
 *
 * A phrase is what the user actually played: which pad, and when (in sixteenth-note steps from
 * the loop start, fractional, exactly as performed). Pitches are resolved at playback time from
 * the pad and the current mood/chord, so a phrase always fits the backing and survives a mood change.
 */
import { runeNote, type MoodId } from './harmony';

export const PADS = 8;
export const PHRASE_BARS = 2;
export const STEPS_PER_BAR = 16;
export const PHRASE_STEPS = PHRASE_BARS * STEPS_PER_BAR;
/** Notes up to this many sixteenths early still count (they belong to the loop's start). */
export const EARLY_TOLERANCE = 1;
/** How far Polish moves each note toward the beat grid (1 = fully on the grid). */
export const POLISH_STRENGTH = 0.8;

export interface PhraseNote {
  pad: number; // 0 = lowest
  step: number; // sixteenths from loop start, 0 ≤ step < length, fractional
}

/** Exact modulo for values already in range (no float drift), wrapping negatives once; never returns -0. */
const mod = (n: number, m: number) => {
  const r = n % m;
  return (r < 0 ? r + m : r) + 0;
};

/**
 * The sound of a pad: one step up the current mood's scale per pad (pad 0 = D4), nudged off any
 * note that would clash with the current chord. No theory needed; every pad always fits.
 */
export const padNote = (mood: MoodId, bar: number, pad: number) => runeNote(mood, bar, pad, 1);

/**
 * Turn raw key presses (steps relative to the recording window start) into a phrase.
 * Slightly early notes wrap to the end of the loop, so they sound "just before the downbeat",
 * exactly as played. Presses outside the window are dropped; accidental double triggers of the
 * same pad (within a quarter step) are merged.
 */
export function captureNotes(raw: PhraseNote[], length = PHRASE_STEPS, early = EARLY_TOLERANCE): PhraseNote[] {
  const kept = raw
    .filter((n) => n.step >= -early && n.step < length - early)
    .map((n) => ({ pad: Math.max(0, Math.min(PADS - 1, Math.round(n.pad))), step: mod(n.step, length) }))
    .sort((a, b) => a.step - b.step);
  return dedupe(kept, 0.25, length);
}

/** Merge notes of the same pad that are closer than `gap` steps (circularly). */
function dedupe(notes: PhraseNote[], gap: number, length: number): PhraseNote[] {
  const out: PhraseNote[] = [];
  for (const n of notes) {
    const dup = out.some((o) => o.pad === n.pad && Math.min(Math.abs(o.step - n.step), length - Math.abs(o.step - n.step)) < gap);
    if (!dup) out.push(n);
  }
  return out;
}

/** Distance to the nearest other note onset (circular), in steps. */
function nearestGap(notes: PhraseNote[], i: number, length: number): number {
  let best = Infinity;
  notes.forEach((o, k) => {
    if (k === i || o.step === notes[i].step) return;
    const d = Math.abs(o.step - notes[i].step);
    best = Math.min(best, d, length - d);
  });
  return best;
}

/**
 * Polish: move each note `strength` of the way toward the nearest eighth note, or toward the nearest
 * sixteenth when it sits in a quick run (another onset within 1.5 steps). Keeps every note, its pad and
 * the order of the performance; never invents or removes notes (except merging a same-pad collision).
 */
export function polish(notes: PhraseNote[], length = PHRASE_STEPS, strength = POLISH_STRENGTH): PhraseNote[] {
  const moved = notes.map((n, i) => {
    const grid = nearestGap(notes, i, length) < 1.5 ? 1 : 2;
    const target = Math.round(n.step / grid) * grid;
    let step = n.step + (target - n.step) * strength;
    step = mod(step, length);
    if (length - step < 1e-6) step = 0;
    return { pad: n.pad, step: Math.round(step * 1000) / 1000 };
  });
  return dedupe(moved.sort((a, b) => a.step - b.step), 0.5, length);
}

/** Mean distance from the sixteenth-note grid, in steps (0 = perfectly on the grid). */
export function timingSpread(notes: PhraseNote[]): number {
  if (!notes.length) return 0;
  return notes.reduce((s, n) => s + Math.abs(n.step - Math.round(n.step)), 0) / notes.length;
}

/** Notes sounding in bar `k` of the loop, with their offset (in steps) from that bar's downbeat. */
export function notesInLoopBar(notes: PhraseNote[], k: number, bars = PHRASE_BARS): { index: number; pad: number; offset: number }[] {
  const b = mod(k, bars);
  const lo = b * STEPS_PER_BAR;
  return notes
    .map((n, index) => ({ index, pad: n.pad, offset: n.step - lo }))
    .filter((n) => n.offset >= 0 && n.offset < STEPS_PER_BAR);
}
