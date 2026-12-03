import { describe, expect, it } from 'vitest';
import { BAR, TAKE, echoes, emptyPlan, eventsAt, finalBarOf, journeyPlan, motifHits, sectionAt, type MotifNote, type Plan, type SliceEvent } from './music';

const MOTIF: MotifNote[] = [
  { key: 2, pos: 0.3, len: 1.8, vel: 0.62 },
  { key: 4, pos: 2.1, len: 1.7, vel: 0.62 },
  { key: 5, pos: 4.4, len: 5.2, vel: 0.62 },
  { key: 4, pos: 14.2, len: 1.6, vel: 0.62 },
  { key: 2, pos: 16.1, len: 3.9, vel: 0.62 },
];
const TAPS = [0, 6, 10];
const plan = (over: Partial<Plan> = {}): Plan => ({ ...emptyPlan(), motif: { notes: MOTIF, origin: 0, from: 0 }, beat: { taps: TAPS, at: 0 }, ...over });
const bar = (b: number, p: Plan) => Array.from({ length: BAR }, (_, k) => eventsAt(b * BAR + k, p).map((e) => ({ k, e }))).flat();
const drumsOf = (xs: { k: number; e: SliceEvent }[], kind: string) => xs.filter(({ e }) => e.type === 'drum' && e.kind === kind).map(({ k }) => k);
const notesOf = (xs: { k: number; e: SliceEvent }[], inst: string) => xs.filter(({ e }) => e.type === 'note' && e.inst === inst);

describe('the cast: the gathering follows the energy you draw up', () => {
  it('while gathering, the music keeps gathering (no release until the cast completes)', () => {
    const p = plan({ riseBar: 4, releaseBar: null });
    for (const b of [4, 6, 9, 15]) expect(sectionAt(b, 4, null).name).toBe('anticipation');
    expect(bar(10, p).some(({ e }) => e.type === 'drum' && e.kind === 'crash')).toBe(false);
  });
  it('more energy: hats go from eighths to sixteenths, the kick from your beat to every beat', () => {
    const low = bar(5, plan({ riseBar: 4, releaseBar: null, charge: 0.1 }));
    const high = bar(5, plan({ riseBar: 4, releaseBar: null, charge: 0.9 }));
    expect(drumsOf(low, 'hat').length).toBe(8);
    expect(drumsOf(high, 'hat').length).toBe(16);
    expect(drumsOf(low, 'kick')).toEqual(TAPS);
    expect(drumsOf(high, 'kick')).toEqual(expect.arrayContaining([0, 4, 8, 12, 6, 10]));
  });
  it('more energy: the bass drives in eighths, and the snare rolls near the top', () => {
    const low = bar(5, plan({ riseBar: 4, releaseBar: null, charge: 0.2 }));
    const high = bar(5, plan({ riseBar: 4, releaseBar: null, charge: 0.95 }));
    expect(notesOf(low, 'bass').length).toBe(3);
    expect(notesOf(high, 'bass').length).toBe(8);
    expect(drumsOf(high, 'snare').length).toBeGreaterThan(drumsOf(low, 'snare').length);
  });
  it('more energy opens the pad', () => {
    const level = (c: number) => bar(5, plan({ riseBar: 4, releaseBar: null, charge: c })).find(({ e }) => e.type === 'pad')!.e as Extract<SliceEvent, { type: 'pad' }>;
    expect(level(0.9).cutoff).toBeGreaterThan(level(0.1).cutoff);
    expect(level(0.9).level).toBeGreaterThan(level(0.1).level);
  });
  it('completing the cast: the bar before the release breathes, the release lands on its bar', () => {
    const p = plan({ riseBar: 4, releaseBar: 9, charge: 1 });
    expect(sectionAt(8, 4, 9).breath).toBe(true);
    expect(sectionAt(9, 4, 9).name).toBe('release');
    expect(bar(9, p).some(({ e }) => e.type === 'drum' && e.kind === 'crash')).toBe(true);
    // the breath: one chord, then silence (nothing of the phrase in its second half)
    for (let s = 8 * BAR + 8; s < 9 * BAR; s++) expect(motifHits(s, p)).toEqual([]);
  });
  it('the release starts your phrase from its beginning, whenever the cast completes', () => {
    for (const rel of [7, 8, 11]) {
      const p = plan({ riseBar: 5, releaseBar: rel, charge: 1 });
      const first = [];
      for (let s = rel * BAR; s < rel * BAR + TAKE; s++) first.push(...motifHits(s, p).map((h) => h.p - rel * BAR));
      expect(first[0]).toBeCloseTo(MOTIF[0].pos);
      expect(first.length).toBe(MOTIF.length);
    }
  });
  it('the ending follows the release: the final chord comes 12 bars after it', () => {
    const p = plan({ riseBar: 5, releaseBar: 8, charge: 1 });
    expect(sectionAt(finalBarOf(8), 5, 8).name).toBe('final');
    expect(bar(finalBarOf(8) + 2, p).some(({ e }) => e.type === 'end')).toBe(true);
  });
  it('a replay gathers for as long as you did, rising steadily', () => {
    const j = journeyPlan(MOTIF, 'played', ['beat'], TAPS, 'resolve', 6);
    expect(j.releaseBar! - j.riseBar!).toBe(6);
    const hats = (b: number) => drumsOf(bar(b, j), 'hat').length;
    expect(hats(j.riseBar!)).toBe(8);
    expect(hats(j.riseBar! + 4)).toBe(16);
  });
});

describe('the guitar phrases its answer', () => {
  it('short echo notes are damped; the answer’s last note rings on', () => {
    const ech = echoes(MOTIF);
    const last = ech.filter((e) => e.i === e.n - 1);
    expect(last.every((e) => e.len >= 2)).toBe(true);
    const p = plan({ guitar: { on: true, at: 0 }, beat: null });
    const g = [];
    for (let s = 0; s < TAKE; s++) g.push(...eventsAt(s, p).filter((e): e is Extract<SliceEvent, { type: 'note' }> => e.type === 'note' && e.inst === 'guitar'));
    expect(g.some((e) => e.art === 'mute')).toBe(true);
    expect(g.some((e) => e.art === 'ring' && e.dur >= 2)).toBe(true);
  });
  it('the dynamics fall through an answer (the first is the strongest)', () => {
    const p = plan({ guitar: { on: true, at: 0 }, beat: null });
    const g = [];
    for (let s = 8; s < 16; s++) g.push(...eventsAt(s, p).filter((e): e is Extract<SliceEvent, { type: 'note' }> => e.type === 'note' && e.inst === 'guitar'));
    expect(g.length).toBeGreaterThan(1);
    for (let i = 1; i < g.length; i++) expect(g[i].vel).toBeLessThan(g[0].vel);
  });
  it('every other turn the guitar answers more briefly, so it does not repeat itself exactly', () => {
    const p = plan({ guitar: { on: true, at: 0 }, beat: null });
    const count = (from: number) => {
      let n = 0;
      for (let s = from; s < from + TAKE; s++) n += eventsAt(s, p).filter((e) => e.type === 'note' && e.inst === 'guitar').length;
      return n;
    };
    expect(count(TAKE)).toBeLessThan(count(0));
    expect(count(2 * TAKE)).toBe(count(0));
  });
});
