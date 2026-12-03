import * as Tone from 'tone';

/**
 * A Stylophone-like lead: one buzzy oscillator gated on and off like a stylus touching a metal
 * key, with vibrato, a small-speaker voicing, a filter, and a little delay and reverb.
 * Original sound design (no samples, nothing copied from recordings). No React imports.
 */
export interface StylophoneParams {
  /** 0 = soft and round, 1 = bright and buzzy. Blends a triangle into a narrow pulse. */
  tone: number;
  /** Pulse width of the buzzy oscillator, 0.1 (thin, nasal) to 0.5 (hollow square). */
  width: number;
  /** Vibrato speed in Hz. */
  vibratoRate: number;
  /** Vibrato depth in cents (0 = off). */
  vibratoDepth: number;
  /** Lowpass cutoff in Hz. */
  cutoff: number;
  /** Filter resonance (Q). */
  resonance: number;
  /** How much of the small-speaker "honk" to add, in dB (0 = flat). */
  body: number;
  /** Delay wet amount, 0..1. */
  delay: number;
  /** Reverb wet amount, 0..1. */
  reverb: number;
  /** Output level in dB. */
  volume: number;
}

export interface StylophoneVariant {
  id: string;
  name: string;
  hint: string;
  params: StylophoneParams;
}

/** Three starting points to compare by ear. Every value stays adjustable. */
export const STYLOPHONE_VARIANTS: StylophoneVariant[] = [
  {
    id: 'pocket',
    name: 'Pocket Buzz',
    hint: 'raw, bright and nasal, close to the toy',
    params: { tone: 1, width: 0.25, vibratoRate: 6, vibratoDepth: 0, cutoff: 5000, resonance: 0.8, body: 6, delay: 0.06, reverb: 0.1, volume: -14 },
  },
  {
    id: 'wobble',
    name: 'Wobble',
    hint: 'warmer buzz with a singing vibrato',
    params: { tone: 0.75, width: 0.35, vibratoRate: 5.5, vibratoDepth: 28, cutoff: 2800, resonance: 1.5, body: 4, delay: 0.18, reverb: 0.2, volume: -13 },
  },
  {
    id: 'haze',
    name: 'Night Haze',
    hint: 'soft and dark, slow vibrato, more space',
    params: { tone: 0.4, width: 0.5, vibratoRate: 4.5, vibratoDepth: 16, cutoff: 1400, resonance: 2.5, body: 2, delay: 0.32, reverb: 0.38, volume: -11 },
  },
];

const RAMP = 0.05;

export class Stylophone {
  private readonly freq = new Tone.Signal({ value: 220, units: 'frequency' });
  private readonly pulse = new Tone.PulseOscillator(220, 0.25);
  private readonly tri = new Tone.Oscillator(220, 'triangle');
  private readonly blend = new Tone.CrossFade(1);
  private readonly vibrato = new Tone.LFO({ frequency: 6, min: 0, max: 0 });
  private readonly gate = new Tone.AmplitudeEnvelope({ attack: 0.004, decay: 0.01, sustain: 1, release: 0.035 });
  private readonly highpass = new Tone.Filter({ type: 'highpass', frequency: 220, Q: 0.7 });
  private readonly honk = new Tone.Filter({ type: 'peaking', frequency: 1600, Q: 1.1, gain: 0 });
  private readonly lowpass = new Tone.Filter({ type: 'lowpass', frequency: 3000, Q: 1, rolloff: -24 });
  private readonly echo = new Tone.FeedbackDelay({ delayTime: 0.5625, feedback: 0.32, wet: 0 }); // dotted eighth at 80 BPM
  private readonly space = new Tone.Reverb({ decay: 2.6, preDelay: 0.02, wet: 0 });
  private readonly out = new Tone.Volume(-14);
  private readonly meter = new Tone.Limiter(-3);
  private held = false;
  readonly ready: Promise<void>;

  constructor(params: StylophoneParams, dest: Tone.InputNode = Tone.getDestination()) {
    this.freq.connect(this.pulse.frequency);
    this.freq.connect(this.tri.frequency);
    this.vibrato.connect(this.pulse.detune);
    this.vibrato.connect(this.tri.detune);
    this.tri.connect(this.blend.a);
    this.pulse.connect(this.blend.b);
    this.blend.chain(this.gate, this.highpass, this.honk, this.lowpass, this.echo, this.space, this.out, this.meter, dest);
    this.tri.volume.value = 2; // a triangle is quieter than a pulse; keep the blend even
    this.set(params, true);
    this.pulse.start();
    this.tri.start();
    this.vibrato.start();
    this.ready = this.space.ready.then(() => undefined);
  }

  set(p: Partial<StylophoneParams>, instant = false) {
    const r = instant ? 0 : RAMP;
    const to = (param: Tone.Param<any> | Tone.Signal<any>, v: number) => (r ? param.rampTo(v, r) : (param.value = v));
    if (p.tone !== undefined) to(this.blend.fade, p.tone);
    if (p.width !== undefined) to(this.pulse.width, p.width);
    if (p.vibratoRate !== undefined) to(this.vibrato.frequency, p.vibratoRate);
    if (p.vibratoDepth !== undefined) {
      this.vibrato.min = -p.vibratoDepth;
      this.vibrato.max = p.vibratoDepth;
    }
    if (p.cutoff !== undefined) to(this.lowpass.frequency, p.cutoff);
    if (p.resonance !== undefined) to(this.lowpass.Q, p.resonance);
    if (p.body !== undefined) to(this.honk.gain, p.body);
    if (p.delay !== undefined) to(this.echo.wet, p.delay);
    if (p.reverb !== undefined) to(this.space.wet, p.reverb);
    if (p.volume !== undefined) to(this.out.volume, p.volume);
  }

  /** Touch a key. If the stylus is already down, the pitch jumps without re-triggering, like sliding across keys. */
  noteOn(midi: number, time: number = Tone.immediate()) {
    this.freq.setValueAtTime(Tone.Frequency(midi, 'midi').toFrequency(), time);
    if (!this.held) this.gate.triggerAttack(time);
    this.held = true;
  }

  /** Lift the stylus. */
  noteOff(time: number = Tone.immediate()) {
    if (!this.held) return;
    this.gate.triggerRelease(time);
    this.held = false;
  }

  /** Scheduled note (used by the test run): always re-touches the key. */
  playAt(midi: number, time: number, duration: number) {
    this.freq.setValueAtTime(Tone.Frequency(midi, 'midi').toFrequency(), time);
    this.gate.triggerAttackRelease(duration, time);
  }

  /** Scheduled stylus lift (cuts whatever is sounding at `time`). */
  release(time: number) {
    this.gate.cancel(time); // drop releases/attacks queued later by the replaced phrase
    this.gate.triggerRelease(time);
    this.held = false;
  }

  /** Scheduled pitch change without re-touching (a slide inside an already sounding note). */
  pitchAt(midi: number, time: number) {
    this.freq.setValueAtTime(Tone.Frequency(midi, 'midi').toFrequency(), time);
  }

  dispose() {
    [this.freq, this.pulse, this.tri, this.blend, this.vibrato, this.gate, this.highpass, this.honk, this.lowpass, this.echo, this.space, this.out, this.meter].forEach((n) =>
      n.dispose(),
    );
  }
}
