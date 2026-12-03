/**
 * Lo-fi master character (provisional amounts, pending listening): a sweepable highpass for the
 * build, gentle saturation, slow tape wobble, a darkening lowpass and a generated vinyl bed.
 * The riser, the drop impact and the count-in click join after the filters.
 */
import * as Tone from 'tone';
import type { MasterFx } from '../../layer';

export const REST = { sweep: 30, riserBand: 500, riserTone: 220, drive: 0.18 };

export interface LofiFx extends MasterFx {
  sweep: Tone.Filter;
  riser: Tone.Gain;
  riserBand: Tone.Filter;
  riserTone: Tone.Oscillator;
  drive: Tone.Signal<'normalRange'>;
  impact(time: number): void;
  click(time: number, accent: boolean): void;
}

/** 4 s of soft hiss plus sparse crackle, generated in code (no asset). */
function vinylBuffer(): Tone.ToneAudioBuffer {
  const ctx = Tone.getContext();
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 4);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  // Softer, darker hiss (heavier smoothing = less high-frequency fizz).
  let lp = 0;
  let lp2 = 0;
  for (let i = 0; i < len; i++) {
    lp = 0.985 * lp + 0.015 * (Math.random() * 2 - 1);
    lp2 = 0.9 * lp2 + 0.1 * lp;
    d[i] = lp2 * 0.04;
  }
  // A few gentle, rounded crackles instead of sharp clicks.
  const clickLen = Math.floor(sr * 0.004);
  for (let c = 0; c < 10; c++) {
    const pos = Math.floor(Math.random() * (len - clickLen));
    const amp = (0.02 + Math.random() * 0.04) * (Math.random() < 0.5 ? -1 : 1);
    for (let k = 0; k < clickLen; k++) d[pos + k] += amp * Math.sin((Math.PI * k) / clickLen) * Math.exp(-k / (sr * 0.0012));
  }
  return new Tone.ToneAudioBuffer(buf);
}

export async function createLofiFx(): Promise<LofiFx> {
  const input = new Tone.Gain(1);
  const sweep = new Tone.Filter({ type: 'highpass', frequency: REST.sweep, rolloff: -24 });
  const sat = new Tone.Distortion({ distortion: 0.35, wet: REST.drive });
  const wobble = new Tone.Vibrato({ frequency: 0.45, depth: 0.06 });
  const tone = new Tone.Filter({ type: 'lowpass', frequency: 6500, Q: 0.4 });
  const output = new Tone.Gain(1);
  input.chain(sweep, sat, wobble, tone, output);

  const vinylGain = new Tone.Gain(0.25).connect(output);
  const vinylTone = new Tone.Filter({ type: 'lowpass', frequency: 3500, Q: 0.3 }).connect(vinylGain);
  const vinyl = new Tone.Player({ url: vinylBuffer(), loop: true }).connect(vinylTone);
  vinyl.start();

  const riser = new Tone.Gain(0).connect(output);
  const riserBand = new Tone.Filter({ type: 'bandpass', frequency: REST.riserBand, Q: 1.4 }).connect(riser);
  const noise = new Tone.Noise('pink').connect(riserBand).start();
  const toneGain = new Tone.Gain(0.18).connect(riser);
  const riserTone = new Tone.Oscillator(REST.riserTone, 'sine').connect(toneGain).start();

  const boom = new Tone.MembraneSynth({
    pitchDecay: 0.08,
    octaves: 5,
    envelope: { attack: 0.001, decay: 0.9, sustain: 0, release: 0.2 },
    volume: -3,
  }).connect(output);
  const burstTone = new Tone.Filter({ type: 'lowpass', frequency: 2800 }).connect(output);
  const burst = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.45, sustain: 0 }, volume: -16 }).connect(burstTone);
  const clickSynth = new Tone.MembraneSynth({
    pitchDecay: 0.008,
    octaves: 2,
    envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.02 },
    volume: -12,
  }).connect(output);

  const nodes = [input, sweep, sat, wobble, tone, output, vinylGain, vinylTone, vinyl, riser, riserBand, noise, toneGain, riserTone, boom, burstTone, burst, clickSynth];
  return {
    input,
    output,
    sweep,
    riser,
    riserBand,
    riserTone,
    drive: sat.wet,
    impact(time) {
      boom.triggerAttackRelease(42, 0.8, time, 1);
      burst.triggerAttackRelease(0.4, time, 0.8);
    },
    click(time, accent) {
      clickSynth.triggerAttackRelease(accent ? 1046 : 784, 0.05, time, accent ? 0.9 : 0.6);
    },
    dispose() {
      nodes.forEach((n) => n.dispose());
    },
  };
}
