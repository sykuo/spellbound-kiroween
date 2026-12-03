/**
 * Piano balance (pure, no Tone.js). Fixes the sampled piano's volume jumps at the source.
 *
 * Measured cause (from the prepared files' attack level, the first 0.4 s, in samples.gen.ts):
 *   - the soft and strong recordings of a note differ by 13–32 dB (19 dB on average), but the old
 *     velocity mapping only spanned ~5 dB, so crossing its switch point (velocity 0.58) jumped
 *     10–29 dB from one note to the next;
 *   - the soft takes also vary by 24 dB across the keyboard (G#5's is ~10 dB below its neighbours).
 *
 * Fix: every recording gets a playback gain from its measured level, so all notes and both layers
 * play at the same loudness; velocity then sets loudness on one smooth curve, and the two layers
 * crossfade (equal power) for tone instead of switching. A soft take that would need more than
 * MAX_BOOST_DB of gain (a near-silent take) is not used; the strong take plays instead.
 * The recordings themselves are unchanged.
 */
export type PianoLayer = 'soft' | 'strong';
/** Attack level (RMS, linear) of each prepared file, by sample note. */
export type RmsTable = Record<number, Partial<Record<PianoLayer, number>>>;

/** All notes are brought to this attack level (the quietest strong take, so nothing is boosted into clipping). */
export const REF_RMS = 0.11;
/** The most gain a recording may be given. */
export const MAX_BOOST_DB = 20;
/** Velocities over which the tone crossfades from the soft to the strong recording. */
export const BLEND_FROM = 0.4;
export const BLEND_TO = 0.75;
/** Loudness range from the softest to the strongest touch. */
export const DYNAMIC_RANGE_DB = 20;

const dbToGain = (db: number) => 10 ** (db / 20);
export const gainToDb = (g: number) => 20 * Math.log10(g);

/** Velocity (0–1) → loudness (linear): one smooth curve, 0 dB at full strength. */
export const velocityLoudness = (vel: number) => dbToGain(-DYNAMIC_RANGE_DB * (1 - Math.max(0, Math.min(1, vel))) ** 1.4);

/** The recorded note Tone.Sampler plays for `midi`: the nearest, preferring the one above on a tie (Tone's own rule). */
export function nearestSample(midi: number, samples: number[]): number {
  for (let d = 0; d < 128; d++) {
    if (samples.includes(midi + d)) return midi + d;
    if (samples.includes(midi - d)) return midi - d;
  }
  return samples[0];
}

/** How much the strong recording contributes (0–1, equal power with the soft one). */
export function strongShare(vel: number): number {
  const x = Math.max(0, Math.min(1, (vel - BLEND_FROM) / (BLEND_TO - BLEND_FROM)));
  return Math.sin((x * Math.PI) / 2) ** 2;
}

/**
 * The recordings to sound for one piano note, each with its playback gain. Their combined attack
 * level is velocityLoudness(vel) × REF_RMS for every note and velocity (within the boost limit).
 */
export function balancedPiano(midi: number, vel: number, rms: RmsTable, samples: number[]): { layer: PianoLayer; gain: number }[] {
  const s = nearestSample(midi, samples);
  const target = velocityLoudness(vel) * REF_RMS;
  const levels = rms[s] ?? {};
  const usable = (layer: PianoLayer) => {
    const r = levels[layer];
    return !!r && gainToDb(REF_RMS / r) <= MAX_BOOST_DB;
  };
  let strong = strongShare(vel);
  if (!usable('soft')) strong = 1;
  if (!usable('strong')) strong = 0;
  const out: { layer: PianoLayer; gain: number }[] = [];
  // equal power: the two layers' energies add up to the target
  if (strong < 1) out.push({ layer: 'soft', gain: (target * Math.sqrt(1 - strong)) / levels.soft! });
  if (strong > 0) out.push({ layer: 'strong', gain: (target * Math.sqrt(strong)) / levels.strong! });
  return out.filter((v) => v.gain > 1e-4);
}

/** The combined attack level a note would have (for tests): the layers' energies add. */
export function predictedLevel(voices: { layer: PianoLayer; gain: number }[], midi: number, rms: RmsTable, samples: number[]): number {
  const levels = rms[nearestSample(midi, samples)] ?? {};
  return Math.sqrt(voices.reduce((e, v) => e + (v.gain * (levels[v.layer] ?? 0)) ** 2, 0));
}
