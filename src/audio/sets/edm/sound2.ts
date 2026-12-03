/**
 * The "new" sound profile for ?create (A/B against sound.ts, which stays unchanged).
 * Same synthesis toolkit (Tone.js, no samples), aimed at: a punchier, swung groove; a warmer bass
 * with a clean sub; a wider, more expressive lead; a pad that breathes over the phrase; and clear
 * separation (each sound high-passed out of the bass's way, the bass and pad pumping with the kick).
 *
 * CPU: kept close to the current profile. The first version overloaded the audio thread (heard
 * as crackle and late notes): metallic hats restarting 12 oscillators per hit, a nonstop chorus
 * on two leads, bass saturation and long reverbs. Those are gone or shortened.
 */
import * as Tone from 'tone';
import type { LayerFactory } from '../../layer';
import type { PhraseVoice } from '../../phrase-player';
import { barLayer, hz } from '../lofi/util';
import { PHRASE_BARS, grooveBar, padCutoff, padVoicing, swingOf, wobble } from './groove';
import { BPM } from './music';

const S16 = 60 / BPM / 4;
const BEAT = S16 * 4;

/** A kick-shaped duck: fast down, curved recovery over most of the beat. */
function pump(g: Tone.Gain, time: number, depth: number) {
  for (let i = 0; i < 4; i++) {
    const t = time + i * BEAT;
    g.gain.setValueAtTime(1, t);
    g.gain.linearRampToValueAtTime(1 - depth, t + 0.008);
    g.gain.setTargetAtTime(1, t + 0.03, BEAT * 0.18);
  }
}

// ───────────────────────── Groove ─────────────────────────

export const groove2 = (light: boolean): LayerFactory => async () => {
  const out = new Tone.Gain(1);
  const bus = new Tone.Filter({ type: 'lowpass', frequency: 16000 }).connect(out);
  // kick: a tuned body plus a short click so it reads on small speakers too
  const kick = new Tone.MembraneSynth({ pitchDecay: 0.03, octaves: 5.5, envelope: { attack: 0.001, decay: 0.42, sustain: 0, release: 0.08 }, volume: -1 }).connect(bus);
  const clickF = new Tone.Filter({ type: 'highpass', frequency: 2500 }).connect(bus);
  const click = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.0005, decay: 0.012, sustain: 0 }, volume: -18 }).connect(clickF);
  // clap: noise bursts with a little room, plus a tuned body for weight
  const clapF = new Tone.Filter({ type: 'bandpass', frequency: 1300, Q: 0.8 }).connect(bus);
  const clapRoom = new Tone.Reverb({ decay: 0.9, preDelay: 0.008, wet: 0.3 }).connect(clapF);
  const clap = new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.001, decay: 0.16, sustain: 0 }, volume: -7 }).connect(clapRoom);
  const body = new Tone.MembraneSynth({ pitchDecay: 0.015, octaves: 1.4, envelope: { attack: 0.001, decay: 0.09, sustain: 0, release: 0.03 }, volume: -16 }).connect(bus);
  // hats: closed and open from one noise source each, bright and short
  const hatF = new Tone.Filter({ type: 'highpass', frequency: 7800 }).connect(bus);
  // (was a MetalSynth: 12 oscillators restarted on every hat, too heavy for the audio thread)
  const hat = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.032, sustain: 0 }, volume: -22 }).connect(hatF);
  const open = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.003, decay: 0.2, sustain: 0 }, volume: -20 }).connect(hatF);
  const shakerF = new Tone.Filter({ type: 'bandpass', frequency: 9000, Q: 0.6 }).connect(bus);
  const shaker = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.004, decay: 0.035, sustain: 0 }, volume: -25 }).connect(shakerF);
  await clapRoom.ready;
  return barLayer(
    'percussion',
    out,
    (time, bar) => {
      for (const d of grooveBar(bar, light)) {
        const t = time + (d.step + swingOf(d.kind, d.step)) * S16;
        if (d.kind === 'kick') {
          kick.triggerAttackRelease(52, 0.32, t, d.vel);
          click.triggerAttackRelease(0.01, t, d.vel * 0.8);
        } else if (d.kind === 'clap') {
          clap.triggerAttackRelease(0.008, t, d.vel * 0.55);
          clap.triggerAttackRelease(0.008, t + 0.012, d.vel * 0.7);
          clap.triggerAttackRelease(0.14, t + 0.024, d.vel);
          body.triggerAttackRelease(185, 0.08, t + 0.024, d.vel * 0.8);
        } else if (d.kind === 'hat') hat.triggerAttackRelease(0.03, t, d.vel);
        else if (d.kind === 'open') open.triggerAttackRelease(0.16, t, d.vel);
        else shaker.triggerAttackRelease(0.025, t, d.vel);
      }
    },
    [bus, kick, clickF, click, clapF, clapRoom, clap, body, hatF, hat, open, shakerF, shaker],
  );
};

