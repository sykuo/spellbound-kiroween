/**
 * ?slice music rules (pure, no Tone.js). Temporary proof of concept: "teach the book by playing".
 *
 * The user performs gestures; the book turns each one into a part:
 *   - a phrase (eight keys)  → the motif, repeated unchanged, never regenerated or reordered;
 *   - a beat (taps)          → the kick and the bass rhythm (the book adds backbeat, hats, pad);
 *   - "let the guitar answer"→ the guitar echoes the phrase's last notes in its rests;
 *   - the cast (draw upward) → the gathering's energy, and the moment of release.
 * The book supplies the harmony, the lift and the ending, which follows the phrase's last note.
 *
 * E major, 125 BPM, the sketch's chords: | Aadd9 | E/G# | C#m7 | Bsus4 B | (a four-bar loop).
 * The Rise: gathering from bar R (F#m7 · G#m7 · Aadd9, repeating, intensity = the cast's charge) until
 * the cast completes; then a breath bar (Bsus4, silence), 8 bars of release from bar Rel, 4 bars of
 * afterglow, then the final chord (Resolve or Float). Steps are sixteenth notes from the Transport's start.
 */
import type { Chord, DrumKind } from '../signature/score';
import { mod } from '../signature/score';
import { A9, B, BSUS, CSM7, E_GS, FSM7, GSM7 } from '../signature/sketch';
import { adaptEnding, GUITAR_PART, guitarPitchAt } from './guitarPart';

export const BPM = 125;
/** Seconds per sixteenth. */
export const S16 = 60 / BPM / 4;
export const BAR = 16;
/** A phrase take is two bars (one turn of the phrase ring). */
export const TAKE = 32;
/** A first note this close before a bar line is a pickup into it. */
export const PICKUP = 4;
/** The eight keys: E major, E4 to E5. */
export const KEYS = [64, 66, 68, 69, 71, 73, 75, 76];
export const KEY_LETTERS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k'];
/** Keys and pointers carry no touch strength; every note starts at this level. */
export const NOTE_VEL = 0.62;
/** The gathering's usual length (bars, including the breath); used when no cast timing is given. */
export const ANTICIPATION_BARS = 4;
/** The gathering lasts at least this many bars (including the breath) and releases by itself after the longest. */
export const MIN_GATHER = 2;
export const MAX_GATHER = 8;
export const RELEASE_BARS = 8;
export const AFTERGLOW_BARS = 4;
/** The usual Rise length in bars, before the final chord. */
export const RISE_BARS = ANTICIPATION_BARS + RELEASE_BARS + AFTERGLOW_BARS;
/** The end comes this many steps after the final chord (its ring). */
export const END_AFTER = 40;
/** If nobody taught a beat, the Rise brings this one (the book's). */
export const BOOK_TAPS = [0, 10];
/** The default Groove's kick: four on the floor, with the book's backbeat, hats and bass over it. */
export const DEFAULT_GROOVE_TAPS = [0, 4, 8, 12];
/** The Hollow Requiem's ready rhythm: a slow, heavy kick on one and the "and" of three. */
export const HAUNTED_GROOVE_TAPS = [0, 10];

const clamp = (v: number) => Math.max(0.05, Math.min(1, v));
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** The bar the final chord arrives on, for a release at `rel`. */
export const finalBarOf = (rel: number) => rel + RELEASE_BARS + AFTERGLOW_BARS;

// ── harmony ──

export type Ending = 'resolve' | 'float';
/** What the harmony needs to know: when the Rise and release are, the ending, and the phrase's last note. */
export interface Ctx {
  R: number | null;
  /** The release bar (null while the cast is still gathering). */
  Rel: number | null;
  ending: Ending;
  /** The last note as pressed (decides the bar before the final chord). */
  hold: number | null;
  /** The last note as heard (decides the final chord's colour). */
  last: number | null;
  /** The grimoire's mood: which chord loop plays. */
  mood: Mood;
}
export const ctx = (R: number | null, over: Partial<Ctx> = {}): Ctx => ({ R, Rel: R === null ? null : R + ANTICIPATION_BARS, ending: 'resolve', hold: null, last: null, mood: 'moonlit', ...over });

/**
 * The three grimoires. Every loop stays in E major (so the eight keys, the guide marks and the bass rules all hold)
 * and every loop's fourth bar is Bsus4 → B, so the cast, the afterglow and both endings work unchanged.
 *   moonlit – Aadd9 · E/G# · C#m7 · Bsus4 B: wistful, bittersweet (the original foundation);
 *   haunted – C#m7 · Aadd9 · F#m7 · Bsus4 B: built on the relative minor, shadowed;
 *   radiant – E · C#m7 · Aadd9 · Bsus4 B: opens on home, bright and lifting.
 */
export type Mood = 'moonlit' | 'haunted' | 'radiant';
export const MOODS: Mood[] = ['moonlit', 'haunted', 'radiant'];
/** The pad's colour per mood: the foundation's filter cutoff and level, and how much it opens under the groove. */
export const MOOD_PAD: Record<Mood, { cutoff: number; level: number; groove: number }> = {
  moonlit: { cutoff: 780, level: 0.32, groove: 950 },
  haunted: { cutoff: 380, level: 0.42, groove: 620 },
  radiant: { cutoff: 2200, level: 0.28, groove: 2400 },
};
/** The gathering's harmony, repeating for as long as the cast gathers; the breath is always Bsus4. */
const GATHER: Chord[] = [FSM7, GSM7, A9];

const C = (name: string, tones: number[], bass: number, left: number[], pad: number[], arp: number[]): Chord => ({ name, tones, bass, left, right: [], pad, arp });
/** Radiant's home chord: E, voiced open (root, then G# and B above), so it sits as warmly as the other loop chords. */
const E_OPEN = C('E', [4, 8, 11], 40, [40, 56, 59], [56, 59, 64, 71], [52, 59, 64, 68]);
const MOOD_LOOPS: Record<Mood, Chord[]> = {
  moonlit: [A9, E_GS, CSM7],
  haunted: [CSM7, A9, FSM7],
  radiant: [E_OPEN, CSM7, A9],
};
// Final chords: open voicings (no seconds in the low and middle register), each containing the held note.
const HOME_E = C('E', [4, 8, 11], 40, [40, 47, 56, 64], [52, 59, 64, 68], [52, 59, 64, 68, 71]);
const HOME_E9 = C('Eadd9', [4, 8, 11, 6], 40, [40, 47, 56, 64], [52, 56, 59, 66], [52, 59, 66, 68, 71]);
const HOME_E6 = C('E6', [4, 8, 11, 1], 40, [40, 47, 56, 64], [52, 59, 61, 68], [52, 59, 61, 64, 68]);
const HOME_EM7 = C('Emaj7', [4, 8, 11, 3], 40, [40, 47, 56, 63], [52, 59, 63, 68], [52, 59, 63, 68, 71]);
const HOME_A_E = C('A/E', [9, 1, 4, 11], 40, [40, 52, 57, 61], [57, 61, 64, 71], [52, 57, 61, 64, 71]);
const FLOAT_A9 = C('Aadd9', [9, 1, 4, 11], 45, [45, 52, 57, 61], [57, 61, 64, 71], [57, 61, 64, 69, 71]);
const FLOAT_AM7 = C('Amaj7', [9, 1, 4, 8], 45, [45, 52, 56, 61], [57, 61, 64, 68], [57, 61, 64, 68, 73]);
const FLOAT_A6 = C('A6', [9, 1, 4, 6], 45, [45, 52, 57, 61], [57, 61, 66, 69], [57, 61, 64, 66, 69]);
const FLOAT_LYD = C('Amaj7(#11)', [9, 1, 4, 8, 3], 45, [45, 52, 56, 61], [57, 64, 68, 75], [57, 64, 68, 71, 75]);
const FINAL: Record<Ending, Record<number, Chord>> = {
  resolve: { 4: HOME_E, 8: HOME_E, 11: HOME_E, 6: HOME_E9, 1: HOME_E6, 3: HOME_EM7, 9: HOME_A_E },
  float: { 9: FLOAT_A9, 1: FLOAT_A9, 4: FLOAT_A9, 11: FLOAT_A9, 8: FLOAT_AM7, 6: FLOAT_A6, 3: FLOAT_LYD },
};
export const finalChord = (c: Ctx): Chord => FINAL[c.ending][c.last ?? 4] ?? FINAL[c.ending][4];

