import { describe, expect, it } from 'vitest';
import { SIGNATURE_SAMPLES } from './samples.gen';
import {
  BARS,
  END_STEP,
  GUITAR_SAMPLES,
  MELODY,
  PIANO_SAMPLES,
  SCALE_PCS,
  SECTIONS,
  arrangement,
  chordAt,
  VOICES,
  drumEvents,
  maxOverlap,
  mod,
  overlapAt,
  padCutoff,
  padLevel,
  pianoLayer,
  type Inst,
  type Mode,
} from './score';

const MODES: Mode[] = ['piano', 'guitar', 'full', 'before'];
const INSTS: Inst[] = ['piano', 'guitar', 'pad', 'bass', 'lead'];
const isAvoid = (pc: number, tones: number[]) => !tones.includes(pc) && tones.includes(mod(pc - 1, 12));

describe('the piece', () => {
  it('is eight bars of melody, ending on a held final note', () => {
    expect(END_STEP).toBe(BARS * 16);
    expect(MELODY.at(-1)![0]).toBe(END_STEP);
    for (let i = 1; i < MELODY.length; i++) expect(MELODY[i][0]).toBeGreaterThanOrEqual(MELODY[i - 1][0] + MELODY[i - 1][2]); // one line, no overlaps
  });

  it('stays in D major and never puts a clashing note on a beat', () => {
    for (const [step, midi] of MELODY) {
      expect(SCALE_PCS).toContain(mod(midi, 12));
      if (step % 4 === 0) expect(isAvoid(mod(midi, 12), chordAt(step).tones)).toBe(false);
    }
  });

  it('every mode plays the same melody (the sound changes, not the music)', () => {
    const tune = MELODY.map(([s, m]) => `${s}:${m}`).sort();
    for (const mode of MODES) {
      const a = arrangement(mode);
      const played = INSTS.flatMap((i) => a.notes[i].filter((e) => e.part === 'melody').map((e) => `${e.step}:${e.midi}`)).sort();
      expect(played).toEqual(tune);
    }
  });

  it('"Before" is exactly the full arrangement (only the instruments differ)', () => {
    expect(arrangement('before')).toEqual(arrangement('full'));
  });

  it('every accompanying note belongs to the chord under it', () => {
    for (const mode of MODES) {
      const a = arrangement(mode);
      for (const i of INSTS)
        for (const e of a.notes[i]) {
          if (e.part === 'melody') continue;
          expect(chordAt(e.step).tones).toContain(mod(e.midi, 12));
        }
    }
  });

  it('notes are well formed', () => {
    for (const mode of MODES)
      for (const i of INSTS)
        for (const e of arrangement(mode).notes[i]) {
          expect(e.dur).toBeGreaterThan(0);
          expect(e.vel).toBeGreaterThan(0);
          expect(e.vel).toBeLessThanOrEqual(1);
          expect(e.step).toBeGreaterThanOrEqual(0);
          expect(e.step).toBeLessThanOrEqual(END_STEP);
          expect(Math.abs(e.offset)).toBeLessThan(0.15);
        }
  });
});

describe('it develops across the eight bars', () => {
  const full = arrangement('full');
  const layersIn = (from: number, to: number) => {
    const inst = INSTS.filter((i) => full.notes[i].some((e) => e.step >= from && e.step < to));
    return inst.length + (full.drums.some((d) => d.step >= from && d.step < to) ? 1 : 0);
  };

  it('opens with the piano alone, then adds motion, then builds', () => {
    expect(INSTS.filter((i) => full.notes[i].some((e) => e.step < 32))).toEqual(['piano']);
    expect(full.drums.some((d) => d.step < 32)).toBe(false);
    const counts = SECTIONS.map((s) => layersIn(s.from, s.to));
    for (let k = 1; k < counts.length; k++) expect(counts[k]).toBeGreaterThanOrEqual(counts[k - 1]);
    expect(counts[2]).toBeGreaterThan(counts[1]);
  });

  it('holds its breath before the drop: no kick and no bass in the last beat of bar 6', () => {
    expect(full.drums.some((d) => d.kind === 'kick' && d.step > 88 && d.step < 96)).toBe(false);
    expect(full.notes.bass.some((e) => e.step < 96 && e.step + e.dur > 92)).toBe(false);
    const roll = full.drums.filter((d) => d.kind === 'snare' && d.step >= 80 && d.step < 96);
    for (let k = 1; k < roll.length; k++) expect(roll[k].vel).toBeGreaterThan(roll[k - 1].vel);
  });

  it('lands the release on bar 7: impact, crash, four on the floor, the melody on the lead', () => {
    const at96 = full.drums.filter((d) => d.step === 96).map((d) => d.kind);
    expect(at96).toEqual(expect.arrayContaining(['impact', 'crash', 'kick']));
    expect(full.notes.lead.length).toBeGreaterThan(0);
    expect(full.notes.lead.every((e) => e.step >= 96)).toBe(true);
    // more energy, not just more hits: the summed strength of the beat, and the kick on every beat
    const energy = (from: number, to: number) => drumEvents().filter((d) => d.step >= from && d.step < to).reduce((s, d) => s + d.vel, 0);
    const kicks = (from: number, to: number) => drumEvents().filter((d) => d.kind === 'kick' && d.step >= from && d.step < to).length;
    expect(energy(96, 112)).toBeGreaterThan(energy(64, 80) * 1.4);
    expect(kicks(96, 112)).toBe(4);
    expect(kicks(64, 80)).toBe(2);
    expect(full.pumpFrom).toBe(96);
    expect(full.riser).toEqual({ from: 64, to: 96 });
  });

  it('the pad starts dark and quiet and opens toward the drop', () => {
    for (let s = 36; s <= 96; s += 4) {
      expect(padCutoff(s)).toBeGreaterThanOrEqual(padCutoff(s - 4));
      expect(padLevel(s)).toBeGreaterThanOrEqual(padLevel(s - 4));
    }
    expect(padCutoff(96)).toBeGreaterThan(padCutoff(95) * 1.5);
    expect(full.notes.pad.every((e) => e.step >= 32)).toBe(true);
  });
});