// ───────────────────────── Bass: warm mid, clean sub ─────────────────────────

/**
 * The bass split in two: a sine sub (the weight, kept pure) and a saw/square mid layer, gently
 * saturated and high-passed so its character is heard on any speaker without clouding the kick.
 * Monophonic with a hint of glide. `pump(time)` ducks it with the kick for one bar.
 */
export async function bassVoice2(dest: Tone.InputNode): Promise<PhraseVoice & { pump: (time: number) => void }> {
  const duck = new Tone.Gain(1).connect(dest);
  const midHp = new Tone.Filter({ type: 'highpass', frequency: 95, Q: 0.5 }).connect(duck);
  // (the saturation stage is gone: it could add a crackly edge)
  const mid = new Tone.MonoSynth({
    oscillator: { type: 'sawtooth' },
    filter: { type: 'lowpass', Q: 1.4, rolloff: -24 },
    filterEnvelope: { attack: 0.002, decay: 0.16, sustain: 0.25, release: 0.12, baseFrequency: 220, octaves: 2.8 },
    envelope: { attack: 0.004, decay: 0.2, sustain: 0.65, release: 0.08 },
    portamento: 0.012,
    volume: -12,
  } as any).connect(midHp);
  const subLp = new Tone.Filter({ type: 'lowpass', frequency: 160 }).connect(duck);
  const sub = new Tone.MonoSynth({
    oscillator: { type: 'sine' },
    filter: { type: 'lowpass', frequency: 400 },
    envelope: { attack: 0.004, decay: 0.12, sustain: 0.9, release: 0.08 },
    portamento: 0.012,
    volume: -7,
  } as any).connect(subLp);
  return {
    play: (midi, time, dur, vel) => {
      mid.triggerAttackRelease(hz(midi), dur, time, vel);
      sub.triggerAttackRelease(hz(midi - 12), dur, time, Math.min(1, vel * 1.05));
    },
    releaseAll: (time) => {
      mid.triggerRelease(time);
      sub.triggerRelease(time);
    },
    pump: (time) => pump(duck, time, 0.5),
    dispose: () => [mid, midHp, sub, subLp, duck].forEach((n) => n.dispose()),
  };
}

// ───────────────────────── Lead: wider, more vocal ─────────────────────────

/** A singing lead: detuned saws with a filter that speaks on each note, a ping-pong echo for width and a short plate. */
export async function lead2(dest: Tone.InputNode): Promise<PhraseVoice> {
  const out = new Tone.Gain(1).connect(dest);
  const hp = new Tone.Filter({ type: 'highpass', frequency: 260, Q: 0.5 }).connect(out);
  const reverb = new Tone.Reverb({ decay: 2.2, preDelay: 0.02, wet: 0.22 }).connect(hp);
  const echo = new Tone.PingPongDelay({ delayTime: 3 * S16, feedback: 0.24, wet: 0.17 }).connect(reverb);
  // (no chorus: it ran nonstop, twice, on the audio thread)
  const synth = new Tone.PolySynth(Tone.MonoSynth, {
    oscillator: { type: 'fatsawtooth', count: 2, spread: 18 } as any,
    filter: { type: 'lowpass', Q: 2.2, rolloff: -24 },
    filterEnvelope: { attack: 0.004, decay: 0.32, sustain: 0.38, release: 0.35, baseFrequency: 600, octaves: 3.6 },
    envelope: { attack: 0.006, decay: 0.25, sustain: 0.55, release: 0.22 },
    volume: -17,
  } as any).connect(echo);
  synth.maxPolyphony = 6;
  await reverb.ready;
  return {
    play: (midi, time, dur, vel) => synth.triggerAttackRelease(hz(midi), Math.max(0.06, dur), time, vel),
    releaseAll: (time) => synth.releaseAll(time),
    dispose: () => [synth, echo, reverb, hp, out].forEach((n) => n.dispose()),
  };
}

// ───────────────────────── Chords ─────────────────────────

