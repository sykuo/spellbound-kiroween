/**
 * Guide: the single source of truth for the pitch a key will sound and the Guide_Mark shown for it.
 * Pure: no Tone.js, no React. A thin wrapper over `fitPitch`; the engine and the UI both call it.
 */
import type { Chord } from '../signature/score';
import { mod } from '../signature/score';
import { KEYS, fitPitch } from './music';

export interface Guide {
  /** The MIDI pitch that will sound: exactly `fitPitch(KEYS[key], chord, onBeat)`. */
  sounded: number;
  /** True when the sounded pitch class is a Chord_Tone of the chord (shown as a Guide_Mark). */
  guided: boolean;
}

/** Total: a key index outside 0..7 (or non-integer) is clamped to the nearest key. */
export function guideAndSound(key: number, chord: Chord, onBeat: boolean): Guide {
  const k = Math.min(KEYS.length - 1, Math.max(0, Math.round(Number.isFinite(key) ? key : 0)));
  const sounded = fitPitch(KEYS[k], chord, onBeat);
  return { sounded, guided: chord.tones.includes(mod(sounded, 12)) };
}
