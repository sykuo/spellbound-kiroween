/**
 * Signature-sound listening demo (?sound): the audio graph and playback. Temporary and isolated:
 * nothing in the main experience imports this.
 *
 * Sampled: piano (VCSL Kawai grand, CC0, two velocity layers), guitar (Karoryfer Black And Green
 * Guitars, Gretsch Anniversary, CC0). Synthesized: pad, lead, bass, drums, riser (electronic by nature).
 *
 * Performance: ONE reverb and ONE delay, shared as send buses (the crackle in earlier versions came
 * from many always-running reverbs and choruses). Synths only run while notes sound; the riser noise
 * runs only during the build. The "Before" voices (current Spellbound instruments, which bring their
 * own reverbs) are built only while "Before" is being listened to, and disposed when you switch away.
 * Every note and automation start is scheduled on the Transport, so Stop cancels everything.
 */
import * as Tone from 'tone';
import type { PhraseVoice } from '../phrase-player';
import { bassVoice as currentBassVoice, lead as currentLead, stabs as currentStabs } from '../sets/edm/sound';
import { balancedPiano, type RmsTable } from './pianoBalance';
import { SIGNATURE_SAMPLES } from './samples.gen';
import { DEMO_PIECE, GUITAR_SAMPLES, PIANO_SAMPLES, VOICES, pianoLayer, type DrumKind, type Mode, type NoteEvent, type Piece } from './score';

/** Each prepared piano file's attack level, from the manifest (drives the balance). */
export const PIANO_RMS: RmsTable = Object.fromEntries(
  Object.entries(SIGNATURE_SAMPLES.piano).map(([m, files]) => [Number(m), Object.fromEntries(files.map((f) => [f.layer, f.rms]))]),
);
/** 'balanced' (default): equal loudness across notes, smooth velocity. 'original': the first mapping, kept to compare. */
export type PianoBalance = 'balanced' | 'original';

const BASE = `${(import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './'}audio/signature/`;
const note = (midi: number) => Tone.Frequency(midi, 'midi').toNote();

/*
 * Output level per mode lives on each Piece (modeGain), so a louder version does not simply win: from
 * one measurement of each mode's average level over the whole piece (RMS after the limiter, headless
 * Chrome, `?sound&measure`). RMS is not perceived loudness and the compressor is not linear, so the
 * match is approximate.
 */

interface Kit {
  trigger(kind: DrumKind, time: number, vel: number): void;
  dispose(): void;
}

/** The new kit: punchy synthesized electronic drums (no metallic-oscillator hats: those overloaded the audio thread before). */
function newKit(dest: Tone.InputNode, send: Tone.InputNode): Kit {
  const kick = new Tone.MembraneSynth({ pitchDecay: 0.028, octaves: 5.5, envelope: { attack: 0.001, decay: 0.45, sustain: 0, release: 0.1 }, volume: -3 }).connect(dest);
  const clapF = new Tone.Filter({ type: 'bandpass', frequency: 1300, Q: 0.9 }).connect(dest);
  const clapSend = new Tone.Gain(0.25).connect(send);
  clapF.connect(clapSend);
  const clap = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.18, sustain: 0 }, volume: -7 }).connect(clapF);
  const snareF = new Tone.Filter({ type: 'bandpass', frequency: 2200, Q: 0.7 }).connect(dest);
  const snare = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.15, sustain: 0 }, volume: -9 }).connect(snareF);
  const body = new Tone.MembraneSynth({ pitchDecay: 0.02, octaves: 1.5, envelope: { attack: 0.001, decay: 0.1, sustain: 0, release: 0.03 }, volume: -15 }).connect(dest);
  const hatF = new Tone.Filter({ type: 'highpass', frequency: 8500 }).connect(dest);
  const hat = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.035, sustain: 0 }, volume: -20 }).connect(hatF);
  const openF = new Tone.Filter({ type: 'highpass', frequency: 7000 }).connect(dest);
  const open = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.002, decay: 0.22, sustain: 0 }, volume: -22 }).connect(openF);
  const shakerF = new Tone.Filter({ type: 'bandpass', frequency: 9500, Q: 0.6 }).connect(dest);
  const shaker = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.004, decay: 0.03, sustain: 0 }, volume: -25 }).connect(shakerF);
  const crashF = new Tone.Filter({ type: 'highpass', frequency: 5500 }).connect(dest);
  const crashSend = new Tone.Gain(0.3).connect(send);
  crashF.connect(crashSend);
  const crash = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.002, decay: 2.2, sustain: 0 }, volume: -19 }).connect(crashF);
  const impact = new Tone.MembraneSynth({ pitchDecay: 0.08, octaves: 6, envelope: { attack: 0.001, decay: 1.2, sustain: 0, release: 0.2 }, volume: -5 }).connect(dest);
  const nodes = [kick, clapF, clapSend, clap, snareF, snare, body, hatF, hat, openF, open, shakerF, shaker, crashF, crashSend, crash, impact];
  return {
    trigger(kind, t, v) {
      if (kind === 'kick') kick.triggerAttackRelease(49, 0.3, t, v);
      else if (kind === 'clap') {
        clap.triggerAttackRelease(0.01, t, v * 0.6);
        clap.triggerAttackRelease(0.01, t + 0.011, v * 0.7);
        clap.triggerAttackRelease(0.14, t + 0.022, v);
      } else if (kind === 'snare') {
        snare.triggerAttackRelease(0.1, t, v);
        body.triggerAttackRelease(180, 0.08, t, v * 0.8);
      } else if (kind === 'hat') hat.triggerAttackRelease(0.03, t, v);
      else if (kind === 'open') open.triggerAttackRelease(0.18, t, v);
      else if (kind === 'shaker') shaker.triggerAttackRelease(0.025, t, v);
      else if (kind === 'crash') crash.triggerAttackRelease(2, t, v);
      else impact.triggerAttackRelease(38, 1, t, v);
    },
    dispose: () => nodes.forEach((n) => n.dispose()),
  };
}

