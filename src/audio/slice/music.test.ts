import { describe, expect, it } from 'vitest';
import { mod } from '../signature/score';
import {
  BAR,
  KEYS,
  OFF,
  RISE_BARS,
  TAKE,
  beatTap,
  beginBeat,
  beginTake,
  chordAt,
  closeBeat,
  closeTake,
  ctx,
  ctxOf,
  echoes,
  emptyPlan,
  endStep,
  eventsAt,
  finalChord,
  fitPitch,
  journeyPlan,
  lastTurnStep,
  motifHits,
  sectionAt,
  segments,
  takeNoteOff,
  takeNoteOn,
  takeStart,
  tidyPos,
  timed,
  type Ending,
  type MotifNote,
  type Plan,
  type SliceEvent,
} from './music';

// a small motif with rests: three notes, a rest of over a beat, two notes, a long rest
const MOTIF: MotifNote[] = [
  { key: 2, pos: 0.3, len: 1.8, vel: 0.62 },
  { key: 4, pos: 2.1, len: 1.7, vel: 0.62 },
  { key: 5, pos: 4.4, len: 5.2, vel: 0.62 },
  { key: 4, pos: 14.2, len: 1.6, vel: 0.62 },
  { key: 2, pos: 16.1, len: 3.9, vel: 0.62 },
];
const TAPS = [0, 3, 6, 10];
const plan = (over: Partial<Plan> = {}): Plan => {
  const p: Plan = { ...emptyPlan(), motif: { notes: MOTIF, origin: 0, from: 0 }, ...over };
  // a rise given without a release has the usual four bars of gathering
  if (p.riseBar !== null && !('releaseBar' in over)) p.releaseBar = p.riseBar + 4;
  return p;
};
const notes = (evs: SliceEvent[]) => evs.filter((e): e is Extract<SliceEvent, { type: 'note' }> => e.type === 'note');
const drums = (evs: SliceEvent[]) => evs.filter((e): e is Extract<SliceEvent, { type: 'drum' }> => e.type === 'drum');
/** Every event in a bar, with its step in the bar. */
const barEvents = (bar: number, p: Plan) => Array.from({ length: BAR }, (_, k) => eventsAt(bar * BAR + k, p).map((e) => ({ k, e }))).flat();

describe('capture: an explicit take', () => {
  it('starts at the bar line the first note falls in', () => {
    expect(takeStart(16 * 5 + 0.2)).toBe(80);
    expect(takeStart(16 * 5 + 11.9)).toBe(80);
  });
  it('a first note in the last beat of a bar is a pickup into the next', () => {
    expect(takeStart(16 * 5 + 12)).toBe(96);
    const t = beginTake(16 * 5 + 14.5, 3);
    expect(t.start).toBe(96);
    expect(t.notes[0].pos).toBeCloseTo(-1.5);
  });
  it('lasts exactly one turn (two bars); later notes are not part of it', () => {
    const t = beginTake(3, 0);
    expect(t.end - t.start).toBe(TAKE);
    takeNoteOff(t, 4, 0);
    expect(takeNoteOn(t, 31.9, 1)).toBe(true);
    expect(takeNoteOn(t, 32, 2)).toBe(false);
    expect(t.notes.map((n) => n.key)).toEqual([0, 1]);
  });
  it('a held note is cut at the end, and a late release can still shorten it', () => {
    const t = beginTake(1, 0);
    takeNoteOff(t, 2, 0);
    takeNoteOn(t, 30, 5);
    const m = closeTake(t);
    expect(m.notes[1].len).toBeCloseTo(2);
    takeNoteOff(t, 31, 5);
    expect(m.notes[1].len).toBeCloseTo(1);
    expect(m.from).toBe(32);
  });
  it('keeps every note as played: pitch, order, timing, length', () => {
    const t = beginTake(0.4, 2);
    takeNoteOff(t, 2.2, 2);
    takeNoteOn(t, 5.3, 6);
    takeNoteOff(t, 9.1, 6);
    const m = closeTake(t);
    expect(m.notes.map((n) => [n.key, +n.pos.toFixed(2), +n.len.toFixed(2)])).toEqual([
      [2, 0.4, 1.8],
      [6, 5.3, 3.8],
    ]);
  });
});

