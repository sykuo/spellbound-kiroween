import { describe, expect, it } from 'vitest';
import { SCALE_PCS, isAvoid, mod, onBeat } from '../lofi/harmony';
import {
  EMPTY_SONG,
  LISTEN_BARS,
  RESOLVED_RING,
  RING,
  RINGS,
  TAKE_STEPS,
  bassNote,
  createNote,
  finishTake,
  keepWindow,
  layerLoop,
  layerNotes,
  loopNotesAt,
  loopOf,
  loopPosition,
  nextStep,
  partNote,
  recentPlayed,
  resolveNote,
  shape,
  withMuted,
  withTake,
  withVersion,
  withoutLastNote,
  withoutTake,
  type Played,
  type PhraseNote,
} from './create';
import { chordAt } from './music';

const circ = (a: number, b: number) => Math.min(Math.abs(a - b), TAKE_STEPS - Math.abs(a - b));
/** A slightly sloppy human performance (steps from the phrase start). */
const sloppy: PhraseNote[] = [
  { pad: 0, step: 0.3 },
  { pad: 2, step: 3.8 },
  { pad: 4, step: 6.2 },
  { pad: 3, step: 7.1 },
  { pad: 5, step: 12.4 },
  { pad: 7, step: 17.6 },
  { pad: 6, step: 20.1 },
  { pad: 4, step: 27.7 },
];
const groove: PhraseNote[] = [
  { pad: 1, step: 0.2 },
  { pad: 1, step: 3.1 },
  { pad: 4, step: 6.3 },
  { pad: 3, step: 10.1 },
  { pad: 1, step: 16.2 },
  { pad: 6, step: 22.4 },
];

describe('melody notes always fit', () => {
  it('stay in the key, never clash on a beat, and move at most a semitone', () => {
    for (let bar = 0; bar < 8; bar++)
      for (let s = 0; s < 16; s += 0.25)
        for (let pad = 0; pad < 8; pad++) {
          const m = createNote(pad, bar, s);
          expect(SCALE_PCS).toContain(mod(m, 12));
          if (onBeat(s)) expect(isAvoid(mod(m, 12), chordAt(bar))).toBe(false);
          expect(Math.abs(m - createNote(pad, 0, 1))).toBeLessThanOrEqual(1);
        }
  });

  it('keep the keys in order, low to high', () => {
    for (let bar = 0; bar < 4; bar++)
      for (const s of [0, 1, 4, 6])
        for (let pad = 1; pad < 8; pad++) expect(createNote(pad, bar, s)).toBeGreaterThan(createNote(pad - 1, bar, s));
  });
});

describe('bass keys follow the chord', () => {
  it('the second key is always the root, and every key is a note of the chord (or its 9th)', () => {
    for (let bar = 0; bar < 8; bar++) {
      const c = chordAt(bar);
      expect(bassNote(1, bar)).toBe(c.bassRoot);
      for (let pad = 0; pad < 8; pad++) {
        const pc = mod(bassNote(pad, bar), 12);
        expect(c.tones).toContain(pc);
        expect(SCALE_PCS).toContain(pc);
      }
    }
  });

  it('fifth below, root, octave and fifth are where a beginner expects them', () => {
    for (let bar = 0; bar < 4; bar++) {
      const r = chordAt(bar).bassRoot;
      expect(bassNote(0, bar)).toBe(r - 5);
      expect(bassNote(4, bar)).toBe(r + 7);
      expect(bassNote(6, bar)).toBe(r + 12);
    }
  });

  it('runs low to high in the bass register, under the melody', () => {
    for (let bar = 0; bar < 4; bar++)
      for (let pad = 0; pad < 8; pad++) {
        const m = partNote('bass', pad, bar, 0);
        expect(m).toBeGreaterThanOrEqual(36);
        expect(m).toBeLessThanOrEqual(64);
        expect(m).toBeLessThan(partNote('melody', 0, bar, 0));
        if (pad > 0) expect(m).toBeGreaterThan(partNote('bass', pad - 1, bar, 0));
      }
  });

  it('the same key moves with the chords, so one rhythm becomes a bassline', () => {
    const roots = [0, 1, 2, 3].map((bar) => bassNote(1, bar));
    expect(new Set(roots).size).toBe(4);
  });
});

