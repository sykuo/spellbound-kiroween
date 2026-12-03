/**
 * Display timing for the live experience (pure, no Tone.js). Music is scheduled slightly ahead of
 * what is heard (the scheduling look-ahead plus the device's output latency), so everything shown on
 * screen is judged against the *heard* time: a part is only shown as joined once it is audible.
 */

/** The audio time currently coming out of the speakers. */
export function heardTime(currentTime: number, outputLatency: number, baseLatency: number): number {
  const lat = outputLatency > 0 ? outputLatency : baseLatency > 0 ? baseLatency : 0;
  return currentTime - Math.min(0.3, lat);
}

/** 0 at `start`, 1 at `at` (clamped); used for pending summons and the build. */
export function progress(start: number, at: number, now: number): number {
  if (at <= start) return now >= at ? 1 : 0;
  return Math.max(0, Math.min(1, (now - start) / (at - start)));
}

/** Whole beats left until `at` (at least 1 while it is still ahead; 0 once it has arrived). */
export function beatsUntil(at: number, now: number, beatSeconds: number): number {
  if (now >= at) return 0;
  return Math.max(1, Math.ceil((at - now) / beatSeconds - 0.05));
}

export type PartPhase = 'idle' | 'joining' | 'on' | 'leaving';

export interface PendingChange {
  start: number; // audio time of the press
  at: number; // audio time it lands
  id: string; // the part joining (or leaving)
  leaving: boolean;
  prev?: string; // the part being swapped out
}

/**
 * How a part should be shown right now, given the target state (what will play once queued
 * changes land), the pending change for its role, and the heard time.
 */
export function partPhase(id: string, targetOn: boolean, pend: PendingChange | undefined, now: number): PartPhase {
  if (pend && now < pend.at) {
    if (!pend.leaving && pend.id === id) return 'joining';
    if ((pend.leaving && pend.id === id) || pend.prev === id) return 'leaving'; // still sounding until it lands
  }
  return targetOn ? 'on' : 'idle';
}
