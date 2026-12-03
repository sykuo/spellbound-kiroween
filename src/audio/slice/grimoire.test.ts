import { describe, expect, it } from 'vitest';
import { mod } from '../signature/score';
import { EXAMPLE_MELODIES, SEED_PHRASE, exampleMelody } from './seed';
import { BAR, BASS_STYLES, KEYS, MOODS, SHIMMER_AFTER, S16, TAKE, chordAt, ctx, ctxOf, emptyPlan, endStep, eventsAt, journeyPlan, segments, type BassStyle, type Mood, type Plan, type SliceEvent } from './music';

type Note = Extract<SliceEvent, { type: 'note' }>;
const loopNames = (mood: Mood) => [0, 1, 2, 3].map((b) => segments(b, ctx(null, { mood })).map((s) => s.chord.name).join(' '));
const motifPlan = (over: Partial<Plan> = {}): Plan => ({
  ...emptyPlan(),
  motif: { notes: [{ key: 2, pos: 0, len: 2, vel: 0.6 }, { key: 5, pos: 8, len: 4, vel: 0.6 }], origin: 0, from: 0 },
  ...over,
});
const notesIn = (plan: Plan, from: number, to: number) => {
  const out: (Note & { step: number })[] = [];
  for (let s = from; s < to; s++) for (const e of eventsAt(s, plan)) if (e.type === 'note') out.push({ ...e, step: s });
  return out;
};

describe('the three grimoires', () => {
  it('each has its own chord loop, all ending on Bsus4 → B', () => {
    expect(loopNames('moonlit')).toEqual(['Aadd9', 'E/G#', 'C#m7', 'Bsus4 B']);
    expect(loopNames('haunted')).toEqual(['C#m7', 'Aadd9', 'F#m7', 'Bsus4 B']);
    expect(loopNames('radiant')).toEqual(['E', 'C#m7', 'Aadd9', 'Bsus4 B']);
  });
  it('the default (no mood given) is Moonlit, so the existing behaviour is unchanged', () => {
    expect(ctx(null).mood).toBe('moonlit');
    expect(emptyPlan().mood).toBe('moonlit');
  });
  it('every loop chord stays in E major, so all eight keys belong to the scale under any grimoire', () => {
    const scale = KEYS.map((k) => mod(k, 12));
    for (const mood of MOODS)
      for (let s = 0; s < 4 * BAR; s += 4) for (const t of chordAt(s, ctx(null, { mood })).tones) expect(scale).toContain(t);
  });
  it('the plan’s mood reaches the harmony the scheduler uses', () => {
    expect(chordAt(0, ctxOf({ ...emptyPlan(), mood: 'haunted' })).name).toBe('C#m7');
    expect(chordAt(0, ctxOf({ ...emptyPlan(), mood: 'radiant' })).name).toBe('E');
  });
  it('the pad is darker in Haunted and brighter in Radiant than in Moonlit', () => {
    const cutoff = (mood: Mood) => eventsAt(0, { ...emptyPlan(), mood }).find((e) => e.type === 'pad') as Extract<SliceEvent, { type: 'pad' }>;
    expect(cutoff('haunted').cutoff).toBeLessThan(cutoff('moonlit').cutoff);
    expect(cutoff('radiant').cutoff).toBeGreaterThan(cutoff('moonlit').cutoff);
  });
  it('Replay keeps the grimoire and the spells', () => {
    const j = journeyPlan([{ key: 0, pos: 0, len: 2, vel: 0.6 }], 'played', [], null, 'resolve', 4, { mood: 'haunted', spells: { veil: true, echo: false, shimmer: true } });
    expect(j.mood).toBe('haunted');
    expect(j.spells).toEqual({ veil: true, echo: false, shimmer: true });
  });
});