/**
 * The current Spellbound kit, for "Before": a copy of the settings in edm/sound.ts drumsWith (which is
 * tied to the main set's tempo, so it can't be reused as is). It has no snare, closed hat, crash or
 * impact: snare → clap, hat → shaker, and crash / impact use the new kit, so both versions share the
 * same transition hits and the comparison is about the instruments.
 */
function currentKit(dest: Tone.InputNode, shared: Kit): Kit {
  const kick = new Tone.MembraneSynth({ pitchDecay: 0.035, octaves: 6, envelope: { attack: 0.001, decay: 0.38, sustain: 0, release: 0.1 }, volume: -2 }).connect(dest);
  const clapF = new Tone.Filter({ type: 'bandpass', frequency: 1400, Q: 0.9 }).connect(dest);
  const clapVerb = new Tone.Reverb({ decay: 0.9, wet: 0.25 }).connect(clapF);
  const clap = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.14, sustain: 0 }, volume: -8 }).connect(clapVerb);
  const hatF = new Tone.Filter({ type: 'highpass', frequency: 8000 }).connect(dest);
  const open = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.002, decay: 0.16, sustain: 0 }, volume: -17 }).connect(hatF);
  const shakerF = new Tone.Filter({ type: 'highpass', frequency: 9500 }).connect(dest);
  const shaker = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.002, decay: 0.03, sustain: 0 }, volume: -24 }).connect(shakerF);
  const nodes = [kick, clapF, clapVerb, clap, hatF, open, shakerF, shaker];
  return {
    trigger(kind, t, v) {
      if (kind === 'kick') kick.triggerAttackRelease(48, 0.3, t, v);
      else if (kind === 'clap' || kind === 'snare') {
        clap.triggerAttackRelease(0.01, t, v * 0.6);
        clap.triggerAttackRelease(0.01, t + 0.011, v * 0.7);
        clap.triggerAttackRelease(0.12, t + 0.022, v);
      } else if (kind === 'open') open.triggerAttackRelease(0.12, t, v);
      else if (kind === 'hat' || kind === 'shaker') shaker.triggerAttackRelease(0.02, t, v);
      else shared.trigger(kind, t, v);
    },
    dispose: () => nodes.forEach((n) => n.dispose()),
  };
}

interface Before {
  lead: PhraseVoice;
  stabs: PhraseVoice;
  /** A second current chord voice for the arpeggio: one voice for everything ran out of voices. */
  arp: PhraseVoice;
  bass: PhraseVoice;
  pump: Tone.Gain;
  kit: Kit;
  dispose(): void;
}

