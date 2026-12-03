import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Chord } from '../signature/score';
import {
  GUITAR_HIGH,
  GUITAR_LOW,
  GUITAR_PART,
  PART_STEPS,
  adaptEnding,
  guitarEntryPos,
  guitarPitchAt,
  resolvePitch,
  startsOnBeat,
} from './guitarPart';
import guitarPartSource from './guitarPart.ts?raw';
import { chordAt, ctx, finalChord } from './music';

const chordOf = (tones: number[]): Chord => ({ name: 'test', tones, bass: tones[0] + 36, left: [], right: [], pad: [], arp: [] });

describe('Guitar_Part shape', () => {
  const { notes, pickup } = GUITAR_PART;

  it('spans 1–4 bars (at most 64 steps) and every note starts and ends inside the phrase', () => {
    expect(PART_STEPS).toBe(64);
    expect(PART_STEPS / 16).toBeGreaterThanOrEqual(1);
    expect(PART_STEPS / 16).toBeLessThanOrEqual(4);
    for (const n of notes) {
      expect(n.pos).toBeGreaterThanOrEqual(0);
      expect(n.pos + n.len).toBeLessThanOrEqual(PART_STEPS);
    }
  });

  it('uses fewer than half of the sixteenth positions', () => {
    const used = new Set(notes.map((n) => Math.round(n.pos)));
    expect(used.size).toBeLessThan(PART_STEPS / 2);
  });

  it('contains a rest of at least 4 steps (including the wrap back to the start)', () => {
    const starts = [...new Set(notes.map((n) => Math.round(n.pos)))].sort((x, y) => x - y);
    let longest = 0;
    starts.forEach((s, i) => {
      const next = i + 1 < starts.length ? starts[i + 1] : starts[0] + PART_STEPS;
      const note = notes.filter((n) => Math.round(n.pos) === s).reduce((m, n) => Math.max(m, n.len), 0);
      longest = Math.max(longest, next - (s + note));
    });
    expect(longest).toBeGreaterThanOrEqual(4);
  });

  it('keeps every authored pitch within 52–85 for every chord of the loop and ending', () => {
    const chords = [
      chordOf([9, 1, 4, 11]),
      chordOf([4, 8, 11, 2]),
      chordOf([1, 4, 8, 11]),
      chordOf([11, 4, 6]),
      chordOf([11, 3, 6]),
      chordOf([0, 4, 7]),
    ];
    for (const n of [...notes, ...pickup]) {
      for (const c of chords) {
        const p = resolvePitch(n.pitch, c);
        expect(p).toBeGreaterThanOrEqual(GUITAR_LOW);
        expect(p).toBeLessThanOrEqual(GUITAR_HIGH);
      }
      const q = guitarPitchAt(n, 0, ctx(null));
      expect(q).toBeGreaterThanOrEqual(GUITAR_LOW);
      expect(q).toBeLessThanOrEqual(GUITAR_HIGH);
    }
  });

  it('has a pickup of at most one beat (4 steps)', () => {
    expect(pickup.length).toBeGreaterThan(0);
    for (const n of pickup) expect(n.pos + n.len).toBeLessThanOrEqual(4);
  });

  it('uses only ring, lift and mute articulations', () => {
    for (const n of [...notes, ...pickup]) expect(['ring', 'lift', 'mute']).toContain(n.art);
  });

  it('gives beat-position notes chord-relative pitches', () => {
    for (const n of notes.filter(startsOnBeat)) expect('rel' in n.pitch).toBe(true);
  });

  it('guitarEntryPos wraps any absolute step into 0–63', () => {
    expect(guitarEntryPos(0)).toBe(0);
    expect(guitarEntryPos(64)).toBe(0);
    expect(guitarEntryPos(70)).toBe(6);
    expect(guitarEntryPos(-2)).toBe(62);
  });

  describe('adaptEnding', () => {
    // Loop-last chord C major: rel 3 resolves to 72 (C5).
    const loopLast = chordOf([0, 4, 7]);

    it('breaks an exact tie to the lower tone', () => {
      // Ending chord tones A (pc 9) and D# (pc 3): 69 and 75 are both 3 semitones from 72.
      const out = adaptEnding(GUITAR_PART, chordOf([9, 3]), loopLast);
      const last = out.notes[out.notes.length - 1];
      expect(last.pitch).toEqual({ abs: 69 });
    });

    it('picks the closest tone when there is no tie, and leaves other notes untouched', () => {
      const out = adaptEnding(GUITAR_PART, chordOf([2, 6, 9]), loopLast); // D F# A: 74 is 2 above 72
      expect(out.notes[out.notes.length - 1].pitch).toEqual({ abs: 74 });
      expect(out.notes.slice(0, -1)).toEqual(GUITAR_PART.notes.slice(0, -1));
      expect(out.pickup).toEqual(GUITAR_PART.pickup);
    });

    it('does not mutate the input part', () => {
      const before = JSON.stringify(GUITAR_PART);
      adaptEnding(GUITAR_PART, chordOf([9, 3]), loopLast);
      expect(JSON.stringify(GUITAR_PART)).toBe(before);
    });
  });

  it('has no function that takes MotifNote[] (the part never reads the Melody)', () => {
    const src = guitarPartSource;
    expect(src).not.toMatch(/MotifNote/);
  });
});

