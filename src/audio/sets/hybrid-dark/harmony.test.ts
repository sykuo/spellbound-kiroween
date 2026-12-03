import { describe, expect, it } from 'vitest';
import {
  BARS,
  MOOD_IDS,
  MOODS,
  allowedPcs,
  bassBar,
  chordAt,
  harpBar,
  kickSteps,
  notesInRange,
  padBar,
  pcInOctave,
  percBar,
  sectionAt,
  type Energy,
  type MoodId,
  type NoteEvent,
} from './harmony';

const ENERGIES: Energy[] = [0, 1, 2];
const BARS_LIST = Array.from({ length: BARS }, (_, i) => i);
const pc = (n: number) => ((n % 12) + 12) % 12;
const cycle = (fn: (m: MoodId, e: Energy, b: number) => unknown[], m: MoodId, e: Energy) =>
  BARS_LIST.flatMap((b) => fn(m, e, b));

describe('moods', () => {
  it.each(MOOD_IDS)('%s: 8 chords, centred on D, cadence on A major, chords fit the allowed set', (m) => {
    const mood = MOODS[m];
    expect(mood.chords).toHaveLength(8);
    expect(mood.chords[0].name).toBe('Dm');
    expect(mood.chords[7].name).toBe('A');
    expect(mood.scale).toContain(2); // D
    for (const c of mood.chords) {
      expect(c.tones).toHaveLength(3);
      // only the A-major cadence may borrow notes from outside the mode (C#, and E in phrygian)
      const outside = c.tones.filter((t) => !mood.scale.includes(t));
      expect(outside.length).toBeLessThanOrEqual(c.name === 'A' ? 2 : 0);
    }
  });

  it.each(MOOD_IDS)('%s: no cross-relation between an altered chord tone and the note it replaces', (m) => {
    for (let b = 0; b < BARS; b += 2) {
      const chord = chordAt(m, b);
      const allowed = allowedPcs(m, chord);
      for (const t of chord.tones) {
        expect(allowed.has(t)).toBe(true);
        if (!MOODS[m].scale.includes(t)) expect(allowed.has(pc(t - 1)), `${m} ${chord.name}: ${t - 1} vs ${t}`).toBe(false);
      }
    }
  });

  it('moods have different progressions and characteristic notes', () => {
    const sig = MOOD_IDS.map((m) => MOODS[m].chords.map((c) => c.name).join(' '));
    expect(new Set(sig).size).toBe(3);
    expect(MOODS.haunted.scale).toContain(10); // Bb
    expect(MOODS.ritual.scale).toContain(3); // Eb
    expect(MOODS.defiant.scale).toContain(11); // B natural
  });

  it('sections: bars 0-7 are A, 8-15 are B, and the cycle repeats', () => {
    expect(BARS_LIST.map(sectionAt).join('')).toBe('AAAAAAAABBBBBBBB');
    expect(sectionAt(16)).toBe('A');
    expect(chordAt('haunted', 16)).toEqual(chordAt('haunted', 0));
  });
});

