import { describe, expect, it } from 'vitest';
import { encodeWav, fadeOut, firstSound, joinBlocks, songFileName } from './wav';

const str = (v: DataView, at: number, n: number) => String.fromCharCode(...Array.from({ length: n }, (_, i) => v.getUint8(at + i)));

describe('the saved song file', () => {
  it('is a 16-bit stereo PCM WAV at the recording rate', () => {
    const l = new Float32Array([0, 0.5, -0.5, 1]);
    const r = new Float32Array([0, -1, 2, Number.NaN]);
    const v = new DataView(encodeWav(l, r, 48000));
    expect(str(v, 0, 4)).toBe('RIFF');
    expect(str(v, 8, 4)).toBe('WAVE');
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(24, true)).toBe(48000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(16);
    expect(v.getUint32(4, true)).toBe(36 + 16);
    expect(v.byteLength).toBe(44 + 16);
  });
  it('interleaves left and right, and clips anything out of range', () => {
    const v = new DataView(encodeWav(new Float32Array([0.5, 1]), new Float32Array([-1, 3]), 44100));
    expect(v.getInt16(44, true)).toBe(Math.round(0.5 * 0x7fff));
    expect(v.getInt16(46, true)).toBe(-0x8000);
    expect(v.getInt16(48, true)).toBe(0x7fff);
    expect(v.getInt16(50, true)).toBe(0x7fff);
  });
  it('fades the last moment to silence and leaves the rest untouched', () => {
    const l = new Float32Array(10).fill(1);
    const r = new Float32Array(10).fill(-1);
    fadeOut(l, r, 4);
    expect(Array.from(l.slice(0, 6))).toEqual([1, 1, 1, 1, 1, 1]);
    expect(l[9]).toBe(0);
    expect(r[9] === 0).toBe(true);
    expect(l[8]).toBeCloseTo(0.25);
    expect(l[6]).toBeCloseTo(0.75);
    fadeOut(new Float32Array(2), new Float32Array(2), 10); // longer than the sound: no error
  });
  it('joins recorded blocks in order', () => {
    expect(Array.from(joinBlocks([new Float32Array([1, 2]), new Float32Array([3])]))).toEqual([1, 2, 3]);
  });
  it('starts just before the first sound', () => {
    const l = new Float32Array(48000);
    l[24000] = 0.2;
    expect(firstSound(l, new Float32Array(48000), 48000)).toBe(24000 - 2400);
    expect(firstSound(new Float32Array(10), new Float32Array(10), 48000)).toBe(0);
  });
  it('is named after the spell, or the grimoire when the spell has no name', () => {
    expect(songFileName('Lunara’s Lament')).toBe('spellbound-lunaras-lament.wav');
    expect(songFileName('The Hollow Requiem', 'Moonfall')).toBe('spellbound-moonfall.wav');
    expect(songFileName('Solenne’s Ascent', '  Zoë’s Dawn / ✨ ')).toBe('spellbound-zoes-dawn.wav');
    expect(songFileName('Solenne’s Ascent', ' ✨ ')).toBe('spellbound-solennes-ascent.wav');
  });
});
