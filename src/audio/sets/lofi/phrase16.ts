/**
 * Lo-fi phrase tools (pure). Reuses the ?phrase capture and loop functions unchanged with a
 * 4-bar (64-step) length, and adds a 16th-note Tighten plus derived ring lengths.
 */
import { noteLengths } from '../hybrid-dark/foundation';
import { captureNotes, notesInLoopBar, type PhraseNote } from '../hybrid-dark/phrase';
import { mod } from './harmony';

export { captureNotes, notesInLoopBar };
export type { PhraseNote };

export const PHRASE_BARS = 4;
export const PHRASE_STEPS = 64;

export interface LofiNote extends PhraseNote {
  dur: number; // sixteenths of ring time
}

/** Ring length per note: until the next onset, between one sixteenth and one bar. */
export const withDurations = (notes: PhraseNote[], length = PHRASE_STEPS): LofiNote[] =>
  noteLengths(notes, length).map((dur, i) => ({ ...notes[i], dur }));

/** Tighten: every start moves to the nearest sixteenth; pitch (pad) and order are kept. */
export function snapToSixteenth(notes: PhraseNote[], length = PHRASE_STEPS): PhraseNote[] {
  const snapped = notes
    .map((n) => ({ pad: n.pad, step: mod(Math.round(n.step), length) }))
    .sort((a, b) => a.step - b.step);
  return snapped.filter((n, i) => !snapped.slice(0, i).some((o) => o.pad === n.pad && o.step === n.step));
}
