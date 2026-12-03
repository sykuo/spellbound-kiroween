import { describe, expect, it } from 'vitest';
import { SCALE_PCS, mod } from '../lofi/harmony';
import { TAKE_STEPS, finishTake, loopNotesAt, loopOf, type PhraseNote } from './create';
import { PHRASE_BARS, SWING, expressVel, grooveBar, looseness, padCutoff, padVoicing, swingOf, wobble } from './groove';
import { CHOP_LEN, bloomChord, chopActive, chopNotesAt, chopPlan, endChop, loopNotesInStep, nextGridStep, resumeNotes, spanActive } from './perform';
import { chordAt } from './music';

const played: PhraseNote[] = [
  { pad: 0, step: 0.2 },
  { pad: 2, step: 3.8 },
  { pad: 4, step: 6.2 },
  { pad: 3, step: 7.1 },
  { pad: 5, step: 12.4 },
  { pad: 7, step: 17.6 },
  { pad: 6, step: 20.1 },
  { pad: 4, step: 27.7 },
];
const loop = loopOf(finishTake(played, 5)!.polished, 5);

describe('the loop, one sixteenth at a time', () => {
  it('plays exactly the same notes as the bar-by-bar loop', () => {
    for (let bar = 5; bar < 11; bar++) {
      const bySteps = Array.from({ length: 16 }, (_, s) => loopNotesInStep(loop, bar * 16 + s).map((n) => ({ index: n.index, offset: s + n.offset }))).flat();
      const byBar = loopNotesAt(loop, bar).map((n) => ({ index: n.index, offset: n.offset }));
      expect(bySteps.map((n) => n.index)).toEqual(byBar.map((n) => n.index));
      bySteps.forEach((n, i) => expect(n.offset).toBeCloseTo(byBar[i].offset, 9));
    }
  });
});

describe('Chop repeats your own melody, on the beat', () => {
  it('starts on an eighth and repeats the eighth you just heard', () => {
    const from = nextGridStep(5 * 16 + 7.3, CHOP_LEN); // pressed a little after step 7 of the loop
    expect(from % CHOP_LEN).toBe(0);
    const p = chopPlan(loop, from)!;
    expect(p.at).toBe(6); // the eighth at loop steps 6–8
    expect(p.notes.map((n) => n.index)).toEqual(loop.notes.map((n, i) => (n.step >= 6 && n.step < 8 ? i : -1)).filter((i) => i >= 0));
  });

  it('after a rest, it takes the latest eighth that has a note (never silence)', () => {
    const from = 5 * 16 + 12; // the eighth before (10–12) is a rest
    const p = chopPlan(loop, from)!;
    expect(p.notes.length).toBeGreaterThan(0);
    expect(p.at).toBe(6);
    expect(chopPlan(loopOf([], 0), 0)).toBeNull();
  });

  it('re-strikes the same notes every eighth while held, cut to fit (no overlaps)', () => {
    const p = chopPlan(loop, 5 * 16 + 8)!;
    for (let r = 0; r < 6; r++) {
      const heard = [0, 1].flatMap((s) => chopNotesAt(p, p.from + r * CHOP_LEN + s).map((n) => ({ ...n, at: s + n.offset })));
      expect(heard.map((n) => n.pad)).toEqual(p.notes.map((n) => n.pad));
      heard.forEach((n) => expect(n.at + n.ring).toBeLessThanOrEqual(CHOP_LEN + 1e-9));
    }
    expect(chopNotesAt(p, p.from - 1)).toEqual([]);
  });

  it('accents alternate so the repeat grooves', () => {
    const p = chopPlan(loop, 5 * 16 + 8)!;
    const first = chopNotesAt(p, p.from).concat(chopNotesAt(p, p.from + 1))[0].vel;
    const second = chopNotesAt(p, p.from + 2).concat(chopNotesAt(p, p.from + 3))[0].vel;
    expect(second).toBeLessThan(first);
  });

  it('release returns on the next eighth, after at least one repeat, and the loop is where it would have been', () => {
    const p = chopPlan(loop, 100)!;
    expect(endChop(p, 100.4).until).toBe(102); // a quick tap still gives one full repeat
    const q = endChop(p, 107.1);
    expect(q.until).toBe(108);
    expect(chopActive(q, 107)).toBe(true);
    expect(chopActive(q, 108)).toBe(false);
    // the loop never stopped underneath: step 108 plays what it always plays at step 108
    expect(loopNotesInStep(loop, 108)).toEqual(loopNotesInStep(loop, 108 + TAKE_STEPS));
  });

  it('a note still ringing when the Chop ends is picked up, not cut off', () => {
    const k = 5 * 16 + 1; // the first note (≈ step 0) rings into step 1
    const r = resumeNotes(loop, k);
    expect(r.map((n) => n.index)).toContain(0);
    r.forEach((n) => expect(n.ring).toBeGreaterThan(0));
  });
});