/** The Glow pad: an open, extended voicing that brightens over the 8-bar phrase and pumps with the kick. */
export const pad2: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const duck = new Tone.Gain(1).connect(out);
  const hp = new Tone.Filter({ type: 'highpass', frequency: 180, Q: 0.5 }).connect(duck);
  const reverb = new Tone.Reverb({ decay: 3.5, preDelay: 0.03, wet: 0.4 }).connect(hp);
  const lp = new Tone.Filter({ type: 'lowpass', frequency: padCutoff(0), Q: 0.7 }).connect(reverb);
  const synth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'fatsawtooth', count: 3, spread: 26 },
    envelope: { attack: 0.5, decay: 0.6, sustain: 0.75, release: 1.4 },
    volume: -23,
  } as any).connect(lp);
  synth.maxPolyphony = 12;
  await reverb.ready;
  return barLayer(
    'atmosphere',
    out,
    (time, bar) => {
      pump(duck, time, 0.55);
      // opens a step each bar through the phrase; the last bar holds, the top starts dark again
      const last = ((bar % PHRASE_BARS) + PHRASE_BARS) % PHRASE_BARS === PHRASE_BARS - 1;
      lp.frequency.setValueAtTime(padCutoff(bar), time);
      lp.frequency.linearRampToValueAtTime(last ? padCutoff(bar) : padCutoff(bar + 1), time + 16 * S16 - 0.01);
      synth.triggerAttackRelease(padVoicing(bar).map(hz), 16 * S16 - 0.08, time, 0.5);
    },
    [duck, hp, reverb, lp, synth],
  );
};

/** Supersaw stabs, high-passed out of the bass's way, with a touch of width and a short room. */
export async function stabs2(dest: Tone.InputNode): Promise<PhraseVoice> {
  const out = new Tone.Gain(1).connect(dest);
  const hp = new Tone.Filter({ type: 'highpass', frequency: 220, Q: 0.5 }).connect(out);
  const reverb = new Tone.Reverb({ decay: 1.8, wet: 0.22 }).connect(hp);
  const filter = new Tone.Filter({ type: 'lowpass', frequency: 3600, Q: 0.8 }).connect(reverb);
  const synth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'fatsawtooth', count: 3, spread: 28 },
    envelope: { attack: 0.003, decay: 0.3, sustain: 0.28, release: 0.22 },
    volume: -21,
  } as any).connect(filter);
  synth.maxPolyphony = 24;
  await reverb.ready;
  return {
    play: (midi, time, dur, vel) => synth.triggerAttackRelease(hz(midi), Math.max(0.06, dur), time, vel * (0.92 + 0.08 * wobble(Math.round(time * 100), midi))),
    releaseAll: (time) => synth.releaseAll(time),
    dispose: () => [synth, filter, reverb, hp, out].forEach((n) => n.dispose()),
  };
}

// ───────────────────────── Bloom ─────────────────────────

/**
 * Bloom: a soft, wide chord voice (slow attack, long release) and a bell-like octave double of the
 * melody, through one long, high-passed reverb so it opens the space without muddying the low end.
 */
export async function bloomVoices(dest: Tone.InputNode) {
  const out = new Tone.Gain(0.55).connect(dest);
  const hp = new Tone.Filter({ type: 'highpass', frequency: 380, Q: 0.5 }).connect(out);
  const space = new Tone.Reverb({ decay: 3, preDelay: 0.04, wet: 0.45 }).connect(hp);
  // One plain oscillator per note (the first version used detuned stacks and re-struck the whole
  // chord every bar, so old and new chords piled up: a burst of voices heard as crackle).
  const chord = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.5, decay: 0.6, sustain: 0.85, release: 1.2 },
    volume: -18,
  } as any).connect(space);
  chord.maxPolyphony = 10;
  // A clean sine bell (the FM bell was harsh and gritty this high up).
  const bell = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'sine' },
    envelope: { attack: 0.004, decay: 0.5, sustain: 0.08, release: 0.6 },
    volume: -20,
  } as any).connect(space);
  bell.maxPolyphony = 4;
  await space.ready;
  let sounding = new Set<number>();
  return {
    /** Move to chord `midis` at `time`: only the notes that change are released or struck. */
    setChord: (midis: number[], time: number) => {
      const next = new Set(midis);
      const off = [...sounding].filter((m) => !next.has(m));
      const on = midis.filter((m) => !sounding.has(m));
      if (off.length) chord.triggerRelease(off.map(hz), time);
      if (on.length) chord.triggerAttack(on.map(hz), time, 0.5);
      sounding = next;
    },
    releaseChord: (time: number) => {
      if (sounding.size) chord.triggerRelease([...sounding].map(hz), time);
      sounding = new Set();
    },
    bell: (midi: number, time: number, dur: number, vel: number) => {
      if (midi > 88) return; // keep the double below E6
      bell.triggerAttackRelease(hz(midi), Math.max(0.1, Math.min(dur, 0.6)), time, vel);
    },
    dispose: () => [chord, bell, space, hp, out].forEach((n) => n.dispose()),
  };
}
export type BloomVoices = Awaited<ReturnType<typeof bloomVoices>>;