describe('the recorded instruments', () => {
  it('the sample grid matches the prepared files, and every file passed the pitch check', () => {
    expect(Object.keys(SIGNATURE_SAMPLES.piano).map(Number)).toEqual(PIANO_SAMPLES);
    expect(Object.keys(SIGNATURE_SAMPLES.guitar).map(Number)).toEqual(GUITAR_SAMPLES);
    for (const files of [...Object.values(SIGNATURE_SAMPLES.piano), ...Object.values(SIGNATURE_SAMPLES.guitar)])
      for (const f of files) expect(f.check).toBe('ok');
    for (const files of Object.values(SIGNATURE_SAMPLES.piano)) expect(files.map((f) => f.layer)).toEqual(['soft', 'strong']);
  });

  it('every piano and guitar note is at most two semitones from a recorded note (natural-sounding transposition)', () => {
    const near = (grid: number[], m: number) => Math.min(...grid.map((g) => Math.abs(g - m)));
    for (const mode of MODES) {
      const a = arrangement(mode);
      for (const e of a.notes.piano) expect(near(PIANO_SAMPLES, e.midi)).toBeLessThanOrEqual(2);
      for (const e of a.notes.guitar) expect(near(GUITAR_SAMPLES, e.midi)).toBeLessThanOrEqual(2);
    }
  });

  it('soft playing uses the soft recording, strong playing the strong one, louder as you play harder', () => {
    expect(pianoLayer(0.3).layer).toBe('soft');
    expect(pianoLayer(0.8).layer).toBe('strong');
    let last = 0;
    for (let v = 0.05; v <= 1; v += 0.05) {
      const g = pianoLayer(v).gain;
      if (pianoLayer(v).layer === pianoLayer(v - 0.05).layer) expect(g).toBeGreaterThan(last);
      expect(g).toBeLessThanOrEqual(1);
      last = g;
    }
  });

  it('never asks a synth for more voices than it has (the first smoke run dropped notes)', () => {
    const a = arrangement('full');
    expect(maxOverlap(a.notes.pad, VOICES.pad.release)).toBeLessThanOrEqual(VOICES.pad.limit);
    expect(maxOverlap(a.notes.lead, VOICES.lead.release)).toBeLessThanOrEqual(VOICES.lead.limit);
    // "Before": the current voices, as demo.ts routes them
    const b = arrangement('before');
    const harmony = [...b.notes.piano.filter((e) => e.part === 'harmony'), ...b.notes.pad];
    const melody = [...b.notes.piano.filter((e) => e.part === 'melody'), ...b.notes.lead];
    expect(maxOverlap(harmony, VOICES.currentStabs.release)).toBeLessThanOrEqual(VOICES.currentStabs.limit);
    expect(maxOverlap(b.notes.guitar, VOICES.currentArp.release)).toBeLessThanOrEqual(VOICES.currentArp.limit);
    expect(maxOverlap(melody, VOICES.currentLead.release)).toBeLessThanOrEqual(VOICES.currentLead.limit);
  });

  it('keeps polyphony bounded (no pile-up of ringing notes)', () => {
    const piano = arrangement('piano').notes.piano;
    const guitar = arrangement('full').notes.guitar;
    for (let s = 0; s <= END_STEP + 16; s++) {
      expect(overlapAt(piano, s, 7)).toBeLessThanOrEqual(24); // with the 1.1 s release
      expect(overlapAt(guitar, s, 6)).toBeLessThanOrEqual(8);
    }
  });
});
