/**
 * Melodic house sounds (all synthesized): backing layers (Drums, Bass, Pad, Arp), the phrase
 * voices (supersaw stabs, plucky lead) and a clean master with a riser and drop impact.
 * Pad, bass and arp "pump" with the kick (sidechain-style ducking), the signature house feel.
 */
import * as Tone from 'tone';
import type { LayerFactory } from '../../layer';
import type { PhraseVoice } from '../../phrase-player';
import type { LofiFx } from '../lofi/fx';
import { barLayer, hz, jitter } from '../lofi/util';
import { BPM, arpBar, bassBar, drumBar, padBar, type DrumKind } from './music';

const S16 = 60 / BPM / 4;
const BEAT = S16 * 4;

/**
 * Mix profile, read when sounds are built. 'clean' (default) fixes the audio-quality issues found
 * with ?diag; 'original' keeps the first mix for side-by-side listening. Notes are identical.
 *   - original: an always-on saturation stage on the master bus, and a pump that steps the gain
 *     instantly on every beat (a click on sustained sounds).
 *   - clean: no master saturation, and the pump ducks over a few milliseconds.
 */
export const mix: { profile: 'clean' | 'original' } = { profile: 'clean' };

/** Duck a gain on every beat of the bar starting at `time`, recovering over half a beat. */
function pump(g: Tone.Gain, time: number, depth: number) {
  for (let i = 0; i < 4; i++) {
    const t = time + i * BEAT;
    if (mix.profile === 'original') g.gain.setValueAtTime(1 - depth, t);
    else {
      g.gain.setValueAtTime(1, t); // a short ramp down instead of an instant step: no click
      g.gain.linearRampToValueAtTime(1 - depth, t + 0.006);
    }
    g.gain.linearRampToValueAtTime(1, t + BEAT * 0.55);
  }
}

// ───────────────────────── Backing layers ─────────────────────────

/** Drums; `only` keeps just some parts of the groove (e.g. kick and shaker for a simple pulse). */
export const drumsWith = (only?: DrumKind[]): LayerFactory => async () => {
  const out = new Tone.Gain(1);
  const kick = new Tone.MembraneSynth({
    pitchDecay: 0.035,
    octaves: 6,
    envelope: { attack: 0.001, decay: 0.38, sustain: 0, release: 0.1 },
    volume: -2,
  }).connect(out);
  const clapF = new Tone.Filter({ type: 'bandpass', frequency: 1400, Q: 0.9 }).connect(out);
  const clapVerb = new Tone.Reverb({ decay: 0.9, wet: 0.25 }).connect(clapF);
  const clap = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.14, sustain: 0 }, volume: -8 }).connect(clapVerb);
  const hatF = new Tone.Filter({ type: 'highpass', frequency: 8000 }).connect(out);
  const open = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.002, decay: 0.16, sustain: 0 }, volume: -17 }).connect(hatF);
  const shakerF = new Tone.Filter({ type: 'highpass', frequency: 9500 }).connect(out);
  const shaker = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.002, decay: 0.03, sustain: 0 }, volume: -24 }).connect(shakerF);
  await clapVerb.ready;
  return barLayer(
    'percussion',
    out,
    (time, bar) => {
      for (const d of drumBar(bar)) {
        if (only && !only.includes(d.kind)) continue;
        const t = time + d.step * S16 + (d.kind === 'kick' ? 0 : jitter(0.003));
        if (d.kind === 'kick') kick.triggerAttackRelease(48, 0.3, t, d.vel);
        else if (d.kind === 'clap') {
          // a clap is a few quick bursts
          clap.triggerAttackRelease(0.01, t, d.vel * 0.6);
          clap.triggerAttackRelease(0.01, t + 0.011, d.vel * 0.7);
          clap.triggerAttackRelease(0.12, t + 0.022, d.vel);
        } else if (d.kind === 'open') open.triggerAttackRelease(0.12, t, d.vel);
        else shaker.triggerAttackRelease(0.02, t, d.vel);
      }
    },
    [kick, clapF, clapVerb, clap, hatF, open, shakerF, shaker],
  );
};

export const drums: LayerFactory = drumsWith();

/**
 * The rolling house bass as a playable voice: a filtered saw with a sine sub an octave below.
 * Monophonic, so a new note cuts the last (no low-end pile-up). `pump(time)` ducks it with the
 * kick for one bar.
 */
