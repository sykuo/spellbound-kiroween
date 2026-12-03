import { describe, expect, it } from 'vitest';
import { NO_SPELLS } from '../../audio/slice/music';
import { sigilOf } from './sigil';

const n = (key: number, pos: number) => ({ key, pos, len: 2, vel: 0.6 });

describe('the spell sigil', () => {
  const a = [n(2, 0), n(5, 4), n(7, 8), n(4, 14), n(0, 20), n(3, 26)];
  const b = [n(7, 0), n(6, 6), n(4, 10), n(1, 16), n(2, 22), n(5, 28)];
  it('is the same for the same song, and different for another', () => {
    expect(sigilOf(a, [0, 6, 10], NO_SPELLS, 'moonlit')).toEqual(sigilOf(a, [0, 6, 10], NO_SPELLS, 'moonlit'));
    expect(sigilOf(a, [0, 6, 10], NO_SPELLS, 'moonlit').petal).not.toBe(sigilOf(b, [0, 6, 10], NO_SPELLS, 'moonlit').petal);
  });
  it('has five petals for Lunara, seven for the Requiem, three for Solenne', () => {
    expect(sigilOf(a, [], NO_SPELLS, 'moonlit').fold).toBe(5);
    expect(sigilOf(a, [], NO_SPELLS, 'haunted').fold).toBe(7);
    expect(sigilOf(a, [], NO_SPELLS, 'radiant').fold).toBe(3);
  });
  it('keeps every note inside its slice of the circle, and marks every tap once', () => {
    const s = sigilOf(a, [0, 6, 6, 10, 16], NO_SPELLS, 'haunted');
    expect(s.marks.length).toBe(3);
    for (const p of s.nodes) {
      expect(Math.hypot(p.x - 50, p.y - 50)).toBeLessThan(32);
      expect(Math.atan2(p.x - 50, 50 - p.y)).toBeLessThanOrEqual(Math.PI / 7 + 1e-6);
    }
  });
  it('always has a shape, even with almost no notes', () => {
    expect(sigilOf([n(3, 0)], [], NO_SPELLS, 'radiant').petal).not.toBe('');
  });
});
