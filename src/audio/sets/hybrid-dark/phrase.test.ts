import { describe, expect, it } from 'vitest';
import { allowedPcs, chordAt, MOOD_IDS } from './harmony';
import {
  PADS,
  PHRASE_STEPS,
  captureNotes,
  notesInLoopBar,
  padNote,
  polish,
  timingSpread,
  type PhraseNote,
} from './phrase';

const pc = (n: number) => ((n % 12) + 12) % 12;
// An imperfect human performance: roughly on eighths, a little late and early, plus a quick pair.
const played: PhraseNote[] = [
  { pad: 0, step: 0.3 },
  { pad: 2, step: 2.4 },
  { pad: 4, step: 3.8 },
  { pad: 3, step: 8.6 },
  { pad: 5, step: 11.7 },
  { pad: 4, step: 12.9 },
  { pad: 2, step: 16.2 },
  { pad: 1, step: 23.5 },
  { pad: 0, step: 28.4 },
];

describe('pads', () => {
  it('every pad fits every mood and chord, and higher pads sound higher on the home chord', () => {
    for (const m of MOOD_IDS) {
      for (let bar = 0; bar < 16; bar++) {
        const allowed = allowedPcs(m, chordAt(m, bar));
        for (let p = 0; p < PADS; p++) expect(allowed.has(pc(padNote(m, bar, p)))).toBe(true);
      }
      const home = Array.from({ length: PADS }, (_, p) => padNote(m, 0, p));
      for (let p = 1; p < PADS; p++) expect(home[p]).toBeGreaterThan(home[p - 1]);
    }
  });
});

describe('captureNotes', () => {
  it('keeps the notes and their actual timing, sorted', () => {
    const c = captureNotes([...played].reverse());
    expect(c).toEqual(played);
  });
  it('a slightly early first note wraps to just before the loop downbeat; late presses are dropped', () => {
    const c = captureNotes([{ pad: 0, step: -0.4 }, { pad: 1, step: 4 }, { pad: 2, step: PHRASE_STEPS + 3 }]);
    expect(c).toEqual([{ pad: 1, step: 4 }, { pad: 0, step: PHRASE_STEPS - 0.4 }]);
  });
  it('drops presses far too early; merges accidental double triggers of the same pad', () => {
    const c = captureNotes([{ pad: 3, step: -5 }, { pad: 2, step: 6 }, { pad: 2, step: 6.1 }, { pad: 5, step: 6.1 }]);
    expect(c).toEqual([{ pad: 2, step: 6 }, { pad: 5, step: 6.1 }]);
  });
  it('nothing played → empty phrase', () => {
    expect(captureNotes([])).toEqual([]);
  });
});

describe('polish', () => {
  const p = polish(played);
  it('keeps every note, its pad and the order of the performance', () => {
    expect(p).toHaveLength(played.length);
    expect(p.map((n) => n.pad)).toEqual(played.map((n) => n.pad));
  });
  it('tightens timing noticeably but not to a rigid grid', () => {
    expect(timingSpread(p)).toBeLessThan(timingSpread(played) * 0.5);
    const moves = p.map((n, i) => Math.abs(n.step - played[i].step));
    expect(Math.max(...moves)).toBeLessThanOrEqual(0.8 + 1e-9); // ≤ strength × half an eighth
    expect(moves.some((d) => d > 0.2)).toBe(true); // perceptible
    expect(p.some((n) => n.step !== Math.round(n.step))).toBe(true); // a little human feel remains
  });
  it('uses sixteenths inside quick runs, eighths elsewhere', () => {
    const q = polish([{ pad: 0, step: 3.2 }, { pad: 1, step: 4.1 }, { pad: 2, step: 9.1 }], PHRASE_STEPS, 1);
    expect(q.map((n) => n.step)).toEqual([3, 4, 10]);
  });
  it('a note just before the loop end polishes onto the downbeat (wraps, never past the end)', () => {
    const q = polish([{ pad: 0, step: PHRASE_STEPS - 0.3 }, { pad: 2, step: 8 }], PHRASE_STEPS, 1);
    expect(q[0]).toEqual({ pad: 0, step: 0 });
    for (const n of polish(played)) {
      expect(n.step).toBeGreaterThanOrEqual(0);
      expect(n.step).toBeLessThan(PHRASE_STEPS);
    }
  });
  it('is gentle and stable: polishing twice moves notes even closer, never away', () => {
    const twice = polish(p);
    expect(timingSpread(twice)).toBeLessThanOrEqual(timingSpread(p));
  });
});

describe('loop boundaries', () => {
  it('every note plays exactly once per loop, in the right bar, at the right offset', () => {
    for (const notes of [played, polish(played)]) {
      const bar0 = notesInLoopBar(notes, 0);
      const bar1 = notesInLoopBar(notes, 1);
      expect(bar0.length + bar1.length).toBe(notes.length);
      for (const n of [...bar0, ...bar1]) {
        expect(n.offset).toBeGreaterThanOrEqual(0);
        expect(n.offset).toBeLessThan(16);
      }
      expect(new Set([...bar0, ...bar1].map((n) => n.index)).size).toBe(notes.length);
    }
  });
  it('loop bars repeat every PHRASE_BARS bars (also for negative bar numbers)', () => {
    expect(notesInLoopBar(played, 2)).toEqual(notesInLoopBar(played, 0));
    expect(notesInLoopBar(played, -1)).toEqual(notesInLoopBar(played, 1));
  });
  it('a note at 15.9 stays in bar 0; 16.0 starts bar 1', () => {
    const n: PhraseNote[] = [{ pad: 0, step: 15.9 }, { pad: 1, step: 16 }];
    expect(notesInLoopBar(n, 0).map((x) => x.pad)).toEqual([0]);
    expect(notesInLoopBar(n, 1)).toEqual([{ index: 1, pad: 1, offset: 0 }]);
  });
});
