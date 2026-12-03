/**
 * Signature-sound listening demo (?sound): one fixed, original 8-bar piece, as pure data (no Tone.js).
 * Every listening mode plays the same melody and harmony, so only the sound changes.
 *
 * D major, 96 BPM, one chord per bar (two in bars 4, 6 and 8), then a final D chord:
 *   1 Gmaj7 | 2 D/F# | 3 Em7 | 4 Asus4 A | 5 Bm7 | 6 Gmaj9 A | 7 D(add9) | 8 Gmaj7 A | D
 * Arc: bars 1–2 intimate (piano alone), 3–4 motion (guitar, a dark pad, light ticks),
 * 5–6 anticipation (bass, a beat, a riser, a snare roll that stops a beat short), 7–8 release
 * (the drop: full beat, open pad, the melody on a bright lead).
 *
 * All pitches are MIDI note numbers at real pitch (C4 = 60).
 */
export const BPM = 96;
export const BARS = 8;
export const STEPS_PER_BAR = 16;
/** Sixteenth-note steps in the eight bars; the final chord lands on this step. */
export const END_STEP = BARS * STEPS_PER_BAR;
/** Seconds the final chord rings before the demo stops. */
export const TAIL_SEC = 5;
/** D major. */
export const SCALE_PCS = [2, 4, 6, 7, 9, 11, 1];
export const mod = (n: number, m: number) => ((n % m) + m) % m;

/** Sample grids (must match scripts/prepare-signature-samples.mjs; checked against the manifest in tests). */
export const PIANO_SAMPLES = [36, 39, 42, 45, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84];
export const GUITAR_SAMPLES = [52, 55, 58, 61, 64, 67, 70, 73, 76, 79, 82, 85];

export interface Chord {
  name: string;
  /** Pitch classes, root first. */
  tones: number[];
  /** Bass note (the sub sounds an octave below). */
  bass: number;
  /** Piano left hand (root, fifth) and right hand. */
  left: number[];
  right: number[];
  /** Synth pad voicing. */
  pad: number[];
  /** Guitar arpeggio notes, low to high, kept below the melody. */
  arp: number[];
}

const C = (name: string, tones: number[], bass: number, left: number[], right: number[], pad: number[], arp: number[]): Chord => ({ name, tones, bass, left, right, pad, arp });
const GMAJ7 = C('Gmaj7', [7, 11, 2, 6], 43, [43, 50], [59, 62, 66], [55, 62, 66, 71], [55, 59, 62, 66]);
const D_FS = C('D/F#', [2, 6, 9], 42, [42, 50], [57, 62, 66], [57, 62, 66, 69], [54, 57, 62, 66]);
const EM7 = C('Em7', [4, 7, 11, 2], 40, [40, 47], [55, 59, 62], [52, 59, 62, 67], [52, 55, 59, 62]);
const ASUS = C('Asus4', [9, 2, 4], 45, [45, 52], [57, 62, 64], [57, 62, 64, 69], [57, 62, 64, 69]);
const A = C('A', [9, 1, 4], 45, [45, 52], [57, 61, 64], [57, 61, 64, 69], [57, 61, 64, 69]);
const BM7 = C('Bm7', [11, 2, 6, 9], 47, [47, 54], [57, 62, 66], [59, 62, 66, 69], [54, 59, 62, 66]);
const GMAJ9 = C('Gmaj9', [7, 11, 2, 6, 9], 43, [43, 50], [59, 62, 66, 69], [55, 62, 66, 69, 71], [55, 62, 66, 69]);
const DADD9 = C('D(add9)', [2, 6, 9, 4], 38, [38, 45], [57, 62, 64, 66], [50, 57, 64, 66, 69], [57, 62, 64, 66]);
const D_END = C('D', [2, 6, 9], 38, [38, 45, 50], [57, 62, 66, 69], [50, 57, 62, 66, 69], [54, 57, 62, 66]);

