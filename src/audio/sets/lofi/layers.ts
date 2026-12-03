/** The four lo-fi layers: Guitar (melody), Drums (percussion), Bass, Haze (atmosphere). All synthesized. */
import * as Tone from 'tone';
import type { LayerFactory } from '../../layer';
import { BPM, bassBar, drumBar, padBar, padNote } from './harmony';
import { PHRASE_BARS, notesInLoopBar, type LofiNote } from './phrase16';
import { Timeline, barLayer, hz, jitter } from './util';

export const S16 = 60 / BPM / 4; // seconds per sixteenth

export interface Part {
  notes: LofiNote[];
  /** Transport bar where loop bar 0 falls. */
  startBar: number;
}

// Module state for this set only (reset in lofiSet.init).
export const guitarPart = new Timeline<Part | null>(null);
let liveGuitar: ((pad: number, vel: number) => void) | null = null;
export const noteListeners = new Set<(pad: number) => void>();

/** Play a pad now: the note sounds at once, in tune with whatever chord is under it. */
export const playLive = (pad: number, vel = 0.8) => liveGuitar?.(pad, vel);

// ───────────────────────── Guitar: plucked synth (sample path deferred) ─────────────────────────
export const guitar: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const reverb = new Tone.Reverb({ decay: 2.4, preDelay: 0.012, wet: 0.24 });
  const body = new Tone.Filter({ type: 'lowpass', frequency: 3400, Q: 0.6 });
  const synth = new Tone.PolySynth(Tone.MonoSynth, {
    oscillator: { type: 'triangle' },
    filter: { type: 'lowpass', Q: 1, rolloff: -12 },
    filterEnvelope: { attack: 0.002, decay: 0.28, sustain: 0.15, release: 0.6, baseFrequency: 320, octaves: 3.2 },
    envelope: { attack: 0.002, decay: 1.1, sustain: 0.05, release: 0.9 },
    volume: -8,
  } as any);
  synth.maxPolyphony = 16;
  synth.chain(body, reverb, out);
  await reverb.ready;

  const play = (midi: number, t: number, vel: number, dur: number) => synth.triggerAttackRelease(hz(midi), Math.max(0.15, dur), t, vel);
  liveGuitar = (pad, vel) => {
    const t = Tone.immediate() + 0.005;
    const tr = Tone.getTransport();
    const steps = tr.getTicksAtTime(t) / (tr.PPQ / 4);
    const bar = Math.floor(steps / 16);
    play(padNote(pad, bar, steps - bar * 16), t, vel, 1.6);
  };

  return barLayer(
    'melody',
    out,
    (time, bar) => {
      const p = guitarPart.at(time);
      if (!p) return;
      for (const n of notesInLoopBar(p.notes, bar - p.startBar, PHRASE_BARS)) {
        const t = time + n.offset * S16 + jitter(0.008);
        play(padNote(n.pad, bar, n.offset), t, 0.72, p.notes[n.index].dur * S16);
        Tone.getDraw().schedule(() => noteListeners.forEach((l) => l(n.pad)), t);
      }
    },
    [synth, body, reverb],
  );
};

// ───────────────────────── Drums: soft, swung boom-bap ─────────────────────────
export const drums: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const tone = new Tone.Filter({ type: 'lowpass', frequency: 6000 }).connect(out);
  const kick = new Tone.MembraneSynth({
    pitchDecay: 0.045,
    octaves: 5,
    envelope: { attack: 0.001, decay: 0.32, sustain: 0, release: 0.1 },
    volume: -4,
  }).connect(tone);
  const snareF = new Tone.Filter({ type: 'bandpass', frequency: 1900, Q: 0.7 }).connect(tone);
  const snare = new Tone.NoiseSynth({ noise: { type: 'pink' }, envelope: { attack: 0.002, decay: 0.16, sustain: 0 }, volume: -7 }).connect(snareF);
  const body = new Tone.MembraneSynth({
    pitchDecay: 0.02,
    octaves: 1.5,
    envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.05 },
    volume: -15,
  }).connect(tone);
  const hatF = new Tone.Filter({ type: 'highpass', frequency: 7500 }).connect(tone);
  const hat = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.035, sustain: 0 }, volume: -21 }).connect(hatF);

  return barLayer(
    'percussion',
    out,
    (time, bar) => {
      for (const d of drumBar(bar)) {
        const swing = d.step % 4 === 2 ? 0.33 * S16 : 0; // lazy offbeats
        const t = time + d.step * S16 + swing + jitter(0.006);
        const v = Math.min(1, d.vel * (0.92 + Math.random() * 0.12));
        if (d.kind === 'kick') kick.triggerAttackRelease(52, 0.25, t, v);
        else if (d.kind === 'hat') hat.triggerAttackRelease(0.03, t, v);
        else {
          snare.triggerAttackRelease(0.1, t, v);
          if (d.kind === 'snare') body.triggerAttackRelease(190, 0.08, t, v);
        }
      }
    },
    [tone, kick, snareF, snare, body, hatF, hat],
  );
};

// ───────────────────────── Bass: warm sine with a soft triangle edge ─────────────────────────
export const bass: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const sub = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.01, decay: 0.3, sustain: 0.8, release: 0.3 }, volume: -5 }).connect(out);
  const edge = new Tone.MonoSynth({
    oscillator: { type: 'triangle' },
    filter: { type: 'lowpass', Q: 0.5 },
    filterEnvelope: { attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.3, baseFrequency: 200, octaves: 1.5 },
    envelope: { attack: 0.01, decay: 0.3, sustain: 0.6, release: 0.3 },
    volume: -17,
  }).connect(out);
  return barLayer(
    'bass',
    out,
    (time, bar) => {
      for (const n of bassBar(bar)) {
        const t = time + n.step * S16;
        const d = n.dur * S16 * 0.92;
        sub.triggerAttackRelease(hz(n.note), d, t, n.vel);
        edge.triggerAttackRelease(hz(n.note + 12), d, t, n.vel);
      }
    },
    [sub, edge],
  );
};

// ───────────────────────── Haze: soft, slow chords ─────────────────────────
export const haze: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const reverb = new Tone.Reverb({ decay: 5, preDelay: 0.03, wet: 0.45 }).connect(out);
  const chorus = new Tone.Chorus(0.3, 3, 0.5).start().connect(reverb);
  const filter = new Tone.Filter({ type: 'lowpass', frequency: 1600, Q: 0.5 }).connect(chorus);
  const synth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'fattriangle', count: 3, spread: 18 },
    envelope: { attack: 0.6, decay: 0.5, sustain: 0.75, release: 1.8 },
    volume: -15,
  } as any).connect(filter);
  await reverb.ready;
  return barLayer(
    'atmosphere',
    out,
    (time, bar) => {
      const notes = padBar(bar);
      synth.triggerAttackRelease(notes.map((n) => hz(n.note)), 16 * S16 - 0.2, time, 0.6);
    },
    [reverb, chorus, filter, synth],
  );
};
