/**
 * The Seed_Phrase (pure, no Tone.js, no React): the short melodic idea the product route starts from,
 * and the rules that personalize it one note at a time.
 *
 * Over the loop's first two chords, | Aadd9 | E/G# |, in E major. Keys are indices into KEYS
 * (0 E4, 1 F#4, 2 G#4, 3 A4, 4 B4, 5 C#5, 6 D#5, 7 E5). Positions are sixteenth steps from the phrase start.
 */
import type { Chord } from '../signature/score';
import { chordAt, ctx } from './music';
import type { Mood, MotifNote } from './music';

export interface SeedSlot {
  /** Index into SEED_PHRASE.notes. */
  noteIndex: number;
  /** The chord sounding at this slot's position (for the Guide_Marks). */
  chord: Chord;
}
export interface SeedPhrase {
  /** At most two bars (<= 32 steps). */
  notes: MotifNote[];
  /** Three or four indices into `notes` that the user may personalize. */
  slots: number[];
}
/** Keyed by slot index (0 to slots.length - 1), valued by a key index (0–7). Missing means never replaced. */
export type Replacements = Partial<Record<number, number>>;

const n = (key: number, pos: number, len: number, vel = 0.62): MotifNote => ({ key, pos, len, vel });

/**
 * Original to this project (authored for Spellbound, no borrowed tune).
 * Bar 1 (Aadd9), the question: B4 C#5 lift to a held E5, a breath, then C#5 B4 leaning forward, unresolved on B.
 * Bar 2 (E/G#), the answer: G#4 rises through B4 C#5 and settles back B4 G#4 down to a held E4.
 */
export const SEED_PHRASE: SeedPhrase = {
  notes: [
    n(4, 0, 2, 0.55), // B4
    n(5, 2, 2, 0.6), // C#5
    n(7, 4, 6, 0.72), // E5, held (slot)
    // rest: steps 10–11
    n(5, 12, 2, 0.58), // C#5
    n(4, 14, 2, 0.6), // B4, question left open (slot)
    n(2, 16, 4, 0.66), // G#4, the answer begins (slot)
    n(4, 20, 2, 0.58), // B4
    n(5, 22, 2, 0.6), // C#5
    n(4, 24, 2, 0.58), // B4
    n(2, 26, 2, 0.56), // G#4
    n(0, 28, 3, 0.64), // E4, settles home (slot)
  ],
  slots: [2, 4, 5, 10],
};

/**
 * Each grimoire's own example melody (original to this project), for someone who would rather not play. A two-bar
 * phrase repeats over the four-chord loop, so it sounds over chords 1–2 and then 3–4: every note on a beat is a
 * note of the chord under it in both places (it is never eased), and passing notes sit between the beats.
 *   moonlit – the Seed_Phrase: a question that lifts and hangs, an answer that settles home (wistful);
 *   haunted – few, long notes: C#5 held, a brief reach to E5 and back, a cry from E5 sinking to B4 (sorrowful);
 *   radiant – the chord climbing in quick steps to a held E5, then a turn that lifts again at the end (hopeful).
 */
export const EXAMPLE_MELODIES: Record<Mood, MotifNote[]> = {
  moonlit: SEED_PHRASE.notes,
  haunted: [
    n(5, 0, 6, 0.58), // C#5, held: the minor's own note
    n(7, 6, 2, 0.5), // E5, a brief reach
    n(5, 8, 4, 0.55), // C#5, falling back
    // a breath
    n(4, 14, 2, 0.46), // B4, a pickup
    n(7, 16, 6, 0.64), // E5, the cry
    n(5, 22, 2, 0.5), // C#5, sinking
    n(4, 24, 8, 0.55), // B4, left hanging
  ],
  radiant: [
    n(0, 0, 2, 0.55), // E4
    n(2, 2, 2, 0.58), // G#4
    n(4, 4, 2, 0.62), // B4
    n(5, 6, 2, 0.6), // C#5
    n(7, 8, 6, 0.72), // E5, held at the top
    n(4, 14, 2, 0.56), // B4
    n(7, 16, 4, 0.66), // E5
    n(4, 20, 2, 0.58), // B4
    n(5, 22, 2, 0.6), // C#5, a turn
    n(4, 24, 2, 0.58), // B4
    n(7, 26, 5, 0.66), // E5, lifting again
  ],
};
/** A fresh copy of a grimoire's example melody. */
export const exampleMelody = (mood: Mood): MotifNote[] => EXAMPLE_MELODIES[mood].map((x) => ({ ...x }));

/** The chord under a Slot (index into SEED_PHRASE.slots) in the loop's first two bars. */
export function slotChord(slot: number): Chord {
  const note = SEED_PHRASE.notes[SEED_PHRASE.slots[slot]];
  return chordAt(note.pos, ctx(null));
}
/** Every Slot with its note index and chord. */
export const seedSlots = (): SeedSlot[] => SEED_PHRASE.slots.map((noteIndex, i) => ({ noteIndex, chord: slotChord(i) }));

/**
 * The melody for a mode. Original ignores replacements. Mine overrides only each replaced slot's `key`;
 * pos, len and vel always come from the authored note.
 */
export function resolveMelody(mode: 'original' | 'mine', replacements: Replacements): MotifNote[] {
  return SEED_PHRASE.notes.map((note, i) => {
    const slot = SEED_PHRASE.slots.indexOf(i);
    const key = mode === 'mine' && slot >= 0 ? replacements[slot] : undefined;
    return key === undefined ? { ...note } : { ...note, key };
  });
}

/** Moves the Chosen_Note forward (1) or back (-1), wrapping. */
export function cycleSlot(current: number, dir: 1 | -1, slotCount: number): number {
  return (((current + dir) % slotCount) + slotCount) % slotCount;
}
