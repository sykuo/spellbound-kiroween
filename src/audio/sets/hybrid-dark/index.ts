import * as Tone from 'tone';
import { emitActivity } from '../../activity';
import type { CueKind, Layer, LayerFactory, LayerRole, LoopSet } from '../../layer';
import {
  BARS,
  BPM,
  DEFAULT_RUNES,
  ENERGY_LABELS,
  runeBar,
  runeNote,
  MOODS,
  MOOD_IDS,
  SECTION_BARS,
  TRANSITION_KINDS,
  bassBar,
  endingBar,
  harpBar,
  kickSteps,
  padBar,
  percBar,
  type DrumEvent,
  type DrumKind,
  type DrumStyle,
  type Energy,
  type HarpStyle,
  type MoodId,
  type NoteEvent,
  type Section,
} from './harmony';
import { harmonyNote, heartbeatBar, melodyNote, noteLengths, ruleBar, type Heartbeat } from './foundation';
import { PHRASE_BARS, notesInLoopBar, padNote, type PhraseNote } from './phrase';
import { SAMPLES } from './samples.gen';

const S16 = 60 / BPM / 4; // seconds per sixteenth
const BAR_SEC = S16 * 16;
const BASE = 'audio/hybrid-dark/'; // relative to the page (Vite base is './')
const D_PC = 2;

// ───────────────────────────── Shared state over time ─────────────────────────────
/** Value-over-time, evaluated at exact audio times so changes are sample-accurate. */
class Timeline<T> {
  private ev: { t: number; v: T }[] = [];
  constructor(private initial: T) {}
  reset(v: T) {
    this.initial = v;
    this.ev = [];
  }
  set(v: T, t: number) {
    this.ev = this.ev.filter((e) => e.t < t);
    this.ev.push({ t, v });
    // keep it small: fold events older than a minute into the initial value
    const old = Tone.now() - 60;
    while (this.ev.length > 1 && this.ev[1].t < old) this.initial = this.ev.shift()!.v;
  }
  at(t: number): T {
    let v = this.initial;
    for (const e of this.ev) {
      if (e.t <= t + 1e-4) v = e.v;
      else break;
    }
    return v;
  }
}

const mood = new Timeline<MoodId>('haunted');
const energy = new Timeline<Energy>(0);
const section = new Timeline<Section | null>(null);
const performing = new Timeline(false);
const ending = new Timeline<'none' | 'ending' | 'rest'>('none');
const drumStyle = new Timeline<DrumStyle>('ritual');

// ── Experiment: rune melody (Milestone 5) ──
const runeMode = new Timeline(false);
const runeLevels = new Timeline<number[]>(DEFAULT_RUNES);
const runeListeners = new Set<(index: number) => void>();
const previews = new Map<HarpStyle, (index: number, levels: number[]) => void>();

// ── Experiment: Play → Capture → Polish → Loop (Milestone 6) ──
export interface PhraseLoop {
  notes: PhraseNote[];
  /** Transport bar where loop bar 0 falls (any bar ≡ startBar mod bars). */
  startBar: number;
  /** Loop length in bars (default PHRASE_BARS). */
  bars?: number;
}
// ── Experiment: guided loop (Milestone 7) ──
/** One fixed 4-bar foundation (Dm | Bb | F | C) for every layer, instead of moods and sections. */
const foundation = new Timeline(false);
const heartbeat = new Timeline<Heartbeat | null>(null);
const enchant = new Timeline(false);
const phraseMode = new Timeline(false);
const phraseLoop = new Timeline<PhraseLoop | null>(null);
const phraseListeners = new Set<(noteIndex: number) => void>();
const padPlayers = new Map<HarpStyle, (pad: number, time: number, vel: number) => void>();