export type SectionName = 'foundation' | 'anticipation' | 'release' | 'afterglow' | 'final';
/**
 * Where `bar` falls. `Rel` is the release bar: undefined means the usual length (R + 4), null means the
 * cast is still gathering. The bar before the release is the breath.
 */
export function sectionAt(bar: number, R: number | null, Rel?: number | null): { name: SectionName; barIn: number; breath: boolean } {
  const rel = Rel === undefined ? (R === null ? null : R + ANTICIPATION_BARS) : Rel;
  if (R === null || bar < R) return { name: 'foundation', barIn: bar, breath: false };
  if (rel === null || bar < rel) return { name: 'anticipation', barIn: bar - R, breath: rel !== null && bar === rel - 1 };
  const d = bar - rel;
  if (d < RELEASE_BARS) return { name: 'release', barIn: d, breath: false };
  if (d < RELEASE_BARS + AFTERGLOW_BARS) return { name: 'afterglow', barIn: d - RELEASE_BARS, breath: false };
  return { name: 'final', barIn: d - RELEASE_BARS - AFTERGLOW_BARS, breath: false };
}

export interface Segment {
  at: number;
  len: number;
  chord: Chord;
}
/** The chords of one bar (the fourth bar of the loop splits: Bsus4, then B). */
export function segments(bar: number, c: Ctx): Segment[] {
  const sec = sectionAt(bar, c.R, c.Rel);
  if (sec.name === 'anticipation') return [{ at: 0, len: 16, chord: sec.breath ? BSUS : GATHER[sec.barIn % GATHER.length] }];
  if (sec.name === 'final') return [{ at: 0, len: 16, chord: finalChord(c) }];
  // after the release the loop restarts with it, so the bar before the final chord is always Bsus4–B
  const rel = c.Rel ?? (c.R === null ? null : c.R + ANTICIPATION_BARS);
  const i = rel !== null && bar >= rel ? mod(bar - rel, 4) : mod(bar, 4);
  if (i !== 3) return [{ at: 0, len: 16, chord: MOOD_LOOPS[c.mood][i] }];
  // the bar before the final chord holds still under the phrase's ringing last note
  if (sec.name === 'afterglow' && sec.barIn === AFTERGLOW_BARS - 1) {
    if (c.hold === 4) return [{ at: 0, len: 16, chord: BSUS }];
    if (c.hold === 3) return [{ at: 0, len: 16, chord: B }];
  }
  return [{ at: 0, len: 8, chord: BSUS }, { at: 8, len: 8, chord: B }];
}
export function chordAt(step: number, c: Ctx): Chord {
  const bar = Math.floor(step / BAR);
  const k = step - bar * BAR;
  return [...segments(bar, c)].reverse().find((s) => s.at <= k)!.chord;
}

/** On a beat, a note a half step above a chord tone (and not itself a chord tone) slides down a half step. */
export function fitPitch(midi: number, chord: Chord, onBeat: boolean): number {
  const pc = mod(midi, 12);
  if (onBeat && !chord.tones.includes(pc) && chord.tones.includes(mod(pc - 1, 12))) return midi - 1;
  return midi;
}
export const onBeat = (step: number) => Math.abs(step - Math.round(step / 4) * 4) < 0.5;
/** The next chord note above (dir 1) or below (dir -1) `midi`. */
export function nextChordTone(midi: number, chord: Chord, dir: number): number {
  for (let d = 1; d <= 12; d++) if (chord.tones.includes(mod(midi + dir * d, 12))) return midi + dir * d;
  return midi;
}
/** The nearest pitch that belongs to the chord (ties go down). */
export function snapToChord(midi: number, chord: Chord): number {
  for (let d = 0; d < 12; d++) {
    if (chord.tones.includes(mod(midi - d, 12))) return midi - d;
    if (chord.tones.includes(mod(midi + d, 12))) return midi + d;
  }
  return midi;
}

// ── the motif ──

/** One captured note. `pos` is in steps from the take's start (negative: a pickup), `len` in steps. */
export interface MotifNote {
  key: number;
  pos: number;
  len: number;
  vel: number;
}
/** The inscribed motif: it repeats every TAKE steps from `origin`, starting with the cycle at `from`. */
export interface Motif {
  notes: MotifNote[];
  origin: number;
  from: number;
}
export type Timing = 'played' | 'tidied';

/** "Tidied": each note moves halfway to the nearest eighth (at most half a step). Order is kept and no two notes merge. */
export const tidyPos = (p: number) => (p + 2 * Math.floor(p / 2 + 0.5)) / 2;
export function timed(notes: MotifNote[], timing: Timing): MotifNote[] {
  if (timing === 'played') return notes;
  return notes.map((n) => {
    const pos = tidyPos(n.pos);
    return { ...n, pos, len: Math.max(0.25, Math.min(n.len, TAKE - pos)) };
  });
}
/** Index of the phrase's last note (the latest start; the later-played on a tie). */
export function lastIndex(notes: MotifNote[]): number {
  let best = -1;
  notes.forEach((n, i) => {
    if (best < 0 || n.pos >= notes[best].pos) best = i;
  });
  return best;
}

// ── capture: an explicit take ──

export interface Take {
  start: number;
  end: number;
  notes: MotifNote[];
  /** Notes still held: key → index in notes. */
  open: Partial<Record<number, number>>;
}
/** A take starts at the bar line its first touch falls in, or, in a bar's last beat, as a pickup into the next. */
export function takeStart(firstStep: number): number {
  const bar = Math.floor(firstStep / BAR);
  return firstStep - bar * BAR >= BAR - PICKUP ? (bar + 1) * BAR : bar * BAR;
}
export function beginTake(step: number, key: number, vel = NOTE_VEL): Take {
  const start = takeStart(step);
  const take: Take = { start, end: start + TAKE, notes: [], open: {} };
  takeNoteOn(take, step, key, vel);
  return take;
}
/** Adds a note; false once the take is over (a note from its end on belongs to the next turn). */
export function takeNoteOn(take: Take, step: number, key: number, vel = NOTE_VEL): boolean {
  if (step >= take.end || step < take.start - PICKUP) return false;
  if (take.open[key] !== undefined) takeNoteOff(take, step, key);
  take.notes.push({ key, pos: step - take.start, len: Math.max(0.25, take.end - step), vel });
  take.open[key] = take.notes.length - 1;
  return true;
}
export function takeNoteOff(take: Take, step: number, key: number) {
  const i = take.open[key];
  if (i === undefined) return;
  const n = take.notes[i];
  n.len = Math.max(0.25, Math.min(step, take.end) - (take.start + n.pos));
  delete take.open[key];
}
/** The take as a motif, repeating from its end. Notes still held are cut at the end (and can still be shortened by a late release). */
export function closeTake(take: Take): Motif {
  for (const i of Object.values(take.open)) {
    const n = take.notes[i!];
    n.len = Math.max(0.25, take.end - (take.start + n.pos));
  }
  return { notes: take.notes, origin: take.start, from: take.end };
}