describe('harmonic compatibility (every mood × energy × bar)', () => {
  for (const m of MOOD_IDS) {
    for (const e of ENERGIES) {
      it(`${m} / energy ${e}`, () => {
        for (const b of BARS_LIST) {
          const chord = chordAt(m, b);
          const allowed = allowedPcs(m, chord);
          const tones = new Set(chord.tones);
          const check = (evs: NoteEvent[], label: string) => {
            for (const n of evs) {
              expect(allowed.has(pc(n.note)), `${label} bar ${b} note ${n.note} not in mode/chord`).toBe(true);
              expect(n.step).toBeGreaterThanOrEqual(0);
              expect(n.step).toBeLessThan(16);
              expect(n.vel).toBeGreaterThan(0);
              expect(n.vel).toBeLessThanOrEqual(1);
            }
          };

          const harp = harpBar(m, e, b);
          check(harp, 'harp');
          for (const n of harp) {
            if (n.step % 8 === 0) expect(tones.has(pc(n.note)), `harp strong beat bar ${b} step ${n.step}`).toBe(true);
            if (n.part === 'arp') expect(tones.has(pc(n.note))).toBe(true);
            // stays within ~3 semitones of the sampled harp range (A2..B5)
            expect(n.note).toBeGreaterThanOrEqual(45);
            expect(n.note).toBeLessThanOrEqual(86);
          }

          const bass = bassBar(m, e, b);
          check(bass, 'bass');
          for (const n of bass) expect(tones.has(pc(n.note)), `bass bar ${b}`).toBe(true);
          expect(bass[0].step).toBe(0);
          expect(pc(bass[0].note)).toBe(chord.root); // root on the downbeat

          const pad = padBar(m, e, b);
          check(pad, 'pad');
          for (const n of pad) expect(tones.has(pc(n.note))).toBe(true);

          for (const d of percBar(m, e, b)) {
            expect(d.step).toBeGreaterThanOrEqual(0);
            expect(d.step).toBeLessThanOrEqual(d.kind === 'swell' ? 16 : 15);
            if (d.kind === 'timp') expect(tones.has(d.pc!)).toBe(true);
          }
        }
      });
    }
  }
});

describe('Energy changes density', () => {
  it.each(MOOD_IDS)('%s: more events at each energy level, for every layer', (m) => {
    for (const fn of [harpBar, bassBar, percBar]) {
      const counts = ENERGIES.map((e) => cycle(fn, m, e).length);
      expect(counts[1]).toBeGreaterThan(counts[0]);
      expect(counts[2]).toBeGreaterThan(counts[1]);
    }
    const shimmer = ENERGIES.map((e) => cycle(padBar, m, e).filter((n) => (n as NoteEvent).part === 'shimmer').length);
    expect(shimmer[0]).toBe(0);
    expect(shimmer[1]).toBeGreaterThan(0);
  });

  it('kick (bass drum) only from Stirring up; ducking follows it', () => {
    expect(cycle(kickSteps, 'haunted', 0)).toHaveLength(0);
    expect(kickSteps('haunted', 1, 0)).toEqual([0, 10]);
    expect(kickSteps('haunted', 2, 7)).not.toContain(10); // fill bar drops the late kick
  });
});

describe('Mood changes the music, not just the label', () => {
  it('bass root sequences differ between moods', () => {
    const roots = MOOD_IDS.map((m) => BARS_LIST.map((b) => bassBar(m, 0, b)[0].note).join(','));
    expect(new Set(roots).size).toBe(3);
  });

  it('the motif uses different notes per mood', () => {
    const motif = (m: MoodId) =>
      cycle(harpBar, m, 1)
        .filter((n) => (n as NoteEvent).part === 'motif')
        .map((n) => (n as NoteEvent).note)
        .join(',');
    expect(new Set(MOOD_IDS.map(motif)).size).toBe(3);
  });

  it('section B differs from section A (melody and drums)', () => {
    for (const m of MOOD_IDS) {
      const a = BARS_LIST.slice(0, 8).map((b) => JSON.stringify(harpBar(m, 1, b))).join();
      const bb = BARS_LIST.slice(8).map((b) => JSON.stringify(harpBar(m, 1, b))).join();
      expect(a).not.toBe(bb);
    }
  });

  it('section transitions: roll into bars 8 and 0, swell peaks on bar 8, gong on bar 0', () => {
    const kinds = (e: Energy, b: number) => percBar('haunted', e, b).map((d) => d.kind);
    expect(kinds(0, 7)).toContain('roll');
    expect(kinds(0, 15)).toContain('roll');
    expect(kinds(1, 7)).toContain('swell');
    expect(kinds(1, 0)).toContain('gong');
    expect(kinds(0, 0)).not.toContain('gong');
  });

  it('the motif plays at Still only in section B', () => {
    const motifBars = (e: Energy) =>
      BARS_LIST.filter((b) => harpBar('haunted', e, b).some((n) => n.part === 'motif'));
    expect(motifBars(0).every((b) => b >= 8)).toBe(true);
    expect(motifBars(1)).toHaveLength(16);
  });
});