/** Experiment-only API: the user plays pads live; a captured phrase loops on the harp. */
export const phrase = {
  /** Phrase mode: the harp plays only what the user played (no generated melody). */
  enable(on: boolean, time: number) {
    phraseMode.set(on, time);
  },
  /** Loop this phrase from audio time `time` (null = silence). */
  setLoop(loop: PhraseLoop | null, time: number) {
    phraseLoop.set(loop, time);
  },
  /** Play a pad right now (no waiting for the beat), in tune with the current mood and chord. */
  play(pad: number, vel = 0.8) {
    padPlayers.get('flowing')?.(pad, Tone.immediate() + 0.005, vel);
  },
  /** Guided loop: switch every layer to the fixed 4-bar foundation from `time`. */
  setFoundation(on: boolean, time: number) {
    foundation.set(on, time);
  },
  /** Guided loop: which heartbeat the drums play (null = none) from `time`. */
  setHeartbeat(hb: Heartbeat | null, time: number) {
    heartbeat.set(hb, time);
  },
  /** Guided loop: a second voice harmonizes the looped melody from `time`. */
  setEnchant(on: boolean, time: number) {
    enchant.set(on, time);
  },
  /** A count-in tick at `time` (accent on the first beat). */
  click(time: number, accent: boolean) {
    cueKit?.play(time, [{ step: 0, kind: accent ? 'frameHigh' : 'frameHighMuted', vel: accent ? 0.8 : 0.6 }]);
  },
  /** Display-only: called on the animation frame when looped note `noteIndex` sounds. */
  onPlay(l: (noteIndex: number) => void) {
    phraseListeners.add(l);
    return () => phraseListeners.delete(l);
  },
};

/** Experiment-only API: the harp plays the user's four runes instead of its generated melody. */
export const runes = {
  /** Switch rune mode on/off from audio time `time`. */
  enable(on: boolean, time: number) {
    runeMode.set(on, time);
  },
  /** New rune heights, heard from audio time `time` (the next loop). */
  set(levels: number[], time: number) {
    runeLevels.set([...levels], time);
  },
  /** Play one rune now (quantized to the next sixteenth) through the selected harp. */
  preview(style: HarpStyle, index: number, levels: number[]) {
    previews.get(style)?.(index, levels);
  },
  /** Display-only: called on the animation frame when rune `index` sounds. */
  onPlay(l: (index: number) => void) {
    runeListeners.add(l);
    return () => runeListeners.delete(l);
  },
};

interface BarCtx {
  /** Musical bar (after any section override), used by the rules. */
  bar: number;
  mood: MoodId;
  energy: Energy;
  performing: boolean;
  mode: 'none' | 'ending' | 'rest';
  /** Transport bar before any remapping. */
  raw: number;
  /** Guided loop's fixed foundation is active. */
  foundation: boolean;
}
function barCtx(time: number): BarCtx {
  const tr = Tone.getTransport();
  const raw = Math.round(tr.getTicksAtTime(time) / (tr.PPQ * 4));
  const ctx = { raw, mood: mood.at(time), energy: energy.at(time), performing: performing.at(time), mode: ending.at(time) };
  if (foundation.at(time)) return { ...ctx, bar: ruleBar(raw), mood: 'haunted', foundation: true };
  const sec = section.at(time);
  const bar = sec ? (sec === 'B' ? SECTION_BARS : 0) + (((raw % SECTION_BARS) + SECTION_BARS) % SECTION_BARS) : raw;
  return { ...ctx, bar, foundation: false };
}

/** Bass-drum steps in this bar, for ducking bass and pad (follows the heartbeat in the guided loop). */
function kicksAt(time: number, c: BarCtx): number[] {
  if (c.foundation) {
    const hb = heartbeat.at(time);
    return hb ? heartbeatBar(hb, c.raw).filter((d) => d.kind === 'bd').map((d) => d.step) : [];
  }
  return c.energy >= 1 ? kickSteps(c.mood, c.energy, c.bar, drumStyle.at(time)) : [];
}