/** Where each chord begins (steps) and the chord. */
export const PROGRESSION: { step: number; chord: Chord }[] = [
  { step: 0, chord: GMAJ7 },
  { step: 16, chord: D_FS },
  { step: 32, chord: EM7 },
  { step: 48, chord: ASUS },
  { step: 56, chord: A },
  { step: 64, chord: BM7 },
  { step: 80, chord: GMAJ9 },
  { step: 88, chord: A },
  { step: 96, chord: DADD9 },
  { step: 112, chord: GMAJ7 },
  { step: 120, chord: A },
  { step: END_STEP, chord: D_END },
];

/** The chord sounding at `step`. */
export function chordAt(step: number): Chord {
  let c = PROGRESSION[0].chord;
  for (const p of PROGRESSION) if (p.step <= step) c = p.chord;
  return c;
}

/** Chord segments: [start, end) in steps (the final chord rings for one bar). */
export const SEGMENTS = PROGRESSION.map((p, i) => ({ start: p.step, end: PROGRESSION[i + 1]?.step ?? p.step + STEPS_PER_BAR, chord: p.chord }));

/** The melody (original): step, pitch, length in steps. */
export const MELODY: [number, number, number][] = [
  [0, 78, 6], [6, 76, 2], [8, 74, 4], [12, 71, 4],
  [16, 69, 8], [24, 74, 4], [28, 76, 4],
  [32, 78, 6], [38, 76, 2], [40, 74, 4], [44, 76, 2], [46, 78, 2],
  [48, 76, 10], [58, 73, 6],
  [64, 78, 4], [68, 81, 4], [72, 78, 4], [76, 76, 4],
  [80, 74, 4], [84, 76, 4], [88, 78, 4], [92, 81, 4],
  [96, 81, 6], [102, 83, 2], [104, 81, 4], [108, 78, 4],
  [112, 83, 6], [118, 81, 2], [120, 79, 4], [124, 76, 4],
  [END_STEP, 78, 16],
];

export type Section = 'Intimate' | 'Motion' | 'Anticipation' | 'Release';
export const SECTIONS: { from: number; to: number; name: Section }[] = [
  { from: 0, to: 32, name: 'Intimate' },
  { from: 32, to: 64, name: 'Motion' },
  { from: 64, to: 96, name: 'Anticipation' },
  { from: 96, to: END_STEP, name: 'Release' },
];
export const sectionAt = (step: number): Section => SECTIONS.find((s) => step >= s.from && step < s.to)?.name ?? 'Release';
/** How full the piece is in each bar (drives velocities). */
const INTENSITY = [0.36, 0.4, 0.48, 0.52, 0.6, 0.68, 0.84, 0.82, 0.62];
export const intensityAt = (step: number) => INTENSITY[Math.min(BARS, Math.floor(step / STEPS_PER_BAR))];

export interface NoteEvent {
  step: number;
  midi: number;
  /** Length in steps. */
  dur: number;
  /** 0–1. */
  vel: number;
  /** Small timing offset in seconds (chord rolls, a little human looseness). */
  offset: number;
  /** The tune, the harmony under it, or the tune doubled (an octave apart) ("Before" plays them on different current voices). */
  part: 'melody' | 'harmony' | 'double';
}
export type DrumKind = 'kick' | 'clap' | 'snare' | 'hat' | 'open' | 'shaker' | 'crash' | 'impact';
export interface DrumEvent {
  step: number;
  kind: DrumKind;
  vel: number;
}
export type Inst = 'piano' | 'guitar' | 'pad' | 'bass' | 'lead';
export type Mode = 'piano' | 'guitar' | 'full' | 'before';
export interface Arrangement {
  notes: Record<Inst, NoteEvent[]>;
  drums: DrumEvent[];
  /** White-noise riser between these steps (null = none). */
  riser: { from: number; to: number } | null;
  /** Steps from which the bass and pad pump with the kick. */
  pumpFrom: number | null;
}