describe('helpers', () => {
  it('pcInOctave and notesInRange', () => {
    expect(pcInOctave(2, 50)).toBe(50); // D3
    expect(pcInOctave(0, 50)).toBe(60); // C4
    expect(notesInRange([2, 5, 9], 60, 72)).toEqual([62, 65, 69]);
  });
});

// ───────────────────────────── Milestone 4: playing styles and ending ─────────────────────────────
import { endingBar, tonicChord, type DrumStyle, type HarpStyle } from './harmony';

const HARP_STYLES: HarpStyle[] = ['flowing', 'sparse'];
const DRUM_STYLES: DrumStyle[] = ['ritual', 'pulse'];

describe('playing styles stay harmonically correct and follow Energy', () => {
  for (const m of MOOD_IDS) {
    it(`${m}: every harp style × energy × bar`, () => {
      for (const style of HARP_STYLES) {
        for (const e of ENERGIES) {
          for (const b of BARS_LIST) {
            const chord = chordAt(m, b);
            const allowed = allowedPcs(m, chord);
            for (const n of harpBar(m, e, b, style)) {
              expect(allowed.has(pc(n.note)), `${style} e${e} bar ${b} note ${n.note}`).toBe(true);
              if (n.step % 8 === 0) expect(chord.tones.includes(pc(n.note))).toBe(true);
              expect(n.step).toBeGreaterThanOrEqual(0);
              expect(n.step).toBeLessThan(16);
              expect(n.note).toBeGreaterThanOrEqual(45);
              expect(n.note).toBeLessThanOrEqual(86);
            }
          }
        }
      }
    });

    it(`${m}: every drum style × energy × bar`, () => {
      for (const style of DRUM_STYLES) {
        for (const e of ENERGIES) {
          for (const b of BARS_LIST) {
            const chord = chordAt(m, b);
            for (const d of percBar(m, e, b, style)) {
              expect(d.step).toBeGreaterThanOrEqual(0);
              expect(d.step).toBeLessThanOrEqual(d.kind === 'swell' ? 16 : 15);
              expect(d.vel).toBeGreaterThan(0);
              expect(d.vel).toBeLessThanOrEqual(1);
              if (d.kind === 'timp') expect(chord.tones.includes(d.pc!)).toBe(true);
            }
          }
        }
      }
    });
  }

  it('each style gets denser as Energy rises', () => {
    for (const m of MOOD_IDS) {
      for (const style of HARP_STYLES) {
        const c = ENERGIES.map((e) => BARS_LIST.flatMap((b) => harpBar(m, e, b, style)).length);
        expect(c[1]).toBeGreaterThan(c[0]);
        expect(c[2]).toBeGreaterThan(c[1]);
      }
      for (const style of DRUM_STYLES) {
        const c = ENERGIES.map((e) => BARS_LIST.flatMap((b) => percBar(m, e, b, style)).length);
        expect(c[1]).toBeGreaterThan(c[0]);
        expect(c[2]).toBeGreaterThan(c[1]);
      }
    }
  });

  it('styles are audibly different', () => {
    const harpSig = (s: HarpStyle) => JSON.stringify(BARS_LIST.map((b) => harpBar('haunted', 1, b, s)));
    const drumSig = (s: DrumStyle) => JSON.stringify(BARS_LIST.map((b) => percBar('haunted', 1, b, s)));
    expect(harpSig('flowing')).not.toBe(harpSig('sparse'));
    expect(drumSig('ritual')).not.toBe(drumSig('pulse'));
    // sparse harp plays the motif at every energy; pulse drums mark every beat from Stirring up
    expect(BARS_LIST.every((b) => harpBar('haunted', 0, b, 'sparse').some((n) => n.part === 'motif') || b % 2 === 1)).toBe(true);
    expect(kickSteps('haunted', 1, 0, 'pulse')).toEqual([0, 4, 8, 12]);
  });
});

