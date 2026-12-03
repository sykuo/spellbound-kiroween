import { describe, expect, it } from 'vitest';
import { anchoredTaps, captureProgress, captureState, fallbackStart, keptNotes } from './create';
import { BAR, DEFAULT_GROOVE_TAPS, TAKE, beginTake, bookBar, closeBeat, beginBeat, beatTap, closeTake, emptyPlan, eventsAt, motifHits, takeNoteOff, takeNoteOn, tapsAt, timed, type Plan } from './music';
import { SEED_PHRASE } from './seed';

/** Plays a little phrase from a first note heard at `first` (steps), as a user would. */
function playPhrase(first: number) {
  const t = beginTake(first, 2);
  takeNoteOff(t, first + 1.6, 2);
  takeNoteOn(t, first + 4.3, 4);
  takeNoteOff(t, first + 7.9, 4);
  takeNoteOn(t, first + 9.8, 5);
  return t;
}

describe('melody capture timing', () => {
  it('starts the capture window at the bar line the first note falls in, and lasts two turns', () => {
    const t = playPhrase(3 * BAR + 1.2);
    expect(t.start).toBe(3 * BAR);
    expect(t.end).toBe(3 * BAR + TAKE);
    expect(t.notes[0].pos).toBeCloseTo(1.2);
  });
  it('a first note in the last beat of a bar is a pickup into the next bar', () => {
    const t = beginTake(2 * BAR + 13, 0);
    expect(t.start).toBe(3 * BAR);
    expect(t.notes[0].pos).toBeCloseTo(-3);
  });
  it('records pitch and timing, and rejects notes after the window closes', () => {
    const t = playPhrase(BAR);
    expect(t.notes.map((n) => n.key)).toEqual([2, 4, 5]);
    expect(takeNoteOn(t, t.end, 7)).toBe(false);
    expect(t.notes).toHaveLength(3);
  });
  it('cuts a note still held at the end of the window', () => {
    const t = playPhrase(0);
    const m = closeTake(t);
    const last = m.notes[2];
    expect(last.pos + last.len).toBeCloseTo(TAKE);
  });
});

describe('forgiving quantization (tidied)', () => {
  it('moves every note halfway to the nearest eighth, keeping order', () => {
    const m = closeTake(playPhrase(0.6));
    const tidy = timed(m.notes, 'tidied');
    m.notes.forEach((n, i) => {
      const grid = Math.round(n.pos / 2) * 2;
      expect(Math.abs(tidy[i].pos - grid)).toBeCloseTo(Math.abs(n.pos - grid) / 2);
    });
    const ps = tidy.map((n) => n.pos);
    expect([...ps].sort((a, b) => a - b)).toEqual(ps);
  });
});

describe('loop boundaries', () => {
  const m = closeTake(playPhrase(2 * BAR + 0.4));
  const plan: Plan = { ...emptyPlan(), motif: m, timing: 'tidied' };
  const hitSteps = (from: number, to: number) => {
    const out: number[] = [];
    for (let s = from; s < to; s++) for (const h of motifHits(s, plan)) out.push(h.p);
    return out;
  };
  it('plays nothing back before the window has closed', () => {
    expect(hitSteps(0, m.from)).toEqual([]);
  });
  it('repeats the phrase from the window end, once per two-bar turn, at the same positions', () => {
    const first = hitSteps(m.from, m.from + TAKE).map((p) => p - m.from);
    const second = hitSteps(m.from + TAKE, m.from + 2 * TAKE).map((p) => p - m.from - TAKE);
    expect(first).toHaveLength(3);
    expect(second).toEqual(first);
    expect(first[0]).toBeGreaterThanOrEqual(0);
  });
});

describe('melody and groove stay together', () => {
  it('the tapped beat and the phrase share the bar lines', () => {
    const m = closeTake(playPhrase(BAR));
    const bt = beginBeat(m.from + 0.2);
    beatTap(bt, m.from + 6.1);
    beatTap(bt, m.from + 9.9);
    const taps = closeBeat(bt);
    expect(taps).toEqual([0, 6, 10]);
    const plan: Plan = { ...emptyPlan(), motif: m, beat: { taps, at: Math.floor(m.from / BAR) } };
    const kicks: number[] = [];
    const motifSteps: number[] = [];
    for (let s = m.from; s < m.from + TAKE; s++)
      for (const e of eventsAt(s, plan)) {
        if (e.type === 'drum' && e.kind === 'kick') kicks.push(s - m.from);
        if (e.type === 'note' && e.motif) motifSteps.push(s - m.from);
      }
    expect(kicks).toEqual([0, 6, 10, 16, 22, 26]);
    expect(motifSteps.length).toBe(3);
  });
});

