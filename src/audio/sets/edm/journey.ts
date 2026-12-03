/**
 * The play-first journey (?play), as pure rules (no Tone.js). Every step is unlocked by something
 * the player does, never by waiting: the first stone press offers a heartbeat, choosing it offers a
 * colour, and so on. Nothing is forced; the player can keep playing and ignore any offer.
 *
 * Also the expression rules that make the *order and timing* of presses matter:
 *   - melody stones answer one another: a melody phrase pressed while (or just after) another plays
 *     continues from the note the last one reached, so sequences become longer, different lines;
 *   - a held stone keeps playing its phrase, and a held melody stone keeps walking onward.
 */
import type { LayerRole } from '../../layer';
import type { MelodyPhrase } from '../lofi-keys/phrases';

export type OfferId = 'beat' | 'colour' | 'voice';
export interface Choice {
  id: string;
  label: string;
  hint: string;
  parts: { role: LayerRole; variant: string }[];
}
export interface Offer {
  id: OfferId;
  title: string;
  /** The slot this fills in the track strip. */
  slot: string;
  choices: [Choice, Choice];
}

export const OFFERS: Record<OfferId, Offer> = {
  beat: {
    id: 'beat',
    title: 'Give it a heartbeat',
    slot: 'Heartbeat',
    choices: [
      { id: 'steady', label: 'Steady', hint: 'a driving beat', parts: [{ role: 'percussion', variant: 'groove' }] },
      {
        id: 'deep',
        label: 'Deep',
        hint: 'beat and bass',
        parts: [
          { role: 'percussion', variant: 'groove' },
          { role: 'bass', variant: 'bass' },
        ],
      },
    ],
  },
  colour: {
    id: 'colour',
    title: 'Give it colour',
    slot: 'Colour',
    choices: [
      { id: 'glow', label: 'Glow', hint: 'a warm wash', parts: [{ role: 'atmosphere', variant: 'wash' }] },
      { id: 'starlight', label: 'Starlight', hint: 'bright, quick chords', parts: [{ role: 'atmosphere', variant: 'sparkle' }] },
    ],
  },
  voice: {
    id: 'voice',
    title: 'Let a voice sing along',
    slot: 'Voice',
    choices: [
      { id: 'hook', label: 'Hook', hint: 'a catchy tune', parts: [{ role: 'melody', variant: 'hook' }] },
      { id: 'climb', label: 'Climb', hint: 'a rising line', parts: [{ role: 'melody', variant: 'climb' }] },
    ],
  },
};
export const ORDER: OfferId[] = ['beat', 'colour', 'voice'];

export interface Journey {
  chordPlays: number;
  melodyPlays: number;
  chosen: Partial<Record<OfferId, string>>;
  transforms: number;
  drops: number;
}
export const START: Journey = { chordPlays: 0, melodyPlays: 0, chosen: {}, transforms: 0, drops: 0 };

/** The melody stones appear once there is a beat to play over, or the player is clearly exploring. */
export const melodyOpen = (j: Journey) => !!j.chosen.beat || j.chordPlays >= 3 || j.melodyPlays > 0;
/** Hold-to-transform appears once there is a backing to transform. */
export const transformsOpen = (j: Journey) => !!j.chosen.beat;
/** Rise is offered once the track has a heartbeat, a colour and a tune (played or chosen). */
export const riseReady = (j: Journey) => !!j.chosen.beat && !!j.chosen.colour && (j.melodyPlays > 0 || !!j.chosen.voice);

/** The one offer shown now (null = none). After the first drop, parts are changed from the track strip instead. */
export function currentOffer(j: Journey): OfferId | null {
  if (j.drops > 0) return null;
  if (!j.chosen.beat) return j.chordPlays + j.melodyPlays >= 1 ? 'beat' : null;
  if (!j.chosen.colour) return 'colour';
  if (!j.chosen.voice && j.melodyPlays >= 2) return 'voice';
  return null;
}

/** One line of guidance: what to try next. */
export function hintFor(j: Journey, rising: boolean, beatsLeft: number): string {
  if (rising) return beatsLeft <= 4 ? `The drop lands in ${beatsLeft}…` : 'Rising… keep playing';
  if (j.drops > 0) return 'It plays on. Keep playing, change a part, or rise again';
  if (j.chordPlays + j.melodyPlays === 0) return 'Touch a stone';
  const offer = currentOffer(j);
  if (offer === 'beat') return 'Keep playing. Choose a heartbeat when you like';
  if (offer === 'colour') return 'Now give it colour';
  if (j.melodyPlays === 0 && melodyOpen(j)) return 'Play a tune on the new stones. Try them one after another';
  if (j.transforms === 0 && transformsOpen(j)) return 'Hold Veil to darken the music, hold Echo to echo what you play';
  if (riseReady(j)) return 'When it feels full, rise';
  if (offer === 'voice') return 'Let a voice sing along, or keep the tune yourself';
  return 'Keep playing. Hold a stone to keep it going';
}

// ───────────────────────── expression ─────────────────────────

/** How long after a melody phrase ends the next one still continues from it (beats). */
export const CONTINUE_BEATS = 2;
/** The register a continued melody can wander through (scale steps from its written place). */
export const SHIFT_MIN = -4;
export const SHIFT_MAX = 5;

/** The scale degree a melody phrase (with `shift`) has reached `beatsIn` beats after it started. */
export function degreeReached(p: MelodyPhrase, shift: number, beatsIn: number): number {
  let deg = p.notes[0].deg;
  for (const n of p.notes) if (n.at <= beatsIn + 1e-6) deg = n.deg;
  return deg + shift;
}

/**
 * The shift for a melody phrase pressed `beatsSincePrevStart` beats after the previous one began
 * (null = no previous phrase): it continues from the note the previous one reached, so its first
 * note lands there; otherwise it starts fresh (0).
 */
export function continueShift(prev: { phrase: MelodyPhrase; shift: number; lengthBeats: number } | null, beatsSincePrevStart: number, next: MelodyPhrase): number {
  if (!prev || beatsSincePrevStart > prev.lengthBeats + CONTINUE_BEATS) return 0;
  const reached = degreeReached(prev.phrase, prev.shift, beatsSincePrevStart);
  return Math.max(SHIFT_MIN, Math.min(SHIFT_MAX, reached - next.notes[0].deg));
}