// ── the beat gesture: one bar of taps ──

export interface BeatTake {
  start: number;
  end: number;
  /** Raw tap times (steps). */
  taps: number[];
}
export function beginBeat(step: number): BeatTake {
  const start = takeStart(step);
  return { start, end: start + BAR, taps: [step] };
}
export function beatTap(take: BeatTake, step: number): boolean {
  if (step >= take.end) return false;
  take.taps.push(step);
  return true;
}
/** The taps as a one-bar pattern: each moved to its nearest sixteenth (drums need it tight), duplicates merged. */
export function closeBeat(take: BeatTake): number[] {
  return [...new Set(take.taps.map((t) => mod(Math.round(t - take.start), BAR)))].sort((a, b) => a - b);
}

// ── the guitar's answer: an echo of the phrase, in its rests ──

export interface Echo {
  /** Steps within the phrase's turn. */
  pos: number;
  /** The key of the phrase note it echoes. */
  key: number;
  len: number;
  /** Its place in this answer (0 = first) and the answer's size. */
  i: number;
  n: number;
  /** Where its rest ends (the next phrase note), in steps within the turn (may pass the turn's end). */
  restEnd: number;
}
/**
 * How the guitar plays a note: `ring` lets it sound on, `lift` is a fretted note released after its length
 * (a shorter tail), `mute` is a palm-muted chuck (a very short release).
 */
export type Articulation = 'ring' | 'lift' | 'mute';
/** The guitar's four ways of answering, one per turn, so the conversation develops instead of repeating. */
export type AnswerStyle = 'echo' | 'brief' | 'reach' | 'hold';
export const ANSWER_CYCLE: AnswerStyle[] = ['echo', 'brief', 'reach', 'hold'];
const MIN_REST = 4;
const MAX_ECHOES = 6;
/**
 * In each rest of a beat or more, the guitar replays the last (up to three) notes that led into it: your notes,
 * in your order, with your rhythm (squeezed if the rest is short). The answer's last note rings on until your
 * next note (at most a beat). A note "occupies" at least two steps.
 */
export function echoes(notes: MotifNote[]): Echo[] {
  if (!notes.length) return [];
  const items = notes.map((n) => ({ s: mod(n.pos, TAKE), e: mod(n.pos, TAKE) + Math.max(n.len, 2), key: n.key })).sort((a, b) => a.s - b.s);
  const blocks: { s: number; e: number }[] = [];
  for (const it of items) {
    const last = blocks[blocks.length - 1];
    if (last && it.s <= last.e) last.e = Math.max(last.e, it.e);
    else blocks.push({ s: it.s, e: it.e });
  }
  // a block running over the end of the turn joins the first one
  if (blocks.length > 1) {
    const first = blocks[0];
    const last = blocks[blocks.length - 1];
    if (last.e - TAKE >= first.s) {
      last.e = Math.max(last.e, first.e + TAKE);
      blocks.shift();
    }
  }
  if (blocks.length === 1 && blocks[0].e - blocks[0].s >= TAKE) return [];
  // the notes that led into a rest: the last three that started within the bar before it
  const starts = [...items.map((n) => ({ s: n.s - TAKE, key: n.key })), ...items, ...items.map((n) => ({ s: n.s + TAKE, key: n.key }))];
  const before = (a: number) => starts.filter((n) => n.s < a && n.s >= a - BAR).slice(-3);
  const rests = blocks
    .map((b, i) => ({ a: b.e, b: (i + 1 < blocks.length ? blocks[i + 1].s : blocks[0].s + TAKE) as number }))
    .filter((r) => r.b - r.a >= MIN_REST)
    .map((r) => ({ ...r, frag: before(r.a) }))
    .sort((x, y) => y.b - y.a - (x.b - x.a));
  const out: Echo[] = [];
  for (const r of rests) {
    const s0 = Math.ceil(r.a / 2) * 2;
    const lastStart = r.b - 2;
    if (s0 > lastStart || !r.frag.length) continue;
    const rel = r.frag.map((n) => n.s - r.frag[0].s);
    const span = rel[rel.length - 1];
    const k = span > 0 ? Math.min(1, (lastStart - s0) / span) : 1;
    const qs = rel.map((x) => s0 + x * k);
    if (out.length + qs.length > MAX_ECHOES) break;
    qs.forEach((q, i) => {
      const next = qs.slice(i + 1).find((x) => x > q + 1e-6) ?? r.b;
      const len = i === qs.length - 1 ? Math.min(4, r.b - q) : Math.min(2, next - q);
      out.push({ pos: mod(q, TAKE), key: r.frag[i].key, len: Math.max(0.5, len), i, n: qs.length, restEnd: r.b });
    });
  }
  return out.sort((x, y) => x.pos - y.pos);
}

// ── the plan: everything the scheduler needs ──

/** A switch that changes at a bar: `on` from bar `at`, the opposite before it. */
export interface Toggle {
  on: boolean;
  at: number;
}
export const OFF: Toggle = { on: false, at: 0 };
export const isOn = (t: Toggle, bar: number) => (bar >= t.at ? t.on : !t.on);

export interface Beat {
  taps: number[];
  /** The bar it starts playing. */
  at: number;
}
export interface Plan {
  motif: Motif | null;
  /** The motif rests while a new take is being made. */
  muted: boolean;
  timing: Timing;
  guitar: Toggle;
  /** The authored Guitar_Part (replaces the generated echo when on). */
  guitarPart: Toggle;
  beat: Beat | null;
  /** The default Groove (the kick pattern the book plays before, or instead of, a tapped beat), from bar `at`. */
  groove: Beat | null;
  /** Which Groove plays when both exist. A draft being tapped (`beatMode`) always overrides. */
  grooveUsing: 'default' | 'tapped';
  /** The beat (and the bass and pad with it) waits while a new one is being tapped. */
  beatMuted: boolean;
  /** The gathering starts here. */
  riseBar: number | null;
  /** The release lands here (null while the cast is still gathering). */
  releaseBar: number | null;
  /** The cast's gathered energy, 0–1 (live), or a ramp between two steps (replays). */
  charge: number;
  chargeRamp: { from: number; to: number } | null;
  ending: Ending;
  /**
   * Making a beat: the committed beat steps aside for a steady pulse, so you tap your own rhythm rather than
   * matching the phrase. A tried beat (`beat` while in this mode) plays back until it is kept or dropped.
   */
  beatMode: boolean;
  /** How loud your phrase plays (lowered while you make a beat): 1 full, 0 silent. */
  melodyLevel: number;
  /** The grimoire chosen at the start: which chord loop and pad colour the whole piece is built on. */
  mood: Mood;
  /** How the bass moves once a rhythm plays (chosen in Build): with the kick, held long, or pulsing. */
  bassStyle: BassStyle;
  /** Spells on the user's melody (Enchant). Shimmer is note-level (here); Veil and Echo are applied by the engine. */
  spells: Spells;
}
/**
 * The bass styles offered in Build. Every one plays only chord roots (and, when pulsing, the next chord's root
 * on the last eighth before it), so none can clash: the user chooses the feel, the book keeps it correct.
 */
