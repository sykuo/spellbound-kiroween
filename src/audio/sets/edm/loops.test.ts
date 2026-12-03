import { describe, expect, it } from 'vitest';
import { mod } from '../lofi/harmony';
import { realize } from '../lofi-keys/phrases';
import { BOUNCE_LOOP, CLIMB_LOOP, HOOK_LOOP, SPARKLE_LOOP, STABS_LOOP, loopNotesInBar } from './loops';
import { EDM_HARMONY, chordAt } from './music';

const LOOPS = [STABS_LOOP, SPARKLE_LOOP, BOUNCE_LOOP, HOOK_LOOP, CLIMB_LOOP];

describe('looping parts', () => {
  it('slice each cycle into bars without losing or repeating notes', () => {
    for (const p of LOOPS)
      for (let cycle = 0; cycle < 4; cycle++) {
        const start = cycle * p.bars;
        const sliced = Array.from({ length: p.bars }, (_, i) => loopNotesInBar(p, start + i)).flat();
        expect(sliced.length).toBe(realize(p, start * 16, EDM_HARMONY).length);
      }
  });

  it('only play notes inside the bar asked for', () => {
    for (const p of LOOPS)
      for (let bar = 0; bar < 8; bar++)
        for (const n of loopNotesInBar(p, bar)) {
          expect(n.step).toBeGreaterThanOrEqual(bar * 16);
          expect(n.step).toBeLessThan((bar + 1) * 16);
        }
  });

  it('restart 2-bar parts on even bars, so they always begin at their start', () => {
    const first = loopNotesInBar(HOOK_LOOP, 2)[0];
    expect(first.step).toBe(32); // Hook opens on the downbeat of its cycle
    expect(loopNotesInBar(HOOK_LOOP, 3)[0].step).toBeGreaterThan(48); // the Answer half starts after the downbeat
  });

  it('keep following the chords every time round', () => {
    for (const p of [STABS_LOOP, BOUNCE_LOOP])
      for (let bar = 0; bar < 8; bar++) for (const n of loopNotesInBar(p, bar)) expect(chordAt(bar).tones).toContain(mod(n.midi, 12));
  });

  it('start a 2-bar part from its beginning when it joins on an odd bar', () => {
    for (const p of [HOOK_LOOP, CLIMB_LOOP, SPARKLE_LOOP]) {
      const joinedOdd = loopNotesInBar(p, 5, EDM_HARMONY, 5);
      const fromStart = loopNotesInBar(p, 4, EDM_HARMONY, 0);
      // same rhythm as the part's first bar, one bar later
      expect(joinedOdd.map((n) => n.step - 16)).toEqual(fromStart.map((n) => n.step));
    }
  });

  it('keep the chords of the real bar when a part joins off the even grid', () => {
    for (const bar of [1, 3, 5, 7])
      for (const n of loopNotesInBar(STABS_LOOP, bar, EDM_HARMONY, bar)) expect(chordAt(bar).tones).toContain(mod(n.midi, 12));
  });

  it('cycle normally after joining on an odd bar (no lost or repeated notes)', () => {
    for (const p of [HOOK_LOOP, CLIMB_LOOP, SPARKLE_LOOP]) {
      const sliced = [5, 6].map((b) => loopNotesInBar(p, b, EDM_HARMONY, 5)).flat();
      expect(sliced.length).toBe(realize(p, 5 * 16, EDM_HARMONY).length);
    }
  });

  it('make the Hook a call (bar 1) and response (bar 2)', () => {
    expect(HOOK_LOOP.bars).toBe(2);
    expect(HOOK_LOOP.notes.some((n) => n.at >= 4)).toBe(true);
    expect(Math.max(...HOOK_LOOP.notes.map((n) => n.at + n.dur))).toBeLessThanOrEqual(8);
  });
});