describe('the book always listens', () => {
  const at = (bar: number, notes: PhraseNote[]): Played[] => notes.map((n) => ({ pad: n.pad, step: bar * 16 + n.step }));

  it('Keep takes the last two bars played, aligned to the bar lines', () => {
    const played = at(20, sloppy);
    const w = keepWindow(played, 20 * 16 + 30)!;
    expect(w.startBar).toBe(20);
    finishTake(w.raw, w.startBar)!.original.forEach((n, i) => expect(n.step).toBeCloseTo(sloppy[i].step, 9));
  });

  it('only the last two bars: older notes are left out', () => {
    const played = [...at(16, [{ pad: 7, step: 2 }]), ...at(20, sloppy)];
    const w = keepWindow(played, 20 * 16 + 31)!;
    expect(w.raw.some((n) => n.pad === 7 && n.step < 0)).toBe(false);
    expect(finishTake(w.raw, w.startBar)!.original).toHaveLength(sloppy.length);
  });

  it('a one-bar idea is kept with the bar it was played in last', () => {
    const played = at(9, [{ pad: 0, step: 0.1 }, { pad: 3, step: 4.2 }, { pad: 5, step: 8 }]);
    const w = keepWindow(played, 9 * 16 + 12)!;
    expect(w.startBar).toBe(8); // the two bars ending after bar 9
    const t = finishTake(w.raw, w.startBar)!;
    [16.1, 20.2, 24].forEach((s, i) => expect(t.original[i].step).toBeCloseTo(s, 9));
  });

  it('a note just before the bar line is kept (it belongs to the phrase)', () => {
    const played = at(4, [{ pad: 2, step: 2 }, { pad: 4, step: 31.6 }]);
    const t = finishTake(keepWindow(played, 4 * 16 + 32)!.raw, 4)!;
    expect(t.original.map((n) => n.pad)).toEqual([2, 4]);
  });

  it('nothing to keep when nothing was played recently', () => {
    expect(keepWindow([], 100)).toBeNull();
    expect(keepWindow(at(1, sloppy), 1 * 16 + 32 + LISTEN_BARS * 16 + 1)).toBeNull();
  });

  it('keeping again without new notes gives the same phrase; new notes replace it', () => {
    const played = at(20, sloppy);
    const a = keepWindow(played, 20 * 16 + 30)!;
    expect(keepWindow(played, 20 * 16 + 34)).toEqual(a);
    const more = [...played, ...at(22, [{ pad: 1, step: 3 }])];
    expect(keepWindow(more, 22 * 16 + 4)!.startBar).toBe(21);
  });

  it('the buffer forgets old notes but keeps everything Keep could use', () => {
    const played = [...at(0, sloppy), ...at(20, sloppy)];
    const kept = recentPlayed(played, 20 * 16 + 30);
    expect(kept.every((p) => p.step >= 20 * 16 - 2 * 16)).toBe(true);
    expect(keepWindow(kept, 20 * 16 + 30)).toEqual(keepWindow(played, 20 * 16 + 30));
  });
});

describe('undo', () => {
  it('removes the last note of the kept phrase and keeps the rest', () => {
    const t = finishTake(sloppy, 3)!;
    const u = withoutLastNote(t)!;
    expect(u.original).toEqual(t.original.slice(0, -1));
    expect(u.polished).toHaveLength(t.original.length - 1);
    expect(u.startBar).toBe(3);
  });

  it('undoing the only note empties the layer', () => {
    const t = finishTake([{ pad: 1, step: 2 }], 0)!;
    expect(withoutLastNote(t)).toBeNull();
    const s = withoutTake(withTake(EMPTY_SONG, 'melody', t), 'melody');
    expect(s.melody.take).toBeNull();
  });
});

describe('phrase shape', () => {
  it('a one-bar melody is answered by itself in the second bar', () => {
    const one = finishTake([{ pad: 0, step: 0 }, { pad: 3, step: 4 }, { pad: 5, step: 10 }], 0)!.polished;
    const s = shape(one, 'melody');
    expect(s.notes.map((n) => [n.pad, n.step])).toEqual([[0, 0], [3, 4], [5, 10], [0, 16], [3, 20], [5, 26]]);
  });

  it('an idea played in the second bar is answered in the first', () => {
    const s = shape([{ pad: 2, step: 18 }], 'bass');
    expect(s.notes.map((n) => n.step)).toEqual([2, 18]);
  });

  it('a two-bar phrase keeps all its notes; only the melody resolves its last note', () => {
    const p = finishTake(sloppy, 0)!.polished;
    expect(shape(p, 'melody').notes).toEqual(p);
    expect(shape(p, 'melody').resolve).toBe(p.length - 1);
    expect(shape(finishTake(groove, 0)!.polished, 'bass').resolve).toBeUndefined();
  });

  it('the resolved ending lands on a note of the chord, close to what was played', () => {
    for (let bar = 0; bar < 4; bar++)
      for (let pad = 0; pad < 8; pad++) {
        const written = createNote(pad, bar, 8);
        const r = resolveNote(written, bar);
        expect(chordAt(bar).tones.slice(0, 4)).toContain(mod(r, 12));
        expect(Math.abs(r - written)).toBeLessThanOrEqual(2);
      }
  });

  it('the resolved note rings a little longer', () => {
    const s = shape(finishTake([{ pad: 0, step: 0 }, { pad: 4, step: 8 }], 0)!.polished, 'melody');
    const l = loopOf(s.notes, 0, 'melody', s.resolve);
    expect(l.rings[s.resolve!]).toBeGreaterThan(RINGS.melody);
    expect(l.rings[s.resolve!]).toBeLessThanOrEqual(RESOLVED_RING);
  });

  it('As played is the original: no repetition, no resolution', () => {
    const one = finishTake([{ pad: 0, step: 0.2 }, { pad: 3, step: 4.3 }], 0)!;
    const song = withVersion(withTake(EMPTY_SONG, 'melody', one), 'melody', 'original');
    const l = layerLoop(song.melody, 'melody')!;
    expect(l.notes).toEqual(one.original);
    expect(l.resolve).toBeUndefined();
    const shaped = layerLoop(withVersion(song, 'melody', 'polished').melody, 'melody')!;
    expect(shaped.notes).toHaveLength(4);
  });
});

