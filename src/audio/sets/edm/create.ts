/**
 * Creation-first experiment (?create): the rules for playing, keeping and looping the player's
 * own 2-bar Melody and Bass over the melodic house backing. Pure, no Tone.js.
 *
 * Reuses the tested capture and polish rules from the phrase experiment (`hybrid-dark/phrase.ts`).
 *
 * A take stores what was played as (pad, step) pairs, never pitches. Each note's pitch is worked
 * out when it sounds, from the chord under it, so both loops stay in tune over all four chords.
 *
 * The book always listens: every note played is remembered for a few bars; Keep takes the last two
 * bars as a phrase. No recording mode, no count-in; a wrong note costs nothing (keep playing, or
 * undo it from the kept phrase).
 */
import { noteLengths } from '../hybrid-dark/foundation';
import { EARLY_TOLERANCE, PADS, STEPS_PER_BAR, captureNotes, notesInLoopBar, polish, type PhraseNote } from '../hybrid-dark/phrase';
import { PAD_MIDI, isAvoid, mod, onBeat } from '../lofi/harmony';
import { chordAt } from './music';

export type { PhraseNote };
export type Part = 'melody' | 'bass';
export const PARTS: Part[] = ['melody', 'bass'];
export const TAKE_BARS = 2;
export const TAKE_STEPS = TAKE_BARS * STEPS_PER_BAR;
/** How long a note rings (sixteenths), live and in the loop alike, so a loop sounds as it was played. */
export const RINGS: Record<Part, number> = { melody: 3, bass: 4 };
/** Kept for the melody-only callers. */
export const RING = RINGS.melody;
/** The resolved last note of a shaped melody may ring this long (sixteenths). */
export const RESOLVED_RING = 6;
/** Home row, low to high. */
export const NOTE_KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k'] as const;
const clampPad = (pad: number) => Math.max(0, Math.min(PADS - 1, Math.round(pad)));

/**
 * Bass keys follow the chord: low to high, the fifth below, the root, the ninth, the third, the fifth,
 * the chord's colour note (its 7th, or the 6th over G), the octave and the tenth. Every key fits every
 * chord; the player chooses the rhythm and the shape of the line.
 */
export function bassNote(pad: number, bar: number): number {
  const c = chordAt(bar);
  const iv = (pc: number) => mod(pc - c.root, 12);
  const third = iv(c.tones[1]);
  const fifth = iv(c.tones[2]);
  const colour = [c.tones[3], c.tones[4]].map(iv).find((i) => i > 7 && i < 12) ?? 10;
  const steps = [fifth - 12, 0, 2, third, fifth, colour, 12, 12 + third];
  return c.bassRoot + steps[clampPad(pad)];
}

/**
 * The pitch pad `pad` of `part` sounds at `bar`, `stepInBar`. Melody: A minor pentatonic from A4
 * (A C D E G, all in the key), lowered a semitone on a beat when it would clash with the chord
 * (only C over G). Bass: follows the chord (see `bassNote`).
 */
export function partNote(part: Part, pad: number, bar: number, stepInBar: number): number {
  if (part === 'bass') return bassNote(pad, bar);
  const midi = PAD_MIDI[clampPad(pad)] + 12;
  return onBeat(stepInBar) && isAvoid(mod(midi, 12), chordAt(bar)) ? midi - 1 : midi;
}
export const createNote = (pad: number, bar: number, stepInBar: number) => partNote('melody', pad, bar, stepInBar);

/** The nearest note of the chord at `bar` to `midi` (within a major third; ties go down). For a phrase's resolved ending. */
export function resolveNote(midi: number, bar: number): number {
  const tones = chordAt(bar).tones.slice(0, 4);
  for (let d = 0; d <= 4; d++) {
    if (tones.includes(mod(midi - d, 12))) return midi - d;
    if (tones.includes(mod(midi + d, 12))) return midi + d;
  }
  return midi;
}

export interface Take {
  /** As played (presses sorted, double triggers merged). */
  original: PhraseNote[];
  /** Gently tightened (same notes, same order). */
  polished: PhraseNote[];
  /** Transport bar where the take's first bar falls. */
  startBar: number;
}

/** A take as it loops: its notes, how long each rings, where it starts, and which note (if any) resolves. */
export interface Loop {
  notes: PhraseNote[];
  rings: number[];
  startBar: number;
  /** Index of the note that settles onto the chord (the shaped melody's ending), if any. */
  resolve?: number;
}

export const loopOf = (notes: PhraseNote[], startBar: number, part: Part = 'melody', resolve?: number): Loop => ({
  notes,
  rings: noteLengths(notes, TAKE_STEPS).map((l, i) => Math.min(i === resolve ? RESOLVED_RING : RINGS[part], l)),
  startBar,
  resolve,
});

/** The take from raw presses (steps from the phrase start), or null if nothing was played. */
export function finishTake(raw: PhraseNote[], startBar: number): Take | null {
  const original = captureNotes(raw, TAKE_STEPS);
  if (!original.length) return null;
  return { original, polished: polish(original, TAKE_STEPS), startBar };
}

/** What has been played so far, as played (for display). */
export const asPlayed = (raw: PhraseNote[]) => captureNotes(raw, TAKE_STEPS);

/**
 * Phrase shape (the "Shaped" version): a one-bar idea is answered by itself, so the two bars repeat
 * it; a melody's last note settles onto the chord it ends on. The notes, their order and their
 * rhythm are the player's; nothing is invented.
 */
