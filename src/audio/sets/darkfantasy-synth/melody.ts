import * as Tone from 'tone';
import type { LayerFactory } from '../../layer';
import { ARP_CHORDS, ARP_PATTERN, MELODY, S16, SPECTRAL, t16, type MelodyNote } from './music';
import { loopingPart, makeLayer, type Ev } from './parts';

type NoteEv = Ev<{ note: string; dur: number; vel: number }>;

/** Flatten one-phrase-per-chord (2 bars = 32 sixteenths each) into Part events. */
function phraseEvents(phrases: MelodyNote[][]): NoteEv[] {
  const events: NoteEv[] = [];
  phrases.forEach((phrase, i) =>
    phrase.forEach((n) => events.push({ time: t16(i * 32 + n.step), note: n.note, dur: n.dur, vel: n.vel })),
  );
  return events;
}

// ───────────────────────────── Bells: FM bell/pluck (spike default, unchanged) ─────────────────────────────
export const bells: LayerFactory = async () => {
  const out = new Tone.Gain(0.9);
  const rev = new Tone.Reverb({ decay: 5, preDelay: 0.02, wet: 0.45 });
  const tone = new Tone.Filter({ type: 'lowpass', frequency: 6500, Q: 0.5 });
  const synth = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 3.01,
    modulationIndex: 14,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.005, decay: 1.4, sustain: 0, release: 1.8 },
    modulation: { type: 'square' },
    modulationEnvelope: { attack: 0.002, decay: 0.5, sustain: 0, release: 0.5 },
    volume: -9,
  } as any);
  synth.chain(tone, rev, out);
  await rev.ready;

  const part = loopingPart(phraseEvents(MELODY), (time, e) =>
    synth.triggerAttackRelease(e.note, e.dur * S16, time, e.vel),
  );
  return makeLayer('melody', out, part, [synth, tone, rev]);
};

// ───────────────────────────── Arpeggio: driving 16th-note plucked saw ─────────────────────────────
export const arpeggio: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const rev = new Tone.Reverb({ decay: 2.5, preDelay: 0.01, wet: 0.25 });
  const synth = new Tone.MonoSynth({
    oscillator: { type: 'sawtooth' },
    filter: { type: 'lowpass', Q: 4, rolloff: -24 },
    filterEnvelope: { attack: 0.002, decay: 0.12, sustain: 0.1, release: 0.1, baseFrequency: 500, octaves: 3.2 },
    envelope: { attack: 0.002, decay: 0.14, sustain: 0.15, release: 0.12 },
    volume: -15,
  });
  synth.chain(rev, out);
  await rev.ready;

  const events: NoteEv[] = [];
  ARP_CHORDS.forEach((tones, block) =>
    ARP_PATTERN.forEach((idx, s) =>
      events.push({ time: t16(block * 32 + s), note: tones[idx], dur: 0.8, vel: s % 4 === 0 ? 0.95 : 0.6 }),
    ),
  );
  const part = loopingPart(events, (time, e) => synth.triggerAttackRelease(e.note, e.dur * S16, time, e.vel));
  return makeLayer('melody', out, part, [synth, rev]);
};

// ───────────────────────────── Spectral voice: slow gliding lead with vibrato ─────────────────────────────
export const spectral: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const rev = new Tone.Reverb({ decay: 7, preDelay: 0.03, wet: 0.5 });
  const tone = new Tone.Filter({ type: 'lowpass', frequency: 2800, Q: 0.7 });
  const vibrato = new Tone.Vibrato(5, 0.15);
  const synth = new Tone.Synth({
    oscillator: { type: 'fattriangle', count: 3, spread: 14 },
    envelope: { attack: 0.35, decay: 0.4, sustain: 0.85, release: 1.6 },
    portamento: 0.09,
    volume: -8,
  } as any);
  synth.chain(vibrato, tone, rev, out);
  await rev.ready;

  const part = loopingPart(phraseEvents(SPECTRAL), (time, e) =>
    synth.triggerAttackRelease(e.note, e.dur * S16, time, e.vel),
  );
  return makeLayer('melody', out, part, [synth, vibrato, tone, rev]);
};
