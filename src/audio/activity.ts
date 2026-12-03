import * as Tone from 'tone';
import type { LayerRole } from './layer';

/**
 * Display-only "this layer just played a note" events, delivered on the animation frame
 * closest to the note's audio time (Tone.Draw). Never used for musical timing.
 */
type Listener = (role: LayerRole) => void;
const listeners = new Set<Listener>();

export function emitActivity(role: LayerRole, time: number) {
  if (!listeners.size) return;
  Tone.getDraw().schedule(() => listeners.forEach((l) => l(role)), time);
}

export function onActivity(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
