/**
 * Engine behaviour through the pure rules the SliceEngine schedules from (task 6.6).
 * SliceEngine itself needs Tone.js and the SignatureDemo, so it is not instantiated here; these tests cover
 * the Plan-level behaviour it drives: Seed_Phrase start, Groove, Guitar_Part toggle, Original/Mine, Keep.
 */
import { describe, expect, it } from 'vitest';
import { GUITAR_PART } from './guitarPart';
import {
  BAR,
  DEFAULT_GROOVE_TAPS,
  bookBar,
  ctxOf,
  emptyPlan,
  eventsAt,
  finalBarOf,
  finalChord,
  journeyPlan,
  KEYS,
  motifHits,
  tapsAt,
  type Plan,
  type SliceEvent,
} from './music';
import { SEED_PHRASE, resolveMelody } from './seed';

const mod = (a: number, n: number) => ((a % n) + n) % n;
const motifPlan = (startBar: number, notes = resolveMelody('original', {}), over: Partial<Plan> = {}): Plan => ({
  ...emptyPlan(),
  motif: { notes, origin: startBar * BAR, from: startBar * BAR },
  ...over,
});
const stepsOf = (from: number, to: number, plan: Plan) => {
  const out: { step: number; ev: SliceEvent }[] = [];
  for (let s = from; s < to; s++) for (const ev of eventsAt(s, plan)) out.push({ step: s, ev });
  return out;
};

describe('Seed_Phrase as the motif', () => {
  it('is silent before the start bar and plays the first note exactly at it', () => {
    const plan = motifPlan(4);
    expect(stepsOf(0, 4 * BAR, plan).filter((e) => e.ev.type === 'note' && e.ev.motif)).toHaveLength(0);
    const hits = motifHits(4 * BAR, plan);
    expect(hits).toHaveLength(1);
    expect(hits[0].note.key).toBe(SEED_PHRASE.notes[0].key);
    expect(hits[0].p).toBe(4 * BAR);
  });

  it('plays every seed note once per two-bar turn, at its authored position', () => {
    const plan = motifPlan(4);
    const ps: number[] = [];
    for (let s = 4 * BAR; s < 4 * BAR + 32; s++) motifHits(s, plan).forEach((h) => ps.push(h.p - 4 * BAR));
    expect(ps).toEqual(SEED_PHRASE.notes.map((n) => n.pos));
  });
});

describe('Groove', () => {
  const groove = { taps: DEFAULT_GROOVE_TAPS, at: 4 };
  const kicks = (bar: number, plan: Plan) =>
    bookBar(bar, plan).filter((e) => e.type === 'drum' && e.kind === 'kick').map((e) => e.at);
  const drums = (bar: number, plan: Plan, kind: string) =>
    bookBar(bar, plan).filter((e) => e.type === 'drum' && e.kind === kind).map((e) => e.at);

  it('starts at its bar boundary, not before', () => {
    const plan: Plan = { ...emptyPlan(), groove, grooveUsing: 'default' };
    expect(tapsAt(3, plan)).toBeNull();
    expect(kicks(3, plan)).toEqual([]);
    expect(tapsAt(4, plan)?.taps).toEqual(DEFAULT_GROOVE_TAPS);
    expect(kicks(5, plan)).toEqual(DEFAULT_GROOVE_TAPS);
  });

  it('a tapped beat replaces the kick pattern but keeps the backbeat', () => {
    const tapped = { taps: [0, 10], at: 4 };
    const def: Plan = { ...emptyPlan(), groove, beat: tapped, grooveUsing: 'default' };
    const mine: Plan = { ...def, grooveUsing: 'tapped' };
    expect(kicks(6, def)).toEqual(DEFAULT_GROOVE_TAPS);
    expect(kicks(6, mine)).toEqual([0, 10]);
    expect(drums(6, mine, 'snare')).toEqual(drums(6, def, 'snare'));
    expect(drums(6, mine, 'snare')).toContain(8);
  });
});