/** A repeatable value in [-1, 1) for (a, b): the same note always gets the same looseness. */
export function wobble(a: number, b: number): number {
  let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h >>> 8) / 0x1000000) * 2 - 1;
}
const clampVel = (v: number) => Math.max(0.05, Math.min(1, v));
const ev = (step: number, midi: number, dur: number, vel: number, offset = 0, part: NoteEvent['part'] = 'harmony'): NoteEvent => ({
  step,
  midi,
  dur,
  vel: clampVel(vel),
  offset,
  part,
});

/** The melody as note events, with accents from the beat and a few milliseconds of looseness. */
export function melodyEvents(from = 0, to = END_STEP + 1, scale = 1): NoteEvent[] {
  return MELODY.filter(([s]) => s >= from && s < to).map(([s, m, d]) => {
    const onBeat = s % 4 === 0;
    const v = intensityAt(s) * scale + (onBeat ? 0.06 : 0) + (d >= 6 ? 0.03 : 0);
    return ev(s, m, d, v, 0.006 * wobble(s, m), 'melody');
  });
}

/** Piano chords, developing through the piece (rolled and sparse, then pulsing, then pushing). */
export function pianoChords(withClimax: boolean): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const seg of SEGMENTS) {
    const { start, end, chord } = seg;
    const len = end - start;
    const I = intensityAt(start);
    const roll = start < 64 ? 0.022 : 0.008;
    const strike = (s: number, dur: number, vel: number, rollOn = true) => {
      chord.left.forEach((m, i) => out.push(ev(s, m, dur, vel * 0.92, rollOn ? i * roll : 0)));
      chord.right.forEach((m, i) => out.push(ev(s, m, dur, vel * 0.8, rollOn ? (chord.left.length + i) * roll : 0)));
    };
    if (start >= END_STEP) strike(start, 24, 0.7);
    else if (start < 32) strike(start, len, I * 0.8);
    else if (start < 64) {
      strike(start, len, I * 0.8);
      if (len >= 16) chord.right.forEach((m, i) => out.push(ev(start + 8, m, 8, I * 0.55, i * roll)));
    } else if (start < 96) {
      chord.left.forEach((m) => out.push(ev(start, m, len, I * 0.85)));
      for (let s = start; s < end; s += 4) chord.right.forEach((m) => out.push(ev(s, m, 3.5, (I + 0.05 * ((s - 64) / 8)) * 0.72)));
    } else if (withClimax) {
      chord.left.forEach((m) => out.push(ev(start, m - 12 >= 36 ? m - 12 : m, len, 0.8)));
      for (const off of [0, 6, 10]) if (start + off < end) chord.right.forEach((m) => out.push(ev(start + off, m, off === 0 ? 6 : 4, off === 0 ? 0.72 : 0.6)));
    } else strike(start, len, I * 0.75);
  }
  return out;
}

/** Guitar arpeggio in eighth notes over each chord (`from` step on), each note left to ring a little. */
export function guitarArp(from: number, scale = 1): NoteEvent[] {
  const pattern = [0, 1, 2, 3, 2, 1, 2, 3];
  const out: NoteEvent[] = [];
  for (const { start, end, chord } of SEGMENTS) {
    if (start >= END_STEP) {
      if (from < END_STEP) chord.arp.forEach((m, i) => out.push(ev(start, m, 16, 0.45 * scale, i * 0.03)));
      continue;
    }
    for (let s = Math.max(start, from); s < end; s += 2) {
      if (s % 2) continue;
      const idx = pattern[(s / 2) % pattern.length] % chord.arp.length;
      const v = (intensityAt(s) * 0.82 + (s % 4 === 0 ? 0.06 : 0)) * scale;
      out.push(ev(s, chord.arp[idx], 3, v, 0.004 * wobble(s, idx)));
    }
  }
  return out;
}

/** Pad: each chord held, from bar 3. */
export const padEvents = (): NoteEvent[] =>
  SEGMENTS.filter((s) => s.start >= 32).flatMap(({ start, end, chord }) => chord.pad.map((m) => ev(start, m, end - start - 0.25, 0.42)));

