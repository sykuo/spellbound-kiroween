/** Bar/phrase quantization and Build-and-Drop timing (pure). Positions are Transport bars (fractional). */
import type { LayerRole } from '../../layer';
import type { MusicalState } from '../../state';

export const PHRASE_BARS = 4;
export const MIN_DROP_LEAD_BARS = 1;

export const nextBarBoundary = (bar: number) => Math.ceil(bar);
export const nextPhraseDownbeat = (bar: number) => Math.ceil(bar / PHRASE_BARS) * PHRASE_BARS;

export interface DropPlan {
  castBar: number;
  buildStartBar: number;
  dropBar: number;
}

/** Build starts on the next bar; the drop lands on the first phrase downbeat at least one bar after the cast. */
export function planBuildDrop(castBar: number): DropPlan {
  return {
    castBar,
    buildStartBar: nextBarBoundary(castBar),
    dropBar: nextPhraseDownbeat(castBar + MIN_DROP_LEAD_BARS),
  };
}

export interface DropState {
  plan: DropPlan | null;
}

/** A second cast while a drop is pending is ignored and the first plan is kept. */
export function castDrop(s: DropState, castBar: number, nowBar: number): { state: DropState; accepted: boolean } {
  if (s.plan && nowBar < s.plan.dropBar) return { state: s, accepted: false };
  return { state: { plan: planBuildDrop(castBar) }, accepted: true };
}

/** The state to apply at the drop: the chosen layers active, everything else untouched. */
export function dropState(state: MusicalState, chosen: LayerRole[]): MusicalState {
  const next: MusicalState = { params: { ...state.params }, layers: { ...state.layers } };
  for (const r of chosen) next.layers[r] = { ...state.layers[r], active: true };
  return next;
}

/** Audio time of a Transport bar, from one reference point (constant tempo). */
export const barToTime = (bar: number, ref: { time: number; bar: number }, barSec: number) => ref.time + (bar - ref.bar) * barSec;
