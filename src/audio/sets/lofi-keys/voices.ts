/**
 * Instruments for the Magic Keys experiment: the phrase voices (electric piano, guitar pluck,
 * optional Stylophone) and a soft fingerpicked backing guitar. All synthesized; no assets.
 */
import * as Tone from 'tone';
import { STYLOPHONE_VARIANTS, Stylophone } from '../../instruments/stylophone';
import type { LayerFactory } from '../../layer';
import { chordAt } from '../lofi/harmony';
import { S16 } from '../lofi/layers';
import { barLayer, hz, jitter } from '../lofi/util';

export interface Voice {
  play(midi: number, time: number, dur: number, vel: number): void;
  /** Cut everything sounding from `time` (a new phrase replaces the old one). */
  releaseAll(time: number): void;
  dispose(): void;
}

export type MelodySound = 'guitar' | 'keys' | 'stylophone';

/** Soft electric piano: sine FM with a short bright "tine" attack, gentle tremolo, a little room. */
export async function ePiano(dest: Tone.InputNode): Promise<Voice> {
  const out = new Tone.Gain(1).connect(dest);
  const reverb = new Tone.Reverb({ decay: 2.2, preDelay: 0.015, wet: 0.22 }).connect(out);
  const trem = new Tone.Tremolo({ frequency: 3.2, depth: 0.16, spread: 0 }).start().connect(reverb);
  const tone = new Tone.Filter({ type: 'lowpass', frequency: 2600, Q: 0.3 }).connect(trem);
  const synth = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 1,
    modulationIndex: 2,
    oscillator: { type: 'sine' },
    modulation: { type: 'sine' },
    envelope: { attack: 0.003, decay: 1.8, sustain: 0.25, release: 0.9 },
    modulationEnvelope: { attack: 0.002, decay: 0.3, sustain: 0.06, release: 0.4 },
    volume: -13,
  } as any).connect(tone);
  synth.maxPolyphony = 24;
  await reverb.ready;
  return {
    play: (midi, time, dur, vel) => synth.triggerAttackRelease(hz(midi), Math.max(0.08, dur), time, vel),
    releaseAll: (time) => synth.releaseAll(time),
    dispose: () => [synth, tone, trem, reverb, out].forEach((n) => n.dispose()),
  };
}

/** The lo-fi set's plucked guitar sound, as a phrase voice. */
export async function pluck(dest: Tone.InputNode, volume = -8): Promise<Voice> {
  const out = new Tone.Gain(1).connect(dest);
  const reverb = new Tone.Reverb({ decay: 2.4, preDelay: 0.012, wet: 0.24 }).connect(out);
  const body = new Tone.Filter({ type: 'lowpass', frequency: 3400, Q: 0.6 }).connect(reverb);
  const synth = new Tone.PolySynth(Tone.MonoSynth, {
    oscillator: { type: 'triangle' },
    filter: { type: 'lowpass', Q: 1, rolloff: -12 },
    filterEnvelope: { attack: 0.002, decay: 0.28, sustain: 0.15, release: 0.6, baseFrequency: 320, octaves: 3.2 },
    envelope: { attack: 0.002, decay: 1.1, sustain: 0.05, release: 0.9 },
    volume,
  } as any).connect(body);
  synth.maxPolyphony = 16;
  await reverb.ready;
  return {
    play: (midi, time, dur, vel) => synth.triggerAttackRelease(hz(midi), Math.max(0.15, dur), time, vel),
    releaseAll: (time) => synth.releaseAll(time),
    dispose: () => [synth, body, reverb, out].forEach((n) => n.dispose()),
  };
}

/** The Stylophone experiment's "Night Haze" sound (monophonic, no velocity, like the toy). */
export async function stylo(dest: Tone.InputNode): Promise<Voice> {
  const s = new Stylophone({ ...STYLOPHONE_VARIANTS.find((v) => v.id === 'haze')!.params, volume: -15 }, dest);
  await s.ready;
  return {
    play: (midi, time, dur) => s.playAt(midi, time, dur),
    releaseAll: (time) => s.release(time),
    dispose: () => s.dispose(),
  };
}

/** Backing guitar: a quiet fingerpicked figure through each chord (off by default). */
export const guitarComp: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const reverb = new Tone.Reverb({ decay: 2.6, preDelay: 0.012, wet: 0.3 }).connect(out);
  const body = new Tone.Filter({ type: 'lowpass', frequency: 2600, Q: 0.5 }).connect(reverb);
  const synth = new Tone.PolySynth(Tone.MonoSynth, {
    oscillator: { type: 'triangle' },
    filter: { type: 'lowpass', Q: 0.8, rolloff: -12 },
    filterEnvelope: { attack: 0.002, decay: 0.22, sustain: 0.1, release: 0.5, baseFrequency: 280, octaves: 2.6 },
    envelope: { attack: 0.002, decay: 0.9, sustain: 0.04, release: 0.7 },
    volume: -15,
  } as any).connect(body);
  synth.maxPolyphony = 12;
  await reverb.ready;
  // [step, voice index from the top-down chord voicing, velocity]
  const PICK: [number, number, number][] = [
    [0, 0, 0.55],
    [3, 2, 0.35],
    [6, 1, 0.42],
    [8, 3, 0.45],
    [11, 1, 0.32],
    [14, 2, 0.38],
  ];
  return barLayer(
    'melody',
    out,
    (time, bar) => {
      const v = chordAt(bar).voicing;
      for (const [step, i, vel] of PICK) {
        const swing = step % 4 === 2 ? 0.33 * S16 : 0;
        synth.triggerAttackRelease(hz(v[i % v.length]), 6 * S16, time + step * S16 + swing + jitter(0.008), vel);
      }
    },
    [synth, body, reverb],
  );
};