// ───────────────────────────── Helpers ─────────────────────────────
const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
const jitter = (maxSec: number) => Math.random() * maxSec;
const NOTE_PC: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
/** Measured pitch of a sample (manifest note + cents) as fractional MIDI. */
function measuredMidi(file: string): number {
  const s = SAMPLES[file];
  const m = /^([A-G]#?)(-?\d)$/.exec(s?.note ?? '');
  if (!m) throw new Error(`No measured pitch for ${file}`);
  return NOTE_PC[m[1]] + (Number(m[2]) + 1) * 12 + (s.cents ?? 0) / 100;
}

/** Samples are shared between playing styles and the cue voice; each file is fetched once. */
const bufferCache = new Map<string, Promise<Tone.ToneAudioBuffer>>();
async function loadBuffers(files: string[]): Promise<Map<string, Tone.ToneAudioBuffer>> {
  const entries = await Promise.all(
    files.map(async (f) => {
      if (!bufferCache.has(f)) bufferCache.set(f, Tone.ToneAudioBuffer.fromUrl(BASE + f));
      return [f, await bufferCache.get(f)!] as const;
    }),
  );
  return new Map(entries);
}

/** Fire-and-forget sample playback; the source disposes itself when it ends. */
function oneShot(
  buf: Tone.ToneAudioBuffer,
  dest: Tone.InputNode,
  time: number,
  opts: { rate?: number; gain?: number; duration?: number; fadeOut?: number } = {},
) {
  const src = new Tone.ToneBufferSource({ url: buf, playbackRate: opts.rate ?? 1, fadeOut: opts.fadeOut ?? 0.05 });
  src.connect(dest);
  src.onended = () => {}; // non-default handler → Tone auto-disposes the source after it ends
  src.start(time, 0, opts.duration, opts.gain ?? 1);
}

/** Duck a gain in time with the kick: quick dip, smooth recovery. */
function duck(g: Tone.Param<'gain'>, at: number, depth: number) {
  g.setTargetAtTime(depth, at, 0.004);
  g.setTargetAtTime(1, at + 0.05, 0.09);
}

/**
 * A layer driven by a once-per-bar Transport callback. The callback reads the shared state at
 * the bar's exact audio time and schedules that bar's events (or the ending bar, or nothing
 * while resting after an ending). `setPlaying` gates note triggering.
 */
function barLayer(
  role: LayerRole,
  output: Tone.ToneAudioNode,
  onBar: (time: number, ctx: BarCtx) => void,
  onEnding: (time: number, m: MoodId) => void,
  disposables: { dispose(): unknown }[],
  onSelected?: (time: number) => void,
): Layer {
  const playing = new Timeline(true);
  let id: number | undefined;
  return {
    role,
    output,
    start() {
      id = Tone.getTransport().scheduleRepeat((time) => {
        if (!playing.at(time)) return;
        const ctx = barCtx(time);
        if (ctx.mode === 'rest') return;
        if (ctx.mode === 'ending') onEnding(time, ctx.mood);
        else onBar(time, ctx);
      }, '1m', 0);
    },
    setPlaying(on, time) {
      playing.set(on, time);
      if (on) onSelected?.(time);
    },
    dispose() {
      if (id !== undefined) Tone.getTransport().clear(id);
      disposables.forEach((d) => d.dispose());
      output.dispose();
    },
  };
}

// ───────────────────────────── MELODY: recorded concert harp ─────────────────────────────
const HARP_FILES = ['A2', 'C3', 'E3', 'G3', 'B3', 'D4', 'F4', 'A4', 'C5', 'E5', 'G5', 'B5'].map((n) => `harp/${n}.wav`);

function makeHarp(style: HarpStyle): LayerFactory {
  return async () => {
    const bufs = await loadBuffers(HARP_FILES);
    const samples = HARP_FILES.map((f) => ({ midi: measuredMidi(f), buf: bufs.get(f)! }));

    const out = new Tone.Gain(1.1);
    const reverb = new Tone.Reverb({ decay: 4.5, preDelay: 0.02, wet: style === 'sparse' ? 0.4 : 0.32 });
    const tone = new Tone.Filter({ type: 'lowpass', frequency: 7500, Q: 0.5 }); // tame string brightness a touch
    tone.chain(reverb, out);
    const left = new Tone.Panner(-0.3).connect(tone);
    const right = new Tone.Panner(0.3).connect(tone);
    const centre = new Tone.Gain(1).connect(tone);
    await reverb.ready;

    // How long each accompaniment note may ring, per energy (keeps fast runs from turning to mud).
    const ARP_RING = style === 'sparse' ? [2.6, 2.6, 2.2] : [2.4, 1.6, 0.9];

    const play = (time: number, notes: NoteEvent[], e: Energy) => {
      notes.forEach((n, i) => {
        const s = samples.reduce((a, b) => (Math.abs(b.midi - n.note) < Math.abs(a.midi - n.note) ? b : a));
        const motif = n.part === 'motif';
        const t = time + n.step * S16 + jitter(motif ? 0.014 : 0.01);
        const vel = Math.min(1, n.vel * (0.92 + Math.random() * 0.16));
        oneShot(s.buf, motif ? centre : i % 2 ? right : left, t, {
          rate: Math.pow(2, (n.note - s.midi) / 12),
          gain: (0.1 + 0.9 * vel * vel) * (motif ? 1 : 0.8),
          duration: motif ? Math.min(2.6, n.dur * S16 + 1.4) : ARP_RING[e],
          fadeOut: 0.35,
        });
        emitActivity('melody', t);
      });
    };
    // Experiment (Milestone 6/7): one pad note, exactly when asked (no humanizing jitter: timing is the user's).
    const playNote = (note: number, t: number, vel: number) => {
      const s = samples.reduce((a, b) => (Math.abs(b.midi - note) < Math.abs(a.midi - note) ? b : a));
      oneShot(s.buf, centre, t, { rate: Math.pow(2, (note - s.midi) / 12), gain: 0.1 + 0.9 * vel * vel, duration: 2.2, fadeOut: 0.5 });
    };
    /** The note a pad sounds at audio time t: chord-aware in the guided loop, mood-aware otherwise. */
    const padSound = (pad: number, t: number) => {
      const c = barCtx(t);
      if (!c.foundation) return padNote(c.mood, c.bar, pad);
      const tr = Tone.getTransport();
      const step = tr.getTicksAtTime(t) / (tr.PPQ / 4);
      return melodyNote(pad, c.raw, step - c.raw * 16);
    };
    padPlayers.set(style, (pad, t, vel) => playNote(padSound(pad, t), t, vel));

    // Enchant (Milestone 7): a soft, breathy second voice that harmonizes the looped melody below it.
    // Level: roughly 6 dB under the harp, so it is clearly heard but never covers the melody.
    const enchantOut = new Tone.Gain(0.9).connect(tone);
    const enchantPan = new Tone.Panner(0.35).connect(enchantOut);
    const enchantVoice = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fattriangle', count: 2, spread: 14 },
      envelope: { attack: 0.05, decay: 0.4, sustain: 0.55, release: 1.0 },
      volume: -4,
    } as any).connect(enchantPan);

    // Experiment: hear a changed rune right away, on the next sixteenth so it stays in time.
    previews.set(style, (index, levels) => {
      const t = Tone.getTransport().nextSubdivision('16n');
      const { bar, mood: m } = barCtx(t);
      play(t, [{ step: 0, note: runeNote(m, bar, levels[index], index), dur: 4, vel: 0.55, part: 'motif' }], 1);
    });

    return barLayer(
      'melody',
      out,
      (time, { bar, mood: m, energy: e }) => {
        if (phraseMode.at(time)) {
          const loop = phraseLoop.at(time);
          if (!loop) return;
          const c = barCtx(time);
          const bars = loop.bars ?? PHRASE_BARS;
          const lengths = enchant.at(time) && c.foundation ? noteLengths(loop.notes, bars * 16) : null;
          for (const n of notesInLoopBar(loop.notes, c.raw - loop.startBar, bars)) {
            const t = time + n.offset * S16;
            const note = c.foundation ? melodyNote(n.pad, c.raw, n.offset) : padNote(m, bar, n.pad);
            playNote(note, t, 0.75);
            if (lengths) {
              const dur = Math.max(0.2, lengths[n.index] * S16 * 0.95);
              enchantVoice.triggerAttackRelease(hz(harmonyNote(note, c.raw)), dur, t, 0.6);
            }
            Tone.getDraw().schedule(() => phraseListeners.forEach((l) => l(n.index)), t);
          }
          return;
        }
        if (runeMode.at(time)) {
          const notes = runeBar(m, bar, runeLevels.at(time));
          play(time, notes, e);
          notes.forEach((n, i) => Tone.getDraw().schedule(() => runeListeners.forEach((l) => l(i)), time + n.step * S16));
        } else play(time, harpBar(m, e, bar, style), e);
      },
      (time, m) => play(time, endingBar(m).harp, 0),
      [reverb, tone, left, right, centre, enchantOut, enchantPan, enchantVoice],
    );
  };
}

