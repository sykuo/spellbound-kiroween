import { describe, expect, it } from 'vitest';
import { SCALE_PCS, mod } from '../lofi/harmony';
import { planPhraseStart, realizeMelody, type MelodyPhrase } from '../lofi-keys/phrases';
import { START, continueShift, currentOffer, degreeReached, hintFor, melodyOpen, riseReady, transformsOpen, type Journey } from './journey';
import { EDM_HARMONY, chordAt } from './music';
import { PLAY_KEYS } from './play';

/** ?play maps the home-row stones a s d f j k l ; onto PLAY_KEYS 1–8 in order. */
const STONES = ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'];
const melody = (stone: string) => PLAY_KEYS[STONES.indexOf(stone)].phrase as MelodyPhrase;
const j = (over: Partial<Journey>): Journey => ({ ...START, ...over, chosen: { ...START.chosen, ...over.chosen } });

describe('the journey unlocks by doing, never by waiting', () => {
  it('starts with only the stones, and offers a heartbeat after the first press', () => {
    expect(currentOffer(START)).toBeNull();
    expect(hintFor(START, false, 0)).toBe('Touch a stone');
    expect(currentOffer(j({ chordPlays: 1 }))).toBe('beat');
  });

  it('offers colour right after the heartbeat, and a voice once the player has played a tune', () => {
    expect(currentOffer(j({ chordPlays: 1, chosen: { beat: 'steady' } }))).toBe('colour');
    expect(currentOffer(j({ chordPlays: 1, chosen: { beat: 'steady', colour: 'glow' } }))).toBeNull();
    expect(currentOffer(j({ melodyPlays: 2, chosen: { beat: 'steady', colour: 'glow' } }))).toBe('voice');
  });

  it('opens melody and transformations as soon as they make sense', () => {
    expect(melodyOpen(START)).toBe(false);
    expect(melodyOpen(j({ chosen: { beat: 'deep' } }))).toBe(true);
    expect(melodyOpen(j({ chordPlays: 3 }))).toBe(true);
    expect(transformsOpen(j({ chosen: { beat: 'deep' } }))).toBe(true);
  });

  it('is ready to rise with a heartbeat, a colour and a tune', () => {
    expect(riseReady(j({ chosen: { beat: 'steady', colour: 'glow' } }))).toBe(false);
    expect(riseReady(j({ melodyPlays: 1, chosen: { beat: 'steady', colour: 'glow' } }))).toBe(true);
    expect(riseReady(j({ chosen: { beat: 'steady', colour: 'glow', voice: 'hook' } }))).toBe(true);
  });

  it('stops offering after the drop (parts change from the track instead)', () => {
    expect(currentOffer(j({ chordPlays: 1, drops: 1 }))).toBeNull();
  });
});

describe('melody stones answer one another', () => {
  it('continue from the note the last phrase reached', () => {
    const call = melody('j');
    const answer = melody('k');
    const shift = continueShift({ phrase: call, shift: 0, lengthBeats: 4 }, 4, answer);
    expect(answer.notes[0].deg + shift).toBe(degreeReached(call, 0, 4));
  });

  it('start fresh when the last phrase was long ago', () => {
    expect(continueShift({ phrase: melody('j'), shift: 0, lengthBeats: 4 }, 12, melody('k'))).toBe(0);
    expect(continueShift(null, 0, melody('k'))).toBe(0);
  });

  it('make order matter: J then K is a different line from K then J', () => {
    const [jp, kp] = [melody('j'), melody('k')];
    const jk = realizeMelody(kp, 16, EDM_HARMONY, continueShift({ phrase: jp, shift: 0, lengthBeats: 4 }, 4, kp)).map((n) => n.midi);
    const kj = realizeMelody(jp, 16, EDM_HARMONY, continueShift({ phrase: kp, shift: 0, lengthBeats: 4 }, 4, jp)).map((n) => n.midi);
    const plainK = realizeMelody(kp, 16, EDM_HARMONY, 0).map((n) => n.midi);
    expect(jk).not.toEqual(plainK);
    expect(jk).not.toEqual(kj);
  });

  it('keep continued melodies in key, landing notes on chord tones, within the register', () => {
    for (const prevKey of ['j', 'k', 'l', ';'])
      for (const nextKey of ['j', 'k', 'l', ';'])
        for (const beats of [0, 2, 4, 6, 8]) {
          const next = melody(nextKey);
          const shift = continueShift({ phrase: melody(prevKey), shift: 5, lengthBeats: 8 }, beats, next);
          expect(shift).toBeGreaterThanOrEqual(-4);
          expect(shift).toBeLessThanOrEqual(5);
          for (const start of [0, 16, 32, 48])
            realizeMelody(next, start, EDM_HARMONY, shift).forEach((n, i) => {
              expect(SCALE_PCS).toContain(mod(n.midi, 12));
              if (next.notes[i].land) expect(chordAt(n.bar).tones.slice(0, 4)).toContain(mod(n.midi, 12));
              expect(n.midi).toBeLessThanOrEqual(88);
            });
        }
  });
});

describe('a press is answered at once without leaving the beat grid', () => {
  const grace = 0.1 / (60 / 122 / 4);
  it('lands on the beat just heard within the grace window (no pickup needed)', () => {
    expect(planPhraseStart(8.5, 9, grace)).toEqual({ anchor: 8, pickup: null });
  });
  it('otherwise starts on the next beat, with a pickup on the next sixteenth', () => {
    expect(planPhraseStart(9.5, 10.2, grace)).toEqual({ anchor: 12, pickup: 11 });
  });
  it('never sounds the first note more than a sixteenth after the press (scheduling clock)', () => {
    for (let h = 0; h < 16; h += 0.13) {
      const now = h + 0.4; // the scheduling clock runs a little ahead of what is heard
      const { anchor, pickup } = planPhraseStart(h, now, grace);
      const first = pickup ?? Math.max(anchor, now);
      expect(first - now).toBeLessThanOrEqual(1 + 1e-6);
      if (pickup !== null) expect(pickup).toBeLessThan(anchor);
      expect(anchor % 4).toBe(0);
    }
  });
});