export async function bassVoice(dest: Tone.InputNode): Promise<PhraseVoice & { pump: (time: number) => void }> {
  const duck = new Tone.Gain(1).connect(dest);
  const synth = new Tone.MonoSynth({
    oscillator: { type: 'sawtooth' },
    filter: { type: 'lowpass', Q: 2, rolloff: -24 },
    filterEnvelope: { attack: 0.002, decay: 0.12, sustain: 0.2, release: 0.1, baseFrequency: 140, octaves: 2.6 },
    envelope: { attack: 0.003, decay: 0.15, sustain: 0.7, release: 0.06 },
    volume: -9,
  }).connect(duck);
  const sub = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.003, decay: 0.1, sustain: 0.9, release: 0.06 }, volume: -8 }).connect(duck);
  return {
    play: (midi, time, dur, vel) => {
      synth.triggerAttackRelease(hz(midi), dur, time, vel);
      sub.triggerAttackRelease(hz(midi - 12), dur, time, vel);
    },
    releaseAll: (time) => {
      synth.triggerRelease(time);
      sub.triggerRelease(time);
    },
    pump: (time) => pump(duck, time, 0.35),
    dispose: () => [synth, sub, duck].forEach((n) => n.dispose()),
  };
}

export const bass: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const v = await bassVoice(out);
  return barLayer(
    'bass',
    out,
    (time, bar) => {
      v.pump(time);
      for (const n of bassBar(bar)) v.play(n.note, time + n.step * S16, n.dur * S16, n.vel);
    },
    [v],
  );
};

export const pad: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const duck = new Tone.Gain(1).connect(out);
  const reverb = new Tone.Reverb({ decay: 4, preDelay: 0.02, wet: 0.4 }).connect(duck);
  const filter = new Tone.Filter({ type: 'lowpass', frequency: 2400, Q: 0.4 }).connect(reverb);
  const synth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'fatsawtooth', count: 3, spread: 30 },
    envelope: { attack: 0.4, decay: 0.4, sustain: 0.8, release: 1.2 },
    volume: -20,
  } as any).connect(filter);
  await reverb.ready;
  return barLayer(
    'atmosphere',
    out,
    (time, bar) => {
      pump(duck, time, 0.6);
      synth.triggerAttackRelease(padBar(bar).map((n) => hz(n.note)), 16 * S16 - 0.1, time, 0.55);
    },
    [duck, reverb, filter, synth],
  );
};

export const arp: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const duck = new Tone.Gain(1).connect(out);
  const reverb = new Tone.Reverb({ decay: 2.5, wet: 0.3 }).connect(duck);
  const delay = new Tone.FeedbackDelay({ delayTime: 3 * S16, feedback: 0.3, wet: 0.2 }).connect(reverb);
  const synth = new Tone.PolySynth(Tone.MonoSynth, {
    oscillator: { type: 'square' },
    filter: { type: 'lowpass', Q: 1.5, rolloff: -12 },
    filterEnvelope: { attack: 0.001, decay: 0.09, sustain: 0.1, release: 0.1, baseFrequency: 900, octaves: 2.5 },
    envelope: { attack: 0.002, decay: 0.12, sustain: 0.1, release: 0.1 },
    volume: -21,
  } as any).connect(delay);
  synth.maxPolyphony = 8;
  await reverb.ready;
  return barLayer(
    'melody',
    out,
    (time, bar) => {
      pump(duck, time, 0.4);
      for (const n of arpBar(bar)) synth.triggerAttackRelease(hz(n.note), n.dur * S16, time + n.step * S16, n.vel);
    },
    [duck, reverb, delay, synth],
  );
};

// ───────────────────────── Phrase voices ─────────────────────────

/** Bright supersaw stabs / plucks for the chord bank. */
export async function stabs(dest: Tone.InputNode): Promise<PhraseVoice> {
  const out = new Tone.Gain(1).connect(dest);
  const reverb = new Tone.Reverb({ decay: 2, wet: 0.25 }).connect(out);
  const filter = new Tone.Filter({ type: 'lowpass', frequency: 4200, Q: 0.6 }).connect(reverb);
  const synth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'fatsawtooth', count: 3, spread: 22 },
    envelope: { attack: 0.004, decay: 0.35, sustain: 0.35, release: 0.25 },
    volume: -21,
  } as any).connect(filter);
  synth.maxPolyphony = 24;
  await reverb.ready;
  return {
    play: (midi, time, dur, vel) => synth.triggerAttackRelease(hz(midi), Math.max(0.06, dur), time, vel),
    releaseAll: (time) => synth.releaseAll(time),
    dispose: () => [synth, filter, reverb, out].forEach((n) => n.dispose()),
  };
}

