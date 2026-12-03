/**
 * Plays Magic Keys phrases on the shared Transport, for any style (lo-fi, electronic).
 * One phrase per bank at a time: a new press (even the same key) replaces the bank's current
 * phrase from its start beat, so repeats are predictable and banks never pile up.
 */
import * as Tone from 'tone';
import { phraseSteps, planPhraseStart, realize, startStepFor, type Bank, type Phrase, type PhraseHarmony } from './sets/lofi-keys/phrases';

export interface PhraseVoice {
  play(midi: number, time: number, dur: number, vel: number): void;
  /** Cut everything sounding from `time` (a new phrase replaces the old one). */
  releaseAll(time: number): void;
  dispose(): void;
}

export interface PhraseStyle {
  bpm: number;
  phrases: Record<Bank, Phrase[]>;
  harmony: PhraseHarmony;
  /** The voice for a bank; `sound` is the selected melody sound, if the style offers a choice. */
  voice(bank: Bank, sound: string): PhraseVoice | undefined;
  /** Random lateness in seconds (a laid-back feel); 0 for tight electronic timing. */
  lateness: number;
  /** A press this many seconds after a beat still lands on that beat (default 0.08). */
  graceSeconds?: number;
  /**
   * Judge presses against the beat the player *hears* (scheduling runs ahead of the speakers by
   * the output latency), so a press on the heard beat isn't pushed to the next one. Off by default.
   */
  heardTiming?: boolean;
  /** Answer a press at once: if the phrase's beat is more than a sixteenth away, sound its opening note softly on the next sixteenth. */
  pickup?: boolean;
}

export interface TriggerOptions {
  /** Start exactly at this transport step (a held key repeating its phrase seamlessly). */
  atStep?: number;
  /** Shift a melody's contour by scale steps (continuing from the last phrase). */
  shift?: number;
}

interface Playing {
  key: string;
  ids: number[];
  start: number; // audio time
  end: number;
  startStep: number;
  endStep: number;
  shift: number;
}

const GRACE_SECONDS = 0.08; // a press this late still lands on the beat just passed

/**
 * Diagnostics (read by the ?perf overlay): per press, how long until its first sound is due, and
 * whether a scheduled first note actually played. Counting only; no effect on the music.
 */
export const phraseStats = {
  triggers: 0,
  pickups: 0,
  firstMissed: 0,
  firstDelays: [] as number[],
  reset() {
    this.triggers = 0;
    this.pickups = 0;
    this.firstMissed = 0;
    this.firstDelays = [];
  },
};

/** Seconds between scheduling and hearing (0–0.3). */
function outputLatency(): number {
  const raw = Tone.getContext().rawContext as AudioContext;
  return Math.min(0.3, Math.max(0, raw.outputLatency || raw.baseLatency || 0));
}

export class PhrasePlayer {
  melodySound = '';
  private playing: Partial<Record<Bank, Playing>> = {};

  constructor(private style: PhraseStyle) {}

  private get s16() {
    return 60 / this.style.bpm / 4;
  }