// ───────────────────────────── PERCUSSION: recorded cinematic drums ─────────────────────────────
const TIMP_FILES = [1, 2, 3, 4, 5].map((i) => `perc/timp${i}.wav`);
const PERC_FILES = [
  ...TIMP_FILES,
  'perc/timp-roll.wav',
  'perc/bd-soft.wav',
  'perc/bd-hard.wav',
  'perc/frame-low.wav',
  'perc/frame-low-muted.wav',
  'perc/frame-high.wav',
  'perc/frame-high-muted.wav',
  'perc/cymbal-swell.wav',
  'perc/gong.wav',
];
const GAIN: Partial<Record<DrumKind, number>> = {
  bd: 1,
  frameLow: 0.75,
  frameLowMuted: 0.6,
  frameHigh: 0.5,
  frameHighMuted: 0.45,
  timp: 0.95,
  gong: 0.55,
  swell: 0.5,
};
const FRAME: Partial<Record<DrumKind, string>> = {
  frameLow: 'perc/frame-low.wav',
  frameLowMuted: 'perc/frame-low-muted.wav',
  frameHigh: 'perc/frame-high.wav',
  frameHighMuted: 'perc/frame-high-muted.wav',
};

/** Pick the drum whose measured pitch is closest to the target pitch class and the exact retune rate. */
function tuneTo(drums: { midi: number; buf: Tone.ToneAudioBuffer }[], pc: number) {
  let best = { buf: drums[0].buf, rate: 1, shift: Infinity };
  for (const d of drums) {
    const base = Math.round(d.midi);
    const shift = ((((pc - base) % 12) + 18) % 12) - 6; // −6..+5 semitones
    if (Math.abs(shift) < Math.abs(best.shift)) best = { buf: d.buf, rate: Math.pow(2, (base + shift - d.midi) / 12), shift };
  }
  return best;
}