/** A plucky, singing lead with a dotted-eighth echo for the melody bank. */
export async function lead(dest: Tone.InputNode): Promise<PhraseVoice> {
  const out = new Tone.Gain(1).connect(dest);
  const reverb = new Tone.Reverb({ decay: 2.2, wet: 0.22 }).connect(out);
  const delay = new Tone.FeedbackDelay({ delayTime: 3 * S16, feedback: 0.28, wet: 0.2 }).connect(reverb);
  const synth = new Tone.PolySynth(Tone.MonoSynth, {
    oscillator: { type: 'fatsawtooth', count: 2, spread: 12 } as any,
    filter: { type: 'lowpass', Q: 1.2, rolloff: -24 },
    filterEnvelope: { attack: 0.003, decay: 0.25, sustain: 0.45, release: 0.3, baseFrequency: 700, octaves: 3 },
    envelope: { attack: 0.004, decay: 0.2, sustain: 0.6, release: 0.18 },
    volume: -16,
  } as any).connect(delay);
  synth.maxPolyphony = 6;
  await reverb.ready;
  return {
    play: (midi, time, dur, vel) => synth.triggerAttackRelease(hz(midi), Math.max(0.06, dur), time, vel),
    releaseAll: (time) => synth.releaseAll(time),
    dispose: () => [synth, delay, reverb, out].forEach((n) => n.dispose()),
  };
}

// ───────────────────────── Master: clean, with riser and impact ─────────────────────────

/**
 * Same shape as the lo-fi master character, so the existing Build-and-Drop spell drives it
 * unchanged: highpass sweep, riser (white noise + rising saw), a little drive at the peak, impact.
 */
export async function createEdmFx(): Promise<LofiFx> {
  const input = new Tone.Gain(1);
  const sweep = new Tone.Filter({ type: 'highpass', frequency: 30, rolloff: -24 });
  const output = new Tone.Gain(1);
  // Clean mix: no saturation on the master bus. Build and Drop still drives `drive`, which is then
  // an unconnected signal, so the spell's code is unchanged and nothing is distorted.
  const sat = mix.profile === 'original' ? new Tone.Distortion({ distortion: 0.12, wet: 0.18 }) : null;
  const drive = sat ? sat.wet : new Tone.Signal({ value: 0, units: 'normalRange' });
  if (sat) input.chain(sweep, sat, output);
  else input.chain(sweep, output);

  const riser = new Tone.Gain(0).connect(output);
  const riserBand = new Tone.Filter({ type: 'bandpass', frequency: 500, Q: 1.1 }).connect(riser);
  const noise = new Tone.Noise('white').connect(riserBand).start();
  const toneGain = new Tone.Gain(0.12).connect(riser);
  const riserTone = new Tone.Oscillator(220, 'sawtooth').connect(toneGain).start();

  const boom = new Tone.MembraneSynth({ pitchDecay: 0.06, octaves: 6, envelope: { attack: 0.001, decay: 1, sustain: 0, release: 0.2 }, volume: -2 }).connect(output);
  const crashF = new Tone.Filter({ type: 'highpass', frequency: 4000 }).connect(output);
  const crash = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 1.6, sustain: 0 }, volume: -16 }).connect(crashF);
  const clickSynth = new Tone.MembraneSynth({ pitchDecay: 0.008, octaves: 2, envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.02 }, volume: -12 }).connect(output);

  const nodes = [input, sweep, sat ?? drive, output, riser, riserBand, noise, toneGain, riserTone, boom, crashF, crash, clickSynth];
  return {
    input,
    output,
    sweep,
    riser,
    riserBand,
    riserTone,
    drive,
    impact(time) {
      boom.triggerAttackRelease(40, 0.9, time, 1);
      crash.triggerAttackRelease(1.4, time, 0.9);
    },
    click(time, accent) {
      clickSynth.triggerAttackRelease(accent ? 1046 : 784, 0.05, time, accent ? 0.9 : 0.6);
    },
    dispose() {
      nodes.forEach((n) => n.dispose());
    },
  };
}
