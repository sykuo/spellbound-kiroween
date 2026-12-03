/**
 * Magic Keys phrase library and rules (experiment, ?keys). Pure, no Tone.js.
 *
 * Each key plays a short composed phrase (1–2 bars) instead of a single note. Phrases are written
 * once, relative to the chord they start on, and adapted note by note to the chord sounding under
 * each note (the lo-fi set's Dm9 | G13 | Cmaj9 | Am9 loop). Times are in sixteenth "steps"
 * (16 per bar); phrase definitions use beats for readability.
 */
import { BARS, PROGRESSION, SCALE_PCS, chordAt, isAvoid, mod, onBeat, type Chord } from '../lofi/harmony';

export type Bank = 'chords' | 'melody';
export const KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k'] as const;

/** Voice tokens for chord phrases: 0–3 = the four-note voicing (low → high), R = root below, T = a high color note. */
export type VoiceToken = 0 | 1 | 2 | 3 | 'R' | 'T';

export interface ChordHit {
  at: number; // beats from phrase start
  dur: number; // beats
  voices: VoiceToken[];
  vel: number;
  /** Seconds between successive voices (a rolled, strummed attack). Order follows `voices`. */
  roll?: number;
  /** Anticipation: take the harmony from an eighth later (lands the next chord early, a lo-fi staple). */
  ahead?: boolean;
}

export interface MelodyNote {
  at: number; // beats
  dur: number; // beats
  /** Scale steps above the phrase anchor (the starting chord's root). */
  deg: number;
  vel: number;
  /** Must land on a core chord tone (root, 3rd, 5th, 7th) of the chord under it. */
  land?: boolean;
  /** Must land on a "home" note (C, E or A) that is also in the chord: the resolving feel. */
  home?: boolean;
}

interface PhraseBase {
  key: (typeof KEYS)[number];
  name: string;
  bars: 1 | 2;
}
export interface ChordPhrase extends PhraseBase {
  bank: 'chords';
  hits: ChordHit[];
}
export interface MelodyPhrase extends PhraseBase {
  bank: 'melody';
  notes: MelodyNote[];
}
export type Phrase = ChordPhrase | MelodyPhrase;

// ───────────────────────── Harmony for the phrase voices ─────────────────────────

/** Electric-piano voicings per chord (index matches PROGRESSION), with smooth voice leading. */
export const KEYS_VOICING: { voicing: [number, number, number, number]; root: number }[] = [
  { voicing: [60, 64, 65, 69], root: 50 }, // Dm9:   C E F A  over D
  { voicing: [59, 64, 65, 69], root: 55 }, // G13:   B E F A  over G
  { voicing: [59, 62, 64, 67], root: 48 }, // Cmaj9: B D E G  over C
  { voicing: [60, 64, 67, 71], root: 57 }, // Am9:   C E G B  over A
];

const chordIndex = (bar: number) => mod(Math.floor(bar), BARS);

/**
 * The harmony a phrase bank follows. Every style shares the C major / A minor scale; a style
 * supplies its own chord loop, phrase-voice voicings and swing. Default: the lo-fi loop.
 */
export interface PhraseHarmony {
  chordAt(bar: number): Chord;
  voicing(bar: number): { voicing: [number, number, number, number]; root: number };
  /** Off-beat eighth delay in steps (0 = straight). */
  swing: number;
}

export function voiceMidi(token: VoiceToken, bar: number, h: PhraseHarmony = LOFI_HARMONY): number {
  const v = h.voicing(bar);
  if (token === 'R') return v.root;
  if (token === 'T') return v.voicing[1] + 12;
  return v.voicing[token];
}

/** Scale index → MIDI (C major / A minor; index 0 = C4). */
export const midiOf = (i: number) => 60 + 12 * Math.floor(i / 7) + SCALE_PCS[mod(i, 7)];
const pcOf = (i: number) => SCALE_PCS[mod(i, 7)];

/** The scale index of the chord's root, placed in F4..E5 so melodies sit above the chord voicings. */
export function anchorIndex(chord: Chord): number {
  let i = SCALE_PCS.indexOf(chord.root);
  while (midiOf(i) < 65) i += 7;
  return i;
}

export const HOME_PCS = [0, 4, 9]; // C, E, A
const coreTones = (c: Chord) => c.tones.slice(0, 4);

