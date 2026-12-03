import { describe, expect, it } from 'vitest';
import { mod } from '../signature/score';
import { CINEMATIC_SAMPLES } from './cinematicSamples.gen';
import { BAR, chordAt, ctx, onBeat } from './music';
import { REFERENCE_BARS, REFERENCE_CHORDS, REFERENCE_MELODY, REFERENCE_STATES, referenceBar, referenceChordAt, type RefEvent, type ReferenceState } from './reference';

const LOOP = REFERENCE_BARS * BAR;
const all = (state: ReferenceState) => Array.from({ length: REFERENCE_BARS }, (_, b) => referenceBar(b, state).map((e) => ({ ...e, step: b * BAR + e.at }))).flat();
type Note = Extract<RefEvent, { type: 'note' }> & { step: number };
const notes = (state: ReferenceState) => all(state).filter((e): e is Note => e.type === 'note');

describe('reference harmony', () => {
  it('uses the product’s chords, bar for bar', () => {
    for (let s = 0; s < LOOP; s++) {
      const a = referenceChordAt(s);
      const b = chordAt(s, ctx(null));
      expect(a.name).toBe(b.name);
      expect([...a.tones].sort()).toEqual([...b.tones].sort());
    }
  });
  it('every string and pad note belongs to its chord', () => {
    for (const st of REFERENCE_STATES)
      for (const n of notes(st).filter((n) => ['violins', 'celli', 'pad', 'pluck', 'bass'].includes(n.voice))) {
        // a bass note may anticipate the next chord by an eighth (no more)
        const ok = [n.step, ...(n.voice === 'bass' && n.dur <= 2 ? [n.step + 2] : [])].some((s) => referenceChordAt(mod(s, LOOP)).tones.includes(mod(n.midi, 12)));
        expect(ok, `${st} ${n.voice} ${n.midi} at ${n.step}`).toBe(true);
      }
  });
});

describe('reference melody', () => {
  it('spans four bars and ends with a breath before the loop', () => {
    const end = Math.max(...REFERENCE_MELODY.map((n) => n.pos + n.len));
    expect(end).toBeLessThanOrEqual(LOOP - 2);
  });
  it('every note on a beat, and every long note, belongs to the chord under it', () => {
    for (const n of REFERENCE_MELODY) if (onBeat(n.pos) || n.len >= 4) expect(referenceChordAt(n.pos).tones, `${n.midi} at ${n.pos}`).toContain(mod(n.midi, 12));
  });
  it('repeats its motif in bar 3', () => {
    const head = (b: number) => REFERENCE_MELODY.filter((n) => Math.floor(n.pos / BAR) === b).slice(0, 3).map((n) => [n.midi, n.pos - b * BAR, n.len]);
    expect(head(2)).toEqual(head(0));
  });
  it('has no harsh peak: nothing above F#5, and the highest notes are not the loudest', () => {
    const top = Math.max(...REFERENCE_MELODY.map((n) => n.midi));
    expect(top).toBeLessThanOrEqual(78);
    const loudest = Math.max(...REFERENCE_MELODY.map((n) => n.vel));
    for (const n of REFERENCE_MELODY.filter((n) => n.midi === top)) expect(n.vel).toBeLessThan(loudest);
    expect(loudest).toBeLessThanOrEqual(0.6);
  });
  it('neighbouring notes never share one strength (no machine-identical attacks)', () => {
    for (let i = 1; i < REFERENCE_MELODY.length; i++) expect(REFERENCE_MELODY[i].vel).not.toBe(REFERENCE_MELODY[i - 1].vel);
  });
  it('resolves: E held over Bsus4 falls to D# as the chord turns to B', () => {
    const [sus, res] = REFERENCE_MELODY.slice(-2);
    expect(referenceChordAt(sus.pos).name).toBe('Bsus4');
    expect(referenceChordAt(res.pos).name).toBe('B');
    expect(sus.midi - res.midi).toBe(1);
  });
  it('is the same melody, at the same times, in every state', () => {
    const shape = (st: ReferenceState) => notes(st).filter((n) => n.melody).map((n) => [n.midi, n.step, n.dur]);
    expect(shape('awakening')).toEqual(shape('enchanted'));
    expect(shape('transcendent')).toEqual(shape('enchanted'));
    expect(shape('enchanted')).toHaveLength(REFERENCE_MELODY.length);
  });
});

