import { describe, expect, it } from 'vitest';
import {
  FOUNDATION_CHORDS,
  FOUNDATION_SCALE,
  HEARTBEATS,
  LOOP_BARS,
  LOOP_STEPS,
  foundationChord,
  harmonyNote,
  heartbeatBar,
  melodyNote,
  noteLengths,
  onBeat,
  padScaleNote,
} from './foundation';
import { chordAt, TRANSITION_KINDS } from './harmony';
import { captureNotes, notesInLoopBar, polish, type PhraseNote } from './phrase';

const pc = (n: number) => ((n % 12) + 12) % 12;
const PADS = [0, 1, 2, 3, 4, 5, 6, 7];
const BARS = [0, 1, 2, 3];
const STEPS = Array.from({ length: 64 }, (_, i) => i / 4); // quarter-sixteenth resolution over a bar

describe('foundation', () => {
  it('one key, four chords, one per bar, looping', () => {
    expect(FOUNDATION_CHORDS.map((c) => c.name)).toEqual(['Dm', 'Bb', 'F', 'C']);
    expect(foundationChord(4)).toEqual(foundationChord(0));
    expect(foundationChord(-1)).toEqual(foundationChord(3));
    for (const c of FOUNDATION_CHORDS) for (const t of c.tones) expect(FOUNDATION_SCALE).toContain(t);
  });
  it('the existing generators play the same chord as the foundation (ruleBar)', async () => {
    const { ruleBar } = await import('./foundation');
    for (const b of [0, 1, 2, 3, 7, -2]) expect(chordAt('haunted', ruleBar(b))).toEqual(foundationChord(b));
  });
});

describe('melody guardrails', () => {
  it('every pad, bar and position is in key', () => {
    for (const p of PADS) for (const b of BARS) for (const s of STEPS) expect(FOUNDATION_SCALE).toContain(pc(melodyNote(p, b, s)));
  });
  it('on the beat, no note clashes a half step above a chord tone', () => {
    for (const b of BARS) {
      const tones = foundationChord(b).tones;
      for (const p of PADS) for (const s of [0, 4, 8, 12, 3.6, 12.4]) {
        const n = melodyNote(p, b, s);
        expect(!tones.includes(pc(n)) && tones.includes(pc(n - 1)), `pad ${p} bar ${b} step ${s}`).toBe(false);
      }
    }
  });
  it('off the beat, the played note is kept exactly (passing notes survive)', () => {
    for (const p of PADS) for (const b of BARS) for (const s of [1, 2, 3, 6, 10.5]) expect(melodyNote(p, b, s)).toBe(padScaleNote(p));
  });
  it('higher pads never sound lower, and off the beat every pad sounds different', () => {
    for (const b of BARS) for (const s of [0, 2]) {
      const notes = PADS.map((p) => melodyNote(p, b, s));
      for (let i = 1; i < 8; i++) expect(notes[i]).toBeGreaterThanOrEqual(notes[i - 1]);
      if (s === 2) expect(new Set(notes).size).toBe(8);
    }
  });
  it('the correction is small: at most one semitone, and only for one note per chord', () => {
    for (const b of BARS) {
      const moved = PADS.filter((p) => melodyNote(p, b, 0) !== padScaleNote(p));
      for (const p of moved) expect(padScaleNote(p) - melodyNote(p, b, 0)).toBe(1);
      expect(new Set(moved.map((p) => pc(padScaleNote(p)))).size).toBeLessThanOrEqual(1);
    }
    expect(melodyNote(5, 0, 0)).toBe(69); // Bb over Dm on the beat → A
    expect(melodyNote(5, 0, 2)).toBe(70); // …but off the beat Bb stays
  });
  it('onBeat tolerance is half a sixteenth', () => {
    expect([0, 0.5, 3.5, 4, 15.6].map(onBeat)).toEqual([true, true, true, true, true]);
    expect([0.6, 2, 3.4].map(onBeat)).toEqual([false, false, false]);
  });
});

