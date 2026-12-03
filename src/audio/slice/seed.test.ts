import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { KEYS, chordAt, ctx } from './music';
import { SEED_PHRASE, cycleSlot, resolveMelody, seedSlots, slotChord } from './seed';

const mod = (a: number, b: number) => ((a % b) + b) % b;
const isChordTone = (keyIndex: number, pos: number) => chordAt(pos, ctx(null)).tones.includes(mod(KEYS[keyIndex], 12));

describe('Seed_Phrase shape', () => {
  const { notes, slots } = SEED_PHRASE;

  it('spans at most two bars (32 steps)', () => {
    const end = Math.max(...notes.map((x) => x.pos + x.len));
    expect(end).toBeLessThanOrEqual(32);
    expect(Math.min(...notes.map((x) => x.pos))).toBeGreaterThanOrEqual(0);
  });

  it('has 3 or 4 slots that reference distinct, valid notes', () => {
    expect(slots.length).toBeGreaterThanOrEqual(3);
    expect(slots.length).toBeLessThanOrEqual(4);
    expect(new Set(slots).size).toBe(slots.length);
    for (const i of slots) {
      expect(Number.isInteger(i)).toBe(true);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(notes.length);
    }
  });

  it('uses valid key indices and has at least one rest', () => {
    for (const x of notes) {
      expect(x.key).toBeGreaterThanOrEqual(0);
      expect(x.key).toBeLessThan(KEYS.length);
    }
    const hasRest = notes.some((x, i) => i > 0 && x.pos > notes[i - 1].pos + notes[i - 1].len);
    expect(hasRest).toBe(true);
  });

  it('starts and ends on chord tones of the sounding chord', () => {
    const first = notes[0];
    const last = notes[notes.length - 1];
    expect(isChordTone(first.key, first.pos)).toBe(true);
    expect(isChordTone(last.key, last.pos)).toBe(true);
  });

  it('seedSlots reports each slot with its note index and chord', () => {
    const s = seedSlots();
    expect(s.map((x) => x.noteIndex)).toEqual(slots);
    s.forEach((x, i) => expect(x.chord).toBe(slotChord(i)));
  });

  it("resolveMelody('original', {}) equals the authored notes", () => {
    expect(resolveMelody('original', {})).toEqual(notes);
  });
});

// Feature: enchanted-instrument, Property 1: Slot cycling wraps and never touches phrase data
// **Validates: Requirements 3.9**
describe('cycleSlot property', () => {
  it('stays in range, wraps at both ends, and never mutates phrase data', () => {
    const dirArb = fc.constantFrom<1 | -1>(1, -1);
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 4 }),
        fc.integer({ min: 0, max: 3 }),
        fc.array(dirArb, { minLength: 1, maxLength: 30 }),
        fc.dictionary(fc.integer({ min: 0, max: 3 }).map(String), fc.integer({ min: 0, max: 7 })),
        (slotCount, startRaw, moves, replacements) => {
          const phraseBefore = JSON.stringify(SEED_PHRASE);
          const replBefore = JSON.stringify(replacements);
          let cur = startRaw % slotCount;
          for (const dir of moves) {
            const next = cycleSlot(cur, dir, slotCount);
            expect(Number.isInteger(next)).toBe(true);
            expect(next).toBeGreaterThanOrEqual(0);
            expect(next).toBeLessThan(slotCount);
            if (dir === 1 && cur === slotCount - 1) expect(next).toBe(0);
            if (dir === -1 && cur === 0) expect(next).toBe(slotCount - 1);
            if (dir === 1 && cur < slotCount - 1) expect(next).toBe(cur + 1);
            if (dir === -1 && cur > 0) expect(next).toBe(cur - 1);
            cur = next;
          }
          expect(JSON.stringify(SEED_PHRASE)).toBe(phraseBefore);
          expect(JSON.stringify(replacements)).toBe(replBefore);
        },
      ),
      { numRuns: 200 },
    );
  });
});

// Feature: enchanted-instrument, Property 2: Replacement changes only the chosen Slot's pitch
// **Validates: Requirements 3.11**
describe('replacement property', () => {
  it('storing a replacement changes only the targeted slot key in mine mode', () => {
    const replArb = fc
      .dictionary(fc.integer({ min: 0, max: 3 }).map(String), fc.integer({ min: 0, max: 7 }))
      .map((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [Number(k), v])) as Record<number, number>);
    fc.assert(
      fc.property(replArb, fc.integer({ min: 0, max: 3 }), fc.integer({ min: 0, max: 7 }), (prior, slot, key) => {
        const before = resolveMelody('mine', prior);
        const after = resolveMelody('mine', { ...prior, [slot]: key });
        expect(after.length).toBe(before.length);
        const target = SEED_PHRASE.slots[slot];
        after.forEach((note, i) => {
          expect(note.pos).toBe(before[i].pos);
          expect(note.len).toBe(before[i].len);
          expect(note.vel).toBe(before[i].vel);
          if (i === target) expect(note.key).toBe(key);
          else expect(note.key).toBe(before[i].key);
        });
      }),
      { numRuns: 200 },
    );
  });
});

// Feature: enchanted-instrument, Property 3: Original and Mine are a stable round trip over Replacements
// **Validates: Requirements 3.12, 3.13**
describe('Original and Mine round trip property', () => {
  it('original ignores replacements; mine overrides only replaced slot keys; toggling is stable', () => {
    const replArb = fc
      .dictionary(fc.integer({ min: 0, max: 3 }).map(String), fc.integer({ min: 0, max: 7 }))
      .map((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [Number(k), v])) as Record<number, number>);
    fc.assert(
      fc.property(replArb, (replacements) => {
        const original = resolveMelody('original', replacements);
        expect(original).toEqual(SEED_PHRASE.notes);

        const mine = resolveMelody('mine', replacements);
        const expected = SEED_PHRASE.notes.map((note, i) => {
          const slot = SEED_PHRASE.slots.indexOf(i);
          const key = slot >= 0 ? replacements[slot] : undefined;
          return key === undefined ? note : { ...note, key };
        });
        expect(mine).toEqual(expected);

        // mine -> original -> mine returns to the same Mine result
        const originalAgain = resolveMelody('original', replacements);
        const mineAgain = resolveMelody('mine', replacements);
        expect(originalAgain).toEqual(SEED_PHRASE.notes);
        expect(mineAgain).toEqual(mine);
      }),
      { numRuns: 200 },
    );
  });
});
