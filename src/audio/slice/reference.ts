/**
 * The cinematic musical reference: one composed four-bar piece on the product's chords
 * (| Aadd9 | E/G# | C#m7 | Bsus4 B |, E major, 125 BPM), heard in three states that share the same melody and
 * harmony but differ in instrumentation, rhythm and density. Pure: no Tone.js, no React, nothing random.
 *
 *   enchanted    – sampled string sections (violins, celli) holding the chords, the piano melody, a few
 *                  vibraphone bells answering in the melody's rests. No pulse.
 *   awakening    – a half-time pulse (kick on 1 and 3, snare on 3), a warm synth bass in a 3-3-2 rhythm, a soft
 *                  plucked arpeggio in eighths under the melody; the celli step back; a snare swell in bar 4.
 *   transcendent – four on the floor with a clap backbeat and open off-beat hats, a rolling off-beat bass with the
 *                  kick ducking it, the plucks in sixteenths, a high violin line descending above the melody, the
 *                  synth pad opened behind the strings, and the bells doubling the melody's long notes an octave up.
 *
 * Per-state gains (`REFERENCE_GAIN`) are starting points for level matching; the audition page also measures.
 */
import type { DrumKind } from '../signature/score';
import { mod } from '../signature/score';
import { BAR } from './music';

export type ReferenceState = 'enchanted' | 'awakening' | 'transcendent';
export const REFERENCE_STATES: ReferenceState[] = ['enchanted', 'awakening', 'transcendent'];
export const REFERENCE_BARS = 4;
/** Starting master trims so a denser state is not louder just because it is denser. */
export const REFERENCE_GAIN: Record<ReferenceState, number> = { enchanted: 1, awakening: 0.8, transcendent: 0.66 };

export type RefVoice = 'piano' | 'violins' | 'celli' | 'bells' | 'pluck' | 'pad' | 'bass';
/** `at` and `dur` are in sixteenths (at is within the bar); `offset` is seconds after the step. */
export type RefEvent =
  | { type: 'note'; at: number; voice: RefVoice; midi: number; dur: number; vel: number; offset: number; melody?: boolean }
  | { type: 'drum'; at: number; kind: DrumKind; vel: number }
  | { type: 'pump'; at: number }
  | { type: 'pad'; at: number; cutoff: number; level: number; over: number };

/** One harmony segment: its chord tones, the celli (root, fifth), the violins (three voices, under the melody). */
export interface RefChord {
  name: string;
  at: number;
  len: number;
  tones: number[];
  root: number;
  celli: number[];
  violins: number[];
  /** The high violin line in the full arrangement (one note, above the melody). */
  halo: number;
}
const ch = (name: string, at: number, len: number, tones: number[], root: number, celli: number[], violins: number[], halo: number): RefChord => ({ name, at, len, tones, root, celli, violins, halo });
/**
 * Voicings: E4 is held through the first four chords as an inner pedal and falls to D# when B arrives (the same
 * suspension the melody makes, an octave lower); the violins' top line falls B4 → G#4 → G#4 → F#4.
 */
export const REFERENCE_CHORDS: RefChord[][] = [
  [ch('Aadd9', 0, 16, [9, 1, 4, 11], 45, [45, 52], [61, 64, 71], 83)],
  [ch('E/G#', 0, 16, [4, 8, 11], 44, [44, 52], [59, 64, 68], 80)],
  [ch('C#m7', 0, 16, [1, 4, 8, 11], 49, [49, 56], [61, 64, 68], 80)],
  [ch('Bsus4', 0, 8, [11, 4, 6], 47, [47, 54], [59, 64, 66], 78), ch('B', 8, 8, [11, 3, 6], 47, [47, 54], [59, 63, 66], 78)],
];
export const referenceChordAt = (step: number): RefChord => {
  const segs = REFERENCE_CHORDS[mod(Math.floor(step / BAR), REFERENCE_BARS)];
  const k = mod(step, BAR);
  return [...segs].reverse().find((s) => s.at <= k)!;
};

/** A melody note: MIDI pitch, start and length in sixteenths from the start of the four bars, and strength. */
export interface RefNote {
  midi: number;
  pos: number;
  len: number;
  vel: number;
}

