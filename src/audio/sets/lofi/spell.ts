/**
 * Build-and-Drop: from the next bar the mix thins (highpass sweep), a riser climbs and the tape
 * saturates a little; on the next 4-bar phrase downbeat (at least one bar away) the chosen layers
 * land together with an impact and everything snaps back. Automation is armed about one bar
 * ahead with Transport.scheduleOnce, because gate changes cancel later scheduled values.
 */
import * as Tone from 'tone';
import type { Engine } from '../../engine';
import type { LayerRole } from '../../layer';
import { rampParam } from '../../spells';
import { REST, type LofiFx } from './fx';
import { barToTime, castDrop, dropState, type DropState } from './timing';

const PEAK = { sweep: 900, riser: 0.35, riserBand: 6000, riserTone: 880, drive: 0.6 };

export interface DropTimes {
  buildStartTime: number;
  dropTime: number;
  chosen: LayerRole[];
}

export class BuildDrop {
  private state: DropState = { plan: null };
  private times: DropTimes | null = null;
  private ids: number[] = [];

  constructor(
    private engine: Engine,
    private getFx: () => LofiFx | undefined,
    private onDrop: () => void,
    /** Optional: layers that drop out while the build rises (they return only if chosen for the drop). */
    private opts: { thin?: LayerRole[] } = {},
  ) {}

  private barAt(t: number) {
    const tr = Tone.getTransport();
    return tr.getTicksAtTime(t) / (tr.PPQ * 4);
  }

  /** Returns the plan, or null if a drop is already on its way (the second cast is ignored). */
  cast(chosen: LayerRole[]): DropTimes | null {
    const fx = this.getFx();
    if (!fx) return null;
    const ref = { time: Tone.now() + 0.12, bar: 0 };
    ref.bar = this.barAt(ref.time);
    const { state, accepted } = castDrop(this.state, ref.bar, this.barAt(Tone.now()));
    if (!accepted) return null;
    this.state = state;
    const plan = state.plan!;
    const bar = this.engine.barSeconds;
    const times: DropTimes = {
      buildStartTime: barToTime(plan.buildStartBar, ref, bar),
      dropTime: barToTime(plan.dropBar, ref, bar),
      chosen: [...chosen],
    };
    this.times = times;
    this.at(plan.buildStartBar - 1, () => this.armBuild(fx, times));
    this.at(plan.dropBar - 1, () => this.armDrop(fx, times));
    return times;
  }

  /** Run fn at transport bar `bar`, or now if that bar has already begun. */
  private at(bar: number, fn: () => void) {
    if (bar <= this.barAt(Tone.now() + 0.05)) fn();
    else this.ids.push(Tone.getTransport().scheduleOnce(() => fn(), `${bar}:0:0`));
  }

  private armBuild(fx: LofiFx, { buildStartTime, dropTime }: DropTimes) {
    const from = Math.max(buildStartTime, Tone.now() + 0.02);
    if (this.opts.thin?.length) {
      const s = this.engine.getState();
      const thinned = { ...s, layers: { ...s.layers } };
      for (const r of this.opts.thin) thinned.layers[r] = { ...s.layers[r], active: false };
      this.engine.applyState(thinned, from, { departFade: 0.05 });
    }
    rampParam(fx.sweep.frequency, from, dropTime, PEAK.sweep, true);
    rampParam(fx.riser.gain, from, dropTime, PEAK.riser);
    rampParam(fx.riserBand.frequency, from, dropTime, PEAK.riserBand, true);
    rampParam(fx.riserTone.frequency, from, dropTime, PEAK.riserTone, true);
    rampParam(fx.drive, from, dropTime, PEAK.drive);
  }

  private armDrop(fx: LofiFx, { dropTime, chosen }: DropTimes) {
    this.engine.applyState(dropState(this.engine.getState(), chosen), dropTime, { ramp: 0.03, departFade: 0.03 });
    rampParam(fx.sweep.frequency, dropTime, dropTime + 0.03, REST.sweep, true);
    rampParam(fx.riser.gain, dropTime, dropTime + 0.06, 0);
    rampParam(fx.riserBand.frequency, dropTime + 0.1, dropTime + 0.1, REST.riserBand);
    rampParam(fx.riserTone.frequency, dropTime + 0.1, dropTime + 0.1, REST.riserTone);
    rampParam(fx.drive, dropTime, dropTime + 0.05, REST.drive);
    fx.impact(dropTime);
    Tone.getDraw().schedule(this.onDrop, dropTime);
  }

  /** The pending drop, or null. */
  pending(): DropTimes | null {
    return this.times && Tone.now() < this.times.dropTime ? this.times : null;
  }

  /** 0 before the build, rising to 1 at the drop (display only). */
  tension(): number {
    const p = this.pending();
    if (!p) return 0;
    const span = p.dropTime - p.buildStartTime;
    return span > 0 ? Math.max(0, Math.min(1, (Tone.now() - p.buildStartTime) / span)) : 0;
  }

  dispose() {
    const tr = Tone.getTransport();
    this.ids.forEach((id) => tr.clear(id));
    this.ids = [];
  }
}
