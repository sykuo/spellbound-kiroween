import { describe, expect, it } from 'vitest';
import { mod } from '../signature/score';
import { BAR, KEYS, TAKE, chordAt, ctxOf, emptyPlan, eventsAt, finalBarOf, segments, type MotifNote, type Plan, type SliceEvent } from './music';

const MOTIF: MotifNote[] = [
  { key: 2, pos: 0.3, len: 1.8, vel: 0.62 },
  { key: 4, pos: 2.1, len: 1.7, vel: 0.62 },
  { key: 5, pos: 4.4, len: 5.2, vel: 0.62 },
  { key: 4, pos: 14.2, len: 1.6, vel: 0.62 },
  { key: 2, pos: 16.1, len: 3.9, vel: 0.62 },
];
const TAPS = [0, 6, 10];
const plan = (over: Partial<Plan> = {}): Plan => ({ ...emptyPlan(), motif: { notes: MOTIF, origin: 0, from: 0 }, ...over });
type Note = Extract<SliceEvent, { type: 'note' }>;
const bar = (b: number, p: Plan) => Array.from({ length: BAR }, (_, k) => eventsAt(b * BAR + k, p).map((e) => ({ k, e }))).flat();
const drums = (xs: { k: number; e: SliceEvent }[], kind: string) => xs.filter(({ e }) => e.type === 'drum' && e.kind === kind).map(({ k }) => k);
const notes = (xs: { k: number; e: SliceEvent }[], inst: string) => xs.filter(({ e }) => e.type === 'note' && e.inst === inst).map(({ e }) => e as Note);
const turnNotes = (from: number, p: Plan, inst: string) => {
  const out: Note[] = [];
  for (let s = from; s < from + TAKE; s++) out.push(...eventsAt(s, p).filter((e): e is Note => e.type === 'note' && e.inst === inst));
  return out;
};

describe('making a beat', () => {
  it('a steady pulse to tap against: quarter-note hats, no kick, no bass', () => {
    const xs = bar(3, plan({ beatMode: true, melodyLevel: 0.35 }));
    expect(drums(xs, 'hat')).toEqual([0, 4, 8, 12]);
    expect(drums(xs, 'kick')).toEqual([]);
    expect(notes(xs, 'bass')).toEqual([]);
  });
  it('your phrase plays softer (or not at all) while you make it', () => {
    const vel = (level: number) => turnNotes(0, plan({ beatMode: true, melodyLevel: level }), 'piano').filter((n) => n.motif).map((n) => n.vel);
    const full = vel(1);
    const soft = vel(0.35);
    expect(soft.length).toBe(full.length);
    soft.forEach((v, i) => expect(v).toBeLessThan(full[i]));
    expect(vel(0)).toEqual([]);
  });
  it('a tried beat plays back with the band (kick on your taps, the bass on them), easing in over its first bar', () => {
    const p = plan({ beatMode: true, beat: { taps: TAPS, at: 2 } });
    const first = bar(2, p);
    const then = bar(3, p);
    expect(drums(first, 'kick')).toEqual(TAPS);
    expect(notes(first, 'bass').length).toBe(TAPS.length);
    expect(drums(first, 'shaker')).toEqual([]);
    expect(drums(then, 'shaker').length).toBe(8);
  });
});