describe('the three states differ in what plays, not only in how loud', () => {
  const voices = (st: ReferenceState) => new Set(notes(st).map((n) => n.voice));
  const drums = (st: ReferenceState, kind: string) => all(st).filter((e) => e.type === 'drum' && e.kind === kind);
  it('enchanted: strings, piano and bells only, no pulse', () => {
    expect([...voices('enchanted')].sort()).toEqual(['bells', 'celli', 'piano', 'violins']);
    expect(all('enchanted').some((e) => e.type === 'drum')).toBe(false);
  });
  it('awakening: a half-time pulse, a 3-3-2 bass on the chords, plucked eighths', () => {
    for (let b = 0; b < REFERENCE_BARS; b++) {
      const kicks = drums('awakening', 'kick').filter((e) => Math.floor(e.step / BAR) === b).map((e) => e.at);
      expect(kicks.slice(0, 2)).toEqual([0, 8]);
    }
    expect(notes('awakening').filter((n) => n.voice === 'bass').map((n) => mod(n.step, BAR))).toEqual(Array(REFERENCE_BARS).fill([0, 6, 12]).flat());
    expect(notes('awakening').filter((n) => n.voice === 'pluck')).toHaveLength(REFERENCE_BARS * 8);
  });
  it('transcendent: four on the floor, backbeat, rolling bass, sixteenth plucks, pad and a high violin line', () => {
    for (let b = 0; b < REFERENCE_BARS; b++) {
      const at = (kind: string) => drums('transcendent', kind).filter((e) => Math.floor(e.step / BAR) === b).map((e) => e.at);
      expect(at('kick')).toEqual([0, 4, 8, 12]);
      expect(at('clap')).toEqual([4, 12]);
    }
    expect(notes('transcendent').filter((n) => n.voice === 'pluck')).toHaveLength(LOOP);
    expect(notes('transcendent').filter((n) => n.voice === 'bass').filter((n) => n.step % 4 === 2)).toHaveLength(REFERENCE_BARS * 4);
    expect(voices('transcendent').has('pad')).toBe(true);
    expect(notes('transcendent').some((n) => n.voice === 'violins' && n.midi > 77)).toBe(true);
  });
  it('the bass follows the chords: each note is its chord’s root or fifth, or the next chord’s root', () => {
    for (const st of ['awakening', 'transcendent'] as const)
      for (const n of notes(st).filter((n) => n.voice === 'bass')) {
        const c = referenceChordAt(n.step);
        expect([c.root, c.celli[1] - 12, referenceChordAt(mod(n.step + 4, LOOP)).root]).toContain(n.midi);
      }
  });
});

describe('playback safety', () => {
  it('no note outlasts the four bars by more than a bar (nothing hangs over the loop)', () => {
    for (const st of REFERENCE_STATES) for (const n of notes(st)) expect(n.step + n.dur, `${st} ${n.voice}`).toBeLessThanOrEqual(LOOP + BAR);
  });
  it('no voice starts the same pitch twice at one moment', () => {
    for (const st of REFERENCE_STATES) {
      const keys = notes(st).map((n) => `${n.voice}:${n.midi}:${n.step}`);
      expect(new Set(keys).size, st).toBe(keys.length);
    }
  });
  it('every sampled note is within three semitones of a prepared sample', () => {
    const sets = { violins: CINEMATIC_SAMPLES.violins, celli: CINEMATIC_SAMPLES.celli, bells: CINEMATIC_SAMPLES.bells };
    for (const st of REFERENCE_STATES)
      for (const n of notes(st)) {
        const set = sets[n.voice as keyof typeof sets];
        if (!set) continue;
        const near = Math.min(...Object.keys(set).map((m) => Math.abs(Number(m) - n.midi)));
        expect(near, `${n.voice} ${n.midi}`).toBeLessThanOrEqual(3);
      }
  });
  it('chord segments tile every bar', () => {
    for (const segs of REFERENCE_CHORDS) expect(segs.reduce((s, c) => s + c.len, 0)).toBe(BAR);
  });
});