describe('enchant (harmony voice)', () => {
  it('always below the melody, a chord tone, and a consonant interval', () => {
    for (const p of PADS) for (const b of BARS) for (const s of [0, 2, 8, 10]) {
      const m = melodyNote(p, b, s);
      const h = harmonyNote(m, b);
      expect(h).toBeLessThan(m);
      // a chord tone a third/fourth/fifth/sixth below, or (when none exists) the melody an octave down
      if (m - h === 12) expect(foundationChord(b).tones).not.toContain(pc(m));
      else {
        expect(foundationChord(b).tones).toContain(pc(h));
        expect([3, 4, 5, 7, 8, 9]).toContain(m - h);
      }
    }
  });
  it('mostly thirds and sixths, so it sounds like harmony, not a drone', () => {
    let sweet = 0;
    let total = 0;
    for (const p of PADS) for (const b of BARS) {
      const gap = melodyNote(p, b, 0) - harmonyNote(melodyNote(p, b, 0), b);
      total++;
      if ([3, 4, 8, 9].includes(gap)) sweet++;
    }
    expect(sweet / total).toBeGreaterThan(0.6);
  });
  it('follows the melody: different melodies get different harmony lines', () => {
    const line = (pads: number[]) => pads.map((p, i) => harmonyNote(melodyNote(p, i, 0), i)).join();
    expect(line([0, 2, 4, 3])).not.toBe(line([4, 5, 7, 6]));
  });
  it('note lengths run to the next note, capped at one bar, at least a sixteenth', () => {
    const notes: PhraseNote[] = [{ pad: 0, step: 0 }, { pad: 1, step: 2 }, { pad: 2, step: 2 }, { pad: 3, step: 40 }];
    expect(noteLengths(notes)).toEqual([2, 16, 16, 16]);
    expect(noteLengths([{ pad: 0, step: 60 }, { pad: 1, step: 0.5 }])).toEqual([4.5, 16]);
  });
});

describe('heartbeat', () => {
  it('three distinct rhythms, increasingly busy, no fills or gongs', () => {
    const counts = HEARTBEATS.map((h) => BARS.flatMap((b) => heartbeatBar(h.id, b)).length);
    expect(counts[0]).toBeLessThan(counts[1]);
    expect(counts[1]).toBeLessThan(counts[2]);
    for (const h of HEARTBEATS) for (const b of BARS) for (const d of heartbeatBar(h.id, b)) {
      expect(TRANSITION_KINDS).not.toContain(d.kind);
      if (d.kind === 'timp') expect(foundationChord(b).tones).toContain(d.pc);
    }
  });
  it('the same every loop (a groove, not a fill)', () => {
    for (const h of HEARTBEATS) expect(heartbeatBar(h.id, 5)).toEqual(heartbeatBar(h.id, 1));
  });
});

describe('4-bar loop capture and boundaries', () => {
  const played: PhraseNote[] = [
    { pad: 0, step: 0.4 }, { pad: 2, step: 7.7 }, { pad: 4, step: 16.3 }, { pad: 3, step: 30.6 },
    { pad: 5, step: 33.9 }, { pad: 2, step: 47.2 }, { pad: 1, step: 62.6 },
  ];
  it('captures across all four bars and wraps a slightly early first note to the end', () => {
    const c = captureNotes([{ pad: 0, step: -0.3 }, ...played.slice(1)], LOOP_STEPS);
    expect(c).toHaveLength(played.length);
    expect(c[c.length - 1]).toEqual({ pad: 0, step: LOOP_STEPS - 0.3 });
  });
  it('polish keeps every note in the 4-bar loop and tightens it', () => {
    const p = polish(played, LOOP_STEPS);
    expect(p.map((n) => n.pad)).toEqual(played.map((n) => n.pad));
    for (const n of p) {
      expect(n.step).toBeGreaterThanOrEqual(0);
      expect(n.step).toBeLessThan(LOOP_STEPS);
    }
  });
  it('each note plays exactly once per 4-bar loop, in its own bar', () => {
    const all = BARS.flatMap((k) => notesInLoopBar(played, k, LOOP_BARS).map((n) => ({ ...n, bar: k })));
    expect(all).toHaveLength(played.length);
    for (const n of all) expect(Math.floor(played[n.index].step / 16)).toBe(n.bar);
    expect(notesInLoopBar(played, 4, LOOP_BARS)).toEqual(notesInLoopBar(played, 0, LOOP_BARS));
  });
});
