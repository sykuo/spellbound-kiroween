/**
 * Small helpers copied from the hybrid set (not imported, so the two sets share no mutable state
 * and the hybrid set stays unedited). Deduplicate once the lo-fi direction is approved.
 */
import * as Tone from 'tone';
import type { Layer, LayerRole } from '../../layer';

/** Value-over-time, evaluated at exact audio times so changes are sample-accurate. */
export class Timeline<T> {
  private ev: { t: number; v: T }[] = [];
  constructor(private initial: T) {}
  reset(v: T) {
    this.initial = v;
    this.ev = [];
  }
  set(v: T, t: number) {
    this.ev = this.ev.filter((e) => e.t < t);
    this.ev.push({ t, v });
    const old = Tone.now() - 60;
    while (this.ev.length > 1 && this.ev[1].t < old) this.initial = this.ev.shift()!.v;
  }
  at(t: number): T {
    let v = this.initial;
    for (const e of this.ev) {
      if (e.t <= t + 1e-4) v = e.v;
      else break;
    }
    return v;
  }
}

export const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
export const jitter = (maxSec: number) => Math.random() * maxSec;

/** Transport bar index at audio time t (integer at bar starts). */
export function barAt(t: number) {
  const tr = Tone.getTransport();
  return tr.getTicksAtTime(t) / (tr.PPQ * 4);
}

/** A layer driven by a once-per-bar Transport callback; onsets derive from absolute Transport time, so nothing drifts. */
export function barLayer(
  role: LayerRole,
  output: Tone.ToneAudioNode,
  onBar: (time: number, bar: number) => void,
  disposables: { dispose(): unknown }[],
): Layer {
  const playing = new Timeline(true);
  let id: number | undefined;
  return {
    role,
    output,
    start() {
      id = Tone.getTransport().scheduleRepeat((time) => {
        if (playing.at(time)) onBar(time, Math.round(barAt(time)));
      }, '1m', 0);
    },
    setPlaying(on, time) {
      playing.set(on, time);
    },
    dispose() {
      if (id !== undefined) Tone.getTransport().clear(id);
      disposables.forEach((d) => d.dispose());
      output.dispose();
    },
  };
}
