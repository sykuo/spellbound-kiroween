import { describe, expect, it } from 'vitest';
import { SCALE_PCS, mod } from '../lofi/harmony';
import { HOME_PCS, realizeChord, realizeMelody } from '../lofi-keys/phrases';
import { EDM_CHORDS, EDM_HARMONY, EDM_MELODIES, PROGRESSION, arpBar, bassBar, chordAt, drumBar, padBar } from './music';

const STARTS = Array.from({ length: 32 }, (_, i) => i * 4);
const inChord = (bar: number, midi: number) => chordAt(bar).tones.includes(mod(midi, 12));

describe('melodic house backing', () => {
  it('voices every chord with its own tones (pad, arp, bass)', () => {
    for (let bar = 0; bar < 4; bar++) {
      for (const n of [...padBar(bar), ...arpBar(bar)]) expect(inChord(bar, n.note)).toBe(true);
      for (const n of bassBar(bar)) expect(inChord(bar, n.note) || mod(n.note - chordAt(bar).bassRoot, 12) === 7).toBe(true);
    }
  });

  it('is four-on-the-floor with claps on 2 and 4, in time order', () => {
    for (let bar = 0; bar < 4; bar++) {
      const d = drumBar(bar);
      expect(d.filter((h) => h.kind === 'kick').map((h) => h.step)).toEqual([0, 4, 8, 12]);
      expect(d.filter((h) => h.kind === 'clap').map((h) => h.step).slice(0, 2)).toEqual([4, 12]);
      expect(d.map((h) => h.step)).toEqual([...d.map((h) => h.step)].sort((a, b) => a - b));
    }
  });

  it('stays in one scale', () => {
    for (const c of PROGRESSION) for (const pc of c.tones) expect(SCALE_PCS).toContain(pc);
  });
});

describe('melodic house phrases follow the chords from any start', () => {
  it('melodies: in key, landing notes on chord tones, Home ends home', () => {
    for (const p of EDM_MELODIES)
      for (const s of STARTS)
        realizeMelody(p, s, EDM_HARMONY).forEach((r, i) => {
          const pc = mod(r.midi, 12);
          expect(SCALE_PCS).toContain(pc);
          if (p.notes[i].land) expect(chordAt(r.bar).tones.slice(0, 4)).toContain(pc);
          if (p.notes[i].home) expect(HOME_PCS).toContain(pc);
        });
  });

  it('chords: every note belongs to the chord of its bar and stays inside it', () => {
    for (const p of EDM_CHORDS)
      for (const s of STARTS)
        for (const r of realizeChord(p, s, EDM_HARMONY)) {
          expect(inChord(r.bar, r.midi)).toBe(true);
          expect(r.step + r.dur).toBeLessThanOrEqual((r.bar + 1) * 16 + 1e-6);
        }
  });

  it('is straight (no swing) for electronic timing', () => {
    const steps = realizeChord(EDM_CHORDS[0], 0, EDM_HARMONY).map((r) => r.step);
    expect(steps.every((s) => Number.isInteger(s))).toBe(true);
  });
});
