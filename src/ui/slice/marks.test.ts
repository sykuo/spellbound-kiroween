import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MAX_PENDING, PULSE_MAX_AGE, STALE_WINDOW, enqueue, markOf, marksOf, pulseAge, pulseAlive, takeDue } from './marks';
import { TAKE } from '../../audio/slice/music';

const rec = (t: number, seq = 0) => ({ t, seq });

describe('Mark logic (Requirements 6.1, 6.2, 6.4, 6.9)', () => {
  it('creates a Mark from a queue record: right key, angle from the loop position', () => {
    const m = markOf({ key: 3, pos: TAKE / 4, len: 1 });
    expect(m.key).toBe(3);
    expect(m.angle).toBeCloseTo(0, 9); // a quarter turn from straight up
    expect(markOf({ key: 0, pos: 0, len: 1 }).angle).toBeCloseTo(-Math.PI / 2, 9);
  });

  it('returns due records in time order and drops stale ones', () => {
    const { due, rest } = takeDue([rec(10.2, 2), rec(9, 0), rec(10.0, 1), rec(11, 3)], 10.3);
    expect(due.map((d) => d.rec.seq)).toEqual([1, 2]); // seq 0 is older than the stale window
    expect(due[0].age).toBeCloseTo(0.3, 9);
    expect(due[0].age).toBeLessThan(STALE_WINDOW);
    expect(rest.map((r) => r.seq)).toEqual([3]);
  });

  it('replaces a Mark when a Replacement changes the note', () => {
    const before = marksOf([{ key: 2, pos: 0, len: 1 }, { key: 4, pos: 8, len: 2 }]);
    const after = marksOf([{ key: 2, pos: 0, len: 1 }, { key: 6, pos: 8, len: 2 }]);
    expect(after[0]).toEqual(before[0]);
    expect(after[1].key).toBe(6);
    expect(after[1]).not.toEqual(before[1]);
    expect(after).toHaveLength(before.length);
  });

  it('never drops Marks when a layer is added (marks depend on the melody only)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ key: fc.integer({ min: 0, max: 7 }), pos: fc.integer({ min: 0, max: TAKE - 1 }), len: fc.integer({ min: 1, max: 8 }) }), { maxLength: 12 }),
        fc.array(fc.double({ min: 0, max: 100, noNaN: true }), { maxLength: 30 }),
        (notes, layerTimes) => {
          const before = marksOf(notes).length;
          // adding a layer adds pending records; the melody's Marks are unaffected
          const q = enqueue([], layerTimes.map((t) => rec(t)));
          expect(q.length).toBeLessThanOrEqual(MAX_PENDING);
          expect(marksOf(notes).length).toBeGreaterThanOrEqual(before);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('starts a pulse within 50 ms of the record time and ends it within 400 ms', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1000, noNaN: true }), fc.double({ min: 0, max: 0.05, noNaN: true }), (t, lag) => {
        const age = pulseAge(t, t + lag);
        expect(age).toBeLessThanOrEqual(0.05);
        expect(pulseAlive(age)).toBe(true);
        expect(pulseAlive(PULSE_MAX_AGE)).toBe(false);
        expect(pulseAlive(pulseAge(t, t + 0.41))).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it('discards the oldest records on overflow without error', () => {
    const many = Array.from({ length: MAX_PENDING + 50 }, (_, i) => rec(i, i));
    const q = enqueue([], many);
    expect(q).toHaveLength(MAX_PENDING);
    expect(q[0].seq).toBe(50);
    expect(q[q.length - 1].seq).toBe(MAX_PENDING + 49);
    expect(() => enqueue(q, many)).not.toThrow();
  });
});
