import { describe, expect, it } from 'vitest';
import { beatsUntil, heardTime, partPhase, progress, type PendingChange } from './live-timing';
import { PLAY_KEYS, playPhrases } from './sets/edm/play';
import { startStepFor } from './sets/lofi-keys/phrases';

describe('heard time', () => {
  it('lags the audio clock by the output latency (base latency as a fallback, capped)', () => {
    expect(heardTime(10, 0.05, 0.01)).toBeCloseTo(9.95);
    expect(heardTime(10, 0, 0.02)).toBeCloseTo(9.98);
    expect(heardTime(10, 2, 0)).toBeCloseTo(9.7);
  });
});

describe('pending changes', () => {
  const join: PendingChange = { start: 1, at: 3, id: 'hook', leaving: false };
  const swap: PendingChange = { start: 1, at: 3, id: 'climb', leaving: false, prev: 'hook' };
  const leave: PendingChange = { start: 1, at: 3, id: 'hook', leaving: true };

  it('never shows a part as joined before it is heard', () => {
    expect(partPhase('hook', true, join, 2.99)).toBe('joining');
    expect(partPhase('hook', true, join, 3)).toBe('on');
  });

  it('keeps a swapped-out or dismissed part sounding until the change lands', () => {
    expect(partPhase('hook', false, swap, 2)).toBe('leaving');
    expect(partPhase('climb', true, swap, 2)).toBe('joining');
    expect(partPhase('hook', false, leave, 2)).toBe('leaving');
    expect(partPhase('hook', false, leave, 3.1)).toBe('idle');
  });

  it('measures progress and beats left against the heard time', () => {
    expect(progress(1, 3, 2)).toBeCloseTo(0.5);
    expect(progress(1, 3, 5)).toBe(1);
    expect(beatsUntil(3, 2, 0.5)).toBe(2);
    expect(beatsUntil(3, 2.9, 0.5)).toBe(1);
    expect(beatsUntil(3, 3, 0.5)).toBe(0);
  });
});

describe('live phrase keys', () => {
  it('offer the 4+4 phrases on keys 1–8, chords first', () => {
    expect(PLAY_KEYS.map((k) => k.key)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(PLAY_KEYS.filter((k) => k.bank === 'chords')).toHaveLength(4);
    const banks = playPhrases();
    expect(banks.chords.map((p) => p.key)).toEqual(['1', '2', '3', '4']);
    expect(banks.melody.map((p) => p.key)).toEqual(['5', '6', '7', '8']);
  });

  it('start on the beat just heard if pressed within the grace window, otherwise the next beat', () => {
    const grace = 0.1 / (60 / 122 / 4); // 0.1 s in sixteenths at 122 BPM
    expect(startStepFor(8.5, grace)).toBe(8);
    expect(startStepFor(9.2, grace)).toBe(12);
    // never more than one beat away
    for (let s = 0; s < 16; s += 0.25) expect(startStepFor(s, grace) - s).toBeLessThanOrEqual(4);
  });
});
