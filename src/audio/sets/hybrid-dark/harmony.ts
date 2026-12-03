/**
 * Musical rules for the hybrid-dark set. Pure functions, no Tone.js, so they're unit-testable.
 *
 * Frame: 88 BPM, 4/4, 16 bars = section A (bars 0–7) + section B (bars 8–15), centred on D.
 * One chord per 2 bars (8 chords per cycle). Every layer derives its notes from the current
 * mood's chord and scale, so any combination of layers, moods and energies stays compatible.
 *
 * Times are in sixteenth-note steps within a bar (0–15). Pitches are MIDI note numbers.
 */

export const BPM = 88;
export const BARS = 16;
export const SECTION_BARS = 8;
export const CHORD_BARS = 2;
export const STEPS_PER_BAR = 16;

export type MoodId = 'haunted' | 'ritual' | 'defiant';
export type Energy = 0 | 1 | 2;
export type Section = 'A' | 'B';

export interface Chord {
  name: string;
  root: number; // pitch class 0–11
  tones: number[]; // pitch classes, root first
}

export interface Mood {
  id: MoodId;
  label: string;
  /** Pitch classes of the mode (centred on D). */
  scale: number[];
  /** 8 chords, one per 2-bar span: A = [0..3], B = [4..7]. */
  chords: Chord[];
}

const PC: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, Ab: 8, A: 9, Bb: 10, B: 11 };
const maj = (r: string): Chord => ({ name: r, root: PC[r], tones: [PC[r], (PC[r] + 4) % 12, (PC[r] + 7) % 12] });
const min = (r: string): Chord => ({ name: `${r}m`, root: PC[r], tones: [PC[r], (PC[r] + 3) % 12, (PC[r] + 7) % 12] });

export const MOODS: Record<MoodId, Mood> = {
  // D natural minor (aeolian): the b6 (Bb) gives the mournful colour.
  haunted: {
    id: 'haunted',
    label: 'Haunted',
    scale: [2, 4, 5, 7, 9, 10, 0],
    chords: [min('D'), maj('Bb'), maj('F'), maj('C'), min('G'), maj('Bb'), min('D'), maj('A')],
  },
  // D phrygian: the b2 (Eb) gives the dark, ritualistic colour.
  ritual: {
    id: 'ritual',
    label: 'Ritual',
    scale: [2, 3, 5, 7, 9, 10, 0],
    chords: [min('D'), maj('Eb'), min('D'), maj('Eb'), maj('Bb'), maj('Eb'), min('G'), maj('A')],
  },
  // D dorian: the raised 6th (B) and G major give a heroic, defiant lift.
  defiant: {
    id: 'defiant',
    label: 'Defiant',
    scale: [2, 4, 5, 7, 9, 11, 0],
    chords: [min('D'), maj('C'), maj('G'), min('D'), maj('F'), maj('C'), maj('G'), maj('A')],
  },
};

export const MOOD_IDS: MoodId[] = ['haunted', 'ritual', 'defiant'];
export const ENERGY_LABELS = ['Still', 'Stirring', 'Unleashed'] as const;

// ───────────────────────────── Basic helpers ─────────────────────────────
const mod = (n: number, m: number) => ((n % m) + m) % m;
export const barInCycle = (bar: number) => mod(bar, BARS);
export const sectionAt = (bar: number): Section => (barInCycle(bar) < SECTION_BARS ? 'A' : 'B');
export const chordIndexAt = (bar: number) => Math.floor(barInCycle(bar) / CHORD_BARS);
export const chordAt = (mood: MoodId, bar: number): Chord => MOODS[mood].chords[chordIndexAt(bar)];
/** 0 on the first bar of a chord, 1 on the second. */
export const barInChord = (bar: number) => barInCycle(bar) % CHORD_BARS;

/**
 * Pitch classes that may sound over this chord: the mode, adjusted to the chord. A chord tone
 * outside the mode (e.g. C# and E in the A-major cadence) is a raised alteration: it *replaces*
 * the scale note a semitone below it (C, Eb), so passing notes never clash with the chord.
 */
