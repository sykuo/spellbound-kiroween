/**
 * Musical state as plain data, plus the pure rules that turn pages into a performance shape.
 * No Tone.js (type-only imports), so everything here is unit-testable.
 */
import type { LayerRole } from './layer';

export const ROLE_ORDER: LayerRole[] = ['atmosphere', 'melody', 'bass', 'percussion'];

export interface LayerSnapshot {
  active: boolean;
  variant: string;
  volume: number; // 0–1
  muted: boolean;
  veil: number; // 0–1
  echo: number; // 0–1
}

/** Everything needed to reproduce a musical moment. Serializable JSON. */
export interface MusicalState {
  /** Set-level parameters, e.g. { mood: 'haunted', energy: '1' }. */
  params: Record<string, string>;
  layers: Record<LayerRole, LayerSnapshot>;
}

export type TransitionKind = 'build' | 'breakdown' | 'shift';

export const cloneState = (s: MusicalState): MusicalState => JSON.parse(JSON.stringify(s));

/** A layer counts as audible if it's in the music, not muted and not turned right down. */
export const audible = (l: LayerSnapshot) => l.active && !l.muted && l.volume > 0.05;
export const audibleRoles = (s: MusicalState) => ROLE_ORDER.filter((r) => audible(s.layers[r]));
export const energyOf = (s: MusicalState) => Number(s.params.energy ?? 0);

/**
 * How intense a moment feels. Tunable starting point:
 * energy × 2, plus one per audible layer, plus 0.5 each for audible drums and bass (they carry weight).
 */
export function intensity(s: MusicalState): number {
  const roles = audibleRoles(s);
  return energyOf(s) * 2 + roles.length + (roles.includes('percussion') ? 0.5 : 0) + (roles.includes('bass') ? 0.5 : 0);
}

export interface StateDiff {
  entering: LayerRole[];
  leaving: LayerRole[];
  changedParams: string[];
  styleChanged: LayerRole[];
  spellChanged: LayerRole[];
  levelChanged: LayerRole[];
  identical: boolean;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.05;

export function diffStates(a: MusicalState, b: MusicalState): StateDiff {
  const before = new Set(audibleRoles(a));
  const after = new Set(audibleRoles(b));
  const keys = new Set([...Object.keys(a.params), ...Object.keys(b.params)]);
  const d: StateDiff = {
    entering: ROLE_ORDER.filter((r) => after.has(r) && !before.has(r)),
    leaving: ROLE_ORDER.filter((r) => before.has(r) && !after.has(r)),
    changedParams: [...keys].filter((k) => a.params[k] !== b.params[k]),
    styleChanged: ROLE_ORDER.filter((r) => a.layers[r].variant !== b.layers[r].variant),
    spellChanged: ROLE_ORDER.filter(
      (r) => !near(a.layers[r].veil, b.layers[r].veil) || !near(a.layers[r].echo, b.layers[r].echo),
    ),
    levelChanged: ROLE_ORDER.filter((r) => !near(a.layers[r].volume, b.layers[r].volume)),
    identical: false,
  };
  d.identical =
    !d.entering.length && !d.leaving.length && !d.changedParams.length && !d.styleChanged.length && !d.spellChanged.length && !d.levelChanged.length;
  return d;
}

/** Build if intensity rises by at least 1, breakdown if it falls by at least 1, otherwise a shift. */
export function classifyTransition(a: MusicalState, b: MusicalState, threshold = 1): TransitionKind {
  const delta = intensity(b) - intensity(a);
  if (delta >= threshold) return 'build';
  if (delta <= -threshold) return 'breakdown';
  return 'shift';
}

/** Index of the most intense page; ties go to the later page. */
export function pickClimax(pages: MusicalState[]): number {
  let best = 0;
  pages.forEach((p, i) => {
    if (intensity(p) >= intensity(pages[best])) best = i;
  });
  return best;
}

/** A plain-language name for a page, based on its place in the story. */
export function autoName(pages: MusicalState[], index: number): string {
  const s = pages[index];
  const prev = pages[index - 1];
  const n = pages.length;
  const fallback = `Page ${index + 1}`;
  if (n > 1 && index === pickClimax(pages) && intensity(s) > Math.min(...pages.map(intensity))) return 'Ascension';
  if (index === 0) return 'Awakening';
  if (!prev) return fallback;
  const delta = intensity(s) - intensity(prev);
  if (index === n - 1 && delta < 0) return 'Afterglow';
  if (delta > 0) return 'Summoning';
  if (delta < 0) return 'Descent';
  return fallback;
}

/** A gentle, optional suggestion about the shape of the piece, or null. */
export function nudge(pages: MusicalState[]): string | null {
  if (pages.length >= 2 && diffStates(pages[pages.length - 2], pages[pages.length - 1]).identical) {
    return 'This page sounds just like the one before. Try summoning a layer, changing Energy or casting a spell.';
  }
  if (pages.length >= 3 && new Set(pages.map(intensity)).size === 1) {
    return 'Your story stays at one level. A quieter opening or a bigger peak would give it shape.';
  }
  if (pages.length >= 2 && pages.every((p, i) => i === 0 || intensity(p) <= intensity(pages[i - 1]))) {
    return "Your story hasn't risen yet. Try summoning Drums or raising Energy for a peak.";
  }
  return null;
}