/** Lazy lo-fi swing: off-beat eighths land a third of a sixteenth late (matches the drums). */
export const SWING = 0.33;
export const swing = (step: number, amount = SWING) => (Number.isInteger(step) && mod(step, 4) === 2 ? step + amount : step);

export const LOFI_HARMONY: PhraseHarmony = { chordAt, voicing: (bar) => KEYS_VOICING[chordIndex(bar)], swing: SWING };

// ───────────────────────── Realizing a phrase at a position ─────────────────────────

export interface RealNote {
  /** Absolute transport step (swung). */
  step: number;
  midi: number;
  /** Length in steps. */
  dur: number;
  vel: number;
  /** Extra delay in seconds (rolled chords). */
  delay: number;
  /** The bar whose chord this note follows. */
  bar: number;
}

/**
 * Chord phrase → notes. A hit never rings into a chord it doesn't belong to: at the bar line it
 * is re-voiced to the new chord (softer), or cut if less than a beat remains.
 */
export function realizeChord(p: ChordPhrase, startStep: number, harm: PhraseHarmony = LOFI_HARMONY): RealNote[] {
  const out: RealNote[] = [];
  for (const h of p.hits) {
    const s = startStep + h.at * 4;
    const end = s + h.dur * 4;
    let bar = Math.floor((s + (h.ahead ? 2 : 0)) / 16);
    let from = s;
    let vel = h.vel;
    let first = true;
    while (from < end - 1e-6) {
      const barEnd = (bar + 1) * 16;
      const to = Math.min(end, barEnd);
      if (!first && to - from < 4) break;
      const seen = new Set<number>();
      h.voices.forEach((tok, i) => {
        const midi = voiceMidi(tok, bar, harm);
        if (seen.has(midi)) return;
        seen.add(midi);
        const at = first ? swing(from, harm.swing) : from;
        out.push({ step: at, midi, dur: to - at - (to === barEnd && to < end ? 0.15 : 0), vel, delay: first ? i * (h.roll ?? 0.012) : i * 0.008, bar });
      });
      first = false;
      from = to;
      bar += 1;
      vel *= 0.55;
    }
  }
  return out.sort((a, b) => a.step + a.delay - (b.step + b.delay));
}

/** Melody phrase → notes. Contour comes from the phrase; pitches are fitted to each chord under it. */
export function realizeMelody(p: MelodyPhrase, startStep: number, h: PhraseHarmony = LOFI_HARMONY, shift = 0): RealNote[] {
  const anchor = anchorIndex(h.chordAt(Math.floor(startStep / 16)));
  return p.notes.map((n) => {
    const s = startStep + n.at * 4;
    const bar = Math.floor(s / 16);
    const chord = h.chordAt(bar);
    let idx = anchor + n.deg + shift;
    const strong = n.land || n.home || n.dur >= 1;
    const targets = n.home ? chord.tones.filter((pc) => HOME_PCS.includes(pc)) : n.land ? coreTones(chord) : strong ? chord.tones : null;
    if (targets && !targets.includes(pcOf(idx))) {
      const off = [-1, 1, -2, 2, -3, 3].find((o) => targets.includes(pcOf(idx + o)));
      if (off !== undefined) idx += off;
    } else if (!strong && onBeat(mod(s, 16)) && isAvoid(pcOf(idx), chord)) {
      idx -= 1;
    }
    let midi = midiOf(idx);
    while (midi > 88) midi -= 12;
    // Articulation: short notes detached, long notes connected.
    let dur = n.dur * 4 * (n.dur <= 0.5 ? 0.8 : 0.96);
    const barEnd = (bar + 1) * 16;
    if (s + dur > barEnd + 0.5 && !h.chordAt(bar + 1).tones.includes(mod(midi, 12))) dur = barEnd - s - 0.15;
    const at = swing(s, h.swing);
    return { step: at, midi, dur: dur - (at - s), vel: n.vel, delay: 0, bar };
  });
}

/** `shift` moves a melody's contour by scale steps (chords ignore it); fitting to the chords still applies. */
export const realize = (p: Phrase, startStep: number, h: PhraseHarmony = LOFI_HARMONY, shift = 0) =>
  p.bank === 'chords' ? realizeChord(p, startStep, h) : realizeMelody(p, startStep, h, shift);
export const phraseSteps = (p: Phrase) => p.bars * 16;