/**
 * A drum kit voice: plays DrumEvents through close (dry-ish) and far (hall) buses.
 * Used by both drum styles and by the always-available cue voice.
 */
async function drumKit(out: Tone.ToneAudioNode) {
  const bufs = await loadBuffers(PERC_FILES);
  const timps = TIMP_FILES.map((f) => ({ midi: measuredMidi(f), buf: bufs.get(f)! }));
  const roll = { midi: measuredMidi('perc/timp-roll.wav'), buf: bufs.get('perc/timp-roll.wav')! };
  const swellPeak = SAMPLES['perc/cymbal-swell.wav'].peakAt;

  const reverb = new Tone.Reverb({ decay: 3.8, preDelay: 0.015, wet: 1 }); // pure send
  const reverbReturn = new Tone.Gain(1).connect(out);
  reverb.connect(reverbReturn);
  // "close" drums (bass drum, frame drums) get a little room; "far" ones (timpani, gong, swell) more hall.
  const close = new Tone.Gain(1).connect(out);
  const closeSend = new Tone.Gain(0.15).connect(reverb);
  close.connect(closeSend);
  const far = new Tone.Gain(0.9).connect(out);
  const farSend = new Tone.Gain(0.45).connect(reverb);
  far.connect(farSend);
  const rollGain = new Tone.Gain(0).connect(far);
  await reverb.ready;

  /** Play one bar's events; `time` is the bar's downbeat. */
  const play = (time: number, events: DrumEvent[], onHit?: (t: number) => void) => {
    for (const d of events) {
      const t = time + d.step * S16 + (d.kind === 'swell' ? 0 : jitter(0.004));
      const vel = Math.min(1, d.vel * (0.94 + Math.random() * 0.12));
      const g = (GAIN[d.kind] ?? 1) * vel;
      switch (d.kind) {
        case 'timp': {
          const { buf, rate } = tuneTo(timps, d.pc!);
          oneShot(buf, far, t, { rate, gain: g, fadeOut: 0.4 });
          break;
        }
        case 'roll': {
          // crescendo through the bar, cut just after the next downbeat
          const { rate } = tuneTo([roll], d.pc!);
          const end = time + BAR_SEC;
          rollGain.gain.cancelScheduledValues(t);
          rollGain.gain.setValueAtTime(0.08 * vel, t);
          rollGain.gain.exponentialRampToValueAtTime(0.9 * vel, end);
          rollGain.gain.setTargetAtTime(0, end + 0.02, 0.06);
          oneShot(roll.buf, rollGain, t, { rate, duration: BAR_SEC + 0.25, fadeOut: 0.15 });
          break;
        }
        case 'bd':
          oneShot(bufs.get(d.vel >= 0.8 ? 'perc/bd-hard.wav' : 'perc/bd-soft.wav')!, close, t, { gain: g, fadeOut: 0.2 });
          break;
        case 'swell':
          // start so the swell's measured peak lands exactly on the next downbeat
          oneShot(bufs.get('perc/cymbal-swell.wav')!, far, time + 16 * S16 - swellPeak, { gain: g, fadeOut: 0.8 });
          break;
        case 'gong':
          oneShot(bufs.get('perc/gong.wav')!, far, t, { gain: g, fadeOut: 1.2 });
          break;
        default:
          oneShot(bufs.get(FRAME[d.kind]!)!, close, t, { gain: g, fadeOut: 0.1 });
      }
      onHit?.(t);
    }
  };
  return { play, disposables: [reverb, reverbReturn, close, closeSend, far, farSend, rollGain] };
}