describe('the guitar’s answers develop over four turns', () => {
  const p = plan({ guitar: { on: true, at: 0 } });
  const t = [0, 1, 2, 3].map((k) => turnNotes(k * TAKE, p, 'guitar'));
  it('echo, brief, reach, hold: four different answers, then it starts over', () => {
    expect(t[1].length).toBeLessThan(t[0].length); // brief
    expect(t[2].length).toBe(t[0].length); // reach: same notes ...
    expect(Math.max(...t[2].map((n) => n.midi))).toBeGreaterThan(Math.max(...t[0].map((n) => n.midi))); // ... its last an octave up
    expect(t[3].every((n) => n.art === 'ring')).toBe(true); // hold: ringing double-stops only
    expect(t[3].length).toBeLessThan(t[0].length);
    expect(turnNotes(4 * TAKE, p, 'guitar').map((n) => n.midi)).toEqual(t[0].map((n) => n.midi));
  });
  it('the answer never stutters on one pitch where you moved', () => {
    for (let i = 1; i < t[0].length; i++) {
      const a = t[0][i - 1];
      const b = t[0][i];
      if (a.key !== undefined && b.key !== undefined && a.key !== b.key && Math.abs((a.pos ?? 0) - (b.pos ?? 0)) < 4) expect(b.midi).not.toBe(a.midi);
    }
  });
  it('every guitar note fits the chord under it', () => {
    for (let k = 0; k < 4; k++)
      for (let s = k * TAKE; s < (k + 1) * TAKE; s++)
        for (const n of eventsAt(s, p).filter((e): e is Note => e.type === 'note' && e.inst === 'guitar')) expect(chordAt(s, ctxOf(p)).tones).toContain(mod(n.midi, 12));
  });
  it('in the release: ringing down-strums, muted chucks on the backbeat, light up-strums', () => {
    const r = plan({ guitar: { on: true, at: 0 }, beat: { taps: TAPS, at: 0 }, riseBar: 4, releaseBar: 8, charge: 1 });
    const xs = bar(8, r).filter(({ e }) => e.type === 'note' && e.inst === 'guitar');
    const at = (k: number) => xs.filter((x) => x.k === k).map((x) => (x.e as Note).art);
    expect(at(0).every((a) => a === 'ring')).toBe(true);
    expect(at(4).every((a) => a === 'mute')).toBe(true);
    expect(at(6).every((a) => a === 'lift')).toBe(true);
  });
});

describe('progression and the ending', () => {
  it('wherever the release lands, the bar before the final chord is Bsus4–B', () => {
    for (const rel of [6, 7, 8, 9, 10, 13]) {
      const c = ctxOf(plan({ riseBar: rel - 3, releaseBar: rel, charge: 1 }));
      const pre = finalBarOf(rel) - 1;
      expect(segments(pre, c).map((s) => s.chord.name).join(' ')).toMatch(/^Bsus4|^B$/);
      expect(segments(rel, c)[0].chord.name).toBe('Aadd9'); // the release opens on the loop's first chord
    }
  });
  it('the afterglow comes down gradually: your beat, then one kick, then none', () => {
    const r = plan({ beat: { taps: TAPS, at: 0 }, riseBar: 4, releaseBar: 8, charge: 1 });
    const kicks = [0, 1, 2, 3].map((d) => drums(bar(16 + d, r), 'kick').length);
    expect(kicks).toEqual([TAPS.length, 1, 0, 0]);
  });
  it('the last bar of the release thins out into the afterglow', () => {
    const r = plan({ beat: { taps: TAPS, at: 0 }, riseBar: 4, releaseBar: 8, charge: 1 });
    expect(drums(bar(15, r), 'hat').length).toBeLessThan(drums(bar(14, r), 'hat').length);
    expect(drums(bar(15, r), 'clap')).toEqual([4]);
  });
  it('the release builds: open hats join after its first bar', () => {
    const r = plan({ beat: { taps: TAPS, at: 0 }, riseBar: 4, releaseBar: 8, charge: 1 });
    expect(drums(bar(8, r), 'open')).toEqual([]);
    expect(drums(bar(9, r), 'open').length).toBeGreaterThan(0);
  });
  it('both endings hold the phrase’s last note in the final chord, for a release on any bar', () => {
    for (const rel of [7, 9])
      for (const ending of ['resolve', 'float'] as const) {
        const c = ctxOf(plan({ riseBar: rel - 2, releaseBar: rel, charge: 1, ending }));
        expect(chordAt(finalBarOf(rel) * BAR, c).tones).toContain(mod(KEYS[2], 12));
      }
  });
});