/**
 * Where a phrase pressed at `nowStep` starts: the next beat, or the beat just passed if the press
 * was within `graceSteps` of it (so a slightly late press still lands on the beat, not a beat later).
 */
export function startStepFor(nowStep: number, graceSteps: number, unitSteps = 4): number {
  const prev = Math.floor(nowStep / unitSteps) * unitSteps;
  return nowStep - prev <= graceSteps ? prev : prev + unitSteps;
}

/**
 * Where a phrase pressed now should start, and whether to answer instantly with a pickup note.
 * `heardStep` is where the player is in the music (what they hear); `nowStep` is the scheduling
 * clock (ahead by the output latency). The phrase stays on the beat grid: it starts on the beat just
 * heard (within the grace window) or the next beat. If that beat is more than a sixteenth away, its
 * opening note is first sounded softly on the very next sixteenth, so a press is answered at once.
 */
export function planPhraseStart(heardStep: number, nowStep: number, graceSteps: number): { anchor: number; pickup: number | null } {
  const beat = Math.floor(heardStep / 4) * 4;
  if (heardStep - beat <= graceSteps) return { anchor: beat, pickup: null };
  const anchor = beat + 4;
  const pickup = Math.ceil(nowStep + 1e-6);
  return { anchor, pickup: pickup <= anchor - 1 ? pickup : null };
}

// ───────────────────────── The library (provisional, pending listening) ─────────────────────────

const all = (roll = 0.018): Pick<ChordHit, 'voices' | 'roll'> => ({ voices: [0, 1, 2, 3], roll });

export const CHORD_PHRASES: ChordPhrase[] = [
  { key: 'a', bank: 'chords', name: 'Bloom', bars: 1, hits: [{ at: 0, dur: 3.75, vel: 0.6, ...all(0.02) }] },
  {
    key: 's',
    bank: 'chords',
    name: 'Lazy Strum',
    bars: 1,
    hits: [
      { at: 0, dur: 1.4, voices: ['R', 0, 1, 2, 3], vel: 0.62, roll: 0.045 },
      { at: 1.5, dur: 0.45, voices: [1, 2, 3], vel: 0.42, roll: 0.02 },
      { at: 2.5, dur: 1.4, vel: 0.5, ...all(0.03) },
    ],
  },
  {
    key: 'd',
    bank: 'chords',
    name: 'Pulse',
    bars: 1,
    hits: [
      { at: 0, dur: 0.4, vel: 0.66, ...all(0.006) },
      { at: 0.75, dur: 0.2, voices: [1, 2, 3], vel: 0.38, roll: 0.004 },
      { at: 1.5, dur: 0.4, vel: 0.55, ...all(0.006) },
      { at: 2.5, dur: 0.4, vel: 0.6, ...all(0.006) },
      { at: 3.5, dur: 0.45, voices: [1, 2, 3], vel: 0.45, roll: 0.006 },
    ],
  },
  {
    key: 'f',
    bank: 'chords',
    name: 'Lean In',
    bars: 2,
    hits: [
      { at: 0, dur: 3.4, vel: 0.58, ...all(0.02) },
      { at: 3.5, dur: 4.4, voices: ['R', 0, 1, 2, 3], vel: 0.62, roll: 0.03, ahead: true },
    ],
  },
  {
    key: 'g',
    bank: 'chords',
    name: 'Climb',
    bars: 1,
    hits: (['R', 0, 1, 2, 3, 'T'] as VoiceToken[]).map((v, i) => ({ at: i * 0.5, dur: 4 - i * 0.5, voices: [v], vel: 0.48 + i * 0.03 })),
  },
  {
    key: 'h',
    bank: 'chords',
    name: 'Ripple',
    bars: 2,
    hits: [
      ...([0, 2, 1, 3, 2, 'T', 3, 2, 'T', 3, 2, 1] as VoiceToken[]).map((v, i) => ({ at: i * 0.5, dur: 0.45, voices: [v], vel: i % 2 ? 0.38 : 0.5 })),
      { at: 6, dur: 2, vel: 0.5, ...all(0.025) },
    ],
  },
  {
    key: 'j',
    bank: 'chords',
    name: 'Deep Swell',
    bars: 2,
    hits: [
      { at: 0, dur: 4, voices: ['R', 0, 1, 2, 3, 'T'], vel: 0.55, roll: 0.07 },
      { at: 4, dur: 3.8, voices: ['R', 0, 1, 2, 3, 'T'], vel: 0.5, roll: 0.07 },
    ],
  },
  {
    key: 'k',
    bank: 'chords',
    name: 'Settle',
    bars: 2,
    hits: [
      { at: 0, dur: 1.5, vel: 0.55, ...all(0.015) },
      { at: 1.5, dur: 0.5, voices: [2, 3], vel: 0.35 },
      { at: 2, dur: 2, voices: [1, 2], vel: 0.45, roll: 0.02 },
      { at: 4, dur: 4, voices: [3, 2, 1, 0, 'R'], vel: 0.5, roll: 0.09 },
    ],
  },
];

