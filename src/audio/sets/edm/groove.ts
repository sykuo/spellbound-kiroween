/**
 * The "new" sound profile's musical rules (?create A/B). Pure, no Tone.js.
 *
 * Why the current backing feels mechanical (from the code): every bar of drums is identical
 * (same hits, same velocities, no swing, one tiny fill per four bars), the pad holds one close
 * voicing at one brightness, and the player's own notes all play at the same velocity. Nothing
 * breathes across a phrase.
 *
 * The new rules keep every played note and its timing; they change only how the backing and the
 * dynamics move:
 *   - an 8-bar phrase: the first half sits back (eighth hats), the second half lifts (sixteenths,
 *     open hats), the last bar fills into the top;
 *   - a light swing on the off-sixteenths of the hats and shaker only (kick, clap and the player's
 *     notes stay straight, so everything still lines up);
 *   - small, repeatable velocity variation (no randomness at play time);
 *   - a wider pad voicing with the chord's colour note, opening over the phrase;
 *   - accents on the player's notes from where they fall in the beat.
 */
import { mod } from '../lofi/harmony';
import type { PhraseNote } from './create';
import { chordAt, type DrumHit } from './music';

export const PHRASE_BARS = 8;
/** Off-sixteenth delay for hats and shaker, in steps (about 55% swing). */
export const SWING = 0.12;

/** A repeatable value in [-1, 1) for (a, b): the same bar always grooves the same way. */
export function wobble(a: number, b: number): number {
  let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h >>> 8) / 0x1000000) * 2 - 1;
}

/** Swing offset (steps) for a hit of `kind` at `step`. */
export const swingOf = (kind: DrumHit['kind'], step: number) => (kind === 'hat' || kind === 'shaker' || kind === 'open') && step % 2 === 1 ? SWING : 0;

/**
 * One bar of the new groove. `light` = the Light beat (kick, soft hats and shaker: room for the
 * melody); otherwise the Full beat.
 */
export function grooveBar(bar: number, light: boolean): DrumHit[] {
  const p = mod(bar, PHRASE_BARS);
  const lift = p >= 4; // second half of the phrase
  const fill = p === PHRASE_BARS - 1;
  const out: DrumHit[] = [];
  const v = (s: number, base: number, spread = 0.06) => Math.max(0.05, Math.min(1, base + spread * wobble(bar * 16 + s, base * 100)));
  for (let s = 0; s < 16; s++) {
    if (s % 4 === 0) out.push({ step: s, kind: 'kick', vel: s === 0 ? 1 : 0.94 });
    if (!light && (s === 4 || s === 12)) out.push({ step: s, kind: 'clap', vel: v(s, 0.82, 0.04) });
    const sixteenth = s % 2 === 1;
    if (light) {
      if (s % 4 === 2) out.push({ step: s, kind: 'hat', vel: v(s, 0.42) });
      out.push({ step: s, kind: 'shaker', vel: v(s, sixteenth ? 0.2 : 0.3) });
    } else {
      if (s % 4 === 2) out.push({ step: s, kind: lift ? 'open' : 'hat', vel: v(s, lift ? 0.5 : 0.55) });
      else if (!sixteenth || lift) out.push({ step: s, kind: 'hat', vel: v(s, s % 4 === 0 ? 0.36 : sixteenth ? 0.24 : 0.3) });
      out.push({ step: s, kind: 'shaker', vel: v(s, sixteenth ? 0.18 : 0.26) });
    }
  }
  if (!light && p === 3) out.push({ step: 15, kind: 'clap', vel: 0.32 }); // a ghost push halfway
  if (!light && fill) {
    // the turnaround: a clap roll into the top of the phrase, the kick drops out for the last beat
    const k = out.findIndex((h) => h.kind === 'kick' && h.step === 12);
    if (k >= 0) out.splice(k, 1);
    for (const [s, vel] of [[13, 0.4], [14, 0.55], [15, 0.72]] as const) out.push({ step: s, kind: 'clap', vel });
  }
  return out.sort((a, b) => a.step - b.step);
}

/**
 * The new pad: the chord's four tones spread open above middle C, with its colour note on top,
 * so it sits between the bass and the melody instead of on top of either.
 */
export function padVoicing(bar: number): number[] {
  const t = chordAt(bar).tones; // root, third, fifth, seventh, colour
  const place = (pc: number, floor: number) => floor + mod(pc - floor, 12);
  const root = place(t[0], 52); // E3–D#4
  const fifth = place(t[2], root + 1);
  const seventh = place(t[3], fifth + 1);
  const tenth = place(t[1], seventh + 1); // the third, an octave up: open, not clustered
  const colour = place(t[4], tenth + 1);
  return [root, fifth, seventh, tenth, colour];
}

/** The pad's brightness (lowpass, Hz) through the phrase: darker at the top, opening toward the turn. */
export const padCutoff = (bar: number) => 900 + 260 * mod(bar, PHRASE_BARS);

/**
 * Dynamics for the player's own notes: stronger on the beat, a touch softer off it, quick notes
 * lighter, the first note of the loop strongest. Never changes which notes or when.
 */
export function expressVel(notes: PhraseNote[], i: number, rings: number[]): number {
  const n = notes[i];
  const d = mod(n.step, 4);
  const onBeat = d < 0.5 || d > 3.5;
  const onEighth = !onBeat && Math.abs(d - 2) < 0.5;
  let v = onBeat ? 0.9 : onEighth ? 0.8 : 0.72;
  if (rings[i] < 1.5) v -= 0.06;
  if (i === 0) v += 0.06;
  return Math.max(0.4, Math.min(1, v + 0.03 * wobble(i, Math.round(n.step * 8))));
}

/** A few milliseconds of human looseness for note `i` (seconds, repeatable; never more than 6 ms). */
export const looseness = (i: number, step: number) => 0.006 * wobble(i + 31, Math.round(step * 8) + 7);