export type BassStyle = 'follow' | 'held' | 'pulse';
export const BASS_STYLES: readonly BassStyle[] = ['follow', 'held', 'pulse'];
export type SpellName = 'veil' | 'echo' | 'shimmer';
export type Spells = Record<SpellName, boolean>;
export const NO_SPELLS: Spells = { veil: false, echo: false, shimmer: false };
export const emptyPlan = (): Plan => ({
  mood: 'moonlit',
  bassStyle: 'follow',
  spells: { ...NO_SPELLS },
  beatMode: false,
  melodyLevel: 1,
  motif: null,
  muted: false,
  timing: 'played',
  guitar: OFF,
  guitarPart: OFF,
  beat: null,
  groove: null,
  grooveUsing: 'tapped',
  beatMuted: false,
  riseBar: null,
  releaseBar: null,
  charge: 0,
  chargeRamp: null,
  ending: 'resolve',
});
export const chargeAt = (step: number, plan: Plan) => (plan.chargeRamp ? clamp01((step - plan.chargeRamp.from) / (plan.chargeRamp.to - plan.chargeRamp.from)) : plan.charge);

/** The taps playing in `bar`: the user's, or in the Rise (if they taught none) the book's. */
export function tapsAt(bar: number, plan: Plan): { taps: number[]; yours: boolean } | null {
  // the default Groove keeps playing while a new beat is tapped, until the tried beat itself plays back
  const def = plan.groove && (plan.beatMode ? !plan.beat : plan.grooveUsing === 'default') ? plan.groove : null;
  if (def && bar >= def.at) return { taps: def.taps, yours: false };
  if (plan.beat && !plan.beatMuted && bar >= plan.beat.at && !def) return { taps: plan.beat.taps, yours: true };
  if (plan.riseBar !== null && bar >= plan.riseBar) return { taps: def?.taps ?? plan.beat?.taps ?? BOOK_TAPS, yours: !def && !!plan.beat };
  return null;
}

/** The first step of the phrase's last turn (the one whose last note rings into the final chord). */
export const lastTurnStep = (rel: number) => (finalBarOf(rel) - 2) * BAR;

/** The harmony context of a plan, including the phrase's last note for the ending. */
export function ctxOf(plan: Plan): Ctx {
  const R = plan.riseBar;
  const Rel = plan.releaseBar;
  const base = ctx(R, { Rel, ending: plan.ending, mood: plan.mood });
  const notes = plan.motif ? timed(plan.motif.notes, plan.timing) : [];
  if (R === null || Rel === null || !notes.length) return base;
  const n = notes[lastIndex(notes)];
  const raw = mod(KEYS[n.key], 12);
  const c0 = { ...base, hold: raw, last: raw };
  const p = lastTurnStep(Rel) + n.pos;
  return { ...c0, last: mod(fitPitch(KEYS[n.key], chordAt(p, c0), onBeat(p)), 12) };
}

export type Decision = 'guitar' | 'beat';
/** "Hear your song again": the phrase alone first, then each layer in the order you added it, then the cast as you made it. */
export function journeyPlan(
  notes: MotifNote[],
  timing: Timing,
  order: Decision[],
  taps: number[] | null,
  ending: Ending,
  gatherBars = ANTICIPATION_BARS,
  /** What kind of guitar and Groove the user had; omitted = the older echo guitar and a tapped beat. */
  kinds: { guitarPart?: boolean; groove?: 'default' | 'tapped' | null; mood?: Mood; spells?: Spells; bassStyle?: BassStyle } = {},
): Plan {
  const plan: Plan = { ...emptyPlan(), motif: { notes, origin: 32, from: 0 }, timing, ending, mood: kinds.mood ?? 'moonlit', spells: { ...NO_SPELLS, ...kinds.spells }, bassStyle: kinds.bassStyle ?? 'follow' };
  let bar = 4;
  for (const d of order) {
    if (d === 'guitar') {
      if (kinds.guitarPart) plan.guitarPart = { on: true, at: bar };
      else plan.guitar = { on: true, at: bar };
    } else if (kinds.groove === 'default') {
      plan.groove = { taps: DEFAULT_GROOVE_TAPS, at: bar };
      plan.grooveUsing = 'default';
    } else if (taps) {
      plan.beat = { taps, at: bar };
      plan.grooveUsing = 'tapped';
    } else continue;
    bar += 4;
  }
  const g = Math.max(MIN_GATHER, Math.min(MAX_GATHER, gatherBars));
  plan.riseBar = bar;
  plan.releaseBar = bar + g;
  plan.chargeRamp = { from: bar * BAR, to: (bar + g - 1) * BAR };
  return plan;
}
export const endStep = (rel: number) => finalBarOf(rel) * BAR + END_AFTER;

export type Inst = 'piano' | 'guitar' | 'pad' | 'lead' | 'bass' | 'cello';
export type SliceEvent =
  | { type: 'note'; inst: Inst; midi: number; dur: number; vel: number; offset: number; motif?: boolean; art?: Articulation; key?: number; pos?: number; shimmer?: boolean }
  | { type: 'drum'; kind: DrumKind; vel: number; offset: number }
  | { type: 'pad'; cutoff: number; level: number; over: number }
  | { type: 'chord'; root: number; name: string }
  | { type: 'pump' }
  | { type: 'end' };
/** `dur` and `over` are in steps; `offset` in seconds after the step. */
type BookEvent = SliceEvent & { at: number };

/** The motif alignment in force at `step`: the Rise restarts it, and so does the release. */
function originAt(step: number, m: Motif, plan: Plan) {
  const { riseBar: R, releaseBar: Rel } = plan;
  if (Rel !== null && step >= Rel * BAR) return Rel * BAR;
  if (R !== null && step >= R * BAR) return R * BAR;
  return m.origin;
}

/** Motif notes that start within [step, step + 1). `ring` is set on the last note of the last turn. */
export function motifHits(step: number, plan: Plan, m: Motif | null = plan.motif, muted = plan.muted): { note: MotifNote; p: number; ring: boolean }[] {
  if (!m || muted) return [];
  const Rel = plan.releaseBar;
  const origin = originAt(step, m, plan);
  const notes = timed(m.notes, plan.timing);
  const li = lastIndex(notes);
  const out: { note: MotifNote; p: number; ring: boolean }[] = [];
  notes.forEach((n, i) => {
    const k = Math.ceil((step - origin - n.pos) / TAKE - 1e-9);
    const cycle = origin + k * TAKE;
    const p = cycle + n.pos;
    if (p >= step + 1 || cycle < m.from) return;
    let ring = false;
    if (Rel !== null) {
      if (cycle >= finalBarOf(Rel) * BAR) return; // the phrase has finished; its last note is still ringing
      const breath = (Rel - 1) * BAR + 8;
      if (p >= breath && p < Rel * BAR && cycle < Rel * BAR) return;
      ring = cycle === lastTurnStep(Rel) && i === li;
    }
    out.push({ note: n, p, ring });
  });
  return out;
}

