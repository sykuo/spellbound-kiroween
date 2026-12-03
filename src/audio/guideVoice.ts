/**
 * Vesper's voice: a soft, wordless babble (one short sung syllable per few letters), never real words.
 * Every syllable is a note of the E major pentatonic, so the voice can sound over any chord of the piece and
 * never clashes. It goes straight to the speakers: the music's mute and the saved song do not include it.
 * The syllable plan is pure (`babble`), so it can be tested without audio.
 */
import * as Tone from 'tone';
import type { Mood } from './slice/music';

/** E major pentatonic, around the speaking range of a small bright voice (E5 to E6). */
const PENTA = [76, 78, 80, 83, 85, 88];
/** Each grimoire's guide speaks a little differently: lower and slower when haunted, higher when radiant. */
const VOICE: Record<Mood | 'none', { shift: number; rate: number }> = {
  none: { shift: 0, rate: 1 },
  moonlit: { shift: 0, rate: 1 },
  haunted: { shift: -12, rate: 0.82 },
  radiant: { shift: 0, rate: 1.12 },
};

export interface Syllable {
  /** Seconds from the start. */
  at: number;
  dur: number;
  midi: number;
  vel: number;
}

/** A small, repeatable pseudo-random sequence from the text, so the same line always sounds the same. */
function seeded(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * The syllables for a line: about one per three letters (at most 3 seconds of speech), wandering by small
 * steps through the pentatonic, a pause at each comma or full stop, and a fall at the end (a rise for a question).
 */
export function babble(text: string, mood: Mood | 'none' = 'none'): Syllable[] {
  const v = VOICE[mood];
  const rnd = seeded(text);
  const words = text.replace(/[^\p{L}\p{N}\s,.!?;:…]/gu, ' ').trim();
  if (!words) return [];
  const step = 0.075 / v.rate;
  const out: Syllable[] = [];
  let t = 0;
  let idx = 2;
  let letters = 0;
  for (const ch of words) {
    if (t > 3) break;
    if (/[,.;:!?…]/.test(ch)) {
      t += step * 2.2;
      continue;
    }
    if (/\s/.test(ch)) continue;
    if (++letters % 3 !== 1) continue;
    idx = Math.max(0, Math.min(PENTA.length - 1, idx + Math.round((rnd() - 0.5) * 2.6)));
    out.push({ at: t, dur: step * (0.7 + 0.3 * rnd()), midi: PENTA[idx] + v.shift, vel: 0.55 + 0.3 * rnd() });
    t += step * (0.85 + 0.4 * rnd());
  }
  if (out.length) {
    const last = out[out.length - 1];
    const asks = /\?\s*$/.test(text);
    last.midi = (asks ? PENTA[PENTA.length - 2] : PENTA[0]) + v.shift;
    last.dur *= 1.8;
  }
  return out;
}
/** How long a line takes to say, in seconds. */
export const babbleLength = (s: Syllable[]) => (s.length ? s[s.length - 1].at + s[s.length - 1].dur : 0);

export class GuideVoice {
  /** One synth per line: interrupting a line disposes its synth, which silences every syllable still to come. */
  private synth: Tone.FMSynth | null = null;
  private out: Tone.Gain | null = null;
  private filter: Tone.Filter | null = null;

  /** Build the voice's output (after Tone.start()). */
  init() {
    if (this.out) return;
    this.out = new Tone.Gain(Tone.dbToGain(-15)).toDestination();
    this.filter = new Tone.Filter({ type: 'lowpass', frequency: 2600, Q: 0.8 }).connect(this.out);
  }
  private voice() {
    // a soft, slightly breathy "oo-ah": a gentle FM tone, its top rounded off
    return new Tone.FMSynth({
      harmonicity: 2,
      modulationIndex: 2.2,
      oscillator: { type: 'sine' },
      modulation: { type: 'triangle' },
      envelope: { attack: 0.012, decay: 0.06, sustain: 0.35, release: 0.06 },
      modulationEnvelope: { attack: 0.01, decay: 0.08, sustain: 0.2, release: 0.05 },
    }).connect(this.filter!);
  }

  /** Say a line (any line still being said stops). Returns how long it takes, in seconds. */
  say(text: string, mood: Mood | 'none'): number {
    if (!this.filter) return 0;
    this.hush();
    const syl = babble(text, mood);
    if (!syl.length) return 0;
    const s = (this.synth = this.voice());
    const t0 = Tone.now() + 0.03;
    for (const x of syl) {
      const t = t0 + x.at;
      s.triggerAttackRelease(Tone.Frequency(x.midi, 'midi').toFrequency(), x.dur, t, x.vel);
      // a tiny slide into each syllable, like speech
      s.detune.setValueAtTime(-60, t);
      s.detune.linearRampToValueAtTime(0, t + x.dur * 0.5);
    }
    // let the synth go once the line is said
    const len = babbleLength(syl);
    setTimeout(() => this.synth === s && this.hush(), (len + 0.5) * 1000);
    return len;
  }

  /** Stop speaking at once. */
  hush() {
    const s = this.synth;
    this.synth = null;
    if (!s) return;
    // a very short fade first, so the cut never clicks
    s.volume.rampTo(-60, 0.03);
    setTimeout(() => s.dispose(), 80);
  }

  dispose() {
    this.hush();
    this.filter?.dispose();
    this.out?.dispose();
    this.filter = this.out = null;
  }
}