describe('Guitar_Part properties', () => {
  // Feature: enchanted-instrument, Property 5: Guitar_Part on-beat notes are chord tones, off-beat notes rest-sparse, and pitches stay in range
  // **Validates: Requirements 4.7, 4.8, 4.9**
  const noteIdx = fc.integer({ min: 0, max: GUITAR_PART.notes.length - 1 });
  const cycle = fc.integer({ min: 0, max: 50 });

  it('Property 5: on-beat notes are chord tones of the chord sounding at their start (any loop cycle)', () => {
    fc.assert(
      fc.property(noteIdx, cycle, (i, k) => {
        const note = GUITAR_PART.notes[i];
        fc.pre(startsOnBeat(note));
        const at = k * PART_STEPS + note.pos;
        const c = ctx(null);
        const pc = guitarPitchAt(note, at, c) % 12;
        expect(chordAt(at, c).tones).toContain(pc);
      }),
      { numRuns: 200 },
    );
  });

  it('Property 5: every note stays within 52–85 at any absolute start step', () => {
    fc.assert(
      fc.property(noteIdx, cycle, (i, k) => {
        const note = GUITAR_PART.notes[i];
        const p = guitarPitchAt(note, k * PART_STEPS + note.pos, ctx(null));
        expect(p).toBeGreaterThanOrEqual(GUITAR_LOW);
        expect(p).toBeLessThanOrEqual(GUITAR_HIGH);
      }),
      { numRuns: 200 },
    );
  });

  it('Property 5: fewer than 32 of the 64 positions are occupied, with a rest of 4+ steps', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: PART_STEPS - 1 }), (offset) => {
        // Rotate the loop by an arbitrary offset: density and longest rest are rotation-invariant.
        const occ = new Set(GUITAR_PART.notes.map((n) => (Math.round(n.pos) + offset) % PART_STEPS));
        expect(occ.size).toBeLessThan(PART_STEPS / 2);
        let run = 0;
        let longest = 0;
        for (let s = 0; s < PART_STEPS * 2; s++) {
          run = occ.has(s % PART_STEPS) ? 0 : run + 1;
          longest = Math.max(longest, run);
        }
        expect(longest).toBeGreaterThanOrEqual(4);
      }),
      { numRuns: 100 },
    );
  });
});

describe('Guitar_Part ending adaptation properties', () => {
  // Feature: enchanted-instrument, Property 6: Ending adaptation picks the closest in-range chord tone, ties low, touches only the final note
  // **Validates: Requirements 4.12**
  const lastKey = fc.constantFrom(9, 1, 4, 11, 8, 6, 3);
  const finalEnding = fc
    .tuple(fc.constantFrom<'resolve' | 'float'>('resolve', 'float'), fc.option(lastKey, { nil: null }))
    .map(([ending, last]) => finalChord(ctx(null, { ending, last })));
  const randomChord = fc.uniqueArray(fc.integer({ min: 0, max: 11 }), { minLength: 1, maxLength: 5 }).map(chordOf);
  const endingChord = fc.oneof(finalEnding, randomChord);
  const loopLast = fc.option(randomChord, { nil: undefined });

  it('Property 6: only the final note changes, to the closest in-range chord tone (ties low)', () => {
    fc.assert(
      fc.property(endingChord, loopLast, (ending, loop) => {
        const out = adaptEnding(GUITAR_PART, ending, loop);
        const src = GUITAR_PART.notes;
        let li = 0;
        src.forEach((n, i) => {
          if (n.pos >= src[li].pos) li = i;
        });
        expect(out.notes).toHaveLength(src.length);
        out.notes.forEach((n, i) => {
          if (i !== li) expect(n).toEqual(src[i]);
        });
        expect(out.pickup).toEqual(GUITAR_PART.pickup);

        const authored = resolvePitch(src[li].pitch, loop ?? chordAt(src[li].pos, ctx(null)));
        const got = resolvePitch(out.notes[li].pitch, ending);
        expect(got).toBeGreaterThanOrEqual(GUITAR_LOW);
        expect(got).toBeLessThanOrEqual(GUITAR_HIGH);
        expect(ending.tones).toContain(got % 12);

        const cands: number[] = [];
        for (let m = GUITAR_LOW; m <= GUITAR_HIGH; m++) if (ending.tones.includes(m % 12)) cands.push(m);
        const minD = Math.min(...cands.map((m) => Math.abs(m - authored)));
        expect(Math.abs(got - authored)).toBe(minD);
        expect(got).toBe(Math.min(...cands.filter((m) => Math.abs(m - authored) === minD)));
      }),
      { numRuns: 200 },
    );
  });
});

describe('Guitar_Part mid-loop entry properties', () => {
  // Feature: enchanted-instrument, Property 7: Mid-loop guitar entry aligns to the current phrase position
  // **Validates: Requirements 4.11**
  const entryBar = fc.integer({ min: 0, max: 200 }).map((bar) => bar * 16);

  it('Property 7: from any bar-boundary entry, each note plays at the step matching its loop position, over its authored chord', () => {
    fc.assert(
      fc.property(entryBar, (at) => {
        const c = ctx(null);
        const entry = guitarEntryPos(at);
        expect(entry).toBe(((at % PART_STEPS) + PART_STEPS) % PART_STEPS);
        for (const note of GUITAR_PART.notes) {
          // first absolute step at or after entry where this note sounds
          const step = at + ((((note.pos - entry) % PART_STEPS) + PART_STEPS) % PART_STEPS);
          expect(step).toBeGreaterThanOrEqual(at);
          expect(step).toBeLessThan(at + PART_STEPS);
          // loop position matches the absolute step modulo 64
          expect(step % PART_STEPS).toBe(note.pos);
          // alignment preserved: same chord and pitch as when running continuously from step 0
          expect(chordAt(step, c).tones).toEqual(chordAt(note.pos, c).tones);
          expect(guitarPitchAt(note, step, c)).toBe(guitarPitchAt(note, note.pos, c));
        }
      }),
      { numRuns: 200 },
    );
  });
});
