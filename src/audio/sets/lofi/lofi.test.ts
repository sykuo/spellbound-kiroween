// Feature: lofi-spell-slice. Seeded property-style tests for the pure lo-fi rules.
import { describe, expect, it } from 'vitest';
import type { LayerRole } from '../../layer';
import type { MusicalState } from '../../state';
import { BARS, PAD_MIDI, PROGRESSION, SCALE_PCS, bassBar, chordAt, drumBar, isAvoid, mod, onBeat, padBar, padNote } from './harmony';
import { PHRASE_STEPS, captureNotes, snapToSixteenth, withDurations, type PhraseNote } from './phrase16';
import { PREMADE } from './premade';
import { castDrop, dropState, nextBarBoundary, nextPhraseDownbeat, planBuildDrop } from './timing';

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const CASES = 200;
const rand = mulberry32(20261107);
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const pc = (n: number) => mod(n, 12);

describe('harmony', () => {
  it('Property 1: scale lock keeps every note in the scale', () => {
    for (let i = 0; i < CASES; i++) expect(SCALE_PCS).toContain(pc(padNote(int(0, 7), int(-40, 40), rand() * 16)));
  });
  it('Property 2: notes on a beat are never avoid notes', () => {
    for (let i = 0; i < CASES; i++) {
      const bar = int(-40, 40);
      const step = int(0, 3) * 4 + (rand() - 0.5);
      const n = padNote(int(0, 7), bar, step);
      if (onBeat(step)) expect(isAvoid(pc(n), chordAt(bar))).toBe(false);
    }
  });
  it('the guardrail is small: at most one semitone, only on beats, higher pads never lower', () => {
    for (let bar = 0; bar < BARS; bar++) {
      for (let p = 0; p < 8; p++) {
        expect(PAD_MIDI[p] - padNote(p, bar, 0)).toBeLessThanOrEqual(1);
        expect(padNote(p, bar, 2)).toBe(PAD_MIDI[p]);
        if (p) expect(padNote(p, bar, 0)).toBeGreaterThan(padNote(p - 1, bar, 0));
      }
    }
    expect(padNote(1, 1, 0)).toBe(59); // C over G13 on the beat → B
  });
  it('Property 4: accompaniment follows the progression', () => {
    for (let i = 0; i < CASES; i++) {
      const bar = int(-40, 40);
      const c = chordAt(bar);
      const bass = bassBar(bar);
      expect(pc(bass[0].note)).toBe(c.root);
      expect(bass[0].step).toBe(0);
      for (const n of [...bass, ...padBar(bar)]) expect(c.tones).toContain(pc(n.note));
      const drum = drumBar(bar);
      drum.forEach((d, k) => {
        expect(d.step).toBeGreaterThanOrEqual(0);
        expect(d.step).toBeLessThan(16);
        if (k) expect(d.step).toBeGreaterThanOrEqual(drum[k - 1].step); // monophonic voices need time order
      });
    }
  });
  it('Property 5: chord lookup is periodic and the progression is Dm9 G13 Cmaj9 Am9', () => {
    expect(PROGRESSION.map((c) => c.name)).toEqual(['Dm9', 'G13', 'Cmaj9', 'Am9']);
    for (let i = 0; i < CASES; i++) {
      const b = int(-40, 40);
      expect(chordAt(b + 4 * int(-5, 5))).toBe(chordAt(b));
    }
    for (const c of PROGRESSION) for (const t of c.tones) expect(SCALE_PCS).toContain(t);
  });
});

const randomTake = (n: number, spacing = 0): PhraseNote[] => {
  const out: PhraseNote[] = [];
  let step = rand() * 2;
  for (let i = 0; i < n && step < PHRASE_STEPS - 1; i++) {
    out.push({ pad: int(0, 7), step });
    step += spacing + rand() * 4;
  }
  return out;
};

