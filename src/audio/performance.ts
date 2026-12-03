/**
 * Pure plan for a performance: where each page starts, which section it plays, how it
 * arrives, and when the ending lands. All positions are transport bars. No Tone.js.
 */
import { classifyTransition, pickClimax, type MusicalState, type TransitionKind } from './state';

export const PAGE_BARS = 8;
/** The count-in bar is the last bar of a 16-bar cycle, so page 1 starts on a cycle downbeat. */
export const COUNT_IN_BAR = 15;
/** Ending bar plus ringing tails, in seconds. */
export const ENDING_SECONDS = 6;

export interface PlannedPage {
  index: number;
  startBar: number;
  section: 'A' | 'B';
  /** How this page arrives: 'start' for the first page, otherwise a transition kind. */
  transitionIn: 'start' | TransitionKind;
}

export interface PerformancePlan {
  countInBar: number;
  pages: PlannedPage[];
  climax: number;
  endingBar: number;
  totalSeconds: number;
}

export function planPerformance(pages: MusicalState[], barSeconds: number): PerformancePlan {
  if (pages.length < 2) throw new Error('A performance needs at least two pages');
  const climax = pickClimax(pages);
  const first = COUNT_IN_BAR + 1;
  const planned = pages.map<PlannedPage>((p, i) => ({
    index: i,
    startBar: first + i * PAGE_BARS,
    section: i === climax ? 'B' : 'A',
    transitionIn: i === 0 ? 'start' : classifyTransition(pages[i - 1], p),
  }));
  const endingBar = first + pages.length * PAGE_BARS;
  return {
    countInBar: COUNT_IN_BAR,
    pages: planned,
    climax,
    endingBar,
    totalSeconds: (endingBar - COUNT_IN_BAR) * barSeconds + ENDING_SECONDS,
  };
}

/** Which part of the performance a bar offset (from the count-in) falls in. */
export function phaseAt(plan: PerformancePlan, barsSinceCountIn: number): { phase: 'countIn' | 'page' | 'ending'; page: number; fraction: number } {
  const bar = plan.countInBar + barsSinceCountIn;
  if (bar < plan.pages[0].startBar) return { phase: 'countIn', page: -1, fraction: barsSinceCountIn };
  if (bar >= plan.endingBar) return { phase: 'ending', page: plan.pages.length - 1, fraction: 1 };
  const i = Math.floor((bar - plan.pages[0].startBar) / PAGE_BARS);
  return { phase: 'page', page: i, fraction: (bar - plan.pages[i].startBar) / PAGE_BARS };
}
