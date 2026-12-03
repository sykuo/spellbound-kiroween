/**
 * `?riff` experiment: rearranging a recorded guitar phrase. Pure: no Tone.js, no React.
 *
 * Source (local evaluation only, see docs/experiments/guitar-riff-creation.md): RJ Pasin, "Guitar 1 LEAD 140bpm
 * E Minor" (dry), an 8-bar phrase, cut into four 2-bar fragments A–D at exact sample positions. The riff is four
 * slots; Original plays A B C D, Mine plays whatever fragment the user put in each slot (repeat one, move others).
 * Under it loops the matching "Guitar 1 140bpm E Minor" chord recording (16 bars = two turns of the riff).
 */
export const RIFF_BPM = 140;
export const RIFF_RATE = 44100;
/** 140 BPM at 44.1 kHz: a bar is exactly 75 600 samples. */
export const BAR_SAMPLES = (RIFF_RATE * 60 * 4) / RIFF_BPM;
export const BAR_SEC = BAR_SAMPLES / RIFF_RATE;
export const FRAG_BARS = 2;
export const FRAG_SEC = FRAG_BARS * BAR_SEC;
export const SLOTS = 4;
export const RIFF_SEC = SLOTS * FRAG_SEC;
/** The chord bed is 16 bars: it lines up with every second turn of the riff. */
export const CHORD_BED_SEC = 16 * BAR_SEC;
/** Fades at each fragment edge: short enough to keep the attack, long enough to avoid a click. */
export const FADE_IN_SEC = 0.004;
export const FADE_OUT_SEC = 0.02;
export const FRAGMENT_NAMES = ['A', 'B', 'C', 'D'] as const;

export const RIFF_FILES = {
  lead: 'pasin-guitar/extracted/RJ Pasin - Free Guitar Samples/Leads/Dry/Guitar 1 LEAD 140bpm E Minor DRY.wav',
  chords: 'pasin-guitar/extracted/RJ Pasin - Free Guitar Samples/Chords/With FX/Guitar 1 140bpm E Minor FX.wav',
} as const;

export type Arrangement = readonly [number, number, number, number];
export const ORIGINAL: Arrangement = [0, 1, 2, 3];
export type RiffMode = 'original' | 'mine';

/** Where fragment `f` starts in the recording (seconds), exactly on a bar line. */
export const fragmentOffset = (f: number) => (f * FRAG_BARS * BAR_SAMPLES) / RIFF_RATE;

/** Put fragment `frag` in `slot`. Out-of-range values are clamped; the input is not changed. */
export function assign(arr: Arrangement, slot: number, frag: number): Arrangement {
  const s = Math.max(0, Math.min(SLOTS - 1, Math.round(slot)));
  const f = Math.max(0, Math.min(SLOTS - 1, Math.round(frag)));
  const next = [...arr] as [number, number, number, number];
  next[s] = f;
  return next;
}
/** Swap the fragments in two slots. */
export function swap(arr: Arrangement, a: number, b: number): Arrangement {
  const next = [...arr] as [number, number, number, number];
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}
/** The slots whose fragment differs from the original order. */
export const changedSlots = (arr: Arrangement) => arr.map((f, i) => f !== ORIGINAL[i]);
export const isOriginal = (arr: Arrangement) => arr.every((f, i) => f === ORIGINAL[i]);
export const describe = (arr: Arrangement) => arr.map((f) => FRAGMENT_NAMES[f]).join(' ');

/** Which fragment boundary (0, 1, 2 …) a transport time falls in, and how far through it (0–1). */
export function position(sec: number): { k: number; slot: number; through: number } {
  const t = Math.max(0, sec);
  const k = Math.floor(t / FRAG_SEC + 1e-9);
  return { k, slot: k % SLOTS, through: Math.min(1, (t - k * FRAG_SEC) / FRAG_SEC) };
}

/**
 * What to play at fragment boundary `k`: the slot, the fragment, where to read it from and for how long. Mode and
 * arrangement are read at the boundary, so a change lands at the next fragment (never mid-phrase).
 */
export function plan(k: number, mode: RiffMode, mine: Arrangement) {
  const slot = k % SLOTS;
  const frag = (mode === 'original' ? ORIGINAL : mine)[slot];
  return { slot, frag, at: k * FRAG_SEC, offset: fragmentOffset(frag), duration: FRAG_SEC };
}

/** Peak envelope of one fragment (for its little picture), `bins` values 0–1, from mono samples of the recording. */
export function fragmentPeaks(samples: Float32Array, rate: number, frag: number, bins = 48): number[] {
  const a = Math.round(fragmentOffset(frag) * rate);
  const n = Math.round(FRAG_SEC * rate);
  const per = Math.max(1, Math.floor(n / bins));
  const out: number[] = [];
  for (let b = 0; b < bins; b++) {
    let p = 0;
    for (let i = a + b * per; i < Math.min(samples.length, a + (b + 1) * per); i++) p = Math.max(p, Math.abs(samples[i]));
    out.push(p);
  }
  const top = Math.max(1e-6, ...out);
  return out.map((v) => v / top);
}