function motifEvents(step: number, plan: Plan, c: Ctx): SliceEvent[] {
  const out: SliceEvent[] = [];
  const level = plan.riseBar === null ? plan.melodyLevel : 1;
  if (level < 0.01) return out;
  for (const { note: n, p, ring } of motifHits(step, plan)) {
    const sec = sectionAt(Math.floor(p / BAR), plan.riseBar, plan.releaseBar);
    const midi = fitPitch(KEYS[n.key], chordAt(p, c), onBeat(p));
    const offset = (p - step) * S16;
    // the last note of the last turn rings on into the final chord
    const dur = ring ? (finalBarOf(plan.releaseBar!) + 1) * BAR - p : n.len;
    const pos = mod(n.pos, TAKE);
    const ev = (inst: Inst, m: number, vel: number): Extract<SliceEvent, { type: 'note' }> => ({ type: 'note', inst, midi: m, dur, vel: clamp(vel), offset, motif: true, key: n.key, pos });
    // the release lifts the melody: an octave above and a bright lead, except the Requiem, which deepens it instead
    // (its violins doubled an octave below, no lead): sorrowful rather than euphoric
    if (sec.name === 'release' && plan.mood === 'haunted') out.push(ev('piano', midi, n.vel * 1.1), ev('piano', midi - 12, n.vel * 0.55));
    else if (sec.name === 'release') out.push(ev('piano', midi, n.vel * 1.16), ev('piano', midi + 12, n.vel * 0.72), ev('lead', midi, n.vel * 0.52));
    else if (sec.name === 'afterglow') out.push(ev('piano', midi, n.vel * (ring ? 0.9 : 0.82)));
    else if (sec.name === 'anticipation') out.push(ev('piano', midi, n.vel * (1 + 0.16 * chargeAt(p, plan))));
    else out.push(ev('piano', midi, n.vel * level));
    // Shimmer: each note doubled an octave higher, softly and at the same moment, like a music box over the piano.
    // (A delayed answer was tried first: it landed on the next notes and chords and clashed.) The release already
    // doubles the melody an octave up, so it adds nothing there; the ringing last note is left alone.
    if (plan.spells.shimmer && sec.name !== 'release' && !ring && midi + 12 <= 96)
      out.push({ ...ev('piano', midi + 12, n.vel * 0.3 * (sec.name === 'foundation' ? level : 1)), dur: Math.min(n.len, 2), offset: offset + SHIMMER_AFTER * S16, shimmer: true });
  }
  return out;
}
/** Shimmer sounds this many steps after the note: none, it is a doubling, so it can never clash with what follows. */
export const SHIMMER_AFTER = 0;

