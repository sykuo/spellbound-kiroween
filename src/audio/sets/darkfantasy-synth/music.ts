/** Musical data for the dark-fantasy synth loop. 90 BPM, D minor, 8 bars, 4/4.
 *  Progression (2 bars each): Dm | Bb | Gm | A  (A major = harmonic-minor dominant pull). */

export const BPM = 90;
export const BARS = 8;
export const BAR_SEC = (60 / BPM) * 4;
export const S16 = BAR_SEC / 16; // seconds per sixteenth note

/** Sixteenth-note step (0..127 across the 8 bars) → Tone transport time "bar:beat:sixteenth". */
export const t16 = (step: number) =>
  `${Math.floor(step / 16)}:${Math.floor((step % 16) / 4)}:${step % 4}`;

export const PROGRESSION = [
  { bar: 0, root: 'D2', pad: ['D3', 'A3', 'D4', 'F4'], shimmer: ['A5', 'D6'] },
  { bar: 2, root: 'Bb1', pad: ['Bb2', 'F3', 'Bb3', 'D4'], shimmer: ['F5', 'Bb5'] },
  { bar: 4, root: 'G1', pad: ['G2', 'D3', 'G3', 'Bb3'], shimmer: ['D5', 'G5'] },
  { bar: 6, root: 'A1', pad: ['A2', 'E3', 'A3', 'C#4'], shimmer: ['E5', 'C#6'] },
];

export interface MelodyNote {
  step: number; // within the 2-bar block (0..31)
  note: string;
  dur: number; // in sixteenths
  vel: number;
}

// One 2-bar phrase per chord. Sparse on purpose: rests leave room for Echo.
export const MELODY: MelodyNote[][] = [
  // Dm
  [
    { step: 0, note: 'A4', dur: 6, vel: 0.8 },
    { step: 6, note: 'D5', dur: 2, vel: 0.6 },
    { step: 8, note: 'C5', dur: 4, vel: 0.65 },
    { step: 12, note: 'A4', dur: 4, vel: 0.6 },
    { step: 16, note: 'F4', dur: 6, vel: 0.75 },
    { step: 22, note: 'G4', dur: 2, vel: 0.55 },
    { step: 24, note: 'A4', dur: 8, vel: 0.7 },
  ],
  // Bb
  [
    { step: 0, note: 'D5', dur: 6, vel: 0.8 },
    { step: 6, note: 'F5', dur: 2, vel: 0.6 },
    { step: 8, note: 'C5', dur: 4, vel: 0.65 },
    { step: 12, note: 'Bb4', dur: 4, vel: 0.6 },
    { step: 16, note: 'F5', dur: 6, vel: 0.75 },
    { step: 22, note: 'D5', dur: 2, vel: 0.55 },
    { step: 24, note: 'C5', dur: 8, vel: 0.7 },
  ],
  // Gm
  [
    { step: 0, note: 'Bb4', dur: 6, vel: 0.8 },
    { step: 6, note: 'D5', dur: 2, vel: 0.6 },
    { step: 8, note: 'F5', dur: 4, vel: 0.65 },
    { step: 12, note: 'D5', dur: 4, vel: 0.6 },
    { step: 16, note: 'Bb4', dur: 6, vel: 0.75 },
    { step: 22, note: 'A4', dur: 2, vel: 0.55 },
    { step: 24, note: 'G4', dur: 8, vel: 0.7 },
  ],
  // A (phrygian-dominant colour: F natural over A major gives the dark tension)
  [
    { step: 0, note: 'E5', dur: 6, vel: 0.8 },
    { step: 6, note: 'C#5', dur: 2, vel: 0.6 },
    { step: 8, note: 'A4', dur: 4, vel: 0.65 },
    { step: 12, note: 'C#5', dur: 4, vel: 0.6 },
    { step: 16, note: 'E5', dur: 4, vel: 0.75 },
    { step: 20, note: 'F5', dur: 4, vel: 0.7 },
    { step: 24, note: 'E5', dur: 2, vel: 0.6 },
    { step: 26, note: 'D5', dur: 2, vel: 0.55 },
    { step: 28, note: 'C#5', dur: 4, vel: 0.65 },
  ],
];

/** Bass rhythm per bar: [step, durSixteenths, octaveUp?]. Alternates a plain and a varied bar. */
export const BASS_BAR_A: [number, number, boolean][] = [
  [0, 6, false],
  [6, 2, false],
  [8, 4, false],
  [12, 2, true],
  [14, 2, false],
];
export const BASS_BAR_B: [number, number, boolean][] = [
  [0, 6, false],
  [6, 2, false],
  [10, 2, false],
  [12, 4, true],
];

// ───────────── Melody variant: Arpeggio (16th-note arp over chord tones, one 2-bar block per chord) ─────────────
/** Five chord tones per chord, low → high. */
export const ARP_CHORDS: string[][] = [
  ['D4', 'F4', 'A4', 'D5', 'F5'], // Dm
  ['D4', 'F4', 'Bb4', 'D5', 'F5'], // Bb
  ['D4', 'G4', 'Bb4', 'D5', 'G5'], // Gm
  ['C#4', 'E4', 'A4', 'C#5', 'E5'], // A
];
/** 32 sixteenths of indices into ARP_CHORDS[i]: a rising/falling bar, then a skipping variation. */
export const ARP_PATTERN: number[] = [
  0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1,
  0, 2, 1, 3, 2, 4, 3, 1, 0, 2, 1, 3, 2, 4, 3, 4,
];

// ───────────── Melody variant: Spectral voice (slow legato line, one 2-bar block per chord) ─────────────
export const SPECTRAL: MelodyNote[][] = [
  // Dm
  [
    { step: 0, note: 'A4', dur: 15, vel: 0.75 },
    { step: 16, note: 'D5', dur: 7, vel: 0.7 },
    { step: 24, note: 'E5', dur: 7, vel: 0.65 },
  ],
  // Bb
  [
    { step: 0, note: 'F5', dur: 15, vel: 0.8 },
    { step: 16, note: 'D5', dur: 7, vel: 0.65 },
    { step: 24, note: 'C5', dur: 7, vel: 0.6 },
  ],
  // Gm
  [
    { step: 0, note: 'D5', dur: 15, vel: 0.75 },
    { step: 16, note: 'C5', dur: 7, vel: 0.65 },
    { step: 24, note: 'Bb4', dur: 7, vel: 0.6 },
  ],
  // A (F natural again for the phrygian-dominant shiver)
  [
    { step: 0, note: 'C#5', dur: 15, vel: 0.75 },
    { step: 16, note: 'E5', dur: 7, vel: 0.7 },
    { step: 24, note: 'F5', dur: 3, vel: 0.7 },
    { step: 28, note: 'E5', dur: 3, vel: 0.6 },
  ],
];
