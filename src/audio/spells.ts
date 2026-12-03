import type * as Tone from 'tone';
import type { LayerChain } from './layer';

const RAMP = 0.08; // seconds; keeps spell changes click-free

const VEIL_OPEN = 18000; // Hz at intensity 0 (transparent)
const VEIL_CLOSED = 280; // Hz at intensity 1 (very muffled)

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const veilFreq = (i: number) => VEIL_OPEN * Math.pow(VEIL_CLOSED / VEIL_OPEN, clamp01(i));
const veilQ = (i: number) => 1 + clamp01(i) * 2.5;
const echoWet = (i: number) => clamp01(i) * 0.55;
const echoFeedback = (i: number) => 0.3 + clamp01(i) * 0.3;

/** Hold whatever is scheduled until `from`, then ramp to `target`, arriving at `to`. Keeps earlier automation. */
export function rampParam(p: Tone.Param<any> | Tone.Signal<any>, from: number, to: number, target: number, exp = false) {
  p.cancelAndHoldAtTime(from);
  if (to - from < 0.005) p.setValueAtTime(target, from);
  else if (exp) p.exponentialRampToValueAtTime(target, to);
  else p.linearRampToValueAtTime(target, to);
}

/** Veil: low-pass filter. intensity 0..1 */
export function setVeil(chain: LayerChain, intensity: number) {
  chain.filter.frequency.rampTo(veilFreq(intensity), RAMP);
  chain.filter.Q.rampTo(veilQ(intensity), RAMP);
}

/** Echo: dotted-eighth feedback delay. intensity 0..1 */
export function setEcho(chain: LayerChain, intensity: number) {
  chain.delay.wet.rampTo(echoWet(intensity), RAMP);
  chain.delay.feedback.rampTo(echoFeedback(intensity), RAMP);
}

/** Veil arriving at `to`, ramping from `from` (audio times). */
export function setVeilAt(chain: LayerChain, intensity: number, from: number, to: number) {
  rampParam(chain.filter.frequency, from, to, veilFreq(intensity), true);
  rampParam(chain.filter.Q, from, to, veilQ(intensity));
}

/** Echo arriving at `to`, ramping from `from` (audio times). */
export function setEchoAt(chain: LayerChain, intensity: number, from: number, to: number) {
  rampParam(chain.delay.wet, from, to, echoWet(intensity));
  rampParam(chain.delay.feedback, from, to, echoFeedback(intensity));
}
