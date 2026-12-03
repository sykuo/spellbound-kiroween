/**
 * The extra voices of the cinematic reference (?reference), added to the existing SignatureDemo graph so they share
 * its compressor, limiter, reverb and delay: sampled violin and cello sections (VSCO 2 CE, CC0), vibraphone bells
 * (VCSL, CC0) and a soft FM pluck. Piano, synth pad, synth bass and drums stay the demo's own.
 */
import * as Tone from 'tone';
import type { SignatureDemo } from '../signature/demo';
import { CINEMATIC_SAMPLES } from './cinematicSamples.gen';
import { S16 } from './music';
import type { RefEvent } from './reference';

const BASE = `${(import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './'}audio/cinematic/`;
const note = (midi: number) => Tone.Frequency(midi, 'midi').toNote();
const urls = (map: Record<number, string>) => Object.fromEntries(Object.entries(map).map(([m, f]) => [note(Number(m)), f]));

export class CinematicVoices {
  private violins: Tone.Sampler;
  private celli: Tone.Sampler;
  private bells: Tone.Sampler;
  private pluck: Tone.PolySynth<Tone.FMSynth>;
  private pluckFilter = new Tone.Filter({ type: 'lowpass', frequency: 2600, Q: 0.5 });

  constructor(private demo: SignatureDemo) {
    // the sections bow in: a short attack hides the sample start, a long release lets chords overlap legato
    this.violins = new Tone.Sampler({ urls: urls(CINEMATIC_SAMPLES.violins), baseUrl: BASE, attack: 0.18, release: 1.3 }).connect(demo.addBus(0.5, 0.34));
    this.celli = new Tone.Sampler({ urls: urls(CINEMATIC_SAMPLES.celli), baseUrl: BASE, attack: 0.12, release: 1.1 }).connect(demo.addBus(0.55, 0.22));
    this.bells = new Tone.Sampler({ urls: urls(CINEMATIC_SAMPLES.bells), baseUrl: BASE, release: 1.6 }).connect(demo.addBus(0.42, 0.42, 0.14));
    this.pluck = new Tone.PolySynth(Tone.FMSynth, {
      harmonicity: 2,
      modulationIndex: 1.6,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.003, decay: 0.32, sustain: 0, release: 0.25 },
      modulation: { type: 'sine' },
      modulationEnvelope: { attack: 0.002, decay: 0.18, sustain: 0, release: 0.2 },
      volume: -12,
    } as Partial<Tone.FMSynthOptions>);
    this.pluck.maxPolyphony = 8;
    this.pluck.chain(this.pluckFilter, demo.addBus(0.5, 0.18, 0.2));
  }

  /** Resolves once every sample is loaded. */
  loaded() {
    return Tone.loaded();
  }

  play(e: RefEvent, time: number) {
    const d = this.demo;
    if (e.type === 'drum') return d.drum(e.kind, time, e.vel);
    if (e.type === 'pump') return d.pumpBeat(time);
    if (e.type === 'pad') return d.padShape(e.cutoff, e.level, time, time + Math.max(0.02, e.over * S16));
    // a few ms early or late (humanized); never before now
    const t = Math.max(Tone.now(), time + e.offset);
    const dur = e.dur * S16;
    if (e.voice === 'piano') d.pianoNote(e.midi, t, dur, e.vel);
    else if (e.voice === 'pad') d.padNote(e.midi, t, dur, e.vel);
    else if (e.voice === 'bass') d.bassNote(e.midi, t, dur, e.vel);
    else if (e.voice === 'pluck') this.pluck.triggerAttackRelease(note(e.midi), dur, t, e.vel);
    else this[e.voice].triggerAttackRelease(note(e.midi), dur, t, e.vel);
  }

  releaseAll() {
    const now = Tone.now();
    [this.violins, this.celli, this.bells].forEach((s) => s.releaseAll(now));
    this.pluck.releaseAll(now);
  }

  dispose() {
    [this.violins, this.celli, this.bells, this.pluck, this.pluckFilter].forEach((n) => n.dispose());
  }
}