function makeDrums(style: DrumStyle): LayerFactory {
  return async () => {
    const out = new Tone.Gain(1);
    const kit = await drumKit(out);
    const hit = (t: number) => emitActivity('percussion', t);
    return barLayer(
      'percussion',
      out,
      (time, { bar, raw, mood: m, energy: e, performing: perf, foundation: f }) => {
        if (f) {
          // Guided loop: the drums play only the heartbeat the player chose.
          const hb = heartbeat.at(time);
          if (hb) kit.play(time, heartbeatBar(hb, raw), hit);
          return;
        }
        let events = percBar(m, e, bar, style);
        // While performing, transitions come from the cue voice so they sound even without drums.
        if (perf) events = events.filter((d) => !TRANSITION_KINDS.includes(d.kind));
        kit.play(time, events, hit);
      },
      () => {}, // the ending's timpani and gong come from the cue voice, so they sound even without drums
      kit.disposables,
      (time) => drumStyle.set(style, time),
    );
  };
}

// ───────────────────────────── BASS: synthesized sub + filtered saw ─────────────────────────────
const bass: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const ducker = new Tone.Gain(1).connect(out);
  const warmth = new Tone.Distortion({ distortion: 0.2, wet: 0.25 }).connect(ducker);
  const sub = new Tone.Synth({
    oscillator: { type: 'sine' },
    envelope: { attack: 0.006, decay: 0.2, sustain: 0.9, release: 0.22 },
    volume: -5,
  }).connect(warmth);
  const saw = new Tone.MonoSynth({
    oscillator: { type: 'sawtooth' },
    filter: { type: 'lowpass', Q: 1.5, rolloff: -24 },
    filterEnvelope: { attack: 0.005, decay: 0.25, sustain: 0.25, release: 0.2, baseFrequency: 90, octaves: 2.5 },
    envelope: { attack: 0.006, decay: 0.3, sustain: 0.6, release: 0.2 },
    volume: -16,
  }).connect(warmth);

  const play = (time: number, notes: NoteEvent[], release = 0.92) => {
    for (const n of notes) {
      const t = time + n.step * S16;
      const d = n.dur * S16 * release;
      sub.triggerAttackRelease(hz(n.note), d, t, n.vel);
      saw.triggerAttackRelease(hz(n.note + 12), d, t, n.vel);
      emitActivity('bass', t);
    }
  };
  return barLayer(
    'bass',
    out,
    (time, c) => {
      play(time, bassBar(c.mood, c.energy, c.bar));
      for (const k of kicksAt(time, c)) duck(ducker.gain, time + k * S16, 0.6);
    },
    (time, m) => play(time, endingBar(m).bass, 1.4),
    [ducker, warmth, sub, saw],
  );
};

