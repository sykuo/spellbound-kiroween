import { describe, expect, it } from 'vitest';
import {
  BAR_SAMPLES,
  BAR_SEC,
  CHORD_BED_SEC,
  FRAG_SEC,
  ORIGINAL,
  RIFF_SEC,
  assign,
  changedSlots,
  describe as describeRiff,
  fragmentOffset,
  fragmentPeaks,
  isOriginal,
  plan,
  position,
  swap,
} from './riff';

describe('riff timing', () => {
  it('a bar at 140 BPM is a whole number of samples, so cuts land exactly on bar lines', () => {
    expect(BAR_SAMPLES).toBe(75600);
    expect(BAR_SEC).toBeCloseTo(1.7142857, 6);
  });
  it('fragments are two bars and start on bar lines', () => {
    expect(FRAG_SEC).toBeCloseTo(2 * BAR_SEC, 9);
    [0, 1, 2, 3].forEach((f) => expect((fragmentOffset(f) * 44100) % BAR_SAMPLES).toBeCloseTo(0, 6));
    expect(fragmentOffset(3) + FRAG_SEC).toBeCloseTo(8 * BAR_SEC, 9);
  });
  it('the chord bed lasts exactly two turns of the riff, so both stay aligned', () => {
    expect(CHORD_BED_SEC).toBeCloseTo(2 * RIFF_SEC, 9);
  });
  it('position finds the slot and how far through it the music is', () => {
    expect(position(0)).toEqual({ k: 0, slot: 0, through: 0 });
    expect(position(FRAG_SEC * 5.5).slot).toBe(1);
    expect(position(FRAG_SEC * 5.5).through).toBeCloseTo(0.5);
    expect(position(FRAG_SEC * 4).slot).toBe(0);
  });
  it('consecutive fragments butt together: no gap and no overlap between slots', () => {
    const mine = assign(ORIGINAL, 1, 0);
    for (let k = 0; k < 8; k++) {
      const a = plan(k, 'mine', mine);
      const b = plan(k + 1, 'mine', mine);
      expect(a.at + a.duration).toBeCloseTo(b.at, 9);
    }
  });
});

describe('arranging', () => {
  it('Original plays A B C D regardless of the user’s arrangement', () => {
    const mine = swap(assign(ORIGINAL, 1, 0), 2, 3);
    expect([0, 1, 2, 3].map((k) => plan(k, 'original', mine).frag)).toEqual([0, 1, 2, 3]);
    expect([0, 1, 2, 3].map((k) => plan(k, 'mine', mine).frag)).toEqual([0, 0, 3, 2]);
  });
  it('repeating one fragment and swapping two others makes a different riff, and marks only those slots changed', () => {
    const mine = swap(assign(ORIGINAL, 1, 0), 2, 3);
    expect(describeRiff(mine)).toBe('A A D C');
    expect(changedSlots(mine)).toEqual([false, true, true, true]);
    expect(isOriginal(mine)).toBe(false);
  });
  it('assign never mutates and clamps out-of-range input', () => {
    const a = assign(ORIGINAL, 9, -3);
    expect(a).toEqual([0, 1, 2, 0]);
    expect(ORIGINAL).toEqual([0, 1, 2, 3]);
  });
  it('Retry (back to the original order) clears every change', () => {
    expect(changedSlots(ORIGINAL)).toEqual([false, false, false, false]);
    expect(isOriginal([...ORIGINAL] as const)).toBe(true);
  });
  it('a change lands at the next fragment: the plan for a boundary reads the arrangement then', () => {
    let mine = ORIGINAL;
    const before = plan(1, 'mine', mine).frag;
    mine = assign(mine, 1, 3);
    expect(before).toBe(1);
    expect(plan(1, 'mine', mine).frag).toBe(3);
    expect(plan(5, 'mine', mine).offset).toBeCloseTo(fragmentOffset(3));
  });
});

describe('fragment pictures', () => {
  it('peaks are normalised 0–1 and read only the fragment’s own samples', () => {
    const rate = 1000;
    const x = new Float32Array(Math.ceil(8 * BAR_SEC * rate));
    const b0 = Math.round(fragmentOffset(1) * rate);
    for (let i = b0; i < b0 + 50; i++) x[i] = 0.5;
    const p1 = fragmentPeaks(x, rate, 1, 16);
    expect(Math.max(...p1)).toBe(1);
    expect(p1[0]).toBe(1);
    expect(fragmentPeaks(x, rate, 2, 16).every((v) => v === 0)).toBe(true);
  });
});