describe('capture keeps what was played', () => {
  it('an empty take is no take', () => {
    expect(finishTake([], 4)).toBeNull();
  });

  it('keeps every note, in order, with its own key', () => {
    const t = finishTake(sloppy, 4)!;
    expect(t.original.map((n) => n.pad)).toEqual(sloppy.map((n) => n.pad));
    expect(t.original.map((n) => n.step)).toEqual(sloppy.map((n) => n.step));
  });

  it('polish is gentle: same notes, same order, each moved less than a sixteenth', () => {
    const t = finishTake(sloppy, 0)!;
    expect(t.polished.map((n) => n.pad)).toEqual(t.original.map((n) => n.pad));
    t.polished.forEach((n, i) => expect(circ(n.step, t.original[i].step)).toBeLessThan(1));
    const off = (ns: PhraseNote[]) => ns.reduce((s, n) => s + Math.abs(n.step - Math.round(n.step)), 0);
    expect(off(t.polished)).toBeLessThan(off(t.original) * 0.5);
  });

  it('two different performances stay two different loops', () => {
    expect(finishTake(groove, 0)!.polished).not.toEqual(finishTake(sloppy, 0)!.polished);
  });
});

describe('two layers on one clock', () => {
  const mel = finishTake(sloppy, 3)!;
  const bass = finishTake(groove, 6)!;
  const both = withTake(withTake(EMPTY_SONG, 'melody', mel), 'bass', bass);

  it('keeping the bass never touches the melody, and the other way round', () => {
    const s1 = withTake(EMPTY_SONG, 'melody', mel);
    const s2 = withTake(s1, 'bass', bass);
    expect(s2.melody).toBe(s1.melody);
    expect(withTake(s2, 'melody', finishTake([{ pad: 5, step: 2 }], 9)).bass).toBe(s2.bass);
    expect(withTake(both, 'bass', null)).toBe(both);
  });

  it('timing and mute belong to each layer', () => {
    const s = withMuted(withVersion(both, 'melody', 'original'), 'bass', true);
    expect(layerNotes(s.melody)).toEqual(mel.original);
    expect(s.bass.muted).toBe(true);
    expect(s.melody.muted).toBe(false);
    expect(layerLoop(EMPTY_SONG.bass, 'bass')).toBeNull();
  });

  it('both loops repeat every two bars from where they were played', () => {
    const m = layerLoop(both.melody, 'melody')!;
    const b = layerLoop(both.bass, 'bass')!;
    for (let bar = 6; bar < 16; bar++) {
      expect(loopNotesAt(m, bar)).toEqual(loopNotesAt(m, bar + 2));
      expect(loopNotesAt(b, bar)).toEqual(loopNotesAt(b, bar + 2));
    }
    expect(loopPosition(m, 3 * 16)).toBe(0);
    expect(loopPosition(m, 4 * 16)).toBe(0.5);
    for (const r of m.rings) expect(r).toBeLessThanOrEqual(Math.max(RING, RESOLVED_RING));
  });

  it('guides the next step without locking anything', () => {
    expect(nextStep(EMPTY_SONG, 'melody')).toBe('melody');
    expect(nextStep(withTake(EMPTY_SONG, 'melody', mel), 'melody')).toBe('add-bass');
    expect(nextStep(withTake(EMPTY_SONG, 'melody', mel), 'bass')).toBe('bass');
    expect(nextStep(EMPTY_SONG, 'bass')).toBe('bass');
    expect(nextStep(both, 'melody')).toBe('song');
  });
});