describe('Bloom opens the chord above the track', () => {
  it('holds every tone of the chord, colour note included, high and in order', () => {
    for (let bar = 0; bar < 4; bar++) {
      const c = bloomChord(bar);
      expect(new Set(c.map((m) => mod(m, 12)))).toEqual(new Set(chordAt(bar).tones));
      c.forEach((m) => {
        expect(m).toBeGreaterThanOrEqual(67);
        expect(m).toBeLessThanOrEqual(91);
        expect(SCALE_PCS).toContain(mod(m, 12));
      });
      expect([...c].sort((a, b) => a - b)).toEqual(c);
    }
  });

  it('is on from its start until its release', () => {
    const s = { from: 40, until: 47 };
    expect(spanActive(s, 39)).toBe(false);
    expect(spanActive(s, 40)).toBe(true);
    expect(spanActive(s, 47)).toBe(false);
    expect(spanActive(null, 40)).toBe(false);
  });
});

describe('the new groove', () => {
  it('keeps four on the floor with clap on 2 and 4 (except the turnaround beat)', () => {
    for (let bar = 0; bar < PHRASE_BARS; bar++) {
      const g = grooveBar(bar, false);
      const kicks = g.filter((h) => h.kind === 'kick').map((h) => h.step);
      expect(kicks).toEqual(bar === PHRASE_BARS - 1 ? [0, 4, 8] : [0, 4, 8, 12]);
      expect(g.some((h) => h.kind === 'clap' && h.step === 4)).toBe(true);
      expect(g.some((h) => h.kind === 'clap' && h.step === 12)).toBe(true);
    }
  });

  it('sits back in the first half of the phrase and lifts in the second', () => {
    const hats = (bar: number) => grooveBar(bar, false).filter((h) => h.kind === 'hat' || h.kind === 'open').length;
    expect(hats(5)).toBeGreaterThan(hats(1));
    expect(grooveBar(5, false).some((h) => h.kind === 'open')).toBe(true);
    expect(grooveBar(1, false).some((h) => h.kind === 'open')).toBe(false);
  });

  it('the Light beat leaves room: no clap', () => {
    for (let bar = 0; bar < PHRASE_BARS; bar++) expect(grooveBar(bar, true).some((h) => h.kind === 'clap')).toBe(false);
  });

  it('is repeatable bar by bar, with velocities in range', () => {
    expect(grooveBar(13, false)).toEqual(grooveBar(13, false));
    grooveBar(13, false).forEach((h) => {
      expect(h.vel).toBeGreaterThan(0);
      expect(h.vel).toBeLessThanOrEqual(1);
    });
    for (let i = 0; i < 200; i++) {
      const w = wobble(i, i * 7);
      expect(w).toBeGreaterThanOrEqual(-1);
      expect(w).toBeLessThan(1);
    }
  });

  it('swings only the off-sixteenth hats and shaker; kick and clap stay straight', () => {
    expect(swingOf('hat', 3)).toBe(SWING);
    expect(swingOf('shaker', 5)).toBe(SWING);
    expect(swingOf('hat', 2)).toBe(0);
    expect(swingOf('kick', 3)).toBe(0);
    expect(swingOf('clap', 13)).toBe(0);
  });
});

describe('the new presentation of your notes', () => {
  it('the pad voices every chord tone, open, between the bass and the melody', () => {
    for (let bar = 0; bar < 4; bar++) {
      const v = padVoicing(bar);
      expect(new Set(v.map((m) => mod(m, 12)))).toEqual(new Set(chordAt(bar).tones));
      expect(v[0]).toBeGreaterThanOrEqual(52);
      expect(v[v.length - 1]).toBeLessThanOrEqual(88);
      for (let i = 1; i < v.length; i++) expect(v[i]).toBeGreaterThan(v[i - 1]);
    }
    expect(padCutoff(7)).toBeGreaterThan(padCutoff(0));
    expect(padCutoff(8)).toBe(padCutoff(0));
  });

  it('dynamics follow the beat, stay in range, and never touch which notes play or when', () => {
    const t = finishTake(played, 0)!;
    const l = loopOf(t.polished, 0);
    const vels = l.notes.map((_, i) => expressVel(l.notes, i, l.rings));
    vels.forEach((v) => {
      expect(v).toBeGreaterThanOrEqual(0.4);
      expect(v).toBeLessThanOrEqual(1);
    });
    const onBeat = l.notes.findIndex((n, i) => i > 0 && mod(n.step, 4) < 0.5);
    const off = l.notes.findIndex((n) => mod(n.step, 4) > 0.5 && mod(n.step, 4) < 1.5);
    if (onBeat >= 0 && off >= 0) expect(vels[onBeat]).toBeGreaterThan(vels[off]);
    for (let i = 0; i < 50; i++) expect(Math.abs(looseness(i, i * 1.3))).toBeLessThanOrEqual(0.006);
  });
});
