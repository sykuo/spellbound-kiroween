import * as Tone from 'tone';
import type { LayerFactory, LoopSet } from '../../layer';
import { arpeggio, bells, spectral } from './melody';
import { BARS, BASS_BAR_A, BASS_BAR_B, BPM, PROGRESSION, S16, t16 } from './music';
import { loopingPart, makeLayer, type Ev } from './parts';
import { cinematic, driving } from './percussion';

// ───────────────────────────── BASS: sub sine + filtered saw ─────────────────────────────
const bass: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const warmth = new Tone.Distortion({ distortion: 0.25, wet: 0.3 });
  const sub = new Tone.Synth({
    oscillator: { type: 'sine' },
    envelope: { attack: 0.01, decay: 0.2, sustain: 0.9, release: 0.25 },
    volume: -4,
  });
  const saw = new Tone.MonoSynth({
    oscillator: { type: 'sawtooth' },
    filter: { type: 'lowpass', Q: 2, rolloff: -24 },
    filterEnvelope: { attack: 0.005, decay: 0.25, sustain: 0.2, baseFrequency: 130, octaves: 2.6 },
    envelope: { attack: 0.008, decay: 0.3, sustain: 0.7, release: 0.2 },
    volume: -12,
  });
  sub.connect(warmth);
  saw.connect(warmth);
  warmth.connect(out);

  const events: Ev<{ note: string; dur: number }>[] = [];
  PROGRESSION.forEach((chord) => {
    for (let b = 0; b < 2; b++) {
      const bar = chord.bar + b;
      (b === 0 ? BASS_BAR_A : BASS_BAR_B).forEach(([step, dur, up]) => {
        const note = up ? Tone.Frequency(chord.root).transpose(12).toNote() : chord.root;
        events.push({ time: t16(bar * 16 + step), note, dur });
      });
    }
  });
  const part = loopingPart(events, (time, e) => {
    const d = e.dur * S16 * 0.95;
    sub.triggerAttackRelease(e.note, d, time);
    saw.triggerAttackRelease(Tone.Frequency(e.note).transpose(12).toNote(), d, time);
  });
  return makeLayer('bass', out, part, [sub, saw, warmth]);
};

// ───────────────────────────── ATMOSPHERE: pad + noise swell + shimmer ─────────────────────────────
const atmosphere: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const rev = new Tone.Reverb({ decay: 9, preDelay: 0.04, wet: 0.5 });
  rev.connect(out);

  // slow-moving dark pad
  const padFilter = new Tone.Filter({ type: 'lowpass', frequency: 2000, Q: 0.6 });
  const lfo = new Tone.LFO({ frequency: '4m', min: 900, max: 3600 }).connect(padFilter.frequency);
  const chorus = new Tone.Chorus(0.5, 2.5, 0.6).start();
  const pad = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'fatsawtooth', count: 3, spread: 28 },
    envelope: { attack: 1.4, decay: 0.5, sustain: 0.8, release: 3 },
    volume: -17,
  } as any);
  pad.chain(padFilter, chorus, rev);

  // breathy noise swell rising into each chord change
  const swellFilter = new Tone.Filter({ type: 'bandpass', frequency: 1100, Q: 1.2 });
  const swell = new Tone.NoiseSynth({
    noise: { type: 'pink' },
    envelope: { attack: 2.6, decay: 0.3, sustain: 0.6, release: 2.2 },
    volume: -24,
  });
  swell.chain(swellFilter, rev);

  // eerie high shimmer with tremolo
  const trem = new Tone.Tremolo(4.5, 0.6).start();
  const shimmer = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'sine' },
    envelope: { attack: 2, decay: 0.5, sustain: 0.5, release: 3 },
    volume: -27,
  } as any);
  shimmer.chain(trem, rev);
  await rev.ready;

  type A = { kind: 'pad' | 'swell' | 'shimmer'; notes?: string[] };
  const events: Ev<A>[] = [];
  PROGRESSION.forEach((c) => {
    events.push({ time: t16(c.bar * 16), kind: 'pad', notes: c.pad });
    events.push({ time: t16(c.bar * 16 + 8), kind: 'shimmer', notes: c.shimmer });
    events.push({ time: t16((c.bar + 1) * 16), kind: 'swell' });
  });
  const part = loopingPart(events, (time, e) => {
    if (e.kind === 'pad') pad.triggerAttackRelease(e.notes!, 2 * 16 * S16 - 0.2, time, 0.8);
    else if (e.kind === 'shimmer') shimmer.triggerAttackRelease(e.notes!, 14 * S16, time, 0.7);
    else swell.triggerAttackRelease(16 * S16 * 0.9, time);
  });
  return makeLayer('atmosphere', out, part, [pad, padFilter, lfo, chorus, swell, swellFilter, trem, shimmer, rev], () =>
    lfo.start(),
  );
};

/** All variants share 90 BPM, D minor (Dm–Bb–Gm–A) and the 8-bar loop. Index 0 = default. */
export const darkFantasySynth: LoopSet = {
  id: 'darkfantasy-synth',
  label: 'Original (synth)',
  bpm: BPM,
  bars: BARS,
  layers: {
    melody: [
      { id: 'bells', label: 'Bells', create: bells },
      { id: 'arpeggio', label: 'Arpeggio', create: arpeggio },
      { id: 'spectral', label: 'Spectral voice', create: spectral },
    ],
    percussion: [
      { id: 'cinematic', label: 'Cinematic', create: cinematic },
      { id: 'driving', label: 'Driving', create: driving },
    ],
    bass: [{ id: 'sub-saw', label: 'Sub & saw', create: bass }],
    atmosphere: [{ id: 'dark-pad', label: 'Dark pad', create: atmosphere }],
  },
};