/** Bass: long roots in bars 5–6 (silent for the last beat before the drop), rolling eighths in 7–8. */
export function bassEvents(): NoteEvent[] {
  const out: NoteEvent[] = [];
  for (const { start, end, chord } of SEGMENTS) {
    if (start < 64) continue;
    if (start >= END_STEP) out.push(ev(start, chord.bass, 16, 0.75));
    else if (start < 96) out.push(ev(start, chord.bass, Math.min(end, 92) - start - 0.5, 0.62));
    else for (let s = start; s < end; s += 2) out.push(ev(s, chord.bass + (s % 8 === 6 ? 12 : 0), 1.6, s % 4 === 0 ? 0.82 : 0.68));
  }
  return out;
}

/** The beat: ticks from bar 3, a pulse and a snare roll in 5–6 (stopping a beat short), the full groove in 7–8. */
export function drumEvents(): DrumEvent[] {
  const out: DrumEvent[] = [];
  const d = (step: number, kind: DrumKind, vel: number) => out.push({ step, kind, vel: clampVel(vel) });
  for (let s = 32; s < 64; s += 2) d(s, s % 4 === 2 ? 'hat' : 'shaker', s % 4 === 2 ? 0.26 : 0.16);
  for (let s = 64; s < 80; s++) {
    if (s % 8 === 0) d(s, 'kick', 0.72);
    if (s % 8 === 4) d(s, 'clap', 0.4);
    if (s % 2 === 0) d(s, 'hat', s % 4 === 2 ? 0.32 : 0.2);
    else d(s, 'shaker', 0.14);
  }
  // the roll: quarters, eighths, sixteenths, louder each time; the kick stops before the last beat
  for (const s of [80, 88]) d(s, 'kick', 0.74);
  for (let s = 80; s < 92; s += 2) d(s, 'hat', 0.24);
  const roll = [80, 84, 88, 90, 92, 93, 94, 95];
  roll.forEach((s, i) => d(s, 'snare', 0.32 + (0.6 * i) / (roll.length - 1)));
  // the drop
  d(96, 'impact', 1);
  d(96, 'crash', 0.85);
  for (let s = 96; s < END_STEP; s++) {
    const inBar = s % 16;
    if (inBar % 4 === 0 && !(s >= 124)) d(s, 'kick', 0.95);
    if (inBar === 4 || inBar === 12) d(s, 'clap', 0.82);
    if (inBar % 4 === 2) d(s, 'open', 0.42);
    else if (s % 2 === 1) d(s, 'hat', 0.2);
  }
  for (const [s, v] of [[124, 0.45], [125, 0.55], [126, 0.68], [127, 0.8]] as const) d(s, 'snare', v);
  d(END_STEP, 'kick', 0.9);
  d(END_STEP, 'crash', 0.7);
  return out.sort((a, b) => a.step - b.step);
}

/** Lead: the melody on a bright synth for the release (bars 7–8 and the final note). */
export const leadEvents = (): NoteEvent[] => melodyEvents(96, END_STEP + 1, 0.95);

const EMPTY: Record<Inst, NoteEvent[]> = { piano: [], guitar: [], pad: [], bass: [], lead: [] };

/**
 * What each mode plays. Piano and Guitar: the melody and harmony on that instrument alone.
 * Full: the arranged piece. Before: the same arrangement as Full, for the current instruments.
 */
export function arrangement(mode: Mode): Arrangement {
  if (mode === 'piano') return { notes: { ...EMPTY, piano: [...melodyEvents(), ...pianoChords(false)] }, drums: [], riser: null, pumpFrom: null };
  if (mode === 'guitar')
    return { notes: { ...EMPTY, guitar: [...melodyEvents(0, END_STEP + 1, 1.05), ...guitarArp(0, 0.72)] }, drums: [], riser: null, pumpFrom: null };
  return {
    notes: {
      piano: [...melodyEvents(0, 96), ...pianoChords(true)],
      guitar: guitarArp(32),
      pad: padEvents(),
      bass: bassEvents(),
      lead: leadEvents(),
    },
    drums: drumEvents(),
    riser: { from: 64, to: 96 },
    pumpFrom: 96,
  };
}