// ───────────────────────────── ATMOSPHERE: synthesized dark pad + shimmer ─────────────────────────────
const pad: LayerFactory = async () => {
  const out = new Tone.Gain(1);
  const ducker = new Tone.Gain(1).connect(out);
  const reverb = new Tone.Reverb({ decay: 7, preDelay: 0.04, wet: 0.45 }).connect(ducker);
  const chorus = new Tone.Chorus(0.4, 2.5, 0.5).start().connect(reverb);
  const filter = new Tone.Filter({ type: 'lowpass', frequency: 700, Q: 0.7, rolloff: -24 }).connect(chorus);
  const synth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'fatsawtooth', count: 3, spread: 24 },
    envelope: { attack: 1.2, decay: 0.5, sustain: 0.8, release: 2.5 },
    volume: -17,
  } as any).connect(filter);
  const shimmer = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: 'sine' },
    envelope: { attack: 1.5, decay: 0.4, sustain: 0.6, release: 2.5 },
    volume: -25,
  } as any).connect(reverb);
  await reverb.ready;

  const BRIGHTNESS = [700, 1400, 2600]; // filter cutoff per energy

  return barLayer(
    'atmosphere',
    out,
    (time, c) => {
      const { bar, mood: m, energy: e } = c;
      filter.frequency.setTargetAtTime(BRIGHTNESS[e], time, 0.8);
      const evs = padBar(m, e, bar);
      const chord = evs.filter((n) => n.part === 'pad');
      // In the guided loop the chord changes every bar, so nothing may ring into the next chord.
      const maxSteps = c.foundation ? 16 : Infinity;
      if (chord.length) {
        synth.triggerAttackRelease(chord.map((n) => hz(n.note)), Math.min(chord[0].dur, maxSteps) * S16 - 0.15, time, 0.7);
        emitActivity('atmosphere', time);
      }
      for (const n of evs.filter((x) => x.part === 'shimmer')) {
        const steps = Math.min(n.dur, maxSteps - n.step);
        shimmer.triggerAttackRelease(hz(n.note), steps * S16 - 0.1, time + n.step * S16, n.vel);
        emitActivity('atmosphere', time + n.step * S16);
      }
      for (const k of kicksAt(time, c)) duck(ducker.gain, time + k * S16, 0.78);
    },
    (time, m) => {
      const chord = endingBar(m).pad;
      synth.triggerAttackRelease(chord.map((n) => hz(n.note)), BAR_SEC, time, 0.75);
      emitActivity('atmosphere', time);
    },
    [ducker, reverb, chorus, filter, synth, shimmer],
  );
};

