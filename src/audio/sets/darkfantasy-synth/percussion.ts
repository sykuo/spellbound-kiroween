import * as Tone from 'tone';
import type { LayerFactory } from '../../layer';
import { PROGRESSION, t16 } from './music';
import { loopingPart, makeLayer, type Ev } from './parts';

// ───────────────────────────── Cinematic: kick, taiko toms, clap, hats (spike default, unchanged) ─────────────────────────────
type Hit = { kind: 'kick' | 'clap' | 'hat' | 'tom'; note?: string; vel: number };

export const cinematic: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const rev = new Tone.Reverb({ decay: 3.2, preDelay: 0.01, wet: 1 }); // pure send
  const revReturn = new Tone.Gain(0.55);
  rev.chain(revReturn, out);

  const kick = new Tone.MembraneSynth({
    pitchDecay: 0.04,
    octaves: 4,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.001, decay: 0.38, sustain: 0, release: 0.2 },
    volume: -3,
  }).connect(out);

  const tom = new Tone.MembraneSynth({
    pitchDecay: 0.06,
    octaves: 1.8,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.001, decay: 0.8, sustain: 0, release: 0.5 },
    volume: -5,
  });
  tom.connect(out);
  tom.connect(rev);

  const clapFilter = new Tone.Filter({ type: 'bandpass', frequency: 1800, Q: 0.8 });
  const clap = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.17, sustain: 0 },
    volume: -9,
  });
  clap.chain(clapFilter, out);
  clapFilter.connect(rev);

  const hatFilter = new Tone.Filter({ type: 'highpass', frequency: 7500 });
  const hat = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.04, sustain: 0 },
    volume: -22,
  });
  hat.chain(hatFilter, out);
  await rev.ready;

  const events: Ev<Hit>[] = [];
  const add = (bar: number, step: number, h: Hit) =>
    events.push({ time: t16(bar * 16 + step), ...h });

  for (let bar = 0; bar < 8; bar++) {
    const odd = bar % 2 === 1;
    add(bar, 0, { kind: 'kick', vel: 1 });
    add(bar, 10, { kind: 'kick', vel: 0.8 });
    if (odd) add(bar, 6, { kind: 'kick', vel: 0.6 });
    add(bar, 8, { kind: 'clap', vel: 0.9 });
    for (let s = 0; s < 16; s += 2) {
      if (s === 8) continue;
      add(bar, s, { kind: 'hat', vel: s % 4 === 0 ? 0.7 : 0.4 });
    }
    if (odd) add(bar, 15, { kind: 'hat', vel: 0.3 });
  }
  // Cinematic taiko on the chord changes, a big hit mid-bar-6, and a descending fill into the loop.
  PROGRESSION.forEach((c) => add(c.bar, 0, { kind: 'tom', note: c.root, vel: 1 }));
  add(5, 8, { kind: 'tom', note: 'G1', vel: 0.8 });
  add(3, 14, { kind: 'tom', note: 'A2', vel: 0.6 });
  [
    ['A2', 0.6],
    ['F2', 0.7],
    ['D2', 0.85],
    ['A1', 1],
  ].forEach(([note, vel], i) => add(7, 12 + i, { kind: 'tom', note: note as string, vel: vel as number }));

  const part = loopingPart(events, (time, e) => {
    switch (e.kind) {
      case 'kick':
        kick.triggerAttackRelease('G1', '8n', time, e.vel);
        break;
      case 'tom':
        tom.triggerAttackRelease(e.note!, '8n', time, e.vel);
        break;
      case 'clap':
        clap.triggerAttackRelease('16n', time, e.vel);
        clap.triggerAttackRelease('16n', time + 0.012, e.vel * 0.7);
        break;
      case 'hat':
        hat.triggerAttackRelease('32n', time, e.vel);
        break;
    }
  });
  return makeLayer('percussion', out, part, [kick, tom, clap, clapFilter, hat, hatFilter, rev, revReturn]);
};

// ───────────────────────────── Driving: four-on-the-floor, backbeat snare, offbeat open hats ─────────────────────────────
type DHit = { kind: 'kick' | 'snare' | 'open' | 'tick'; vel: number };

export const driving: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const rev = new Tone.Reverb({ decay: 1.6, preDelay: 0.005, wet: 1 }); // pure send, short room
  const revReturn = new Tone.Gain(0.35);
  rev.chain(revReturn, out);

  const kick = new Tone.MembraneSynth({
    pitchDecay: 0.03,
    octaves: 5,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.1 },
    volume: -3,
  }).connect(out);

  // Snare = tuned body + bright noise.
  const snareBody = new Tone.MembraneSynth({
    pitchDecay: 0.02,
    octaves: 1.5,
    envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.05 },
    volume: -12,
  }).connect(out);
  const snareFilter = new Tone.Filter({ type: 'bandpass', frequency: 2200, Q: 0.7 });
  const snare = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.14, sustain: 0 },
    volume: -8,
  });
  snare.chain(snareFilter, out);
  snareFilter.connect(rev);

  const openFilter = new Tone.Filter({ type: 'highpass', frequency: 6500 });
  const open = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.14, sustain: 0 },
    volume: -20,
  });
  open.chain(openFilter, out);

  const tickFilter = new Tone.Filter({ type: 'highpass', frequency: 9000 });
  const tick = new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay: 0.025, sustain: 0 },
    volume: -26,
  });
  tick.chain(tickFilter, out);
  await rev.ready;

  const events: Ev<DHit>[] = [];
  const add = (bar: number, step: number, h: DHit) => events.push({ time: t16(bar * 16 + step), ...h });

  for (let bar = 0; bar < 8; bar++) {
    const last = bar === 7;
    [1, 0.8, 0.95, 0.8].forEach((vel, beat) => add(bar, beat * 4, { kind: 'kick', vel }));
    if (bar % 2 === 1 && !last) add(bar, 14, { kind: 'kick', vel: 0.5 });
    add(bar, 4, { kind: 'snare', vel: 0.9 });
    if (!last) add(bar, 12, { kind: 'snare', vel: 0.9 });
    [2, 6, 10, 14].forEach((s) => add(bar, s, { kind: 'open', vel: 0.7 }));
    for (let s = 1; s < 16; s += 2) if (!(last && s > 11)) add(bar, s, { kind: 'tick', vel: 0.35 });
  }
  // Snare roll into the loop point.
  [0.5, 0.6, 0.75, 0.9].forEach((vel, i) => add(7, 12 + i, { kind: 'snare', vel }));

  const part = loopingPart(events, (time, e) => {
    switch (e.kind) {
      case 'kick':
        kick.triggerAttackRelease('F1', '8n', time, e.vel);
        break;
      case 'snare':
        snareBody.triggerAttackRelease('D3', '16n', time, e.vel);
        snare.triggerAttackRelease('16n', time, e.vel);
        break;
      case 'open':
        open.triggerAttackRelease('16n', time, e.vel);
        break;
      case 'tick':
        tick.triggerAttackRelease('32n', time, e.vel);
        break;
    }
  });
  return makeLayer('percussion', out, part, [
    kick, snareBody, snare, snareFilter, open, openFilter, tick, tickFilter, rev, revReturn,
  ]);
};
