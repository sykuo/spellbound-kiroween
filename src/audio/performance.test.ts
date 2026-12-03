import { describe, expect, it } from 'vitest';
import type { LayerRole } from './layer';
import { COUNT_IN_BAR, PAGE_BARS, phaseAt, planPerformance } from './performance';
import type { MusicalState } from './state';

const BAR = (60 / 88) * 4; // 2.727 s

function st(energy: number, on: LayerRole[]): MusicalState {
  const roles: LayerRole[] = ['atmosphere', 'melody', 'bass', 'percussion'];
  return {
    params: { mood: 'haunted', energy: String(energy) },
    layers: Object.fromEntries(
      roles.map((r) => [r, { active: on.includes(r), variant: 'v', volume: 0.8, muted: false, veil: 0, echo: 0 }]),
    ) as MusicalState['layers'],
  };
}

const awakening = st(0, ['atmosphere', 'melody']);
const summoning = st(1, ['atmosphere', 'melody', 'percussion']);
const ascension = st(2, ['atmosphere', 'melody', 'bass', 'percussion']);
const afterglow = st(0, ['atmosphere', 'melody']);

describe('planPerformance', () => {
  it('lays pages out back to back, 8 bars each, after a one-bar count-in', () => {
    const plan = planPerformance([awakening, summoning, ascension, afterglow], BAR);
    expect(plan.countInBar).toBe(COUNT_IN_BAR);
    expect(plan.pages.map((p) => p.startBar)).toEqual([16, 24, 32, 40]);
    expect(plan.pages[0].startBar % 16).toBe(0); // page 1 begins on a cycle downbeat
    expect(plan.endingBar).toBe(48);
  });

  it('the climax plays section B; the others play A', () => {
    const plan = planPerformance([awakening, summoning, ascension, afterglow], BAR);
    expect(plan.climax).toBe(2);
    expect(plan.pages.map((p) => p.section)).toEqual(['A', 'A', 'B', 'A']);
  });

  it('derives transitions from the change between pages', () => {
    const plan = planPerformance([awakening, summoning, ascension, afterglow], BAR);
    expect(plan.pages.map((p) => p.transitionIn)).toEqual(['start', 'build', 'build', 'breakdown']);
  });

  it('total length: about 74 s for 3 pages and 95 s for 4', () => {
    const three = planPerformance([awakening, ascension, afterglow], BAR).totalSeconds;
    const four = planPerformance([awakening, summoning, ascension, afterglow], BAR).totalSeconds;
    expect(three).toBeGreaterThan(72);
    expect(three).toBeLessThan(76);
    expect(four).toBeGreaterThan(93);
    expect(four).toBeLessThan(98);
  });

  it('needs at least two pages', () => {
    expect(() => planPerformance([awakening], BAR)).toThrow();
  });

  it('phaseAt maps time to count-in, page progress and ending', () => {
    const plan = planPerformance([awakening, ascension], BAR);
    expect(phaseAt(plan, 0.5).phase).toBe('countIn');
    expect(phaseAt(plan, 1)).toEqual({ phase: 'page', page: 0, fraction: 0 });
    expect(phaseAt(plan, 1 + PAGE_BARS + 4)).toEqual({ phase: 'page', page: 1, fraction: 0.5 });
    expect(phaseAt(plan, 1 + 2 * PAGE_BARS).phase).toBe('ending');
  });
});
