import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { BAR, emptyPlan, eventsAt, OFF, type Plan, type SliceEvent } from './music';

/**
 * Feature: enchanted-instrument, Property 8: Layer toggles are independent
 * **Validates: Requirements 4.16**
 */

const WINDOW_BARS = 12;
const stepsOf = (from: number, to: number) => Array.from({ length: (to - from) * BAR }, (_, i) => from * BAR + i);
const collect = (plan: Plan, from: number, to: number): SliceEvent[][] => stepsOf(from, to).map((s) => eventsAt(s, plan));

const isGuitar = (e: SliceEvent) => e.type === 'note' && e.inst === 'guitar';
const isMotif = (e: SliceEvent) => e.type === 'note' && !!e.motif;
const keep = (per: SliceEvent[][], f: (e: SliceEvent) => boolean) => per.map((es) => JSON.stringify(es.filter(f)));
const without = (per: SliceEvent[][], f: (e: SliceEvent) => boolean) => keep(per, (e) => !f(e));

const noteArb = fc.record({
  key: fc.integer({ min: 0, max: 7 }),
  pos: fc.integer({ min: 0, max: 31 }),
  len: fc.integer({ min: 1, max: 8 }),
  vel: fc.constant(0.62),
});

/** A plan with a random motif, optional Rise/release, random ending; guitar echo and both toggles left off. */
const baseArb = fc
  .record({
    notes: fc.array(noteArb, { minLength: 0, maxLength: 8 }),
    rise: fc.option(fc.record({ r: fc.integer({ min: 2, max: 5 }), gather: fc.integer({ min: 2, max: 6 }) }), { nil: null }),
    ending: fc.constantFrom('resolve' as const, 'float' as const),
    charge: fc.double({ min: 0, max: 1, noNaN: true }),
    timing: fc.constantFrom('played' as const, 'tidied' as const),
  })
  .map(({ notes, rise, ending, charge, timing }): Plan => {
    const plan = emptyPlan();
    plan.motif = notes.length ? { notes, origin: 0, from: 0 } : null;
    plan.ending = ending;
    plan.charge = charge;
    plan.timing = timing;
    if (rise) {
      plan.riseBar = rise.r;
      plan.releaseBar = rise.r + rise.gather;
    }
    return plan;
  });

const tapsArb = fc.uniqueArray(fc.integer({ min: 0, max: 15 }), { minLength: 1, maxLength: 6 }).map((t) => t.sort((a, b) => a - b));
const atArb = fc.integer({ min: 0, max: 5 });

describe('Property 8: layer toggles are independent', () => {
  it('toggling guitarPart changes only guitar-part notes, and only from its bar on', () => {
    fc.assert(
      fc.property(baseArb, atArb, fc.boolean(), (base, at, withBeat) => {
        const beat = withBeat ? { taps: [0, 10], at: 0 } : null;
        const off: Plan = { ...base, beat, guitarPart: OFF };
        const on: Plan = { ...base, beat, guitarPart: { on: true, at } };
        const a = collect(off, 0, WINDOW_BARS);
        const b = collect(on, 0, WINDOW_BARS);
        // every other layer (melody, drums, bass, pad, harmony) is identical at every step
        expect(without(b, isGuitar)).toEqual(without(a, isGuitar));
        // the part is silent before its bar line
        const before = at * BAR;
        expect(keep(b.slice(0, before), isGuitar).every((s) => s === '[]')).toBe(true);
        // and the plan without it never plays guitar notes
        expect(keep(a, isGuitar).every((s) => s === '[]')).toBe(true);
        // with no Rise, the part is heard within one four-bar loop of its bar
        if (base.riseBar === null) {
          expect(keep(b.slice(before, before + 4 * BAR), isGuitar).some((s) => s !== '[]')).toBe(true);
        }
      }),
      { numRuns: 120 },
    );
  });

  it('toggling beat leaves guitar-part and melody events unchanged, and the beat starts at its bar', () => {
    fc.assert(
      fc.property(baseArb, tapsArb, atArb, fc.boolean(), fc.boolean(), (base, taps, at, partOn, echoOn) => {
        const shared: Plan = { ...base, guitarPart: partOn ? { on: true, at: 0 } : OFF, guitar: echoOn ? { on: true, at: 0 } : OFF };
        const without0: Plan = { ...shared, beat: null };
        const withBeat: Plan = { ...shared, beat: { taps, at } };
        const a = collect(without0, 0, WINDOW_BARS);
        const b = collect(withBeat, 0, WINDOW_BARS);
        expect(keep(b, isGuitar)).toEqual(keep(a, isGuitar));
        expect(keep(b, isMotif)).toEqual(keep(a, isMotif));
        // before the beat's bar (no Rise), nothing at all differs
        if (base.riseBar === null) {
          expect(b.slice(0, at * BAR).map((s) => JSON.stringify(s))).toEqual(a.slice(0, at * BAR).map((s) => JSON.stringify(s)));
          // from its bar on, the kit changes
          expect(JSON.stringify(b.slice(at * BAR))).not.toEqual(JSON.stringify(a.slice(at * BAR)));
        }
      }),
      { numRuns: 120 },
    );
  });
});