// ───────────────────────────── Cue voice (transitions, independent of the Drums layer) ─────────────────────────────
let cueKit: Awaited<ReturnType<typeof drumKit>> | undefined;
let cueOut: Tone.Gain | undefined;

const CUES: Record<CueKind, DrumEvent[]> = {
  // roll crescendos into the next downbeat (one bar later)
  countIn: [{ step: 0, kind: 'roll', vel: 0.75, pc: D_PC }],
  build: [
    { step: 0, kind: 'roll', vel: 0.85, pc: D_PC },
    { step: 16, kind: 'swell', vel: 0.75 },
  ],
  arrive: [
    { step: 0, kind: 'gong', vel: 0.7 },
    { step: 0, kind: 'bd', vel: 0.9 },
  ],
  breakdown: [{ step: 0, kind: 'timp', vel: 0.55, pc: D_PC }],
  // final resolution: timpani on D, bass drum and gong (same for every mood)
  end: endingBar('haunted').perc,
};

// ───────────────────────────── The set ─────────────────────────────
export const hybridDark: LoopSet = {
  id: 'hybrid-dark',
  label: 'Hybrid (recorded samples)',
  bpm: BPM,
  bars: BARS,
  layers: {
    melody: [
      { id: 'flowing', label: 'Flowing', create: makeHarp('flowing') },
      { id: 'sparse', label: 'Sparse', create: makeHarp('sparse') },
    ],
    percussion: [
      { id: 'ritual', label: 'Ritual', create: makeDrums('ritual') },
      { id: 'pulse', label: 'Pulse', create: makeDrums('pulse') },
    ],
    bass: [{ id: 'sub', label: 'Sub bass', create: bass }],
    atmosphere: [{ id: 'dark-pad', label: 'Dark pad', create: pad }],
  },
  params: [
    {
      id: 'mood',
      label: 'Mood',
      options: MOOD_IDS.map((id) => ({ id, label: MOODS[id].label })),
      default: 'haunted',
      quantizeBars: 2, // next chord boundary
    },
    {
      id: 'energy',
      label: 'Energy',
      options: ENERGY_LABELS.map((label, i) => ({ id: String(i), label })),
      default: '0', // start quiet: the opening of a story
      quantizeBars: 1,
    },
  ],
  setParam(id, value, time) {
    if (id === 'mood') mood.set(value as MoodId, time);
    else if (id === 'energy') energy.set(Number(value) as Energy, time);
  },
  init() {
    mood.reset('haunted');
    energy.reset(0);
    section.reset(null);
    performing.reset(false);
    ending.reset('none');
    drumStyle.reset('ritual');
    runeMode.reset(false);
    runeLevels.reset(DEFAULT_RUNES);
    phraseMode.reset(false);
    phraseLoop.reset(null);
    foundation.reset(false);
    heartbeat.reset(null);
    enchant.reset(false);
  },
  glue: true,
  credit: 'Samples: Versilian Community Sample Library (CC0).',

  async createCues(dest) {
    cueOut?.dispose();
    cueOut = new Tone.Gain(0.9).connect(dest);
    cueKit = await drumKit(cueOut);
  },
  cue(kind, time) {
    cueKit?.play(time, CUES[kind]);
  },
  setSection(s, time) {
    section.set(s, time);
  },
  setPerforming(on, time) {
    performing.set(on, time);
  },
  setEnding(time) {
    ending.set('ending', time);
    ending.set('rest', time + BAR_SEC - 0.01);
  },
  clearEnding(time) {
    ending.set('none', time);
  },
};