export function allowedPcs(mood: MoodId, chord: Chord): Set<number> {
  const scale = MOODS[mood].scale;
  const set = new Set([...scale, ...chord.tones]);
  for (const t of chord.tones) if (!scale.includes(t)) set.delete(mod(t - 1, 12));
  return set;
}

/** All MIDI notes in [lo, hi] whose pitch class is in `pcs`, ascending. */
export function notesInRange(pcs: Iterable<number>, lo: number, hi: number): number[] {
  const set = new Set(pcs);
  const out: number[] = [];
  for (let m = lo; m <= hi; m++) if (set.has(mod(m, 12))) out.push(m);
  return out;
}

/** The note with pitch class `pc` in [lo, lo + 11]. */
export const pcInOctave = (pc: number, lo: number) => lo + mod(pc - lo, 12);

// ───────────────────────────── Events ─────────────────────────────
export interface NoteEvent {
  step: number; // 0–15 within the bar
  note: number; // MIDI
  dur: number; // sixteenths
  vel: number; // 0–1
  /** Harp only: 'arp' = accompaniment, 'motif' = melody line. Pad: 'pad' | 'shimmer'. */
  part?: 'arp' | 'motif' | 'pad' | 'shimmer';
}

export type DrumKind =
  | 'timp' // pitched timpani hit (note = target pitch class, retuned by the layer)
  | 'roll' // timpani roll crescendoing into the next downbeat
  | 'bd' // concert bass drum
  | 'frameLow'
  | 'frameLowMuted'
  | 'frameHigh'
  | 'frameHighMuted'
  | 'swell' // cymbal swell whose peak lands on the next downbeat (step 16)
  | 'gong';

export interface DrumEvent {
  step: number; // 0–15; 16 only for 'swell' (= peak on next downbeat)
  kind: DrumKind;
  vel: number;
  /** Target pitch class for 'timp' / 'roll'. */
  pc?: number;
}

// ───────────────────────────── Harp ─────────────────────────────
/** Accompaniment register: chord tones from a root in A2–G#3 up ~1.5 octaves, below the motif. */
export function harpArpNotes(chord: Chord): number[] {
  const root = pcInOctave(chord.root, 45); // A2–G#3, keeps the arpeggio under the motif
  return notesInRange(chord.tones, root, root + 19);
}

// Indices into harpArpNotes, per energy and per bar of the chord.
const ARP: Record<Energy, [number[], number[]]> = {
  // quarter-note broken chords: up, then turning down
  0: [[0, 1, 2, 3], [4, 3, 2, 1]],
  // eighth-note arpeggio
  1: [[0, 1, 2, 3, 4, 3, 2, 1], [0, 2, 1, 3, 2, 4, 3, 1]],
  // sixteenth-note runs
  2: [[0, 1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5, 6, 5, 4, 3], [0, 2, 1, 3, 2, 4, 3, 5, 4, 6, 5, 4, 3, 2, 1, 2]],
};

/**
 * Motif: one rhythm per 2-bar chord span (steps 0–31), written chord-relative so it fits every
 * mood. `ct: k` (k ≤ 3) = k-th chord tone in the melody register (A4 upward, wrapping by octave;
 * capped at 3 so the line stays within the sampled harp range);
 * `pass: ±1` = the next allowed scale tone above/below the previous note (weak beats only).
 */