/**
 * The melody (piano). Bar 1 states the motif, C#–B–C# lifting to a held E. Bar 2 answers it, falling to rest on
 * G#, then stepping down to E. Bar 3 repeats the motif and, instead of resting, carries on: E with an upper
 * neighbour F#, then down through C# and B into the last bar. Bar 4 resolves: E held over Bsus4 falls to D# as
 * the chord turns to B, then three sixteenths of silence before the loop returns. Nothing above F#5, and the
 * highest notes are among the softest (the old G#5 peak is gone). Phrase peaks are on held notes, passing notes
 * are lighter, and no two neighbouring notes share one strength.
 */
export const REFERENCE_MELODY: RefNote[] = [
  // bar 1 · Aadd9 — the motif
  { midi: 73, pos: 0, len: 3, vel: 0.5 },
  { midi: 71, pos: 3, len: 1, vel: 0.36 },
  { midi: 73, pos: 4, len: 2, vel: 0.44 },
  { midi: 76, pos: 6, len: 4, vel: 0.54 },
  { midi: 71, pos: 12, len: 1.5, vel: 0.38 },
  { midi: 69, pos: 14, len: 2, vel: 0.42 },
  // bar 2 · E/G# — the answer
  { midi: 68, pos: 16, len: 6, vel: 0.47 },
  { midi: 71, pos: 23, len: 1, vel: 0.32 },
  { midi: 68, pos: 24, len: 2, vel: 0.4 },
  { midi: 66, pos: 26, len: 2, vel: 0.35 },
  { midi: 64, pos: 28, len: 3, vel: 0.43 },
  // bar 3 · C#m7 — the motif again, carrying on
  { midi: 73, pos: 32, len: 3, vel: 0.52 },
  { midi: 71, pos: 35, len: 1, vel: 0.38 },
  { midi: 73, pos: 36, len: 2, vel: 0.46 },
  { midi: 76, pos: 38, len: 3, vel: 0.55 },
  { midi: 78, pos: 41, len: 1, vel: 0.4 },
  { midi: 76, pos: 42, len: 2, vel: 0.48 },
  { midi: 73, pos: 44, len: 2, vel: 0.43 },
  { midi: 71, pos: 46, len: 2, vel: 0.39 },
  // bar 4 · Bsus4 → B — the resolution
  { midi: 76, pos: 48, len: 7, vel: 0.5 },
  { midi: 75, pos: 56, len: 5, vel: 0.41 },
];
/** A few milliseconds early or late per note (deterministic), so attacks are not machine-identical. */
const humanize = (i: number) => (mod(i * 7, 5) - 2) * 0.003;

/** Bells answering the melody in its rests (enchanted, awakening): pitch, step within the four bars, strength. */
const BELL_ANSWERS: [number, number, number][] = [
  [83, 10, 0.26],
  [80, 20, 0.2],
  [83, 40, 0.22],
  [78, 60, 0.2],
  [75, 62, 0.17],
];
/** The plucks' rolling order through the chord: low, top, fifth-ish, middle… (indices into the arpeggio). */
const PLUCK_ORDER = [0, 2, 3, 1, 2, 3, 1, 2];
const arpOf = (c: RefChord) => [c.celli[1], ...c.violins].sort((a, b) => a - b);