describe('tidied timing', () => {
  it('moves each note halfway to the nearest eighth, at most half a step, never reordering', () => {
    let prev = -Infinity;
    for (let p = -4; p < 32; p += 0.013) {
      const q = tidyPos(p);
      expect(Math.abs(q - p)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(q).toBeGreaterThan(prev);
      prev = q;
    }
    expect(timed(MOTIF, 'tidied').map((n) => n.key)).toEqual(MOTIF.map((n) => n.key));
  });
});

describe('the beat gesture', () => {
  it('one bar of taps, from the bar the first tap falls in; each to its nearest sixteenth', () => {
    const t = beginBeat(16 * 3 + 0.3);
    expect(t.start).toBe(48);
    expect(t.end).toBe(64);
    for (const s of [51.2, 54.4, 57.6, 58.1]) beatTap(t, 16 * 0 + s);
    expect(beatTap(t, 64)).toBe(false);
    expect(closeBeat(t)).toEqual([0, 3, 6, 10]);
  });
  it('a tap in the last beat starts the next bar; an early tap wraps to the end of the pattern', () => {
    const t = beginBeat(16 * 3 + 14.8);
    expect(t.start).toBe(64);
    expect(closeBeat(t)).toEqual([15]);
  });
  it('your taps become the kick, and the bass plays on them', () => {
    const p = plan({ beat: { taps: TAPS, at: 0 } });
    const ev = barEvents(0, p);
    const kicks = ev.filter(({ e }) => e.type === 'drum' && e.kind === 'kick').map(({ k }) => k);
    const bass = ev.filter(({ e }) => e.type === 'note' && e.inst === 'bass').map(({ k }) => k);
    expect(kicks).toEqual(TAPS);
    expect(bass).toEqual(TAPS);
  });
  it('two different beats make two different grooves', () => {
    const a = barEvents(1, plan({ beat: { taps: [0, 8], at: 0 } }));
    const b = barEvents(1, plan({ beat: { taps: [0, 3, 6, 11, 14], at: 0 } }));
    const rhythm = (x: typeof a) => x.filter(({ e }) => e.type === 'note' && e.inst === 'bass').map(({ k }) => k);
    expect(rhythm(a)).not.toEqual(rhythm(b));
  });
  it('the bass moves to the next chord when your tap is just before it', () => {
    const p = plan({ beat: { taps: [0, 6, 14], at: 0 } });
    const bass = barEvents(0, p).filter(({ e }) => e.type === 'note' && e.inst === 'bass');
    const at14 = bass.find(({ k }) => k === 14)!.e as Extract<SliceEvent, { type: 'note' }>;
    expect(at14.midi).toBe(chordAt(16, ctx(null)).bass); // E/G#'s G#, approaching bar 2
  });
  it('the beat waits while a new one is tapped, and joins at its bar', () => {
    expect(drums(eventsAt(0, plan({ beat: { taps: TAPS, at: 2 } }))).some((d) => d.kind === 'kick')).toBe(false);
    expect(drums(eventsAt(32, plan({ beat: { taps: TAPS, at: 2 } }))).some((d) => d.kind === 'kick')).toBe(true);
    expect(drums(eventsAt(32, plan({ beat: { taps: TAPS, at: 0 }, beatMuted: true }))).some((d) => d.kind === 'kick')).toBe(false);
  });
  it('your beat drives the release too', () => {
    const R = 4;
    const p = plan({ riseBar: R, beat: { taps: TAPS, at: 0 } });
    const kicks = barEvents(R + 5, p).filter(({ e }) => e.type === 'drum' && e.kind === 'kick').map(({ k }) => k);
    for (const t of TAPS) expect(kicks).toContain(t);
  });
});

describe('the guitar echoes your phrase in its rests', () => {
  it('every echo sits inside a rest', () => {
    const ech = echoes(MOTIF);
    expect(ech.length).toBeGreaterThan(0);
    for (const e of ech)
      for (const n of MOTIF) {
        const a = n.pos;
        const b = n.pos + Math.max(n.len, 2);
        expect(e.pos >= b - 1e-9 || e.pos + e.len <= a + 1e-9).toBe(true);
      }
  });
  it('echoes the last notes before each rest, in your order', () => {
    const ech = echoes(MOTIF);
    // the rest after the first three notes echoes them; the rest after the last two echoes those
    const first = ech.filter((e) => e.pos >= 9 && e.pos < 14.2).map((e) => e.key);
    const second = ech.filter((e) => e.pos >= 20).map((e) => e.key);
    expect(first).toEqual([2, 4, 5]);
    expect(second).toEqual([5, 4, 2]);
  });
  it('a phrase with no rests gets no echoes', () => {
    const dense = Array.from({ length: 16 }, (_, i) => ({ key: i % 8, pos: i * 2, len: 2, vel: 0.6 }));
    expect(echoes(dense)).toEqual([]);
  });
  it('echo pitches are chord notes near your notes, an octave down', () => {
    const p = plan({ guitar: { on: true, at: 0 } });
    for (let s = 0; s < TAKE; s++)
      for (const e of notes(eventsAt(s, p)).filter((x) => x.inst === 'guitar')) {
        expect(chordAt(s, ctx(null)).tones).toContain(mod(e.midi, 12));
        expect(e.midi).toBeGreaterThanOrEqual(50);
        expect(e.midi).toBeLessThanOrEqual(66);
      }
  });
});

describe('the ending follows the phrase', () => {
  it('both endings contain the phrase’s last note, whatever it is', () => {
    for (const ending of ['resolve', 'float'] as Ending[])
      for (const k of KEYS) {
        const pc = mod(k, 12);
        expect(finalChord(ctx(8, { ending, last: pc })).tones).toContain(pc);
      }
  });
  it('Resolve comes home to E; Float rests on A', () => {
    for (const k of KEYS) {
      expect(finalChord(ctx(8, { ending: 'resolve', last: mod(k, 12) })).bass % 12).toBe(4);
      expect(finalChord(ctx(8, { ending: 'float', last: mod(k, 12) })).bass % 12).toBe(9);
    }
  });
  it('the final voicings are open: no seconds below the top voice', () => {
    for (const ending of ['resolve', 'float'] as Ending[])
      for (const k of KEYS) {
        const c = finalChord(ctx(8, { ending, last: mod(k, 12) }));
        const left = [...c.left].sort((a, b) => a - b);
        for (let i = 1; i < left.length; i++) expect(left[i] - left[i - 1]).toBeGreaterThanOrEqual(3);
      }
  });
  it('the last note of the last turn rings into the final chord; nothing of the phrase starts after it', () => {
    const R = 8;
    const p = plan({ riseBar: R });
    const end = (R + RISE_BARS) * BAR;
    const ringing = [];
    for (let s = lastTurnStep(R + 4); s < end; s++) ringing.push(...notes(eventsAt(s, p)).filter((e) => e.motif));
    const last = ringing[ringing.length - 1];
    expect(last.midi % 12).toBe(mod(KEYS[2], 12));
    expect(lastTurnStep(R + 4) + 16.1 + last.dur).toBeGreaterThan(end + 8);
    for (let s = end; s < endStep(R + 4); s++) expect(motifHits(s, p)).toEqual([]);
  });
  it('the final chord holds the note the phrase ends on', () => {
    for (const ending of ['resolve', 'float'] as Ending[]) {
      const p = plan({ riseBar: 8, ending });
      const c = ctxOf(p);
      expect(chordAt((8 + RISE_BARS) * BAR, c).tones).toContain(mod(KEYS[2], 12));
    }
  });
  it('the bar before holds still under a ringing E (or D#)', () => {
    const pre = 8 + RISE_BARS - 1;
    expect(segments(pre, ctx(8, { hold: 4 })).map((s) => s.chord.name)).toEqual(['Bsus4']);
    expect(segments(pre, ctx(8, { hold: 3 })).map((s) => s.chord.name)).toEqual(['B']);
    expect(segments(pre, ctx(8, { hold: 8 })).map((s) => s.chord.name)).toEqual(['Bsus4', 'B']);
  });
  it('no swell at the end: the final chord is quieter than the release', () => {
    const R = 4;
    const p = plan({ riseBar: R });
    const pad = (bar: number) => barEvents(bar, p).filter(({ e }) => e.type === 'pad').map(({ e }) => (e as Extract<SliceEvent, { type: 'pad' }>).level);
    expect(Math.max(...pad(R + RISE_BARS - 1), ...pad(R + RISE_BARS))).toBeLessThanOrEqual(0.3 + 1e-9);
  });
});

describe('harmony and fitting', () => {
  it('the loop and the lift', () => {
    expect([0, 16, 32, 48, 56].map((s) => chordAt(s, ctx(null)).name)).toEqual(['Aadd9', 'E/G#', 'C#m7', 'Bsus4', 'B']);
    expect([0, 1, 2, 3].map((b) => chordAt((8 + b) * BAR, ctx(8)).name)).toEqual(['F#m7', 'G#m7', 'Aadd9', 'Bsus4']);
  });
  it('on a beat, a note a half step above a chord tone slides down; off the beat it is left alone', () => {
    const egs = chordAt(16, ctx(null));
    expect(fitPitch(69, egs, true)).toBe(68);
    expect(fitPitch(69, egs, false)).toBe(69);
  });
});

describe('the motif is preserved', () => {
  const sounding = (p: Plan, from: number, to: number) => {
    const out: { key: number; at: number }[] = [];
    for (let s = from; s < to; s++) for (const h of motifHits(s, p)) out.push({ key: h.note.key, at: h.p - from });
    return out;
  };
  it('repeats unchanged, from the end of its take', () => {
    const p = plan({ motif: { notes: MOTIF, origin: 16, from: 48 } });
    expect(sounding(p, 16, 48)).toEqual([]);
    const a = sounding(p, 48, 80);
    expect(a.map((n) => n.key)).toEqual(MOTIF.map((n) => n.key));
    a.forEach((n, i) => expect(n.at).toBeCloseTo(MOTIF[i].pos));
  });
  it('the same notes in every section of the Rise (only the setting changes)', () => {
    const R = 8;
    const p = plan({ riseBar: R, beat: { taps: TAPS, at: 0 }, guitar: { on: true, at: 0 } });
    const ref = sounding(p, 0, TAKE);
    for (const bar of [R, R + 4, R + 6, R + 8, R + 10, R + 12, R + 14]) {
      const t = sounding(p, bar * BAR, bar * BAR + TAKE);
      expect(t.map((n) => n.key)).toEqual(ref.map((n) => n.key));
      t.forEach((n, i) => expect(n.at).toBeCloseTo(ref[i].at));
    }
  });
  it('the release plays it in piano octaves with a soft double', () => {
    const R = 8;
    const ev = notes(eventsAt((R + 4) * BAR, plan({ riseBar: R }))).filter((e) => e.motif);
    expect(ev.map((e) => e.inst).sort()).toEqual(['lead', 'piano', 'piano']);
  });
});

describe('the arc', () => {
  it('sections in order, ending with one end event', () => {
    const R = 4;
    expect([3, 4, 8, 16, 20].map((b) => sectionAt(b, R).name)).toEqual(['foundation', 'anticipation', 'release', 'afterglow', 'final']);
    const p = plan({ riseBar: R });
    let ends = 0;
    for (let s = 0; s < endStep(R + 4) + 64; s++) ends += eventsAt(s, p).filter((e) => e.type === 'end').length;
    expect(ends).toBe(1);
  });
  it('hear your song again: the phrase alone first, then each layer in the order you added it', () => {
    const j = journeyPlan(MOTIF, 'played', ['beat', 'guitar'], TAPS, 'float');
    expect(j.beat).toEqual({ taps: TAPS, at: 4 });
    expect(j.guitar).toEqual({ on: true, at: 8 });
    expect(j.riseBar).toBe(12);
    expect(j.ending).toBe('float');
    const k = journeyPlan(MOTIF, 'tidied', [], null, 'resolve');
    expect(k.riseBar).toBe(4);
    expect(k.guitar).toEqual(OFF);
  });
  it('stays within the voice budgets (pad 14, lead 4)', () => {
    const R = 8;
    const p = plan({ riseBar: R, guitar: { on: true, at: 0 }, beat: { taps: TAPS, at: 0 } });
    const on = { pad: [] as [number, number][], lead: [] as [number, number][] };
    for (let s = 0; s < endStep(R + 4); s++)
      for (const e of notes(eventsAt(s, p))) if (e.inst === 'pad' || e.inst === 'lead') on[e.inst].push([s, s + e.dur + (e.inst === 'pad' ? 7.5 : 3)]);
    const peak = (xs: [number, number][]) => Math.max(...Array.from({ length: endStep(R + 4) }, (_, s) => xs.filter(([a, b]) => a <= s && s < b).length));
    expect(peak(on.pad)).toBeLessThanOrEqual(14);
    expect(peak(on.lead)).toBeLessThanOrEqual(4);
  });
});