describe('Create stage: capture state, empty takes and Retry', () => {
  it('moves listening → recording → playing round', () => {
    expect(captureState({ armed: true, recording: false, hasMelody: false })).toBe('listening');
    expect(captureState({ armed: false, recording: true, hasMelody: false })).toBe('recording');
    expect(captureState({ armed: false, recording: false, hasMelody: true })).toBe('looping');
    // Retry: armed again with the melody gone
    expect(captureState({ armed: true, recording: false, hasMelody: false })).toBe('listening');
    // free play before recording: nothing armed, nothing recorded
    expect(captureState({ armed: false, recording: false, hasMelody: false })).toBe('exploring');
  });
  it('shows how far through the window or the phrase the music is', () => {
    const take = { start: 32, end: 64 };
    expect(captureProgress('recording', 48, take, null)).toBeCloseTo(0.5);
    expect(captureProgress('recording', 30, take, null)).toBe(0);
    const motif = { notes: [], origin: 32, from: 64 };
    expect(captureProgress('looping', 60, null, motif)).toBe(0);
    expect(captureProgress('looping', 72, null, motif)).toBeCloseTo(0.25);
    expect(captureProgress('listening', 72, null, null)).toBe(0);
  });
  it('an empty recording falls back to the book’s melody, never to silence', () => {
    expect(keptNotes([], SEED_PHRASE.notes)).toBe(SEED_PHRASE.notes);
    expect(keptNotes(null, SEED_PHRASE.notes)).toBe(SEED_PHRASE.notes);
    const mine = closeTake(playPhrase(0)).notes;
    expect(keptNotes(mine, SEED_PHRASE.notes)).toBe(mine);
  });
  it('the fallback starts on an even bar line, where the two-bar phrase was written', () => {
    expect(fallbackStart(4)).toBe(4 * BAR);
    expect(fallbackStart(5)).toBe(6 * BAR);
  });
});

describe('Build: the groove, then the user’s rhythm', () => {
  const groove = { taps: DEFAULT_GROOVE_TAPS, at: 2 };
  const kicks = (bar: number, plan: Plan) => bookBar(bar, plan).filter((e) => e.type === 'drum' && e.kind === 'kick').map((e) => e.at);
  const bass = (bar: number, plan: Plan) => bookBar(bar, plan).filter((e) => e.type === 'note' && e.inst === 'bass').map((e) => e.at);
  it('tapped rhythms keep exactly the user’s taps: a slightly late or early downbeat moves onto one, nothing is added', () => {
    expect(anchoredTaps([1, 5, 8, 12])).toEqual([0, 5, 8, 12]);
    expect(anchoredTaps([15, 6, 10])).toEqual([0, 6, 10]);
    expect(anchoredTaps([6, 10])).toEqual([6, 10]);
    expect(anchoredTaps([0, 1, 11])).toEqual([0, 1, 11]);
    expect(anchoredTaps([0, 3, 3, 11])).toEqual([0, 3, 11]);
    expect(anchoredTaps([])).toEqual([]);
  });
  it('the full groove keeps playing while the user taps (no drop to a bare pulse)', () => {
    const tapping: Plan = { ...emptyPlan(), groove, grooveUsing: 'default', beatMode: true, beat: null };
    expect(tapsAt(3, tapping)?.taps).toEqual(DEFAULT_GROOVE_TAPS);
    expect(kicks(3, tapping)).toEqual(DEFAULT_GROOVE_TAPS);
    expect(bass(3, tapping).length).toBeGreaterThan(0);
  });
  it('the tried rhythm replaces the default kick and moves the bass onto the user’s taps', () => {
    const mine = anchoredTaps([1, 6, 10]);
    const tried: Plan = { ...emptyPlan(), groove, grooveUsing: 'default', beatMode: true, beat: { taps: mine, at: 3 } };
    expect(kicks(4, tried)).toEqual(mine);
    expect(bass(4, tried)).toEqual(mine);
    const def: Plan = { ...emptyPlan(), groove, grooveUsing: 'default' };
    expect(bass(4, def)).not.toEqual(bass(4, tried));
  });
});