const m = (at: number, dur: number, deg: number, vel: number, extra: Partial<MelodyNote> = {}): MelodyNote => ({ at, dur, deg, vel, ...extra });
const LAND = { land: true };

export const MELODY_PHRASES: MelodyPhrase[] = [
  { key: 'a', bank: 'melody', name: 'Sigh', bars: 1, notes: [m(0, 1.25, 4, 0.68), m(1.5, 0.5, 3, 0.5), m(2, 1.75, 2, 0.62, LAND)] },
  {
    key: 's',
    bank: 'melody',
    name: 'Rise',
    bars: 1,
    notes: [m(0, 0.5, 0, 0.5), m(0.5, 0.5, 1, 0.55), m(1, 0.5, 2, 0.6), m(1.5, 0.5, 4, 0.66), m(2.5, 0.5, 5, 0.7), m(3, 1, 7, 0.78, LAND)],
  },
  {
    key: 'd',
    bank: 'melody',
    name: 'Skip',
    bars: 1,
    notes: [m(0, 0.25, 4, 0.7), m(0.75, 0.25, 4, 0.5), m(1.5, 0.5, 5, 0.62), m(2, 0.25, 4, 0.55), m(2.75, 0.25, 2, 0.5), m(3, 0.75, 4, 0.68, LAND)],
  },
  {
    key: 'f',
    bank: 'melody',
    name: 'Answer',
    bars: 2,
    notes: [m(0.5, 0.5, 2, 0.55), m(1, 1, 4, 0.68), m(2, 0.5, 3, 0.5), m(2.5, 1.5, 2, 0.6, LAND), m(4.5, 0.5, 1, 0.5), m(5, 0.5, 2, 0.56), m(5.5, 2, 0, 0.62, LAND)],
  },
  {
    key: 'g',
    bank: 'melody',
    name: 'Fall',
    bars: 1,
    notes: [m(0, 0.75, 7, 0.7), m(0.75, 0.25, 6, 0.5), m(1, 0.5, 4, 0.62), m(1.5, 0.5, 2, 0.55), m(2, 0.5, 3, 0.58), m(2.5, 0.5, 1, 0.52), m(3, 1, 0, 0.6, LAND)],
  },
  {
    key: 'h',
    bank: 'melody',
    name: 'Flourish',
    bars: 1,
    notes: [
      m(0, 0.25, 4, 0.66),
      m(0.25, 0.25, 5, 0.5),
      m(0.5, 0.25, 4, 0.5),
      m(0.75, 0.25, 3, 0.48),
      m(1, 1, 4, 0.64, LAND),
      m(2.5, 0.25, 6, 0.52),
      m(2.75, 0.25, 5, 0.5),
      m(3, 1, 4, 0.62, LAND),
    ],
  },
  {
    key: 'j',
    bank: 'melody',
    name: 'Soar',
    bars: 2,
    notes: [m(0, 1.5, 4, 0.66, LAND), m(1.5, 0.5, 5, 0.56), m(2, 2, 7, 0.74, LAND), m(4, 0.5, 6, 0.58), m(4.5, 0.5, 5, 0.55), m(5, 2.5, 4, 0.62, LAND)],
  },
  {
    key: 'k',
    bank: 'melody',
    name: 'Home',
    bars: 2,
    notes: [m(0, 0.5, 4, 0.62), m(0.5, 0.5, 3, 0.55), m(1, 1, 2, 0.6), m(2.5, 0.5, 1, 0.5), m(3, 0.5, 2, 0.55), m(3.5, 0.5, 1, 0.5), m(4, 3, 0, 0.6, { home: true })],
  },
];

export const PHRASES: Record<Bank, Phrase[]> = { chords: CHORD_PHRASES, melody: MELODY_PHRASES };
export { PROGRESSION };