type MotifNote = { step: number; dur: number; ct?: number; pass?: 1 | -1 };
const MOTIF: Record<Section, MotifNote[][]> = {
  A: [
    [{ step: 0, ct: 1, dur: 6 }, { step: 6, pass: 1, dur: 2 }, { step: 8, ct: 2, dur: 8 }, { step: 16, ct: 1, dur: 6 }, { step: 22, pass: -1, dur: 2 }, { step: 24, ct: 0, dur: 8 }],
    [{ step: 0, ct: 2, dur: 6 }, { step: 6, pass: 1, dur: 2 }, { step: 8, ct: 3, dur: 4 }, { step: 12, ct: 2, dur: 4 }, { step: 16, ct: 1, dur: 16 }],
    [{ step: 0, ct: 0, dur: 4 }, { step: 4, ct: 1, dur: 4 }, { step: 8, ct: 2, dur: 6 }, { step: 14, pass: 1, dur: 2 }, { step: 16, ct: 3, dur: 8 }, { step: 24, ct: 2, dur: 8 }],
    [{ step: 0, ct: 2, dur: 6 }, { step: 6, pass: -1, dur: 2 }, { step: 8, ct: 1, dur: 8 }, { step: 16, ct: 0, dur: 16 }],
  ],
  // Section B: higher, longer notes, a climb and a cadence that leans back into bar 1.
  B: [
    [{ step: 0, ct: 3, dur: 12 }, { step: 12, pass: -1, dur: 4 }, { step: 16, ct: 2, dur: 8 }, { step: 24, ct: 1, dur: 8 }],
    [{ step: 0, ct: 1, dur: 8 }, { step: 8, ct: 2, dur: 6 }, { step: 14, pass: 1, dur: 2 }, { step: 16, ct: 3, dur: 8 }, { step: 24, ct: 2, dur: 8 }],
    [{ step: 0, ct: 1, dur: 6 }, { step: 6, pass: 1, dur: 2 }, { step: 8, ct: 2, dur: 6 }, { step: 14, pass: 1, dur: 2 }, { step: 16, ct: 3, dur: 16 }],
    [{ step: 0, ct: 2, dur: 8 }, { step: 8, ct: 1, dur: 8 }, { step: 16, ct: 0, dur: 6 }, { step: 22, pass: 1, dur: 2 }, { step: 24, ct: 1, dur: 8 }],
  ],
};

const MELODY_LO = 69; // A4

function motifNotesForSpan(mood: MoodId, chord: Chord, section: Section, span: number): NoteEvent[] {
  const ct = notesInRange(chord.tones, MELODY_LO, MELODY_LO + 11);
  const allowed = [...allowedPcs(mood, chord)];
  const scaleNotes = notesInRange(allowed, MELODY_LO - 12, MELODY_LO + 24);
  const out: NoteEvent[] = [];
  let prev = ct[0];
  for (const m of MOTIF[section][span]) {
    let note: number;
    if (m.ct !== undefined) {
      note = ct[m.ct % ct.length] + 12 * Math.floor(m.ct / ct.length);
    } else {
      const i = scaleNotes.indexOf(prev);
      note = scaleNotes[Math.max(0, Math.min(scaleNotes.length - 1, i + m.pass!))];
    }
    prev = note;
    const strong = m.step % 8 === 0;
    out.push({ step: m.step, note, dur: m.dur, vel: strong ? 0.8 : 0.62, part: 'motif' });
  }
  return out;
}

/** Whether the motif plays: always from Stirring up; at Still only in section B (for contrast). */
export const motifActive = (energy: Energy, section: Section) => energy >= 1 || section === 'B';

export type HarpStyle = 'flowing' | 'sparse';
export type DrumStyle = 'ritual' | 'pulse';

// Sparse harp: a few low chord tones with long rings; the motif carries the music at every energy.
const SPARSE_ARP: Record<Energy, number[][]> = {
  0: [[0], []],
  1: [[0, 2], [1]],
  2: [[0, 2, 1, 3], [0, 2]],
};