describe('Shimmer', () => {
  it('doubles each melody note an octave higher, softer, at the same moment (so it cannot clash with what follows)', () => {
    const plain = notesIn(motifPlan(), 0, TAKE).filter((n) => n.motif);
    const lit = notesIn(motifPlan({ spells: { veil: false, echo: false, shimmer: true } }), 0, TAKE).filter((n) => n.motif);
    const extra = lit.filter((n) => n.shimmer);
    expect(extra).toHaveLength(plain.length);
    plain.forEach((p, i) => {
      expect(extra[i].midi).toBe(p.midi + 12);
      expect(extra[i].vel).toBeLessThan(p.vel);
      expect(extra[i].offset - p.offset).toBeCloseTo(SHIMMER_AFTER * S16, 6);
    });
  });
  it('adds nothing when it is not cast, and Veil and Echo do not change the notes', () => {
    const base = notesIn(motifPlan(), 0, TAKE);
    expect(base.some((n) => n.shimmer)).toBe(false);
    expect(notesIn(motifPlan({ spells: { veil: true, echo: true, shimmer: false } }), 0, TAKE)).toEqual(base);
  });
});

describe('each grimoire’s example melody', () => {
  it('Haunted and Radiant have their own, and Moonlit keeps the original', () => {
    expect(EXAMPLE_MELODIES.moonlit).toEqual(SEED_PHRASE.notes);
    const shapes = MOODS.map((m) => JSON.stringify(EXAMPLE_MELODIES[m]));
    expect(new Set(shapes).size).toBe(3);
  });
  it('fits in two bars, on the eight keys', () => {
    for (const m of MOODS)
      for (const x of EXAMPLE_MELODIES[m]) {
        expect(x.key).toBeGreaterThanOrEqual(0);
        expect(x.key).toBeLessThan(KEYS.length);
        expect(x.pos + x.len).toBeLessThanOrEqual(TAKE);
      }
  });
  it('every note on a beat belongs to the chord under it, over both halves of the loop (never eased)', () => {
    for (const m of ['haunted', 'radiant'] as const)
      for (const start of [0, TAKE])
        for (const x of EXAMPLE_MELODIES[m]) {
          if (x.pos % 4 !== 0) continue;
          expect(chordAt(start + x.pos, ctx(null, { mood: m })).tones).toContain(mod(KEYS[x.key], 12));
        }
  });
  it('hands out a copy, so the authored notes never change', () => {
    const a = exampleMelody('radiant');
    a[0].key = 7;
    expect(EXAMPLE_MELODIES.radiant[0].key).toBe(0);
  });
});

describe('the bass styles', () => {
  const melody = [{ key: 2, pos: 0, len: 2, vel: 0.6 }, { key: 5, pos: 8, len: 4, vel: 0.6 }];
  const plan = (mood: Mood, bassStyle?: BassStyle) => journeyPlan(melody, 'tidied', ['beat'], [0, 6, 10], 'resolve', 2, { mood, bassStyle });
  const bassIn = (p: Plan) => notesIn(p, 4 * BAR, endStep(p.releaseBar!)).filter((n) => n.inst === 'bass');

  it('every style, in every grimoire, plays only the chord sounding or the root of the chord coming next', () => {
    for (const mood of MOODS)
      for (const style of BASS_STYLES) {
        const p = plan(mood, style);
        const c = ctxOf(p);
        const bass = bassIn(p);
        expect(bass.length).toBeGreaterThan(0);
        for (const n of bass) {
          const ok = [...chordAt(n.step, c).tones, mod(chordAt(n.step + 2, c).bass, 12)];
          expect(ok).toContain(mod(n.midi, 12));
        }
      }
  });
  it('the three styles sound different', () => {
    const shape = (s: BassStyle) => JSON.stringify(bassIn(plan('moonlit', s)).map((n) => [n.step, n.midi, n.dur]));
    expect(new Set(BASS_STYLES.map(shape)).size).toBe(3);
  });
  it('the replay keeps the style; with none chosen the bass follows the beat', () => {
    expect(plan('haunted', 'pulse').bassStyle).toBe('pulse');
    expect(plan('haunted').bassStyle).toBe('follow');
  });
});

