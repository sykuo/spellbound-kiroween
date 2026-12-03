import { describe, expect, it } from 'vitest';
import { BLEND_FROM, BLEND_TO, MAX_BOOST_DB, REF_RMS, balancedPiano, gainToDb, nearestSample, predictedLevel, velocityLoudness, type PianoLayer, type RmsTable } from './pianoBalance';
import { SIGNATURE_SAMPLES } from './samples.gen';
import { PIANO_SAMPLES, pianoLayer } from './score';

const RMS: RmsTable = Object.fromEntries(
  Object.entries(SIGNATURE_SAMPLES.piano).map(([m, files]) => [Number(m), Object.fromEntries(files.map((f) => [f.layer as PianoLayer, f.rms]))]),
);
const level = (midi: number, vel: number) => predictedLevel(balancedPiano(midi, vel, RMS, PIANO_SAMPLES), midi, RMS, PIANO_SAMPLES);
const NOTES = Array.from({ length: 49 }, (_, i) => 40 + i);
const VELS = Array.from({ length: 41 }, (_, i) => 0.1 + (i * 0.9) / 40);

describe('piano balance', () => {
  it('the measured problem: the original mapping jumps by 10 dB or more at its switch point', () => {
    const jump = (midi: number) => {
      const s = nearestSample(midi, PIANO_SAMPLES);
      const a = pianoLayer(0.57);
      const b = pianoLayer(0.59);
      return gainToDb((b.gain * RMS[s][b.layer]!) / (a.gain * RMS[s][a.layer]!));
    };
    expect(Math.max(...NOTES.map(jump))).toBeGreaterThan(10);
  });

  it('every note at the same touch has the same loudness, across the keyboard', () => {
    for (const v of VELS) {
      const target = velocityLoudness(v) * REF_RMS;
      for (const m of NOTES) expect(Math.abs(gainToDb(level(m, v) / target))).toBeLessThan(0.01);
    }
  });

  it('loudness rises steadily with touch, with no jump where the recordings crossfade', () => {
    for (const m of NOTES) {
      let prev = 0;
      for (const v of VELS) {
        const l = level(m, v);
        expect(l).toBeGreaterThan(prev);
        if (prev) expect(gainToDb(l / prev)).toBeLessThan(1.5); // neighbouring touches are close
        prev = l;
      }
    }
  });

  it('the two recordings crossfade over the blend range instead of switching', () => {
    const mid = (BLEND_FROM + BLEND_TO) / 2;
    const both = NOTES.filter((m) => balancedPiano(m, mid, RMS, PIANO_SAMPLES).length === 2);
    expect(both.length).toBeGreaterThan(NOTES.length / 2);
    for (const m of NOTES) {
      expect(balancedPiano(m, BLEND_FROM - 0.05, RMS, PIANO_SAMPLES).every((v) => v.layer === 'soft' || !usableSoft(m))).toBe(true);
      expect(balancedPiano(m, BLEND_TO + 0.05, RMS, PIANO_SAMPLES).map((v) => v.layer)).toEqual(['strong']);
    }
  });

  it('no recording is boosted by more than the limit', () => {
    for (const m of NOTES)
      for (const v of VELS)
        for (const voice of balancedPiano(m, v, RMS, PIANO_SAMPLES)) {
          const r = RMS[nearestSample(m, PIANO_SAMPLES)][voice.layer]!;
          // gain relative to the level it is asked to play at
          expect(gainToDb((voice.gain * r) / (velocityLoudness(v) * REF_RMS))).toBeLessThanOrEqual(0.01);
          expect(gainToDb(REF_RMS / r)).toBeLessThanOrEqual(MAX_BOOST_DB + 1e-9);
        }
  });
});

function usableSoft(midi: number) {
  const r = RMS[nearestSample(midi, PIANO_SAMPLES)].soft;
  return !!r && gainToDb(REF_RMS / r) <= MAX_BOOST_DB;
}