/** Everything the book plays in one bar (`at` = step within the bar; fractional positions use `offset`). */
export function bookBar(bar: number, plan: Plan, c: Ctx = ctxOf(plan)): BookEvent[] {
  const R = plan.riseBar;
  const sec = sectionAt(bar, R, plan.releaseBar);
  const d = sec.barIn;
  const segs = segments(bar, c);
  const out: BookEvent[] = [];
  const note = (pos: number, inst: Inst, midi: number, dur: number, vel: number, offset = 0, extra: { art?: Articulation; key?: number; pos?: number } = {}) => {
    const at = Math.floor(pos + 1e-9);
    out.push({ type: 'note', at, inst, midi, dur, vel: clamp(vel), offset: offset + (pos - at) * S16, ...extra });
  };
  const drum = (at: number, kind: DrumKind, vel: number) => out.push({ type: 'drum', at, kind, vel: clamp(vel), offset: 0 });
  const pad = (at: number, cutoff: number, level: number, over: number) => out.push({ type: 'pad', at, cutoff, level, over });
  /** A strum: down-strums ring through the chord, up-strums are lighter (three top strings, a shorter tail). */
  const strum = (at: number, shape: number[], dur: number, vel: number, up = false) =>
    (up ? [...shape].reverse().slice(0, 3) : shape).forEach((m, i) => note(at, 'guitar', m, dur, vel * (1 - i * 0.04), i * (up ? 0.009 : 0.014), { art: up ? 'lift' : 'ring' }));
  /** A palm-muted chuck: two middle strings, very short. */
  const chuck = (at: number, shape: number[], vel: number) => [shape[1], shape[2]].forEach((m, i) => note(at, 'guitar', m, 0.5, vel, i * 0.006, { art: 'mute' }));
  const padChords = (vel: number, len?: number) => segs.forEach((s) => s.chord.pad.forEach((m) => note(s.at, 'pad', m, len ?? s.len - 0.25, vel)));
  for (const s of segs) out.push({ type: 'chord', at: s.at, root: mod(s.chord.bass, 12), name: s.chord.name });
  const guitar = isOn(plan.guitar, R !== null && bar >= R ? R : bar);
  const partOn = isOn(plan.guitarPart, R !== null && bar >= R ? R : bar);
  const beat = tapsAt(bar, plan);
  const taps = beat?.taps ?? [];
  const segAt = (t: number) => [...segs].reverse().find((s) => s.at <= t)!;

  /** The bass plays on your taps: the chord's root, or the next chord's root when a change is a beat or less away. */
  const tapBass = (vel: number) => {
    taps.forEach((t, i) => {
      const next = i + 1 < taps.length ? taps[i + 1] : taps[0] + BAR;
      const s = segAt(t);
      const segEnd = s.at + s.len;
      const approach = segEnd - t <= 2 && next >= segEnd && segEnd < BAR;
      const toNextBar = segEnd === BAR && BAR - t <= 2 && next >= BAR && taps.length > 1;
      const midi = approach || toNextBar ? chordAt(bar * BAR + segEnd, c).bass : s.chord.bass;
      const len = Math.max(1, Math.min(6, next - t, approach || toNextBar ? 6 : segEnd - t)) - 0.25;
      note(t, 'bass', midi, len, vel * (t === taps[0] ? 1 : 0.92));
    });
  };
  /**
   * The bass in the style chosen in Build: with the kick (on your taps), long and deep (one root held under
   * each chord, struck again halfway through a whole-bar chord), or driving (steady eighths on the root).
   * `fill` adds the release's in-between roots under a sparse rhythm (with the kick only).
   */
  const bassPart = (vel: number, fill = false) => {
    if (plan.bassStyle === 'held') {
      for (const s of segs) {
        const half = s.len >= 16;
        note(s.at, 'bass', s.chord.bass, (half ? 8 : s.len) - 0.25, vel);
        if (half) note(s.at + 8, 'bass', s.chord.bass, 7.75, vel * 0.85);
      }
    } else if (plan.bassStyle === 'pulse') {
      const nextBass = chordAt((bar + 1) * BAR, c).bass;
      for (let s = 0; s < BAR; s += 2) {
        const seg = segAt(s);
        const lean = s === 14 && seg.at + seg.len === BAR;
        note(s, 'bass', lean ? nextBass : seg.chord.bass, 1.5, vel * (s % 4 === 0 ? 0.95 : 0.78));
      }
    } else {
      tapBass(vel);
      if (fill) for (let e = 0; e < 16; e += 2) if (!taps.some((t) => Math.abs(t - e) <= 1)) note(e, 'bass', segAt(e).chord.bass, 1.4, 0.5);
    }
  };

  /**
   * The guitar answers in your rests, with your notes (an octave down, moved to the chord) in your order and
   * rhythm. Its pitch follows your contour: when two of your notes would land on the same chord note, the second
   * moves on in the direction you moved, so it never stutters on one pitch you didn't repeat. Each turn it answers
   * differently (see ANSWER_CYCLE):
   *   echo  – the whole answer: first note strongest, falling after; short notes muted, longer ones lifted,
   *           the last one ringing;
   *   brief – a muted pickup into your last note, ringing;
   *   reach – the whole answer, its last note an octave higher;
   *   hold  – an intentional rest: one soft double-stop (your last note and the chord note below it) left to ring.
   * Dynamics vary a little from note to note, and timing by a few milliseconds.
   */
  const answers = (vel: number) => {
    const m = plan.motif;
    const ech = m && !plan.muted ? echoes(timed(m.notes, plan.timing)) : [];
    if (!m || plan.muted || !ech.length) {
      segs.forEach((s) => strum(s.at, s.chord.arp, s.len - 2, 0.28));
      return;
    }
    const level = R === null ? 0.5 + 0.5 * plan.melodyLevel : 1;
    const origin = originAt(bar * BAR, m, plan);
    const pitches = new Map<number, number>();
    const pitchOf = (idx: number, p: number): number => {
      const e = ech[idx];
      const chord = chordAt(p, c);
      let midi = snapToChord(KEYS[e.key] - 12, chord);
      if (midi < 50) midi += 12;
      if (e.i > 0 && pitches.has(idx - 1)) {
        const prev = pitches.get(idx - 1)!;
        const dir = Math.sign(KEYS[e.key] - KEYS[ech[idx - 1].key]);
        if (midi === prev && dir !== 0) midi = nextChordTone(midi, chord, dir);
      }
      pitches.set(idx, midi);
      return midi;
    };
    ech.forEach((e, idx) => {
      const p = bar * BAR + mod(origin + e.pos - bar * BAR, TAKE);
      const cycle = p - e.pos;
      if (p >= (bar + 1) * BAR || cycle < m.from) return;
      if (plan.releaseBar !== null && cycle >= finalBarOf(plan.releaseBar) * BAR) return;
      const turn = mod(Math.round((cycle - origin) / TAKE), ANSWER_CYCLE.length);
      const style = ANSWER_CYCLE[turn];
      const last = e.i === e.n - 1;
      const at = p - bar * BAR;
      const human = 0.94 + 0.012 * mod(Math.round(e.pos * 7) + e.key * 13 + turn * 5, 11);
      const loose = 0.002 + 0.003 * mod(e.key * 7 + Math.round(e.pos * 3), 3);
      const extra = { key: e.key, pos: e.pos };
      let midi = pitchOf(idx, p);
      if (style === 'hold') {
        // the answer's last note, held as a double-stop from the start of the rest
        if (e.i !== 0) return;
        const end = ech.find((x) => x.restEnd === e.restEnd && x.i === x.n - 1) ?? e;
        const chord = chordAt(p, c);
        let top = snapToChord(KEYS[end.key] - 12, chord);
        if (top < 50) top += 12;
        const len = Math.min(6, e.restEnd - e.pos);
        note(at, 'guitar', top, len, vel * level * 0.7 * human, loose, { ...extra, art: 'ring' });
        note(at, 'guitar', nextChordTone(top, chord, -1), len, vel * level * 0.55 * human, loose + 0.012, { art: 'ring' });
        return;
      }
      if (style === 'brief' && e.i < e.n - 2) return;
      const ghost = style === 'brief' && e.i === e.n - 2;
      if (style === 'reach' && last && e.n > 1 && midi + 12 <= 79) midi += 12;
      const shape = (e.i === 0 && !ghost ? 1.08 : 1) * (1 - 0.07 * e.i) * (style === 'reach' && last ? 0.92 : 1);
      const art: Articulation = ghost ? 'mute' : last ? 'ring' : e.len < 1.25 ? 'mute' : 'lift';
      note(at, 'guitar', midi, ghost ? 0.5 : e.len, vel * level * shape * human * (ghost ? 0.55 : art === 'mute' ? 0.85 : 1), loose, { ...extra, art });
    });
  };

  /**
   * The authored Guitar_Part: its 64-step phrase lines up with the four-bar chord loop (the loop restarts at the
   * release, as segments does), so this bar plays the phrase's bar loopIndex. In the last afterglow bar the
   * final note adapts to the ending chord. Pitches resolve against the chord sounding at each note.
   */
  const playPart = (scale: number) => {
    if (sec.breath || scale < 0.01) return;
    const rel = plan.releaseBar;
    const loopIndex = rel !== null && bar >= rel ? mod(bar - rel, 4) : mod(bar, 4);
    const endBar = sec.name === 'afterglow' && sec.barIn === AFTERGLOW_BARS - 1;
    const part = endBar ? adaptEnding(GUITAR_PART, finalChord(c), B) : GUITAR_PART;
    for (const n of part.notes) {
      const k = n.pos - loopIndex * BAR;
      if (k < 0 || k >= BAR) continue;
      note(k, 'guitar', guitarPitchAt(n, bar * BAR + Math.floor(k), c), n.len, n.vel * scale, 0, { art: n.art });
    }
  };

  if (sec.name === 'foundation') {
    // each grimoire has its own texture, so the three are obviously different before anything is played:
    //   moonlit – slow piano chords that breathe (root, then two soft dyads);
    //   haunted – a low drone, the root tolled an octave down, one far-off dyad, a distant boom every other bar;
    //   radiant – the chord rippling upward in bright eighth notes, a lift to every bar
    const mood = plan.mood;
    for (const s of segs) {
      const [root, ...dyad] = s.chord.left;
      if (mood === 'haunted') {
        const low = root - 12 >= 28 ? root - 12 : root;
        note(s.at, 'piano', low, Math.min(s.len, 14), 0.42);
        if (s.len >= 16) dyad.forEach((m) => note(s.at + 10, 'piano', m, 4, 0.2));
        // a cello section holds the chord's root and fifth under everything, bowed
        note(s.at, 'cello', s.chord.bass, s.len - 0.25, 0.55);
        note(s.at, 'cello', s.chord.bass + 7, s.len - 0.25, 0.4, 0.03);
        if (!beat) note(s.at, 'bass', s.chord.bass, s.len - 0.5, 0.26);
        if (s.at === 0 && mod(bar, 2) === 0) drum(0, 'impact', 0.22);
      } else if (mood === 'radiant') {
        // the chord's own shape, rising, kept under the melody's register so the user's tune stays on top
        const arp = [...s.chord.arp].sort((a, b) => a - b);
        note(s.at, 'piano', root, Math.min(s.len, 8), 0.34);
        for (let k = 0; k < s.len; k += 2) note(s.at + k, 'piano', arp[(k / 2) % arp.length], 2.5, 0.2 + 0.05 * ((k / 2) % 2 === 0 ? 1 : 0));
      } else {
        note(s.at, 'piano', root, Math.min(s.len, 10), 0.36);
        for (const p of s.len >= 16 ? [6, 10] : [4]) dyad.forEach((m) => note(s.at + p, 'piano', m, 3, 0.29));
        if (beat && s.len >= 16) dyad.forEach((m) => note(s.at + 14, 'piano', m, 2, 0.24));
      }
    }
    if (beat) {
      // a new beat eases in over its first bar (kick and bass first, the rest of the kit softer), then sits
      const startAt = plan.groove && plan.grooveUsing === 'default' && !plan.beatMode ? plan.groove.at : plan.beat?.at;
      const entering = startAt !== undefined && bar === startAt;
      const kit = entering ? 0.6 : 1;
      taps.forEach((t, i) => drum(t, 'kick', i === 0 ? 0.85 : 0.7));
      if (plan.mood === 'haunted') {
        // the Requiem's beat is slow and heavy: one dark backbeat, a quiet tick on the beats, nothing skittering
        drum(8, 'snare', 0.42 * kit);
        for (const s of [0, 4, 8, 12]) drum(s, 'hat', 0.13 * kit);
        if (mod(bar, 2) === 1) drum(0, 'impact', 0.18);
      } else {
        drum(8, 'snare', 0.5 * kit);
        for (let s = 0; s < 16; s += 2) if (!taps.includes(s) || s % 4) drum(s, 'hat', (s % 4 === 2 ? 0.26 : 0.19) * kit);
        if (!entering) for (let s = 1; s < 16; s += 2) drum(s, 'shaker', 0.1);
      }
      if (mod(bar, 4) === 3 && !entering && plan.mood !== 'haunted') {
        drum(14, 'snare', 0.3);
        drum(15, 'snare', 0.4);
      }
      bassPart(0.68);
      padChords(0.34);
      pad(0, MOOD_PAD[plan.mood].groove, 0.42, entering ? 16 : 8);
    } else if (plan.beatMode) {
      // making a beat: a steady pulse to tap against (the downbeat a little stronger), nothing else in the way
      for (const s of [0, 4, 8, 12]) drum(s, 'hat', s === 0 ? 0.3 : 0.22);
      for (const s of [2, 6, 10, 14]) drum(s, 'shaker', 0.08);
      // the harmony stays underneath, soft and dark, so the melody keeps its ground
      padChords(0.22);
      pad(0, 650, 0.24, 8);
    } else {
      // the foundation: a pad holding the chords (it swells in over the first bar) and the grimoire's own pulse —
      // a quiet tick (moonlit), none at all (haunted: only the drone and the toll), a light shimmer of shaker (radiant)
      if (plan.mood === 'moonlit') {
        for (const s of [0, 4, 8, 12]) drum(s, 'hat', 0.1);
        for (const s of [2, 6, 10, 14]) drum(s, 'shaker', 0.07);
      } else if (plan.mood === 'radiant') {
        for (let s = 1; s < 16; s += 2) drum(s, 'shaker', 0.09);
        for (const s of [2, 6, 10, 14]) drum(s, 'hat', 0.12);
      }
      padChords(plan.mood === 'haunted' ? 0.32 : 0.26);
      pad(0, MOOD_PAD[plan.mood].cutoff, MOOD_PAD[plan.mood].level, 16);
    }
    if (guitar) answers(0.5);
    if (partOn) playPart(0.8);
  } else if (sec.name === 'anticipation') {
    const ch = segs[0].chord;
    const [root, ...dyad] = ch.left;
    if (!sec.breath && plan.mood === 'haunted') {
      // the Requiem gathers like a storm far off: cellos swelling, a tolled low root, a slow heartbeat that grows
      // heavier, never a quickening pulse
      const e = chargeAt(bar * BAR, plan);
      const eEnd = chargeAt((bar + 1) * BAR, plan);
      note(0, 'piano', root - 12 >= 28 ? root - 12 : root, 16, 0.42 + 0.12 * e);
      dyad.forEach((m) => note(8, 'piano', m, 6, 0.22 + 0.14 * e));
      if (e > 0.5) dyad.forEach((m) => note(0, 'piano', m, 6, 0.18 + 0.1 * e));
      note(0, 'cello', ch.bass, 15.75, 0.5 + 0.25 * e);
      note(0, 'cello', ch.bass + 7, 15.75, 0.35 + 0.2 * e, 0.03);
      note(0, 'bass', ch.bass, 15.5, 0.6);
      drum(0, 'kick', 0.6 + 0.3 * e);
      if (e > 0.4) drum(10, 'kick', 0.45 + 0.2 * e);
      if (e > 0.3) drum(8, 'impact', 0.18 + 0.3 * e);
      for (const s of [0, 4, 8, 12]) drum(s, 'hat', 0.07 + 0.1 * e);
      if (e > 0.8) drum(12, 'impact', 0.3);
      padChords(0.36 + 0.06 * e, 15.75);
      pad(0, 350 + 1500 * eEnd, 0.4 + 0.35 * eEnd, 16);
      if (guitar) answers(0.42 + 0.08 * e);
      if (partOn) playPart(0.7 + 0.15 * e);
    } else if (!sec.breath) {
      // the gathering: everything here follows the energy you have drawn up
      const e = chargeAt(bar * BAR, plan);
      const eEnd = chargeAt((bar + 1) * BAR, plan);
      const nextBass = chordAt((bar + 1) * BAR, c).bass;
      note(0, 'piano', root, 16, 0.4 + 0.15 * e);
      const pulses = e > 0.5 ? [0, 2, 4, 6, 8, 10, 12, 14] : [0, 4, 8, 12];
      for (const s of pulses) dyad.forEach((m) => note(s, 'piano', m, e > 0.5 ? 1.6 : 3, 0.3 + 0.2 * e + 0.015 * (s / 2)));
      if (e < 0.6) {
        note(0, 'bass', ch.bass, 8, 0.66);
        note(8, 'bass', ch.bass, 5.5, 0.62);
        note(14, 'bass', nextBass, 2, 0.62);
      } else for (let s = 0; s < 16; s += 2) note(s, 'bass', s === 14 ? nextBass : ch.bass, 1.6, 0.6 + 0.2 * e);
      const kicks = e < 0.5 ? taps : [...new Set([...taps, 0, 4, 8, 12])];
      kicks.forEach((t) => drum(t, 'kick', 0.55 + 0.35 * e));
      if (e > 0.25) drum(8, 'snare', 0.35 + 0.3 * e);
      for (let s = 0; s < 16; s += e > 0.4 ? 1 : 2) drum(s, 'hat', 0.1 + 0.2 * e * (0.6 + (0.4 * s) / 16));
      if (e > 0.8) for (const s of [12, 13, 14, 15]) drum(s, 'snare', 0.3 + 0.05 * (s - 12) + 0.1 * e);
      padChords(0.34 + 0.06 * e, 15.75);
      pad(0, 500 + 2600 * eEnd, 0.35 + 0.45 * eEnd, 16);
      if (guitar) answers(0.48 + 0.1 * e);
      if (partOn) playPart(0.75 + 0.2 * e);
    } else {
      // the breath: one chord, then silence, then a pickup into the release
      ch.left.forEach((m, i) => note(0, 'piano', m, 8, 0.5, i * 0.02));
      note(0, 'bass', ch.bass, 8, 0.66);
      drum(0, 'kick', 0.75);
      for (const s of [0, 2, 4]) drum(s, 'hat', 0.2);
      drum(15, 'snare', 0.5);
      padChords(0.36, 8);
      pad(0, 2600, 0.42, 4);
      if (guitar) strum(0, ch.arp, 8, 0.45);
    }
  } else if (sec.name === 'release' && plan.mood === 'haunted') {
    // the Requiem's climax is a lament, not a party: a half-time pulse (a deep kick on the downbeat, one heavy low
    // hit in the middle of the bar), cellos and a low piano holding each chord, the bass held long underneath.
    // No claps, no open hats, no bright octaves.
    for (const s of segs) {
      const [root, ...dyad] = s.chord.left;
      const low = root - 12 >= 28 ? root - 12 : root;
      note(s.at, 'piano', low, s.len - 1, 0.62);
      note(s.at, 'piano', root, s.len - 1, 0.5);
      dyad.forEach((m) => note(s.at + (s.len >= 16 ? 6 : 4), 'piano', m, 5, 0.36));
      note(s.at, 'cello', s.chord.bass, s.len - 0.25, 0.75);
      note(s.at, 'cello', s.chord.bass + 7, s.len - 0.25, 0.55, 0.03);
      note(s.at, 'bass', s.chord.bass, s.len - 0.25, 0.8);
    }
    if (guitar && d >= RELEASE_BARS / 2) answers(0.3);
    if (partOn) playPart(0.7);
    const lastBar = d === RELEASE_BARS - 1;
    // your rhythm still drives it, but away from the heavy middle hit and softer than the downbeat
    const kicks = [...new Set([0, ...taps.filter((t) => Math.abs(t - 8) > 1)])].sort((a, b) => a - b);
    for (const s of kicks) {
      if (lastBar && s >= 12) continue;
      drum(s, 'kick', s === 0 ? 0.95 : 0.6);
    }
    out.push({ type: 'pump', at: 0 });
    drum(8, 'snare', 0.62);
    drum(8, 'impact', 0.35);
    for (const s of [0, 4, 8, 12]) if (!(lastBar && s >= 12)) drum(s, 'hat', 0.14);
    if (d === 0) {
      drum(0, 'impact', 0.6);
      drum(0, 'crash', 0.25);
    }
    padChords(0.5);
    if (d === 0) pad(0, 2200, 0.9, 2);
    if (lastBar) pad(8, 1400, 0.6, 8);
  } else if (sec.name === 'release') {
    for (const s of segs) {
      const [root, ...dyad] = s.chord.left;
      for (const h of s.len >= 16 ? [0, 6, 12] : [0, 4]) {
        note(s.at + h, 'piano', root, h === 0 ? 6 : 4, 0.7);
        note(s.at + h, 'piano', root + 12, h === 0 ? 6 : 4, 0.58);
      }
      dyad.forEach((m) => note(s.at, 'piano', m, 8, 0.55));
      if (guitar) {
        // rhythm guitar: a ringing down-strum, palm-muted chucks on the backbeat, light up-strums between
        strum(s.at, s.chord.arp, 3, 0.5);
        chuck(s.at + 4, s.chord.arp, 0.42);
        strum(s.at + 6, s.chord.arp, 1.5, 0.34, true);
        if (s.len >= 16) {
          strum(s.at + 10, s.chord.arp, 1.5, 0.32, true);
          chuck(s.at + 12, s.chord.arp, 0.42);
          strum(s.at + 14, s.chord.arp, 1.5, 0.3, true);
        }
      }
    }
    // in the second half the guitar also answers your phrase again, softly, over its own rhythm
    if (guitar && d >= RELEASE_BARS / 2) answers(0.3);
    if (partOn) playPart(0.95);
    // your beat drives the release: your taps (plus beats one and three) are the kick, the bass rides them.
    // It builds over the first bars, and the last bar thins out to lead into the afterglow.
    const lastBar = d === RELEASE_BARS - 1;
    const kicks = [...new Set([...taps, 0, 8])].sort((a, b) => a - b);
    for (const s of kicks) {
      if (lastBar && s >= 12 && !taps.includes(s)) continue;
      drum(s, 'kick', taps.includes(s) ? 0.95 : 0.85);
      out.push({ type: 'pump', at: s });
    }
    drum(4, 'clap', 0.72);
    if (!lastBar) drum(12, 'clap', 0.72);
    if (d >= 1) for (const s of [2, 6, 10, 14]) if (!kicks.includes(s) && !(lastBar && s >= 12)) drum(s, 'open', d === 1 ? 0.24 : 0.34);
    for (let s = 1; s < (lastBar ? 12 : 16); s += 2) drum(s, 'hat', 0.17);
    if (d === 0) drum(0, 'crash', 0.45);
    if (d === 4) drum(0, 'crash', 0.3);
    bassPart(0.82, true);
    padChords(0.45);
    if (d === 0) pad(0, 4200, 1, 1);
    if (lastBar) pad(8, 2400, 0.6, 8);
  } else if (sec.name === 'afterglow') {
    // the afterglow comes down gradually: your beat softly, then only its first kick, then just the harmony
    for (const s of segs) {
      const [root, ...dyad] = s.chord.left;
      note(s.at, 'piano', root, s.len - 1, 0.32 - 0.02 * d);
      if (d < 2 && s.len >= 16) dyad.forEach((m) => note(s.at + 6, 'piano', m, 4, 0.24 - 0.04 * d));
    }
    if (d === 0) {
      taps.forEach((t, i) => drum(t, 'kick', i === 0 ? 0.55 : 0.42));
      for (let s = 0; s < 16; s += 2) drum(s, 'hat', 0.12);
      bassPart(0.55);
    } else if (d === 1) {
      if (taps.length) drum(taps[0], 'kick', 0.38);
      for (const s of [0, 4, 8, 12]) drum(s, 'hat', 0.09);
      note(0, 'bass', segs[0].chord.bass, 14, 0.5);
    } else if (d === 2) note(0, 'bass', segs[0].chord.bass, 14, 0.44);
    if (guitar && d < 3) answers(0.38);
    if (partOn) playPart([0.8, 0.7, 0.6, 0.55][d]);
    padChords(0.28);
    pad(0, 1500, [0.42, 0.36, 0.32, 0.3][d], 16);
  } else if (d === 0) {
    // the final chord: it arrives under the phrase's last note, still ringing; no swell
    const ch = segs[0].chord;
    ch.left.forEach((m, i) => note(0, 'piano', m, 24, 0.46 - i * 0.03, i * 0.035));
    ch.pad.forEach((m) => note(0, 'pad', m, 28, 0.28));
    note(0, 'bass', ch.bass, 24, 0.5);
    if (guitar) strum(0, ch.arp, 24, 0.36);
    pad(8, 1500, 0, END_AFTER);
  } else if (d === Math.floor(END_AFTER / BAR)) out.push({ type: 'end', at: END_AFTER % BAR });
  return out;
}

/** Everything that starts within step `step` (an integer). */
export function eventsAt(step: number, plan: Plan): SliceEvent[] {
  const bar = Math.floor(step / BAR);
  const k = step - bar * BAR;
  const c = ctxOf(plan);
  const out = motifEvents(step, plan, c);
  for (const e of bookBar(bar, plan, c)) if (e.at === k) out.push(e);
  return out;
}
