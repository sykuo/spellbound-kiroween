/**
 * Looping parts for the performance slice (?perform). Pure, no Tone.js.
 * A looping part is a composed phrase repeated on its own cycle, aligned to absolute bars
 * (a 2-bar part always restarts on an even bar), and re-fitted to the chords every time round.
 */
import { mod } from '../lofi/harmony';
import { realize, type MelodyPhrase, type Phrase, type PhraseHarmony, type RealNote } from '../lofi-keys/phrases';
import { EDM_CHORDS, EDM_HARMONY, EDM_MELODIES } from './music';

/**
 * The notes a looping part plays in transport bar `bar` (steps are absolute).
 * `entryBar` is where the part's cycle began, so a 2-bar part that joins on any bar still starts
 * from its beginning. Pitches always follow the chord of the real bar they sound in.
 */
export function loopNotesInBar(p: Phrase, bar: number, h: PhraseHarmony = EDM_HARMONY, entryBar = 0): RealNote[] {
  const cycleStart = bar - mod(bar - entryBar, p.bars);
  return realize(p, cycleStart * 16, h).filter((n) => n.step >= bar * 16 && n.step < (bar + 1) * 16);
}

const byName = <T extends Phrase>(list: T[], name: string) => list.find((p) => p.name === name)!;

/** Hook then Answer: a 2-bar call and response. */
const hook = byName(EDM_MELODIES, 'Hook');
const answer = byName(EDM_MELODIES, 'Answer');
export const HOOK_LOOP: MelodyPhrase = {
  key: 'j' as never,
  bank: 'melody',
  name: 'Hook',
  bars: 2,
  notes: [...hook.notes, ...answer.notes.map((n) => ({ ...n, at: n.at + 4 }))],
};
export const CLIMB_LOOP: MelodyPhrase = { ...byName(EDM_MELODIES, 'Climb'), key: 'k' as never };

export const STABS_LOOP = byName(EDM_CHORDS, 'Offbeat Stabs');
export const SPARKLE_LOOP = byName(EDM_CHORDS, 'Sparkle Arp');
export const BOUNCE_LOOP = byName(EDM_CHORDS, 'Bounce');

/** One-shot flourishes (played over the loops, not looped). */
export const BIG_CHORD = byName(EDM_CHORDS, 'Big Chord');
export const HOME = byName(EDM_MELODIES, 'Home');