describe('phrase tools', () => {
  it('Property 6: captured phrases carry valid ring lengths (1 sixteenth to 1 bar)', () => {
    for (let i = 0; i < CASES; i++) {
      const notes = withDurations(captureNotes(randomTake(int(1, 20)), PHRASE_STEPS));
      for (const n of notes) {
        expect(n.dur).toBeGreaterThanOrEqual(1);
        expect(n.dur).toBeLessThanOrEqual(16);
      }
    }
  });
  it('Property 7: Tighten snaps to the 16th grid, moves ≤ half a step, keeps pitch and order', () => {
    for (let i = 0; i < CASES; i++) {
      const take = captureNotes(randomTake(int(1, 16), 1.2), PHRASE_STEPS); // notes ≥ 1.2 steps apart
      const t = snapToSixteenth(take);
      expect(t.map((n) => n.pad)).toEqual(take.map((n) => n.pad));
      t.forEach((n, k) => {
        expect(Number.isInteger(n.step)).toBe(true);
        expect(n.step).toBeGreaterThanOrEqual(0);
        expect(n.step).toBeLessThan(PHRASE_STEPS);
        const d = Math.abs(n.step - take[k].step);
        expect(Math.min(d, PHRASE_STEPS - d)).toBeLessThanOrEqual(0.5);
      });
    }
  });
  it('premade phrases: at least three, distinct, and always in tune', () => {
    expect(PREMADE.length).toBeGreaterThanOrEqual(3);
    const rhythms = PREMADE.map((p) => p.notes.map((n) => n.step).join());
    const pads = PREMADE.map((p) => p.notes.map((n) => n.pad).join());
    expect(new Set(rhythms).size).toBe(PREMADE.length);
    expect(new Set(pads).size).toBe(PREMADE.length);
    for (const p of PREMADE) {
      for (const n of p.notes) {
        expect(n.pad).toBeGreaterThanOrEqual(0);
        expect(n.pad).toBeLessThanOrEqual(7);
        expect(n.step).toBeLessThan(PHRASE_STEPS);
        const bar = Math.floor(n.step / 16);
        const note = padNote(n.pad, bar, n.step - bar * 16);
        expect(SCALE_PCS).toContain(pc(note));
        if (onBeat(n.step - bar * 16)) expect(isAvoid(pc(note), chordAt(bar))).toBe(false);
      }
    }
  });
});

describe('timing', () => {
  it('Property 8: quantization lands on boundaries and never moves backwards', () => {
    for (let i = 0; i < CASES; i++) {
      const x = rand() * 200 - 50;
      const b = nextBarBoundary(x);
      const p = nextPhraseDownbeat(x);
      expect(Number.isInteger(b)).toBe(true);
      expect(b).toBeGreaterThanOrEqual(x);
      expect(b - x).toBeLessThan(1);
      expect(mod(p, 4)).toBe(0);
      expect(p).toBeGreaterThanOrEqual(x);
      expect(p - x).toBeLessThan(4);
    }
  });
  it('Property 9: the drop lands on a phrase downbeat at least one bar after the cast', () => {
    for (let i = 0; i < CASES; i++) {
      const cast = rand() * 200;
      const plan = planBuildDrop(cast);
      expect(Number.isInteger(plan.buildStartBar)).toBe(true);
      expect(plan.buildStartBar).toBeGreaterThanOrEqual(cast);
      expect(plan.buildStartBar).toBeLessThan(cast + 1);
      expect(mod(plan.dropBar, 4)).toBe(0);
      expect(plan.dropBar).toBeGreaterThanOrEqual(cast + 1);
      expect(plan.dropBar - (cast + 1)).toBeLessThan(4);
      expect(plan.buildStartBar).toBeLessThan(plan.dropBar);
    }
  });
  it('Property 10: a second cast while pending is ignored', () => {
    for (let i = 0; i < CASES; i++) {
      const cast = rand() * 100;
      const first = castDrop({ plan: null }, cast, cast);
      expect(first.accepted).toBe(true);
      const later = cast + rand() * (first.state.plan!.dropBar - cast) * 0.999;
      const second = castDrop(first.state, later, later);
      expect(second.accepted).toBe(false);
      expect(second.state).toBe(first.state);
      expect(castDrop(first.state, first.state.plan!.dropBar + 0.1, first.state.plan!.dropBar + 0.1).accepted).toBe(true);
    }
  });
  it('Property 11: the drop activates exactly the chosen layers', () => {
    const roles: LayerRole[] = ['melody', 'percussion', 'bass', 'atmosphere'];
    for (let i = 0; i < CASES; i++) {
      const state: MusicalState = {
        params: {},
        layers: Object.fromEntries(roles.map((r) => [r, { active: rand() < 0.5, variant: 'v', volume: 0.8, muted: false, veil: 0, echo: 0 }])) as MusicalState['layers'],
      };
      const chosen = roles.filter(() => rand() < 0.5);
      const before = JSON.stringify(state);
      const next = dropState(state, chosen);
      for (const r of roles) expect(next.layers[r].active).toBe(chosen.includes(r) || state.layers[r].active);
      expect(JSON.stringify(state)).toBe(before); // input untouched
    }
  });
});
