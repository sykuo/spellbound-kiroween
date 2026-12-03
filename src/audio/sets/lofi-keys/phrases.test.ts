import { describe, expect, it } from 'vitest';
import { SCALE_PCS, chordAt, mod } from '../lofi/harmony';
import { CHORD_PHRASES, HOME_PCS, KEYS, MELODY_PHRASES, PHRASES, realizeChord, realizeMelody, startStepFor } from './phrases';

/** Every beat across two loops, so phrases are checked starting on every chord and beat. */
const STARTS = Array.from({ length: 32 }, (_, i) => i * 4);

describe('phrase library', () => {
  it('has eight phrases per bank, one per key', () => {
    for (const bank of Object.values(PHRASES)) expect(bank.map((p) => p.key)).toEqual([...KEYS]);
  });

  it('gives every key its own rhythm (not one pattern at different pitches)', () => {
    for (const bank of [CHORD_PHRASES.map((p) => p.hits), MELODY_PHRASES.map((p) => p.notes)]) {
      const rhythms = bank.map((ns) => ns.map((n) => `${n.at}:${n.dur}`).join(','));
      expect(new Set(rhythms).size).toBe(rhythms.length);
    }
  });

  it('keeps phrases within their 1–2 bar length', () => {
    for (const p of CHORD_PHRASES) for (const h of p.hits) expect(h.at + h.dur).toBeLessThanOrEqual(p.bars * 4 + 1e-9);
    for (const p of MELODY_PHRASES) for (const n of p.notes) expect(n.at + n.dur).toBeLessThanOrEqual(p.bars * 4 + 1e-9);
  });
});

describe('melody phrases follow the harmony', () => {
  it('stay in key, land on chord tones, and end home where marked, from any start', () => {
    for (const p of MELODY_PHRASES)
      for (const start of STARTS) {
        const notes = realizeMelody(p, start);
        notes.forEach((r, i) => {
          const def = p.notes[i];
          const pc = mod(r.midi, 12);
          expect(SCALE_PCS).toContain(pc);
          const chord = chordAt(r.bar);
          if (def.land) expect(chord.tones.slice(0, 4)).toContain(pc);
          if (def.home) expect(HOME_PCS.filter((h) => chord.tones.includes(h))).toContain(pc);
          expect(r.midi).toBeGreaterThanOrEqual(60);
          expect(r.midi).toBeLessThanOrEqual(88);
        });
      }
  });

  it('never holds a note that clashes into the next chord', () => {
    for (const p of MELODY_PHRASES)
      for (const start of STARTS)
        for (const r of realizeMelody(p, start)) {
          const barEnd = (r.bar + 1) * 16;
          if (r.step + r.dur > barEnd + 0.5) expect(chordAt(r.bar + 1).tones).toContain(mod(r.midi, 12));
        }
  });
});

describe('chord phrases follow the harmony', () => {
  it('only sound inside the bar whose chord they voice (anticipations start up to an eighth early)', () => {
    for (const p of CHORD_PHRASES)
      for (const start of STARTS)
        for (const r of realizeChord(p, start)) {
          expect(r.step).toBeGreaterThanOrEqual(r.bar * 16 - 2);
          expect(r.step + r.dur).toBeLessThanOrEqual((r.bar + 1) * 16 + 1e-6);
          expect(SCALE_PCS).toContain(mod(r.midi, 12));
        }
  });

  it('stays below the melody register (keeps the two banks apart)', () => {
    for (const p of CHORD_PHRASES) for (const r of realizeChord(p, 0)) expect(r.midi).toBeLessThanOrEqual(76);
  });
});

describe('start quantization', () => {
  it('starts on the next beat, or the beat just passed within the grace window', () => {
    expect(startStepFor(4.2, 0.43)).toBe(4);
    expect(startStepFor(4.5, 0.43)).toBe(8);
    expect(startStepFor(7.9, 0.43)).toBe(8);
    expect(startStepFor(8, 0.43)).toBe(8);
  });
});