export class SignatureDemo {
  private master = new Tone.Gain(1);
  /** After the limiter: silences what the speakers play without touching the mix (or a recording of it). */
  private outGain = new Tone.Gain(1);
  private comp = new Tone.Compressor({ threshold: -16, ratio: 2, attack: 0.02, release: 0.25, knee: 6 });
  private limiter = new Tone.Limiter(-1);
  readonly meter = new Tone.Meter({ smoothing: 0 });
  /** The finished mix, exactly as heard (after the limiter): for saving the song. */
  get output(): Tone.ToneAudioNode {
    return this.limiter;
  }
  private reverbIn = new Tone.Gain(1);
  private reverb = new Tone.Reverb({ decay: 3.4, preDelay: 0.03, wet: 1 });
  private reverbHp = new Tone.Filter({ type: 'highpass', frequency: 240 });
  private delayIn = new Tone.Gain(1);
  /** Seconds per sixteenth note of the piece being played. */
  private s16 = 60 / DEMO_PIECE.bpm / 4;
  private delay = new Tone.FeedbackDelay({ delayTime: 3 * (60 / DEMO_PIECE.bpm / 4), feedback: 0.3, wet: 1 });
  private delayLp = new Tone.Filter({ type: 'lowpass', frequency: 4200 });
  private delayToVerb = new Tone.Gain(0.3);
  private sends: Tone.Gain[] = [];
  private buses: Tone.ToneAudioNode[] = [];

  private pianoSoft!: Tone.Sampler;
  private pianoStrong!: Tone.Sampler;
  private pianoBuffers?: Tone.ToneAudioBuffers;
  /** The user's melody: the same piano, on its own path (Veil filter, Echo send), so spells touch only the melody. */
  private melodySoft!: Tone.Sampler;
  private melodyStrong!: Tone.Sampler;
  private melodyVeil = new Tone.Filter({ type: 'lowpass', frequency: 18000, Q: 0.6 });
  private melodyBus = new Tone.Gain(1.4);
  private melodyEcho = new Tone.Gain(0);
  private guitar!: Tone.Sampler;
  private guitarDamped!: Tone.Sampler;
  private guitarBuffers?: Tone.ToneAudioBuffers;
  private pad!: Tone.PolySynth;
  private padFilter = new Tone.Filter({ type: 'lowpass', frequency: 320, Q: 0.6 });
  private padPump = new Tone.Gain(1);
  private padLevelGain = new Tone.Gain(0);
  private lead!: Tone.PolySynth;
  private bassMid!: Tone.MonoSynth;
  private bassSub!: Tone.MonoSynth;
  private bassPump = new Tone.Gain(1);
  private riserNoise = new Tone.Noise('pink');
  private riserBand = new Tone.Filter({ type: 'bandpass', frequency: 300, Q: 1.2 });
  private riserGain = new Tone.Gain(0);
  private kit!: Kit;
  private before: Before | null = null;
  private playing: Mode | null = null;
  private onEnd: () => void = () => {};

