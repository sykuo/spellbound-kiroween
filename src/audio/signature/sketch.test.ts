import { describe, expect, it } from 'vitest';
import { GUITAR_SAMPLES, PIANO_SAMPLES, maxOverlap, mod, type NoteEvent } from './score';
import {
  SKETCH_BARS,
  SKETCH_BPM,
  SKETCH_END,
  SKETCH_MELODY,
  SKETCH_SCALE,
  fitsHarmony,
  sketchArrangement,
  sketchChordAt,
  sketchPadCutoff,
  sketchPadLevel,
} from './sketch';

const full = sketchArrangement('full');
const isAvoid = (pc: number, tones: number[]) => !tones.includes(pc) && tones.includes(mod(pc - 1, 12));
const onsetsIn = (events: { step: number }[], from: number, to: number) => events.filter((e) => e.step >= from && e.step < to).length;
const pitches = SKETCH_MELODY.map(([, m]) => m);

describe('the sketch', () => {
  it('is sixteen bars at about 125 BPM, ending on a held note', () => {
    expect(SKETCH_BPM).toBe(125);
    expect(SKETCH_END).toBe(SKETCH_BARS * 16);
    expect(SKETCH_MELODY.at(-1)![0]).toBe(SKETCH_END);
    for (let i = 1; i < SKETCH_MELODY.length; i++) expect(SKETCH_MELODY[i][0]).toBeGreaterThanOrEqual(SKETCH_MELODY[i - 1][0] + SKETCH_MELODY[i - 1][2]); // one singable line
  });

  it('stays in E major (the borrowed C only in the minor bar) and never clashes on a beat', () => {
    for (const [s, m] of SKETCH_MELODY) {
      const pc = mod(m, 12);
      if (pc === 0) expect(sketchChordAt(s).name).toBe('Am(add9)');
      else expect(SKETCH_SCALE).toContain(pc);
      if (s % 4 === 0) expect(isAvoid(pc, sketchChordAt(s).tones)).toBe(false);
    }
  });

  it('has a hook that comes back: the call (E F# G# F# E) opens bars 1, 5 and 13 (and begins bar 7\'s answer)', () => {
    const call = [76, 78, 80, 78, 76].join(',');
    const starts: number[] = [];
    for (let i = 0; i + 5 <= pitches.length; i++) if (pitches.slice(i, i + 5).join(',') === call) starts.push(SKETCH_MELODY[i][0]);
    expect(starts).toEqual(expect.arrayContaining([2, 66, 190]));
    expect(starts.length).toBeGreaterThanOrEqual(3);
  });

  it('breathes: every two-bar phrase has a rest of at least an eighth note', () => {
    for (let from = 0; from < SKETCH_END; from += 32) {
      const notes = SKETCH_MELODY.filter(([s]) => s >= from && s < from + 32);
      const gaps = notes.slice(1).map(([s], i) => s - (notes[i][0] + notes[i][2]));
      const lead = notes.length ? notes[0][0] - from : 32;
      expect(Math.max(lead, ...gaps)).toBeGreaterThanOrEqual(2);
    }
    expect(SKETCH_MELODY[0][0]).toBeGreaterThan(0); // it starts after a silent downbeat
  });

  it('moves rhythmically: most notes start off the beat, and some are anticipations across the bar line', () => {
    const off = SKETCH_MELODY.filter(([s]) => s % 4 !== 0).length;
    expect(off / SKETCH_MELODY.length).toBeGreaterThan(0.5);
    expect(SKETCH_MELODY.some(([s, , d]) => s % 16 >= 12 && (s % 16) + d > 16)).toBe(true);
  });

  it('keeps a singable range and saves its highest note for the payoff', () => {
    expect(Math.max(...pitches) - Math.min(...pitches)).toBeLessThanOrEqual(15);
    const top = Math.max(...pitches);
    expect(SKETCH_MELODY.filter(([, m]) => m === top).every(([s]) => s >= 192)).toBe(true);
  });

  it('every accompanying note fits the chord (or anticipates the next one)', () => {
    for (const inst of ['piano', 'guitar', 'pad', 'bass'] as const)
      for (const e of full.notes[inst]) if (e.part === 'harmony') expect(fitsHarmony(e.midi, e.step)).toBe(true);
  });
});