describe('ending', () => {
  it.each(MOOD_IDS)('%s: resolves on the tonic, with timpani on D and a gong', (m) => {
    const chord = tonicChord(m);
    expect(chord.root).toBe(2);
    const end = endingBar(m);
    for (const n of [...end.harp, ...end.bass, ...end.pad]) expect(chord.tones.includes(pc(n.note))).toBe(true);
    expect(end.perc.find((d) => d.kind === 'timp')?.pc).toBe(2);
    expect(end.perc.some((d) => d.kind === 'gong')).toBe(true);
    expect(end.bass[0].note % 12).toBe(2);
  });
  it('defiant ends on D major, the others on D minor', () => {
    expect(tonicChord('defiant').tones).toContain(6); // F#
    expect(tonicChord('haunted').tones).toContain(5); // F
    expect(tonicChord('ritual').tones).toContain(5);
  });
});

// ───────────────────────────── Milestone 5: rune melody ─────────────────────────────
import { DEFAULT_RUNES, RUNE_LEVELS, runeBar, runeNote } from './harmony';

describe('rune melody', () => {
  const LEVELS = Array.from({ length: RUNE_LEVELS }, (_, i) => i);

  it.each(MOOD_IDS)('%s: every height at every position and bar is compatible; the downbeat is a chord tone', (m) => {
    for (const b of BARS_LIST) {
      const chord = chordAt(m, b);
      const allowed = allowedPcs(m, chord);
      for (let idx = 0; idx < 4; idx++) {
        for (const l of LEVELS) {
          const n = runeNote(m, b, l, idx);
          expect(allowed.has(pc(n)), `${m} bar ${b} rune ${idx} height ${l}`).toBe(true);
          if (idx === 0) expect(chord.tones.includes(pc(n))).toBe(true);
          expect(n).toBeGreaterThanOrEqual(55);
          expect(n).toBeLessThanOrEqual(80); // well inside the sampled harp range
        }
      }
    }
  });

  it.each(MOOD_IDS)('%s: higher is never lower (contour preserved)', (m) => {
    for (const b of BARS_LIST) {
      for (let idx = 0; idx < 4; idx++) {
        const notes = LEVELS.map((l) => runeNote(m, b, l, idx));
        for (let k = 1; k < notes.length; k++) expect(notes[k]).toBeGreaterThanOrEqual(notes[k - 1]);
      }
    }
  });

  it('moving a rune audibly changes the melody (weak-beat runes: every height distinct on the home chord)', () => {
    for (const m of MOOD_IDS) {
      for (let idx = 1; idx < 4; idx++) {
        expect(new Set(LEVELS.map((l) => runeNote(m, 0, l, idx))).size).toBe(RUNE_LEVELS);
      }
      // the downbeat rune still offers several distinct anchors
      expect(new Set(LEVELS.map((l) => runeNote(m, 0, l, 0))).size).toBeGreaterThanOrEqual(4);
    }
  });

  it('a mood change translates the phrase rather than discarding it', () => {
    const phrase = (m: MoodId) => runeBar(m, 2, [1, 5, 6, 3]).map((n) => n.note);
    expect(new Set(MOOD_IDS.map((m) => phrase(m).join())).size).toBeGreaterThan(1); // different notes per mood
    for (const m of MOOD_IDS) expect(phrase(m)).toHaveLength(4);
  });

  it('fixed rhythm: four notes inside one bar with a long-short-medium-medium shape', () => {
    const bar = runeBar('haunted', 0, DEFAULT_RUNES);
    expect(bar.map((n) => n.step)).toEqual([0, 6, 8, 12]);
    expect(bar.map((n) => n.dur)).toEqual([6, 2, 4, 4]);
    expect(runeBar('haunted', 0, DEFAULT_RUNES).map((n) => n.note)).toEqual([62, 65, 69, 67]); // D F A G
  });
});
