/**
 * Each grimoire's own voice. Reuses the CC0 recordings already in the project (public/audio/cinematic: VSCO 2 CE
 * violin and cello sections, VCSL vibraphone; see docs/audio-licenses.md):
 *   moonlit – the user's melody on the piano (the demo's own melody path);
 *   haunted – the melody bowed by a violin section; a cello section holds a drone under the chords;
 *   radiant – the melody rung on vibraphone bells an octave up, with a soft piano under it for body.
 * The melody voices are connected into the demo's melody path, so Veil and Echo still apply to them; the celli go
 * to their own bus (spells never touch the foundation).
 */
import * as Tone from 'tone';
import type { SignatureDemo } from '../signature/demo';
import { CINEMATIC_SAMPLES } from './cinematicSamples.gen';
import type { Mood } from './music';

const BASE = `${(import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './'}audio/cinematic/`;
const name = (midi: number) => Tone.Frequency(midi, 'midi').toNote();
const urls = (map: Record<number, string>) => Object.fromEntries(Object.entries(map).map(([m, f]) => [name(Number(m)), f]));

export class MoodVoices {
  private violin: Tone.Sampler;
  private bell: Tone.Sampler;
  private cello: Tone.Sampler;

  constructor(private demo: SignatureDemo) {
    const melody = demo.melodyInput();
    // bowed: a soft attack hides the sample start; a long release lets one note lean into the next
    this.violin = new Tone.Sampler({ urls: urls(CINEMATIC_SAMPLES.violins), baseUrl: BASE, attack: 0.09, release: 0.9, volume: 3 }).connect(melody);
    // the bell recordings are levelled by peak (the strings by sustained loudness), so they sit far hotter: trimmed
    // well down to match the piano and violins
    this.bell = new Tone.Sampler({ urls: urls(CINEMATIC_SAMPLES.bells), baseUrl: BASE, release: 1.8, volume: -12 }).connect(melody);
    this.cello = new Tone.Sampler({ urls: urls(CINEMATIC_SAMPLES.celli), baseUrl: BASE, attack: 0.35, release: 1.6, volume: -2 }).connect(demo.addBus(0.8, 0.3));
  }

  /** One sequenced melody note, in the grimoire's voice. */
  melody(mood: Mood, midi: number, t: number, dur: number, vel: number) {
    if (mood === 'haunted') return void this.violin.triggerAttackRelease(name(midi), Math.max(dur, 0.3), t, Math.min(1, vel * 1.1));
    if (mood === 'radiant') {
      this.bell.triggerAttackRelease(name(midi + 12), Math.max(dur, 0.4), t, vel);
      return void this.demo.melodyNote(midi, t, dur, vel * 0.28);
    }
    this.demo.melodyNote(midi, t, dur, vel);
  }
  /** A key held live (Create), in the grimoire's voice. */
  liveOn(mood: Mood, midi: number, t: number, vel: number) {
    if (mood === 'haunted') return void this.violin.triggerAttack(name(midi), t, Math.min(1, vel * 1.1));
    if (mood === 'radiant') {
      this.bell.triggerAttack(name(midi + 12), t, vel);
      return void this.demo.pianoOn(midi, t, vel * 0.28);
    }
    this.demo.pianoOn(midi, t, vel);
  }
  liveOff(mood: Mood, midi: number, t: number) {
    if (mood === 'haunted') return void this.violin.triggerRelease(name(midi), t);
    // bells ring on by themselves; the soft piano under them is let go
    this.demo.pianoOff(midi, t);
  }
  /** A cello note of the haunted foundation. */
  cellos(midi: number, t: number, dur: number, vel: number) {
    this.cello.triggerAttackRelease(name(midi), dur, t, vel);
  }

  releaseAll() {
    const now = Tone.now();
    [this.violin, this.bell, this.cello].forEach((s) => s.releaseAll(now));
  }
  dispose() {
    [this.violin, this.bell, this.cello].forEach((s) => s.dispose());
  }
}
