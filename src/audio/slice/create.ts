/**
 * The melody capture on the Create stage, as plain data. Pure: no Tone.js, no React.
 *
 * Hear → Perform → Capture → Loop → Keep or Retry: the book listens from the user's first note (the take starts at
 * that note's bar line, see `takeStart`), records two turns, then plays the phrase round over the foundation.
 */
import { BAR, TAKE, type Motif, type MotifNote } from './music';

/**
 * exploring: free play, nothing records · listening: waiting for the first note · recording: the take is open ·
 * looping: the phrase plays round.
 */
export type CaptureState = 'exploring' | 'listening' | 'recording' | 'looping';

export function captureState(s: { armed: boolean; recording: boolean; hasMelody: boolean }): CaptureState {
  if (s.recording) return 'recording';
  if (s.hasMelody && !s.armed) return 'looping';
  if (!s.armed) return 'exploring';
  return 'listening';
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * How far through the capture window (recording) or the repeating phrase (looping) the heard step is, 0–1.
 * Before the take's first bar line (a pickup) and before the phrase's first repeat it is 0.
 */
export function captureProgress(state: CaptureState, step: number, take: { start: number; end: number } | null, motif: Motif | null): number {
  if (state === 'recording' && take) return clamp01((step - take.start) / (take.end - take.start));
  if (state === 'looping' && motif) {
    if (step < motif.from) return 0;
    const p = (step - motif.origin) / TAKE;
    return p - Math.floor(p);
  }
  return 0;
}

/** Where a fallback melody starts: the next even bar line, so a two-bar phrase sits on the chords as authored. */
export const fallbackStart = (nextBar: number) => Math.ceil(nextBar / 2) * 2 * BAR;

/**
 * A tapped rhythm as the groove's kick and bass pattern: exactly the user's taps (never an added one). A tap a moment
 * late or early for the downbeat (steps 1, 2 or 15) is moved onto it, so a slightly late "one" still lands on one.
 */
export function anchoredTaps(taps: number[]): number[] {
  const set = new Set(taps);
  if (!set.has(0)) {
    const near = [1, 15, 2].find((s) => set.has(s));
    if (near !== undefined) {
      set.delete(near);
      set.add(0);
    }
  }
  return [...set].sort((a, b) => a - b);
}

/** The melody Keep keeps: what the user played, or the fallback when nothing was played. */
export function keptNotes(played: MotifNote[] | null | undefined, fallback: MotifNote[]): MotifNote[] {
  return played && played.length ? played : fallback;
}