export function shape(notes: PhraseNote[], part: Part): { notes: PhraseNote[]; resolve?: number } {
  if (!notes.length) return { notes };
  const first = notes.filter((n) => n.step < STEPS_PER_BAR);
  const second = notes.filter((n) => n.step >= STEPS_PER_BAR);
  let out = notes;
  if (!second.length) out = [...first, ...first.map((n) => ({ ...n, step: n.step + STEPS_PER_BAR }))];
  else if (!first.length) out = [...second.map((n) => ({ ...n, step: n.step - STEPS_PER_BAR })), ...second];
  out = [...out].sort((a, b) => a.step - b.step);
  return { notes: out, resolve: part === 'melody' ? out.length - 1 : undefined };
}

/** Undo: the take without its last note (null if that was the only one). */
export function withoutLastNote(take: Take): Take | null {
  if (take.original.length <= 1) return null;
  let last = 0;
  take.original.forEach((n, i) => {
    if (n.step >= take.original[last].step) last = i;
  });
  const original = take.original.filter((_, i) => i !== last);
  return { original, polished: polish(original, TAKE_STEPS), startBar: take.startBar };
}

/** Notes of `loop` sounding in Transport bar `bar`: offset from the downbeat and ring, in sixteenths. */
export function loopNotesAt(loop: Loop, bar: number): { index: number; pad: number; offset: number; ring: number }[] {
  return notesInLoopBar(loop.notes, bar - loop.startBar, TAKE_BARS).map((n) => ({ ...n, ring: loop.rings[n.index] }));
}

/** Where the loop is (0–1) at Transport position `steps` (sixteenths). */
export const loopPosition = (loop: { startBar: number }, steps: number) => mod(steps - loop.startBar * STEPS_PER_BAR, TAKE_STEPS) / TAKE_STEPS;

// ───────────────────────── the book always listens ─────────────────────────

/** A note as it was played: its key and when it was heard (absolute Transport sixteenths). */
export interface Played {
  pad: number;
  step: number;
}
/** How long the book remembers: notes older than this (bars) are not offered for keeping. */
export const LISTEN_BARS = 4;

/** Forget what is older than the listening window (keeps the buffer small). */
export const recentPlayed = (played: Played[], nowStep: number) => played.filter((p) => p.step > nowStep - LISTEN_BARS * STEPS_PER_BAR - TAKE_STEPS);

/**
 * What Keep would take now: the two bars ending at the bar line after the last note played, as a
 * phrase (steps from its start). Null if nothing was played recently. A note in the last sixteenth
 * belongs to the phrase's downbeat, as when recording.
 */
export function keepWindow(played: Played[], nowStep: number): { startBar: number; raw: PhraseNote[] } | null {
  if (!played.length) return null;
  const last = Math.max(...played.map((p) => p.step));
  if (nowStep - last > LISTEN_BARS * STEPS_PER_BAR) return null;
  const end = (Math.floor(last / STEPS_PER_BAR) + 1) * STEPS_PER_BAR;
  const start = end - TAKE_STEPS;
  const raw = played
    .filter((p) => p.step >= start - EARLY_TOLERANCE && p.step < end)
    .map((p) => {
      const s = p.step - start;
      return { pad: p.pad, step: s >= TAKE_STEPS - EARLY_TOLERANCE ? s - TAKE_STEPS : s };
    });
  return raw.length ? { startBar: start / STEPS_PER_BAR, raw } : null;
}

// ───────────────────────── the song: one Melody and one Bass loop ─────────────────────────

export interface Layer {
  take: Take | null;
  /** 'polished' = Shaped (timing and phrase shape); 'original' = as played. */
  version: 'polished' | 'original';
  muted: boolean;
}
export type Song = Record<Part, Layer>;
export const EMPTY_SONG: Song = {
  melody: { take: null, version: 'polished', muted: false },
  bass: { take: null, version: 'polished', muted: false },
};

/** A kept phrase for `part`. An empty take (null) keeps what was there; the other part is never touched. */
export const withTake = (song: Song, part: Part, take: Take | null): Song => (take ? { ...song, [part]: { ...song[part], take } } : song);
/** Undo removed the last note of a one-note take: the layer is empty again. */
export const withoutTake = (song: Song, part: Part): Song => ({ ...song, [part]: { ...song[part], take: null } });
export const withVersion = (song: Song, part: Part, version: Layer['version']): Song => ({ ...song, [part]: { ...song[part], version } });
export const withMuted = (song: Song, part: Part, muted: boolean): Song => ({ ...song, [part]: { ...song[part], muted } });

/** The notes a layer plays (shaped, or as played), or null if nothing is kept. */
export const layerNotes = (l: Layer, part: Part = 'melody') => {
  if (!l.take) return null;
  return l.version === 'polished' ? shape(l.take.polished, part).notes : l.take.original;
};
export const layerLoop = (l: Layer, part: Part): Loop | null => {
  if (!l.take) return null;
  if (l.version === 'original') return loopOf(l.take.original, l.take.startBar, part);
  const s = shape(l.take.polished, part);
  return loopOf(s.notes, l.take.startBar, part, s.resolve);
};

/** The next useful thing to do (guidance only; nothing is locked). */
export type Step = 'melody' | 'add-bass' | 'bass' | 'song';
export function nextStep(song: Song, instrument: Part): Step {
  if (song.melody.take && song.bass.take) return 'song';
  if (instrument === 'bass') return song.bass.take ? 'song' : 'bass';
  return song.melody.take ? 'add-bass' : 'melody';
}
