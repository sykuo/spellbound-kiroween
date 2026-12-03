/**
 * Pure bookkeeping for the living page's Marks and pulses (no React, Tone or canvas).
 * A Mark is the picture of one melody note: its key circle and its angle on the page.
 */
import { TAKE } from '../../audio/slice/music';

/** Records older than this (seconds behind the heard time) are dropped unlit. */
export const STALE_WINDOW = 0.5;
/** The pending queue never holds more than this many records. */
export const MAX_PENDING = 400;
/** Kick, clap and snare pulses end within this many seconds of being heard. */
export const PULSE_LIFE = 0.38;
/** A pulse is alive while its age is below this (seconds). */
export const PULSE_MAX_AGE = 0.4;

/** Add new records, keep time order, and keep only the newest `max` (the oldest are discarded). */
export function enqueue<T extends { t: number }>(pending: readonly T[], incoming: readonly T[], max = MAX_PENDING): T[] {
  const all = [...pending, ...incoming].sort((a, b) => a.t - b.t);
  return all.length > max ? all.slice(all.length - max) : all;
}

/**
 * Split off the records now due (audio time <= heard time), in time order. Each carries its age in seconds;
 * those older than the stale window are dropped. The rest stay pending.
 */
export function takeDue<T extends { t: number }>(pending: readonly T[], tHeard: number, stale = STALE_WINDOW): { due: { rec: T; age: number }[]; rest: T[] } {
  const sorted = [...pending].sort((a, b) => a.t - b.t);
  const due: { rec: T; age: number }[] = [];
  let i = 0;
  for (; i < sorted.length && sorted[i].t <= tHeard; i++) {
    const age = tHeard - sorted[i].t;
    if (age < stale) due.push({ rec: sorted[i], age });
  }
  return { due, rest: sorted.slice(i) };
}

export interface Mark {
  key: number;
  pos: number;
  len: number;
  /** Radians on the page: the start of the phrase is straight up. */
  angle: number;
}

/** The Mark for a melody note. It depends only on the note, so a Replacement changes the Mark. */
export function markOf(n: { key: number; pos: number; len: number }): Mark {
  return { key: n.key, pos: n.pos, len: n.len, angle: -Math.PI / 2 + (2 * Math.PI * n.pos) / TAKE };
}

/** One Mark per melody note, in note order. */
export const marksOf = (notes: readonly { key: number; pos: number; len: number }[]): Mark[] => notes.map(markOf);

/** A pulse starts at its record's audio time; this is its age at the heard time (never negative). */
export const pulseAge = (recordT: number, tHeard: number): number => Math.max(0, tHeard - recordT);
/** A pulse is alive while younger than PULSE_MAX_AGE. */
export const pulseAlive = (age: number): boolean => age >= 0 && age < PULSE_MAX_AGE;