describe('Guitar_Part toggle', () => {
  const guitarAt = (bar: number, plan: Plan) =>
    bookBar(bar, plan).filter((e) => e.type === 'note' && e.inst === 'guitar');

  it('has no guitar before its toggle bar and plays from it', () => {
    const plan: Plan = { ...emptyPlan(), guitarPart: { on: true, at: 8 } };
    expect(guitarAt(7, plan)).toHaveLength(0);
    expect(guitarAt(8, plan).length).toBeGreaterThan(0);
  });

  it('aligns to the four-bar loop: bar 8 plays phrase bar 0, bar 9 plays phrase bar 1', () => {
    const plan: Plan = { ...emptyPlan(), guitarPart: { on: true, at: 8 } };
    for (const [bar, idx] of [[8, 0], [9, 1], [10, 2], [11, 3], [12, 0]] as const) {
      const expected = GUITAR_PART.notes.filter((n) => n.pos >= idx * BAR && n.pos < (idx + 1) * BAR).map((n) => mod(n.pos, BAR));
      expect(guitarAt(bar, plan).map((e) => e.at)).toEqual(expected);
    }
  });

  it('stops at the bar it is turned off', () => {
    const plan: Plan = { ...emptyPlan(), guitarPart: { on: false, at: 10 } };
    expect(guitarAt(9, plan).length).toBeGreaterThan(0);
    expect(guitarAt(10, plan)).toHaveLength(0);
  });

  it('does not touch other layers', () => {
    const base: Plan = { ...emptyPlan(), groove: { taps: DEFAULT_GROOVE_TAPS, at: 0 }, grooveUsing: 'default' };
    const withPart: Plan = { ...base, guitarPart: { on: true, at: 0 } };
    const rest = (p: Plan) => bookBar(9, p).filter((e) => !(e.type === 'note' && e.inst === 'guitar'));
    expect(rest(withPart)).toEqual(rest(base));
  });
});

describe('Original vs Mine', () => {
  const motifKeys = (plan: Plan) => {
    const keys: number[] = [];
    for (let s = 0; s < 32; s++) motifHits(s, plan).forEach((h) => keys.push(h.note.key));
    return keys;
  };

  it('Original ignores replacements; Mine applies them only to slots', () => {
    const rep = { 0: 0, 3: 6 };
    const original = motifKeys(motifPlan(0, resolveMelody('original', rep)));
    const mine = motifKeys(motifPlan(0, resolveMelody('mine', rep)));
    expect(original).toEqual(SEED_PHRASE.notes.map((n) => n.key));
    expect(mine).not.toEqual(original);
    const diff = mine.map((k, i) => (k === original[i] ? -1 : i)).filter((i) => i >= 0);
    expect(diff.sort()).toEqual([SEED_PHRASE.slots[0], SEED_PHRASE.slots[3]].sort());
  });

  it('Mine with no replacements equals the Seed_Phrase', () => {
    expect(resolveMelody('mine', {})).toEqual(SEED_PHRASE.notes);
  });
});

describe('Keep: the Melody carries through the rise and ending', () => {
  const R = 8;
  const Rel = 12;
  const risePlan = (notes = resolveMelody('mine', {})): Plan =>
    motifPlan(0, notes, { riseBar: R, releaseBar: Rel, guitarPart: { on: true, at: 0 } });

  it('restarts the Melody at the Rise bar and keeps it playing through the release', () => {
    const plan = risePlan();
    expect(motifHits(R * BAR, plan).map((h) => h.p)).toEqual([R * BAR]);
    const inRelease = stepsOf(Rel * BAR, (Rel + 2) * BAR, plan).filter((e) => e.ev.type === 'note' && e.ev.motif);
    expect(inRelease.length).toBeGreaterThan(0);
  });

  it('the final chord contains the Melody’s last note, for any replacement key', () => {
    for (let key = 0; key < KEYS.length; key++) {
      const plan = risePlan(resolveMelody('mine', { 3: key }));
      const c = ctxOf(plan);
      const tones = finalChord(c).tones;
      const lastTurn = (finalBarOf(Rel) - 2) * BAR;
      const ringing = stepsOf(lastTurn, lastTurn + 32, plan)
        .map((e) => e.ev)
        .filter((e): e is Extract<SliceEvent, { type: 'note' }> => e.type === 'note' && !!e.motif && e.inst === 'piano' && e.dur > BAR);
      expect(ringing.length).toBeGreaterThan(0);
      expect(tones).toContain(mod(ringing[0].midi, 12));
    }
  });
});

describe('replay plan (journeyPlan)', () => {
  it('introduces the authored guitar part and the default groove at their bars, in the order added', () => {
    const j = journeyPlan(resolveMelody('original', {}), 'played', ['beat', 'guitar'], null, 'resolve', 4, { guitarPart: true, groove: 'default' });
    expect(j.groove).toEqual({ taps: DEFAULT_GROOVE_TAPS, at: 4 });
    expect(j.grooveUsing).toBe('default');
    expect(j.guitarPart).toEqual({ on: true, at: 8 });
    expect(j.guitar.on).toBe(false);
    expect(j.beat).toBeNull();
    expect(j.riseBar).toBe(12);
  });
});