export function harpBar(mood: MoodId, energy: Energy, bar: number, style: HarpStyle = 'flowing'): NoteEvent[] {
  const chord = chordAt(mood, bar);
  const section = sectionAt(bar);
  const half = barInChord(bar);
  const arp = harpArpNotes(chord);
  if (style === 'sparse') {
    const pat = SPARSE_ARP[energy][half];
    const len = pat.length ? STEPS_PER_BAR / pat.length : 0;
    const out: NoteEvent[] = pat.map((idx, i) => ({ step: i * len, note: arp[idx], dur: 16, vel: i === 0 ? 0.6 : 0.45, part: 'arp' }));
    const span = chordIndexAt(bar) % 4;
    const off = half * STEPS_PER_BAR;
    for (const n of motifNotesForSpan(mood, chord, section, span)) {
      if (n.step >= off && n.step < off + STEPS_PER_BAR) out.push({ ...n, step: n.step - off, vel: Math.min(1, n.vel + 0.05) });
    }
    return out;
  }
  const pattern = ARP[energy][half];
  const stepLen = STEPS_PER_BAR / pattern.length;
  const out: NoteEvent[] = pattern.map((idx, i) => ({
    step: i * stepLen,
    note: arp[Math.min(idx, arp.length - 1)],
    dur: energy === 0 ? 6 : stepLen * 2,
    vel: (i === 0 ? 0.55 : 0.4) + energy * 0.04,
    part: 'arp',
  }));

  if (motifActive(energy, section)) {
    const span = chordIndexAt(bar) % 4;
    const off = half * STEPS_PER_BAR;
    for (const n of motifNotesForSpan(mood, chord, section, span)) {
      if (n.step >= off && n.step < off + STEPS_PER_BAR) out.push({ ...n, step: n.step - off });
    }
  }
  return out;
}

// ───────────────────────────── Bass ─────────────────────────────
/** Bass root register: Bb1–A2. */
export const bassRoot = (chord: Chord) => pcInOctave(chord.root, 34);

export function bassBar(mood: MoodId, energy: Energy, bar: number): NoteEvent[] {
  const chord = chordAt(mood, bar);
  const r = bassRoot(chord);
  const fifth = pcInOctave(chord.tones[2], r);
  const half = barInChord(bar);
  const ev = (step: number, note: number, dur: number, vel: number): NoteEvent => ({ step, note, dur, vel });
  switch (energy) {
    case 0:
      return [ev(0, r, 16, 0.75)];
    case 1:
      return half === 0
        ? [ev(0, r, 6, 0.85), ev(6, r, 2, 0.6), ev(8, r + 12, 4, 0.7), ev(12, r, 4, 0.65)]
        : [ev(0, r, 6, 0.85), ev(6, fifth, 2, 0.6), ev(8, r, 6, 0.75), ev(14, r + 12, 2, 0.6)];
    case 2:
      return [0, 2, 4, 6, 8, 10, 12, 14].map((s) =>
        ev(s, s === 6 || s === 14 ? r + 12 : s === 12 && half === 1 ? fifth : r, 2, s % 4 === 0 ? 0.9 : 0.65),
      );
  }
}

// ───────────────────────────── Pad ─────────────────────────────
/** Close-ish voicing in D3–G4: triad plus doubled root. */
export function padVoicing(chord: Chord): number[] {
  const root = pcInOctave(chord.root, 50); // D3–C#4
  return [root, ...chord.tones.slice(1).map((pc) => pcInOctave(pc, root + 1)), root + 12];
}

export function padBar(mood: MoodId, energy: Energy, bar: number): NoteEvent[] {
  if (barInChord(bar) !== 0) return [];
  const chord = chordAt(mood, bar);
  const out: NoteEvent[] = padVoicing(chord).map((note) => ({ step: 0, note, dur: 32, vel: 0.7, part: 'pad' as const }));
  if (energy >= 1) {
    // high shimmer on the 3rd and 5th, entering half a bar later
    const third = pcInOctave(chord.tones[1], 74);
    const fifth = pcInOctave(chord.tones[2], 74);
    out.push({ step: 8, note: third, dur: 24, vel: 0.5, part: 'shimmer' }, { step: 8, note: fifth, dur: 24, vel: 0.5, part: 'shimmer' });
  }
  return out;
}

// ───────────────────────────── Percussion ─────────────────────────────
/** Drum kinds that mark section transitions (left to the cue voice while performing). */
export const TRANSITION_KINDS: DrumKind[] = ['roll', 'swell', 'gong'];

