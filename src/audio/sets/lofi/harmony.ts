/**
 * Lo-fi set musical rules (provisional, pending owner listening). Pure, no Tone.js.
 *
 * 80 BPM, 4-bar loop, C major / A minor, one chord per bar: Dm9 | G13 | Cmaj9 | Am9.
 * The eight playable notes are A minor pentatonic (A3..D5). On a beat, a note a half step above
 * a chord tone (the classic "avoid note") slides down onto it; off-beat notes are kept exactly.
 */
export const BPM = 80;
export const BARS = 4;
export const STEPS_PER_BAR = 16;

export interface Chord {
  name: string;
  root: number; // pitch class
  tones: number[]; // pitch classes, C = 0
  voicing: number[]; // rootless MIDI voicing for Haze, 52..64
  bassRoot: number; // MIDI
}

export const PROGRESSION: Chord[] = [
  { name: 'Dm9', root: 2, tones: [2, 5, 9, 0, 4], voicing: [53, 57, 60, 64], bassRoot: 38 },
  { name: 'G13', root: 7, tones: [7, 11, 2, 5, 4], voicing: [53, 59, 64], bassRoot: 43 },
  { name: 'Cmaj9', root: 0, tones: [0, 4, 7, 11, 2], voicing: [52, 55, 59, 62], bassRoot: 36 },
  { name: 'Am9', root: 9, tones: [9, 0, 4, 7, 11], voicing: [55, 59, 60, 64], bassRoot: 33 },
];
export const SCALE_PCS = [0, 2, 4, 5, 7, 9, 11];
export const PAD_MIDI = [57, 60, 62, 64, 67, 69, 72, 74];

export const mod = (n: number, m: number) => {
  const r = n % m;
  return (r < 0 ? r + m : r) + 0;
};
export const chordAt = (bar: number): Chord => PROGRESSION[mod(Math.round(bar), BARS)];

export const onBeat = (stepInBar: number) => {
  const d = mod(stepInBar, 4);
  return d <= 0.5 || d >= 3.5;
};
export const isAvoid = (pc: number, c: Chord) => !c.tones.includes(pc) && c.tones.includes(mod(pc - 1, 12));

/** Scale lock: the pitch a pad sounds at this bar and position. Always in scale; never an avoid note on a beat. */
export function padNote(pad: number, bar: number, stepInBar: number): number {
  const n = PAD_MIDI[Math.max(0, Math.min(PAD_MIDI.length - 1, Math.round(pad)))];
  return onBeat(stepInBar) && isAvoid(mod(n, 12), chordAt(bar)) ? n - 1 : n;
}

export interface NoteEvent {
  step: number;
  note: number;
  dur: number; // sixteenths
  vel: number;
}

/** Root on the downbeat, a fifth as a lazy pickup. */
export function bassBar(bar: number): NoteEvent[] {
  const r = chordAt(bar).bassRoot;
  return [
    { step: 0, note: r, dur: 9, vel: 0.85 },
    { step: 10, note: r + 7, dur: 4, vel: 0.6 },
  ];
}

/** The chord's soft voicing, held for the bar. */
export const padBar = (bar: number): NoteEvent[] => chordAt(bar).voicing.map((note) => ({ step: 0, note, dur: 16, vel: 0.6 }));

export interface DrumEvent {
  step: number;
  kind: 'kick' | 'snare' | 'hat' | 'ghost';
  vel: number;
}

/** Lazy boom-bap: kick on 1 and the "and" of 3, snare on 2 and 4, eighth-note hats (swung at playback). */
export function drumBar(bar: number): DrumEvent[] {
  const out: DrumEvent[] = [
    { step: 0, kind: 'kick', vel: 0.95 },
    { step: 10, kind: 'kick', vel: 0.75 },
    { step: 4, kind: 'snare', vel: 0.85 },
    { step: 12, kind: 'snare', vel: 0.85 },
    { step: 15, kind: 'ghost', vel: 0.25 },
  ];
  if (mod(bar, 2) === 1) out.push({ step: 7, kind: 'kick', vel: 0.5 });
  for (let s = 0; s < 16; s += 2) out.push({ step: s, kind: 'hat', vel: s % 4 === 0 ? 0.55 : 0.35 });
  // In time order: each drum voice is monophonic and must be scheduled forwards.
  return out.sort((a, b) => a.step - b.step);
}