// ── automation curves (pure, for the engine and for tests) ──

/** Pad brightness (lowpass Hz): dark when it enters, opening through the build, wide open at the drop. */
export function padCutoff(step: number): number {
  if (step < 32) return 320;
  if (step < 96) return 320 + (2600 - 320) * ((step - 32) / 64) ** 1.6;
  return 5200;
}
/** Pad level (0–1): swells through the build, full at the drop. */
export function padLevel(step: number): number {
  if (step < 32) return 0;
  if (step < 96) return 0.35 + 0.5 * ((step - 32) / 64);
  return 1;
}
/** A piece the listening engine can play: its tempo, length, arrangement per mode and automation curves. */
export interface Piece {
  id: string;
  bpm: number;
  /** The final chord lands on this step. */
  endStep: number;
  tailSec: number;
  sections: { from: number; to: number; name: string }[];
  arrangement(mode: Mode): Arrangement;
  padCutoff(step: number): number;
  padLevel(step: number): number;
  /** Output level per mode (see MODE_GAIN notes in demo.ts). */
  modeGain: Partial<Record<Mode, number>>;
}

/** The first demo (kept for comparison). Levels from one measurement: piano −19.9, guitar −13.9, full −13.9, before −15.2 dB → −15. */
export const DEMO_PIECE: Piece = {
  id: 'demo',
  bpm: BPM,
  endStep: END_STEP,
  tailSec: TAIL_SEC,
  sections: SECTIONS,
  arrangement: (mode) => arrangement(mode),
  padCutoff,
  padLevel,
  modeGain: { piano: 1.75, guitar: 0.88, full: 0.88, before: 1.02 },
};

/** Piano velocity → which recorded layer, and how loud. The two layers already differ naturally in tone and level. */
export function pianoLayer(vel: number): { layer: 'soft' | 'strong'; gain: number } {
  return vel < 0.58 ? { layer: 'soft', gain: 0.55 + 0.45 * (vel / 0.58) } : { layer: 'strong', gain: 0.7 + 0.3 * ((vel - 0.58) / 0.42) };
}

/**
 * Voice limits and release lengths (in steps; one step = 0.156 s) of the synths that play each part,
 * so the arrangement is checked against them: the first smoke run dropped notes when the pad's long
 * release let consecutive chords pile up past its limit.
 *   pad: new pad (PolySynth, release 0.9 s)        lead: new lead (release 0.35 s)
 *   currentStabs: the current chord voice (24 voices, release 0.25 s), playing piano harmony + pad in "Before"
 *   currentArp: a second current chord voice for the guitar's arpeggio in "Before"
 *   currentLead: the current lead (6 voices, release 0.18 s), playing the melody in "Before"
 */
export const VOICES = {
  pad: { limit: 14, release: 6 },
  lead: { limit: 4, release: 3 },
  currentStabs: { limit: 24, release: 2 },
  currentArp: { limit: 24, release: 2 },
  currentLead: { limit: 6, release: 2 },
} as const;

/** The most notes sounding at once (each note lasting its length plus `release` steps). */
export function maxOverlap(events: NoteEvent[], release: number): number {
  const edges = events.flatMap((e) => [
    { t: e.step + e.offset / (60 / BPM / 4), d: 1 },
    { t: e.step + e.dur + release, d: -1 },
  ]);
  edges.sort((a, b) => a.t - b.t || a.d - b.d);
  let n = 0;
  let max = 0;
  for (const e of edges) max = Math.max(max, (n += e.d));
  return max;
}

/** How many piano or guitar notes overlap at `step` (for the polyphony check). */
export function overlapAt(events: NoteEvent[], step: number, releaseSteps = 0): number {
  return events.filter((e) => e.step <= step && step < e.step + e.dur + releaseSteps).length;
}