export function percBar(mood: MoodId, energy: Energy, bar: number, style: DrumStyle = 'ritual'): DrumEvent[] {
  const b = barInCycle(bar);
  const chord = chordAt(mood, bar);
  const lastOfSection = b === SECTION_BARS - 1 || b === BARS - 1;
  const out: DrumEvent[] = [];
  const add = (step: number, kind: DrumKind, vel: number, pc?: number) => out.push({ step, kind, vel, pc });

  // Timpani on every chord change, at every energy.
  if (barInChord(bar) === 0) add(0, 'timp', energy === 0 ? 0.75 : 0.95, chord.root);

  if (style === 'pulse') {
    // Steady, driving: the bass drum marks every beat from Stirring up.
    if (energy === 0) {
      [4, 12].forEach((s) => add(s, 'frameHighMuted', 0.35));
      add(8, 'frameLowMuted', 0.45);
    } else {
      const fill = energy === 2 && lastOfSection;
      [0, 4, 8, 12].forEach((s) => add(s, 'bd', s === 0 ? 0.9 : 0.75));
      add(4, 'frameLow', 0.8);
      if (!fill) add(12, 'frameLow', 0.8);
      [2, 6, 10, 14].forEach((s) => add(s, 'frameHighMuted', 0.35));
      if (energy === 2) {
        [1, 3, 5, 7, 9, 11, 13, 15].forEach((s) => add(s, 'frameHighMuted', 0.2));
        if (!fill) [6, 14].forEach((s) => add(s, 'bd', 0.55));
        if (fill) for (let s = 10; s < 16; s++) add(s, 'frameLow', 0.5 + (s - 10) * 0.08);
      }
    }
  } else if (energy === 1) {
    // half-time cinematic groove
    add(0, 'bd', 0.85);
    add(10, 'bd', 0.6);
    add(8, 'frameLow', 0.85);
    [4, 12, 14].forEach((s) => add(s, 'frameHighMuted', 0.35));
  } else if (energy === 2) {
    const fill = lastOfSection;
    add(0, 'bd', 1);
    add(6, 'bd', 0.65);
    if (!fill) add(10, 'bd', 0.75);
    add(4, 'frameLow', 0.9);
    if (!fill) add(12, 'frameLow', 0.9);
    for (let s = 2; s < (fill ? 8 : 16); s += 4) add(s, 'frameHigh', 0.5);
    for (let s = 1; s < (fill ? 8 : 16); s += 2) add(s, 'frameHighMuted', 0.25);
    if (fill) {
      // 16th-note frame-drum fill crescendoing into the next section
      for (let s = 8; s < 16; s++) add(s, s % 2 === 0 ? 'frameLow' : 'frameHigh', 0.45 + (s - 8) * 0.07);
    }
    if (barInChord(bar) === 1 && !fill) add(8, 'timp', 0.6, chord.tones[2]);
  }

  // Section transitions.
  if (lastOfSection) add(0, 'roll', energy === 0 ? 0.55 : 0.8, MOODS[mood].chords[b === BARS - 1 ? 0 : 4].root);
  if (energy >= 1 && b === SECTION_BARS - 1) add(16, 'swell', energy === 1 ? 0.6 : 0.8);
  if (energy >= 1 && (b === 0 || (energy === 2 && b === SECTION_BARS))) add(0, 'gong', energy === 1 ? 0.55 : 0.75);
  return out;
}

/** Steps of the bass-drum hits in a bar (used to "duck" bass and pad in time with the kick). */
export const kickSteps = (mood: MoodId, energy: Energy, bar: number, style: DrumStyle = 'ritual') =>
  percBar(mood, energy, bar, style).filter((e) => e.kind === 'bd').map((e) => e.step);

// ───────────────────────────── Ending ─────────────────────────────
/** Tonic chord for the final resolution: D minor, or D major for the defiant lift. */
export const tonicChord = (mood: MoodId): Chord => (mood === 'defiant' ? maj('D') : min('D'));

