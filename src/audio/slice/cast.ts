/** Pure cast helpers (no Tone, no React). */

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/**
 * The cast charge from its two inputs: the drag-up gesture and the held ↑ key.
 * It is the larger of the two (each clamped to 0–1), so switching inputs never makes the charge jump,
 * and releasing one input never lowers what the other has reached.
 */
export function combineCharge(drag: number, held: number): number {
  return Math.max(clamp01(drag), clamp01(held));
}
