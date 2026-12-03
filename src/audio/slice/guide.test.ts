import { describe, it } from 'vitest';
import fc from 'fast-check';
import { A9, E_GS, CSM7, BSUS, B } from '../signature/sketch';
import { mod } from '../signature/score';
import { KEYS, fitPitch } from './music';
import { guideAndSound } from './guide';

const CHORDS = [A9, E_GS, CSM7, BSUS, B];

describe('guideAndSound', () => {
  it('Property 4: Guide and sounded pitch always agree, and no on-beat clash', () => {
    // Feature: enchanted-instrument, Property 4
    // **Validates: Requirements 3.17**
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: KEYS.length - 1 }),
        fc.constantFrom(...CHORDS),
        fc.boolean(),
        (key, chord, onBeat) => {
          const { sounded, guided } = guideAndSound(key, chord, onBeat);
          if (sounded !== fitPitch(KEYS[key], chord, onBeat)) return false;
          if (guided !== chord.tones.includes(mod(sounded, 12))) return false;
          if (onBeat && chord.tones.some((t) => mod(sounded - t, 12) === 1)) return false;
          return true;
        },
      ),
      { numRuns: 200 },
    );
  });
});
