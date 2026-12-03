import { describe, expect, it } from 'vitest';
import { babble, babbleLength } from './guideVoice';

const PENTA_PCS = [4, 6, 8, 11, 1]; // E F# G# B C#

describe('Vesper’s wordless voice', () => {
  const line = 'Rest on a book to hear its whisper. Choose the one that feels like you today.';
  it('sings only notes of the E major pentatonic, so it never clashes with the music', () => {
    for (const mood of ['none', 'moonlit', 'haunted', 'radiant'] as const) for (const s of babble(line, mood)) expect(PENTA_PCS).toContain(((s.midi % 12) + 12) % 12);
  });
  it('says the same line the same way every time', () => {
    expect(babble(line, 'moonlit')).toEqual(babble(line, 'moonlit'));
  });
  it('is short: about one syllable per three letters, at most about three seconds', () => {
    const s = babble(line);
    expect(s.length).toBeGreaterThan(10);
    expect(s.length).toBeLessThan(line.length / 2);
    expect(babbleLength(babble(line.repeat(6)))).toBeLessThan(3.6);
  });
  it('speaks slower when haunted, faster when radiant', () => {
    expect(babbleLength(babble(line, 'haunted'))).toBeGreaterThan(babbleLength(babble(line, 'moonlit')));
    expect(babbleLength(babble(line, 'radiant'))).toBeLessThan(babbleLength(babble(line, 'moonlit')));
  });
  it('falls at the end of a statement, and says nothing for an empty line', () => {
    const s = babble('All is well.');
    expect(s[s.length - 1].midi).toBe(76);
    expect(babble('   ')).toEqual([]);
  });
});
