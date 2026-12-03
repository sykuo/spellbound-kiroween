/**
 * The live phrase keys for the main experience (pure, no Tone.js): the existing 4+4 melodic-house
 * phrases from Magic Keys, on keys 1–4 (chords) and 5–8 (melody). Names are chosen so they read as
 * things you *play*, distinct from the looping parts' names.
 */
import type { Bank, Phrase } from '../lofi-keys/phrases';
import { EDM_CHORDS, EDM_MELODIES } from './music';

export interface PlayKey {
  key: string;
  bank: Bank;
  name: string;
  phrase: Phrase;
}

const pick = (list: Phrase[], name: string) => {
  const p = list.find((x) => x.name === name);
  if (!p) throw new Error(`Unknown phrase ${name}`);
  return p;
};

export const PLAY_KEYS: PlayKey[] = [
  { key: '1', bank: 'chords', name: 'Swell', phrase: pick(EDM_CHORDS, 'Big Chord') },
  { key: '2', bank: 'chords', name: 'Stab', phrase: pick(EDM_CHORDS, 'Offbeat Stabs') },
  { key: '3', bank: 'chords', name: 'Skip', phrase: pick(EDM_CHORDS, 'Bounce') },
  { key: '4', bank: 'chords', name: 'Shimmer', phrase: pick(EDM_CHORDS, 'Sparkle Arp') },
  { key: '5', bank: 'melody', name: 'Call', phrase: pick(EDM_MELODIES, 'Hook') },
  { key: '6', bank: 'melody', name: 'Answer', phrase: pick(EDM_MELODIES, 'Answer') },
  { key: '7', bank: 'melody', name: 'Rise', phrase: pick(EDM_MELODIES, 'Climb') },
  { key: '8', bank: 'melody', name: 'Home', phrase: pick(EDM_MELODIES, 'Home') },
];

/** The phrase banks keyed for the phrase player. */
export function playPhrases(): Record<Bank, Phrase[]> {
  const of = (bank: Bank) => PLAY_KEYS.filter((k) => k.bank === bank).map((k) => ({ ...k.phrase, key: k.key as never }));
  return { chords: of('chords'), melody: of('melody') };
}

/** While a played phrase sounds, the matching looping family steps back so the two never pile up. */
export const DUCK = { chords: { role: 'atmosphere', level: 0.25 }, melody: { role: 'melody', level: 0 } } as const;