export interface EndingBar {
  harp: NoteEvent[];
  bass: NoteEvent[];
  pad: NoteEvent[];
  perc: DrumEvent[];
}

/** One resolution bar: a rolled tonic chord on the harp, held bass and pad, timpani and gong. */
export function endingBar(mood: MoodId): EndingBar {
  const chord = tonicChord(mood);
  const harpNotes = [...notesInRange(chord.tones, 50, 69), pcInOctave(chord.tones[0], 74)]; // D3 up to D5
  return {
    harp: harpNotes.map((note, i) => ({ step: Math.min(i, 6), note, dur: 16, vel: i === harpNotes.length - 1 ? 0.75 : 0.55, part: i === harpNotes.length - 1 ? 'motif' : 'arp' })),
    bass: [{ step: 0, note: pcInOctave(chord.root, 38), dur: 16, vel: 0.8 }],
    pad: padVoicing(chord).map((note) => ({ step: 0, note, dur: 16, vel: 0.7, part: 'pad' as const })),
    perc: [
      { step: 0, kind: 'timp', vel: 0.95, pc: chord.root },
      { step: 0, kind: 'bd', vel: 0.9 },
      { step: 0, kind: 'gong', vel: 0.75 },
    ],
  };
}

// ───────────────────────────── Experiment: rune melody (Milestone 5) ─────────────────────────────
/**
 * Four user-placed runes, each at one of RUNE_LEVELS heights, form a one-bar phrase.
 * Height = steps up the current mood's scale from D4, so higher is always higher and a mood
 * change translates the phrase instead of discarding it. Spellbound keeps it correct:
 * - a height whose note clashes with the current chord's altered tone moves to the nearest safe note;
 * - the first rune (the downbeat) settles on the nearest chord tone, so every bar sounds anchored.
 */
export const RUNE_COUNT = 4;
export const RUNE_LEVELS = 8;
export const DEFAULT_RUNES = [0, 2, 4, 3];
/** Fixed long–short–medium–medium rhythm (a dotted figure), so the phrase sounds like a phrase. */
export const RUNE_RHYTHM: { step: number; dur: number; vel: number }[] = [
  { step: 0, dur: 6, vel: 0.85 },
  { step: 6, dur: 2, vel: 0.6 },
  { step: 8, dur: 4, vel: 0.75 },
  { step: 12, dur: 4, vel: 0.65 },
];
const RUNE_BASE = 62; // D4

const clampLevel = (l: number) => Math.max(0, Math.min(RUNE_LEVELS - 1, Math.round(l)));

/** Nearest candidate to n; ties go upward. Rounding to a sorted grid keeps the contour (monotone). */
function nearest(cands: number[], n: number): number {
  let best = cands[0];
  for (const c of cands) if (Math.abs(c - n) < Math.abs(best - n) || (Math.abs(c - n) === Math.abs(best - n) && c > best)) best = c;
  return best;
}

/** The mood's scale tone for a height (0 = D4, each height one scale step up). */
export function runeScaleNote(mood: MoodId, level: number): number {
  const l = clampLevel(level);
  const scale = MOODS[mood].scale; // listed upward from D
  return pcInOctave(scale[l % scale.length], RUNE_BASE) + 12 * Math.floor(l / scale.length);
}

export function runeNote(mood: MoodId, bar: number, level: number, index: number): number {
  const chord = chordAt(mood, bar);
  let n = runeScaleNote(mood, level);
  const allowed = allowedPcs(mood, chord);
  if (!allowed.has(mod(n, 12))) n = nearest(notesInRange(allowed, n - 2, n + 2), n);
  if (index === 0) n = nearest(notesInRange(chord.tones, n - 6, n + 6), n);
  return n;
}

export function runeBar(mood: MoodId, bar: number, levels: number[]): NoteEvent[] {
  return RUNE_RHYTHM.map((r, i) => ({ step: r.step, dur: r.dur, vel: r.vel, note: runeNote(mood, bar, levels[i] ?? 0, i), part: 'motif' as const }));
}