  /** Returns seconds until the phrase's first sound (the pickup, if any). */
  trigger(bank: Bank, key: string, unitSteps = 4, opts: TriggerOptions = {}): number {
    const phrase = this.style.phrases[bank].find((p) => p.key === key);
    const voice = this.style.voice(bank, this.melodySound);
    if (!phrase || !voice) return 0;
    const tr = Tone.getTransport();
    const stepTicks = tr.PPQ / 4;
    const now = Tone.immediate();
    const nowStep = tr.getTicksAtTime(now) / stepTicks;
    const latency = this.style.heardTiming ? outputLatency() : 0;
    const heardStep = nowStep - latency / this.s16;
    const grace = (this.style.graceSeconds ?? GRACE_SECONDS) / this.s16;
    let start: number;
    let pickup: number | null = null;
    if (opts.atStep !== undefined) start = opts.atStep;
    else if (this.style.pickup && unitSteps === 4) ({ anchor: start, pickup } = planPhraseStart(heardStep, nowStep, grace));
    else start = startStepFor(heardStep, grace, unitSteps);
    const timeOf = (step: number) => now + (step - nowStep) * this.s16;
    const startTime = Math.max(now + 0.005, timeOf(start));
    const firstSound = pickup !== null ? Math.max(now + 0.005, timeOf(pickup)) : startTime;

    this.stop(bank, firstSound);
    const ids: number[] = [];
    // Notes due inside the scheduler's look-ahead window are played directly at their exact time
    // (the Transport has already processed those ticks); later ones go through the Transport so a
    // replacing press can still cancel them.
    const direct = Tone.getContext().lookAhead + 0.04;
    const probe = { played: false, firstTime: Infinity, scheduled: false };
    const fire = (midi: number, time: number, step: number, dur: number, vel: number, delay: number) => {
      const first = probe.firstTime === Infinity;
      if (first) probe.firstTime = time;
      if (time < now + direct) {
        voice.play(midi, Math.max(time, now + 0.005) + delay, dur, vel);
        if (first) probe.played = true;
        return;
      }
      if (first) probe.scheduled = true;
      ids.push(
        tr.scheduleOnce((t) => {
          if (first) probe.played = true;
          voice.play(midi, t + delay, dur, vel);
        }, `${Math.round(step * stepTicks)}i`),
      );
    };

    const shift = phrase.bank === 'melody' ? (opts.shift ?? 0) : 0;
    const notes = realize(phrase, start, this.style.harmony, shift);
    phraseStats.triggers++;
    if (pickup !== null && notes.length) {
      // the opening note (top voice of an opening chord), softly, on the next sixteenth
      const opening = notes.filter((n) => n.step === notes[0].step);
      const top = opening.reduce((a, b) => (b.midi > a.midi ? b : a));
      fire(top.midi, timeOf(pickup), pickup, this.s16 * 0.8, top.vel * 0.5, 0);
      phraseStats.pickups++;
    }
    let firstPast: number | null = null;
    for (const n of notes) {
      const dur = n.dur * this.s16;
      const vel = Math.min(1, n.vel * (0.94 + Math.random() * 0.1)); // a touch of human dynamics
      const late = Math.random() * this.style.lateness;
      const at = timeOf(n.step);
      if (at < now + 0.005) {
        // A late press inside the grace window: play the opening note (or chord) right away;
        // any later notes already past are skipped rather than smeared together.
        if (firstPast === null) firstPast = n.step;
        if (n.step === firstPast) fire(n.midi, now + 0.005, n.step, dur, vel, n.delay);
        continue;
      }
      fire(n.midi, at, n.step, dur, vel, n.delay + late);
    }
    const endStep = start + phraseSteps(phrase);
    this.playing[bank] = { key, ids, start: startTime, end: timeOf(endStep), startStep: start, endStep, shift };
    if (probe.firstTime < Infinity) phraseStats.firstDelays.push(probe.firstTime - now);
    if (probe.scheduled && !probe.played) {
      const mine = this.playing[bank];
      // diagnostics only (not musical timing): check shortly after the first note was due
      setTimeout(() => {
        if (!probe.played && this.playing[bank] === mine) phraseStats.firstMissed++;
      }, Math.max(0, (probe.firstTime - Tone.immediate()) * 1000) + 400);
    }
    return firstSound - now;
  }

  /** Stop the bank's phrase: cancel unplayed notes and cut ringing ones at `time`. */
  stop(bank: Bank, time = Tone.immediate()) {
    const p = this.playing[bank];
    if (!p) return;
    const tr = Tone.getTransport();
    p.ids.forEach((id) => tr.clear(id));
    this.style.voice(bank, this.melodySound)?.releaseAll(time);
    delete this.playing[bank];
  }

  /** Display only: which key is sounding (or queued) in each bank right now. */
  status(): Partial<Record<Bank, { key: string; queued: boolean }>> {
    const now = Tone.immediate();
    const out: Partial<Record<Bank, { key: string; queued: boolean }>> = {};
    for (const bank of ['chords', 'melody'] as Bank[]) {
      const p = this.playing[bank];
      if (p && now < p.end) out[bank] = { key: p.key, queued: now < p.start };
    }
    return out;
  }

  /** The bank's current phrase: audio-time window, transport steps and melody shift. */
  span(bank: Bank): { key: string; start: number; end: number; startStep: number; endStep: number; shift: number } | undefined {
    const p = this.playing[bank];
    return p && { key: p.key, start: p.start, end: p.end, startStep: p.startStep, endStep: p.endStep, shift: p.shift };
  }

  setMelodySound(sound: string) {
    this.stop('melody');
    this.melodySound = sound;
  }
}