/** Everything that starts in bar `bar` (any bar; the piece repeats every four) for `state`. */
export function referenceBar(bar: number, state: ReferenceState): RefEvent[] {
  const i = mod(bar, REFERENCE_BARS);
  const segs = REFERENCE_CHORDS[i];
  const nextRoot = REFERENCE_CHORDS[mod(i + 1, REFERENCE_BARS)][0].root;
  const out: RefEvent[] = [];
  const note = (at: number, voice: RefVoice, midi: number, dur: number, vel: number, offset = 0) =>
    out.push({ type: 'note', at, voice, midi, dur, vel, offset });
  const drum = (at: number, kind: DrumKind, vel: number) => out.push({ type: 'drum', at, kind, vel });
  const enchanted = state === 'enchanted';
  const full = state === 'transcendent';
  const segAt = (t: number) => [...segs].reverse().find((s) => s.at <= t)!;

  // ── strings: always; the celli step back once the bass arrives ──
  for (const s of segs) {
    const cello = enchanted ? 0.42 : full ? 0.3 : 0.26;
    s.celli.forEach((m, k) => note(s.at, 'celli', full && k === 0 ? m + 12 : m, s.len - 0.25, cello * (k ? 0.85 : 1), k * 0.015));
    const vln = enchanted ? 0.34 : full ? 0.3 : 0.31;
    s.violins.forEach((m, k) => note(s.at, 'violins', m, s.len - 0.25, vln * (k === 2 ? 1 : 0.88), k * 0.02));
    if (state === 'awakening' && i >= 2) note(s.at, 'violins', s.violins[2] + 12, s.len - 0.25, 0.18, 0.05); // the build: an octave above
    if (full) note(s.at, 'violins', s.halo, s.len - 0.25, 0.27, 0.04);
  }

  // ── the melody: the same notes in every state ──
  const scale = enchanted ? 0.88 : full ? 1 : 0.95;
  REFERENCE_MELODY.forEach((n, idx) => {
    const k = n.pos - i * BAR;
    if (k < 0 || k >= BAR) return;
    out.push({ type: 'note', at: k, voice: 'piano', midi: n.midi, dur: n.len, vel: n.vel * scale, offset: humanize(idx), melody: true });
    if (full && n.len >= 2) note(k, 'bells', n.midi + 12, Math.min(n.len, 4), 0.16 + 0.1 * n.vel);
  });
  if (!full)
    for (const [m, p, v] of BELL_ANSWERS) {
      const k = p - i * BAR;
      if (k >= 0 && k < BAR && (enchanted || p % 32 === 10 || p === 40)) note(k, 'bells', m, 4, v);
    }

  // ── the synth pad: only behind the full arrangement (it fades out when the state drops back) ──
  out.push({ type: 'pad', at: 0, cutoff: full ? 2400 : 600, level: full ? 0.42 : 0, over: 8 });
  if (full) for (const s of segs) s.violins.forEach((m) => note(s.at, 'pad', m, s.len - 0.25, 0.26));

  if (enchanted) return out.sort((a, b) => a.at - b.at);

  // ── plucks: eighths (awakening, growing a little each bar), sixteenths (transcendent) ──
  const per = full ? 1 : 2;
  for (let t = 0; t < BAR; t += per) {
    const arp = arpOf(segAt(t));
    const n = arp[PLUCK_ORDER[(t / per) % PLUCK_ORDER.length] % arp.length];
    const v = full ? (t % 2 === 0 ? 0.3 : 0.19) : 0.22 + 0.02 * i;
    note(t, 'pluck', n, full ? 0.9 : 1.6, v);
  }

  // ── bass ──
  if (full) {
    note(0, 'bass', segAt(0).root, 1.25, 0.55);
    for (const t of [2, 6, 10]) note(t, 'bass', segAt(t).root, 1.5, 0.72);
    note(14, 'bass', nextRoot, 1.5, 0.68);
  } else {
    // 3-3-2: warm and patient — root, root, then the fifth below (the chord's own note, so nothing rubs for a beat)
    note(0, 'bass', segAt(0).root, 5.5, 0.64);
    note(6, 'bass', segAt(6).root, 5.5, 0.58);
    note(12, 'bass', segAt(12).celli[1] - 12, 3.5, 0.56);
  }

  // ── drums ──
  if (full) {
    for (const s of [0, 4, 8, 12]) {
      drum(s, 'kick', s === 0 ? 0.88 : 0.8);
      out.push({ type: 'pump', at: s });
    }
    for (const s of [4, 12]) {
      drum(s, 'clap', 0.58);
      drum(s, 'snare', 0.24);
    }
    for (const s of [2, 6, 10, 14]) drum(s, 'open', 0.2);
    for (let s = 1; s < BAR; s += 2) drum(s, 'hat', s % 4 === 3 ? 0.14 : 0.1);
    if (i === 0) drum(0, 'crash', 0.24);
    if (i === 3) [12, 13, 14, 15].forEach((s, k) => drum(s, 'snare', 0.2 + 0.07 * k));
  } else {
    drum(0, 'kick', 0.74);
    drum(8, 'kick', 0.66);
    if (i === 3) drum(14, 'kick', 0.5);
    drum(8, 'snare', 0.36);
    drum(8, 'clap', 0.26);
    for (const s of [2, 6, 10, 14]) drum(s, 'hat', 0.17);
    for (let s = 1; s < BAR; s += 2) drum(s, 'shaker', 0.07);
    if (i === 3) [12, 13, 14, 15].forEach((s, k) => drum(s, 'snare', 0.14 + 0.06 * k));
  }
  return out.sort((a, b) => a.at - b.at);
}