describe('the arrangement serves the song', () => {
  it('opens with the piano alone: no beat and no bass for four bars', () => {
    expect(onsetsIn(full.drums, 0, 64)).toBe(0);
    expect(onsetsIn(full.notes.bass, 0, 64)).toBe(0);
    expect(onsetsIn(full.notes.pad, 0, 64)).toBe(0);
  });

  it('the piano carries the tune in every section, and plays it in octaves at the payoff', () => {
    for (let from = 0; from < SKETCH_END; from += 64) expect(full.notes.piano.some((e) => e.part === 'melody' && e.step >= from && e.step < from + 64)).toBe(true);
    expect(full.notes.piano.some((e) => e.part === 'double' && e.step >= 192)).toBe(true);
    expect(full.notes.piano.some((e) => e.part === 'double' && e.step < 192)).toBe(false);
  });

  it('the guitar is a voice, not wallpaper: silent in places, short replies, damped pulses, strums at the payoff', () => {
    const g = full.notes.guitar;
    expect(onsetsIn(g, 0, 16)).toBe(0); // the hook is heard alone first
    expect(onsetsIn(g, 16, 32)).toBeGreaterThan(0); // and answered
    expect(g.filter((e) => e.step >= 64 && e.step < 128).every((e) => e.dur < 1 || e.step % 16 >= 12)).toBe(true);
    expect(onsetsIn(g, 192, 208)).toBeGreaterThan(onsetsIn(g, 64, 80));
  });

  it('takes a breath before the payoff: nothing new starts in the second half of bar 12 but a pickup', () => {
    const all: { step: number }[] = [...full.drums, ...Object.values(full.notes).flat()];
    expect(all.filter((e) => e.step > 180 && e.step < 190).length).toBe(0);
  });

  it('builds with the song, not with effects: no riser, no impact, full beat only at the payoff', () => {
    expect(full.riser).toBeNull();
    expect(full.drums.some((d) => d.kind === 'impact')).toBe(false);
    const kicks = (bar: number) => full.drums.filter((d) => d.kind === 'kick' && Math.floor(d.step / 16) === bar).length;
    expect(kicks(12)).toBe(4);
    expect(kicks(4)).toBe(2);
    expect(kicks(15)).toBeLessThan(4); // the minor bar breathes
    expect(sketchPadCutoff(200)).toBeGreaterThan(sketchPadCutoff(140));
    expect(sketchPadLevel(186)).toBeLessThan(sketchPadLevel(178));
  });

  it('the bass moves: anticipations into the next chord and passing notes, not only roots', () => {
    const b = full.notes.bass;
    const offBeat = b.filter((e) => e.step < 192 && e.step % 4 !== 0);
    expect(offBeat.length).toBeGreaterThan(5);
    expect(new Set(b.map((e) => e.midi)).size).toBeGreaterThan(5);
  });

  it('"Piano only" is exactly the piano part of the full sketch', () => {
    expect(sketchArrangement('piano').notes.piano).toEqual(full.notes.piano);
  });
});

describe('it plays cleanly', () => {
  const near = (grid: number[], m: number) => Math.min(...grid.map((g) => Math.abs(g - m)));
  const steps = (sec: number) => sec / (60 / SKETCH_BPM / 4);

  it('every piano and guitar note is within two semitones of a recorded note', () => {
    for (const e of full.notes.piano) expect(near(PIANO_SAMPLES, e.midi)).toBeLessThanOrEqual(2);
    for (const e of full.notes.guitar) expect(near(GUITAR_SAMPLES, e.midi)).toBeLessThanOrEqual(2);
  });

  it('never asks a synth for more voices than it has', () => {
    expect(maxOverlap(full.notes.pad, steps(0.9))).toBeLessThanOrEqual(14);
    expect(maxOverlap(full.notes.lead, steps(0.35))).toBeLessThanOrEqual(4);
  });

  it('keeps sampled voices bounded (no pile-up of ringing notes)', () => {
    expect(maxOverlap(full.notes.piano, steps(1.1))).toBeLessThanOrEqual(24);
    const ringing = full.notes.guitar.filter((e: NoteEvent) => e.dur >= 1);
    expect(maxOverlap(ringing, steps(0.9))).toBeLessThanOrEqual(24);
  });

  it('notes are well formed', () => {
    for (const e of Object.values(full.notes).flat()) {
      expect(e.dur).toBeGreaterThan(0);
      expect(e.vel).toBeGreaterThan(0);
      expect(e.vel).toBeLessThanOrEqual(1);
      expect(e.step).toBeGreaterThanOrEqual(0);
      expect(e.step).toBeLessThanOrEqual(SKETCH_END);
    }
  });
});