  /**
   * Build the graph and load the samples (call after Tone.start()). `guitar: false` skips the guitar recordings
   * (about 3 MB): the product route never plays the guitar, so it doesn't download them.
   */
  async load({ guitar = true }: { guitar?: boolean } = {}) {
    this.master.chain(this.comp, this.limiter, this.outGain, Tone.getDestination());
    this.limiter.connect(this.meter);
    this.reverbIn.connect(this.reverb);
    this.reverb.chain(this.reverbHp, this.master);
    this.delayIn.connect(this.delay);
    this.delay.chain(this.delayLp, this.master);
    this.delayLp.connect(this.delayToVerb);
    this.delayToVerb.connect(this.reverbIn);

    const bus = (gain: number, reverb = 0, delay = 0) => {
      const g = new Tone.Gain(gain).connect(this.master);
      this.buses.push(g);
      if (reverb) {
        const s = new Tone.Gain(reverb).connect(this.reverbIn);
        g.connect(s);
        this.sends.push(s);
      }
      if (delay) {
        const s = new Tone.Gain(delay).connect(this.delayIn);
        g.connect(s);
        this.sends.push(s);
      }
      return g;
    };

    // balanced notes sit at REF_RMS (the quietest strong take), so the bus makes up the level; less reverb than before
    const pianoBus = bus(1.4, 0.16);
    // the piano recordings are loaded once and shared by two pairs of samplers: the book's piano, and the user's
    // melody (its own path, so spells cast on the melody never touch the chords)
    const pianoBuffers = new Tone.ToneAudioBuffers({
      urls: Object.fromEntries(PIANO_SAMPLES.flatMap((m) => (['soft', 'strong'] as const).map((l) => [`${m}-${l}`, `piano/${m}-${l}.wav`]))),
      baseUrl: BASE,
    });
    this.pianoBuffers = pianoBuffers;
    // the melody's path: Veil (a low-pass, open by default) → its bus, with an Echo send into the shared delay
    this.melodyVeil.connect(this.melodyBus);
    this.melodyBus.connect(this.master);
    const melodyVerb = new Tone.Gain(0.16).connect(this.reverbIn);
    this.melodyBus.connect(melodyVerb);
    this.melodyBus.connect(this.melodyEcho);
    this.melodyEcho.connect(this.delayIn);
    this.sends.push(melodyVerb);
    const guitarBus = bus(0.85, 0.3, 0.26);
    // one set of guitar recordings, two articulations: ringing, and damped (a very short release, for
    // rhythmic "muted" pulses). The second sampler shares the loaded buffers: nothing extra downloads.
    const guitarBuffers = guitar ? new Tone.ToneAudioBuffers({ urls: Object.fromEntries(GUITAR_SAMPLES.map((m) => [m, `guitar/${m}.wav`])), baseUrl: BASE }) : null;
    await Tone.loaded();
    const layerOf = (l: 'soft' | 'strong') => Object.fromEntries(PIANO_SAMPLES.map((m) => [m, pianoBuffers.get(`${m}-${l}`)]));
    this.pianoSoft = new Tone.Sampler({ urls: layerOf('soft'), release: 1.1 }).connect(pianoBus);
    this.pianoStrong = new Tone.Sampler({ urls: layerOf('strong'), release: 1.1 }).connect(pianoBus);
    this.melodySoft = new Tone.Sampler({ urls: layerOf('soft'), release: 1.1 }).connect(this.melodyVeil);
    this.melodyStrong = new Tone.Sampler({ urls: layerOf('strong'), release: 1.1 }).connect(this.melodyVeil);
    if (guitarBuffers) {
      const shared = () => Object.fromEntries(GUITAR_SAMPLES.map((m) => [m, guitarBuffers.get(m)]));
      this.guitar = new Tone.Sampler({ urls: shared(), release: 0.9 }).connect(guitarBus);
      this.guitarDamped = new Tone.Sampler({ urls: shared(), release: 0.07 }).connect(guitarBus);
      this.guitarBuffers = guitarBuffers;
    }

    const padBus = bus(0.7, 0.45);
    this.pad = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fatsawtooth', count: 3, spread: 28 },
      envelope: { attack: 0.9, decay: 0.5, sustain: 0.8, release: 0.9 },
      volume: -22,
    } as Partial<Tone.SynthOptions>);
    this.pad.maxPolyphony = VOICES.pad.limit;
    this.pad.chain(this.padFilter, this.padPump, this.padLevelGain, padBus);

    const leadBus = bus(0.7, 0.3, 0.22);
    const leadFilter = new Tone.Filter({ type: 'lowpass', frequency: 4800, Q: 0.7 }).connect(leadBus);
    this.buses.push(leadFilter);
    this.lead = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fatsawtooth', count: 3, spread: 18 },
      envelope: { attack: 0.012, decay: 0.25, sustain: 0.6, release: 0.35 },
      volume: -20,
    } as Partial<Tone.SynthOptions>).connect(leadFilter);
    this.lead.maxPolyphony = VOICES.lead.limit;

    const bassBus = bus(0.9);
    this.bassPump.connect(bassBus);
    const midHp = new Tone.Filter({ type: 'highpass', frequency: 90, Q: 0.5 }).connect(this.bassPump);
    const subLp = new Tone.Filter({ type: 'lowpass', frequency: 160 }).connect(this.bassPump);
    this.buses.push(midHp, subLp);
    this.bassMid = new Tone.MonoSynth({
      oscillator: { type: 'sawtooth' },
      filter: { type: 'lowpass', Q: 1.4, rolloff: -24 },
      filterEnvelope: { attack: 0.002, decay: 0.16, sustain: 0.25, release: 0.12, baseFrequency: 220, octaves: 2.6 },
      envelope: { attack: 0.004, decay: 0.2, sustain: 0.65, release: 0.08 },
      volume: -13,
    } as Partial<Tone.MonoSynthOptions>).connect(midHp);
    this.bassSub = new Tone.MonoSynth({
      oscillator: { type: 'sine' },
      filter: { type: 'lowpass', frequency: 400 },
      envelope: { attack: 0.004, decay: 0.12, sustain: 0.9, release: 0.08 },
      volume: -8,
    } as Partial<Tone.MonoSynthOptions>).connect(subLp);

    const drumBus = bus(0.85);
    this.kit = newKit(drumBus, this.reverbIn);
    this.riserNoise.chain(this.riserBand, this.riserGain, this.master);
    const riserSend = new Tone.Gain(0.35).connect(this.reverbIn);
    this.riserGain.connect(riserSend);
    this.sends.push(riserSend);

    await Promise.all([Tone.loaded(), this.reverb.ready]);
  }

  /**
   * A bus into this graph's master (compressor and limiter) with optional sends to the shared reverb and delay,
   * so extra voices (the cinematic reference) sit in the same space and are disposed with it. Call after load().
   */
  addBus(gain: number, reverb = 0, delay = 0): Tone.Gain {
    const g = new Tone.Gain(gain).connect(this.master);
    this.buses.push(g);
    for (const [amount, into] of [[reverb, this.reverbIn], [delay, this.delayIn]] as const) {
      if (!amount) continue;
      const s = new Tone.Gain(amount).connect(into);
      g.connect(s);
      this.sends.push(s);
    }
    return g;
  }

  get mode() {
    return this.playing;
  }

  /** The step being heard now (for display), or -1 when stopped. */
  step(): number {
    if (!this.playing) return -1;
    const tr = Tone.getTransport();
    return Math.max(0, tr.getTicksAtTime(Tone.now()) / (tr.PPQ / 4));
  }

  async play(mode: Mode, onEnd: () => void, piece: Piece = DEMO_PIECE) {
    this.stop();
    if (mode === 'before') await this.ensureBefore();
    else this.disposeBefore();
    this.onEnd = onEnd;
    this.playing = mode;
    this.master.gain.value = piece.modeGain[mode] ?? 1;
    const S16 = (this.s16 = 60 / piece.bpm / 4);
    this.delay.delayTime.value = 3 * S16; // dotted eighth at this tempo
    const END = piece.endStep;
    const arr = piece.arrangement(mode);
    const tr = Tone.getTransport();
    tr.bpm.value = piece.bpm;
    tr.position = 0;
    const tick = tr.PPQ / 4;
    const at = (step: number) => `${Math.round(step * tick)}i`;
    const groups = new Map<number, ((t: number) => void)[]>();
    const add = (step: number, f: (t: number) => void) => {
      const k = Math.round(step * tick);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(f);
    };

    const b = this.before;
    for (const e of arr.notes.piano) add(e.step, (t) => (b ? (e.part === 'melody' ? b.lead : b.stabs).play(e.midi, t + e.offset, e.dur * S16, e.vel) : this.playPiano(e, t)));
    for (const e of arr.notes.guitar)
      add(e.step, (t) =>
        b
          ? b.arp.play(e.midi, t + e.offset, e.dur * S16, e.vel * 0.8)
          : (e.dur < 1 ? this.guitarDamped : this.guitar).triggerAttackRelease(note(e.midi), e.dur * S16, t + e.offset, e.vel),
      );
    for (const e of arr.notes.pad) add(e.step, (t) => (b ? b.stabs.play(e.midi, t, e.dur * S16, e.vel) : this.pad.triggerAttackRelease(note(e.midi), e.dur * S16, t, e.vel)));
    for (const e of arr.notes.lead) add(e.step, (t) => (b ? b.lead.play(e.midi, t + e.offset, e.dur * S16, e.vel) : this.lead.triggerAttackRelease(note(e.midi), e.dur * S16, t + e.offset, e.vel)));
    for (const e of arr.notes.bass)
      add(e.step, (t) => {
        if (b) return b.bass.play(e.midi, t, e.dur * S16, e.vel);
        this.bassMid.triggerAttackRelease(note(e.midi), e.dur * S16, t, e.vel);
        this.bassSub.triggerAttackRelease(note(e.midi - 12), e.dur * S16, t, Math.min(1, e.vel * 1.05));
      });
    const kit = b?.kit ?? this.kit;
    for (const d of arr.drums) add(d.step, (t) => kit.trigger(d.kind, t, d.vel));

    // automation, started on the Transport so Stop cancels it
    add(0, (t) => this.automatePad(t, mode !== 'before' && arr.notes.pad.length > 0, piece));
    if (arr.pumpFrom !== null) {
      const from = arr.pumpFrom;
      add(from, (t) => this.pumpFrom(t, END - from + 16, b ? [b.pump] : [this.bassPump, this.padPump]));
    }
    if (arr.riser) {
      const { from, to } = arr.riser;
      add(from, (t) => this.riserStart(t, (to - from) * S16));
      add(to, (t) => this.riserStop(t));
    }
    for (const [k, fs] of groups) tr.schedule((t) => fs.forEach((f) => f(t)), `${k}i`);
    tr.schedule((t) => Tone.getDraw().schedule(() => this.finish(), t), at(END + piece.tailSec / S16));
    tr.start('+0.12');
  }

  stop() {
    const tr = Tone.getTransport();
    tr.stop();
    tr.cancel(0);
    const now = Tone.now();
    [this.pianoSoft, this.pianoStrong, this.melodySoft, this.melodyStrong, this.guitar, this.guitarDamped].forEach((s) => s?.releaseAll(now));
    this.pad?.releaseAll(now);
    this.lead?.releaseAll(now);
    this.bassMid?.triggerRelease(now);
    this.bassSub?.triggerRelease(now);
    this.before && [this.before.lead, this.before.stabs, this.before.arp, this.before.bass].forEach((v) => v.releaseAll(now));
    for (const p of [this.padFilter.frequency, this.padLevelGain.gain, this.padPump.gain, this.bassPump.gain, this.riserGain.gain, this.riserBand.frequency, ...(this.before ? [this.before.pump.gain] : [])])
      p.cancelScheduledValues(0);
    this.padFilter.frequency.value = 320;
    this.padLevelGain.gain.value = 0;
    this.padPump.gain.value = 1;
    this.bassPump.gain.value = 1;
    if (this.before) this.before.pump.gain.value = 1;
    this.riserGain.gain.value = 0;
    if (this.riserNoise.state === 'started') this.riserNoise.stop(now);
    this.playing = null;
  }

  dispose() {
    this.stop();
    this.disposeBefore();
    this.kit?.dispose();
    [this.pianoSoft, this.pianoStrong, this.melodySoft, this.melodyStrong, this.guitar, this.guitarDamped, this.pad, this.lead, this.bassMid, this.bassSub].forEach((n) => n?.dispose());
    this.guitarBuffers?.dispose();
    this.pianoBuffers?.dispose();
    [this.melodyVeil, this.melodyBus, this.melodyEcho].forEach((n) => n.dispose());
    [...this.sends, ...this.buses].forEach((n) => n.dispose());
    [this.padFilter, this.padPump, this.padLevelGain, this.bassPump, this.riserNoise, this.riserBand, this.riserGain].forEach((n) => n.dispose());
    [this.reverbIn, this.reverb, this.reverbHp, this.delayIn, this.delay, this.delayLp, this.delayToVerb, this.meter, this.limiter, this.outGain, this.comp, this.master].forEach((n) => n.dispose());
  }

  // ── internals ──

  private playPiano(e: NoteEvent, t: number) {
    this.pianoNote(e.midi, t + e.offset, e.dur * this.s16, e.vel);
  }

  // ── public instrument API (used by the creation slice; same graph, same samples) ──

  pianoBalance: PianoBalance = 'balanced';

  /** One piano note of `dur` seconds. A repeated note damps its previous sounding (no stacking). */
  pianoNote(midi: number, t: number, dur: number, vel: number) {
    const n = note(midi);
    if (this.pianoBalance === 'original') {
      const { layer, gain } = pianoLayer(vel);
      (layer === 'soft' ? this.pianoSoft : this.pianoStrong).triggerAttackRelease(n, dur, t, gain);
      return;
    }
    for (const v of balancedPiano(midi, vel, PIANO_RMS, PIANO_SAMPLES)) {
      const s = v.layer === 'soft' ? this.pianoSoft : this.pianoStrong;
      s.triggerRelease(n, t);
      s.triggerAttackRelease(n, dur, t, v.gain);
    }
  }
  /** Where other melody voices connect, so the spells cast on the melody apply to them too. Call after load(). */
  melodyInput(): Tone.ToneAudioNode {
    return this.melodyVeil;
  }
  /** One note of the user's melody, on the melody's own path (where spells apply). Same balance as pianoNote. */
  melodyNote(midi: number, t: number, dur: number, vel: number) {
    const n = note(midi);
    for (const v of balancedPiano(midi, vel, PIANO_RMS, PIANO_SAMPLES)) {
      const s = v.layer === 'soft' ? this.melodySoft : this.melodyStrong;
      s.triggerRelease(n, t);
      s.triggerAttackRelease(n, dur, t, v.gain);
    }
  }
  /**
   * Veil and Echo on the melody, from audio time `t`: Veil closes the melody's low-pass to a dark, distant 700 Hz;
   * Echo opens its send into the shared dotted-eighth delay. Short ramps, so nothing clicks.
   */
  setMelodySpells(veil: boolean, echo: boolean, t: number) {
    const f = this.melodyVeil.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(f.getValueAtTime(t), t);
    f.exponentialRampToValueAtTime(veil ? 700 : 18000, t + 0.35);
    const g = this.melodyEcho.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.getValueAtTime(t), t);
    g.linearRampToValueAtTime(echo ? 0.45 : 0, t + 0.25);
  }
  /** A held piano note (live playing): sounds until pianoOff. */
  pianoOn(midi: number, t: number, vel: number) {
    const n = note(midi);
    for (const v of balancedPiano(midi, vel, PIANO_RMS, PIANO_SAMPLES)) {
      const s = v.layer === 'soft' ? this.pianoSoft : this.pianoStrong;
      s.triggerRelease(n, t);
      s.triggerAttack(n, t, v.gain);
    }
  }
  pianoOff(midi: number, t: number) {
    const n = note(midi);
    this.pianoSoft.triggerRelease(n, t);
    this.pianoStrong.triggerRelease(n, t);
  }
  /**
   * A guitar note. `damped` uses the muted articulation (a very short release). `release` (seconds) sets how
   * the fretted note decays once let go: Tone reads the sampler's release when the note starts, so setting it
   * just for this call gives each note its own tail without another sampler or more samples.
   */
  guitarNote(midi: number, t: number, dur: number, vel: number, damped = false, release?: number) {
    // loaded without the guitar (the product route): nothing to play
    if (!this.guitarBuffers) return;
    const s = damped ? this.guitarDamped : this.guitar;
    if (release === undefined) return void s.triggerAttackRelease(note(midi), dur, t, vel);
    const keep = s.release;
    s.release = release;
    s.triggerAttackRelease(note(midi), dur, t, vel);
    s.release = keep;
  }
  padNote(midi: number, t: number, dur: number, vel: number) {
    this.pad.triggerAttackRelease(note(midi), dur, t, vel);
  }
  leadNote(midi: number, t: number, dur: number, vel: number) {
    this.lead.triggerAttackRelease(note(midi), dur, t, vel);
  }
  bassNote(midi: number, t: number, dur: number, vel: number) {
    this.bassMid.triggerAttackRelease(note(midi), dur, t, vel);
    this.bassSub.triggerAttackRelease(note(midi - 12), dur, t, Math.min(1, vel * 1.05));
  }
  drum(kind: DrumKind, t: number, vel: number) {
    this.kit.trigger(kind, t, vel);
  }
  /** Ramp the pad's brightness and level to these values by `to` (audio times). */
  padShape(cutoff: number, level: number, from: number, to: number) {
    // read the value in force (mid-ramp included) before cancelling, so the new ramp starts from it
    const f = this.padFilter.frequency;
    const g = this.padLevelGain.gain;
    const f0 = Number(f.getValueAtTime(from));
    const g0 = g.getValueAtTime(from);
    f.cancelScheduledValues(from);
    f.setValueAtTime(f0, from);
    f.linearRampToValueAtTime(cutoff, to);
    g.cancelScheduledValues(from);
    g.setValueAtTime(g0, from);
    g.linearRampToValueAtTime(level, to);
  }
  /** One kick-shaped duck of the bass and pad, on the beat at `t`. */
  pumpBeat(t: number) {
    for (const p of [this.bassPump, this.padPump]) {
      p.gain.setValueAtTime(1, t);
      p.gain.linearRampToValueAtTime(0.5, t + 0.008);
      p.gain.setTargetAtTime(1, t + 0.03, this.s16 * 4 * 0.18);
    }
  }
  /** Set the tempo the delay and pumps follow (seconds per sixteenth). */
  setTempo(bpm: number) {
    this.s16 = 60 / bpm / 4;
    this.delay.delayTime.value = 3 * this.s16;
  }
  /** Mute or unmute the speakers (a short fade, so it never clicks). */
  setOutputMuted(on: boolean) {
    this.outGain.gain.rampTo(on ? 0 : 1, 0.08);
  }
  setLevel(gain: number) {
    this.master.gain.value = gain;
  }
  /** Ramp the master level to `gain` over `sec`, starting at audio time `t`. */
  rampLevel(gain: number, sec: number, t: number) {
    this.master.gain.rampTo(gain, sec, t);
  }
  /** Stop every sounding note now (no automation is touched). */
  releaseEverything() {
    const now = Tone.now();
    [this.pianoSoft, this.pianoStrong, this.melodySoft, this.melodyStrong, this.guitar, this.guitarDamped].forEach((s) => s?.releaseAll(now));
    this.pad?.releaseAll(now);
    this.lead?.releaseAll(now);
    this.bassMid?.triggerRelease(now);
    this.bassSub?.triggerRelease(now);
  }

  /** Pad: follows the piece's brightness and level curves (one ramp per beat). */
  private automatePad(t0: number, on: boolean, piece: Piece) {
    const f = this.padFilter.frequency;
    const g = this.padLevelGain.gain;
    f.setValueAtTime(piece.padCutoff(0), t0);
    g.setValueAtTime(on ? piece.padLevel(0) : 0, t0);
    if (!on) return;
    for (let s = 4; s <= piece.endStep; s += 4) {
      f.linearRampToValueAtTime(piece.padCutoff(s), t0 + s * this.s16);
      g.linearRampToValueAtTime(piece.padLevel(s), t0 + s * this.s16);
    }
  }

  /** Kick-shaped duck on each beat (fast down, curved recovery). */
  private pumpFrom(t0: number, steps: number, gains: Tone.Gain[]) {
    for (const p of gains)
      for (let s = 0; s < steps; s += 4) {
        const t = t0 + s * this.s16;
        p.gain.setValueAtTime(1, t);
        p.gain.linearRampToValueAtTime(0.5, t + 0.008);
        p.gain.setTargetAtTime(1, t + 0.03, this.s16 * 4 * 0.18);
      }
  }

  private riserStart(t: number, dur: number) {
    this.riserNoise.start(t);
    this.riserBand.frequency.setValueAtTime(300, t);
    this.riserBand.frequency.exponentialRampToValueAtTime(7000, t + dur);
    this.riserGain.gain.setValueAtTime(0, t);
    this.riserGain.gain.linearRampToValueAtTime(0.28, t + dur - 0.05);
  }

  private riserStop(t: number) {
    this.riserGain.gain.setValueAtTime(0.28, t - 0.01);
    this.riserGain.gain.linearRampToValueAtTime(0, t + 0.04);
    this.riserNoise.stop(t + 0.06);
  }

  private finish() {
    if (!this.playing) return;
    this.stop();
    this.onEnd();
  }

  private async ensureBefore() {
    if (this.before) return;
    const out = new Tone.Gain(1).connect(this.master);
    const leadOut = new Tone.Gain(3.2).connect(out); // the lift the main set gives its lead
    const stabsOut = new Tone.Gain(3).connect(out); // and its harmony
    const pump = new Tone.Gain(1).connect(out);
    const [lead, stabs, arp, bass] = await Promise.all([currentLead(leadOut), currentStabs(stabsOut), currentStabs(stabsOut), currentBassVoice(pump)]);
    const kit = currentKit(out, this.kit);
    this.before = {
      lead,
      stabs,
      arp,
      bass,
      pump,
      kit,
      dispose: () => {
        [lead, stabs, arp, bass, kit].forEach((v) => v.dispose());
        [leadOut, stabsOut, pump, out].forEach((n) => n.dispose());
      },
    };
  }

  private disposeBefore() {
    this.before?.dispose();
    this.before = null;
  }
}
