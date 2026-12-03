/**
 * Guided loop experiment (Milestone 7): one key, one 4-bar harmonic foundation, one tempo.
 * Pure rules, no Tone.js.
 *
 * - Foundation: D minor, one chord per bar: Dm | Bb | F | C, looping. The user's loop is the same
 *   length, so every recorded note always meets the chord it was played over.
 * - Pads: eight steps up the D minor scale (D4..D5). Every pad is in key.
 * - Chord-aware guardrail: a note *on a beat* that sits a half step above a chord tone (the
 *   classic "avoid note", e.g. Bb over Dm) slides down onto that chord tone. Off-beat notes are
 *   kept exactly, so passing notes and the shape of the melody survive.
 * - Enchant: a second voice that harmonizes each melody note with a chord tone below it,
 *   preferring thirds and sixths.
 */
import { MOODS, TRANSITION_KINDS, percBar, pcInOctave, type Chord, type DrumEvent, type DrumStyle, type Energy } from './harmony';
import type { PhraseNote } from './phrase';

export const LOOP_BARS = 4;
export const LOOP_STEPS = LOOP_BARS * 16;

const mod = (n: number, m: number) => {
  const r = n % m;
  return (r < 0 ? r + m : r) + 0;
};

/** Dm | Bb | F | C: the first half of the Haunted progression, one chord per bar. */
export const FOUNDATION_CHORDS: Chord[] = MOODS.haunted.chords.slice(0, 4);
export const FOUNDATION_SCALE = MOODS.haunted.scale; // D natural minor
export const foundationChord = (bar: number): Chord => FOUNDATION_CHORDS[mod(bar, LOOP_BARS)];
/**
 * The bar number to hand the existing harmony generators so they play this foundation's chord
 * (Haunted puts Dm, Bb, F, C on bars 0, 2, 4, 6).
 */
export const ruleBar = (bar: number) => 2 * mod(bar, LOOP_BARS);

/** Pad 0..7 → D4, E4, F4, G4, A4, Bb4, C5, D5. */
export function padScaleNote(pad: number): number {
  const p = Math.max(0, Math.min(7, Math.round(pad)));
  return pcInOctave(FOUNDATION_SCALE[p % 7], 62) + 12 * Math.floor(p / 7);
}

/** Within half a sixteenth of a beat (0, 4, 8, 12 in a bar). */
export const onBeat = (stepInBar: number) => {
  const d = mod(stepInBar, 4);
  return d <= 0.5 || d >= 3.5;
};

const isAvoid = (note: number, chord: Chord) => !chord.tones.includes(mod(note, 12)) && chord.tones.includes(mod(note - 1, 12));

/** The note a pad sounds at this bar and position: in key always; consonant with the chord on the beat. */
export function melodyNote(pad: number, bar: number, stepInBar: number): number {
  const n = padScaleNote(pad);
  return onBeat(stepInBar) && isAvoid(n, foundationChord(bar)) ? n - 1 : n;
}

const HARMONY_PREFERENCE = [3, 4, 8, 9, 5, 7]; // thirds, sixths, then fourth/fifth (semitones below)

/** A chord tone below the melody note: a third or sixth where possible, never a clash. */
export function harmonyNote(melody: number, bar: number): number {
  const tones = foundationChord(bar).tones;
  for (const gap of HARMONY_PREFERENCE) if (tones.includes(mod(melody - gap, 12))) return melody - gap;
  return melody - 12;
}

/** How long each phrase note may ring: until the next note starts, between a sixteenth and one bar. */
export function noteLengths(notes: PhraseNote[], length = LOOP_STEPS): number[] {
  const onsets = [...new Set(notes.map((n) => n.step))].sort((a, b) => a - b);
  return notes.map((n) => {
    const next = onsets.find((s) => s > n.step + 1e-6) ?? onsets[0] + length;
    return Math.max(1, Math.min(16, next - n.step));
  });
}

// ───────────────────────────── Heartbeat (rhythm under the melody) ─────────────────────────────
export type Heartbeat = 'slow' | 'march' | 'racing';
export const HEARTBEATS: { id: Heartbeat; label: string; hint: string; style: DrumStyle; energy: Energy }[] = [
  { id: 'slow', label: 'Slow drum', hint: 'deep, spacious', style: 'ritual', energy: 1 },
  { id: 'march', label: 'Steady march', hint: 'a beat you can nod to', style: 'pulse', energy: 1 },
  { id: 'racing', label: 'Racing heart', hint: 'urgent, driving', style: 'pulse', energy: 2 },
];

/** One bar of a heartbeat, following the foundation's chord (timpani tuned to it). No fills or gongs. */
export function heartbeatBar(hb: Heartbeat, bar: number): DrumEvent[] {
  const h = HEARTBEATS.find((x) => x.id === hb)!;
  return percBar('haunted', h.energy, ruleBar(bar), h.style).filter((d) => !TRANSITION_KINDS.includes(d.kind));
}
