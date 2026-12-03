import * as Tone from 'tone';
import type { Engine } from './engine';
import type { LayerRole } from './layer';
import { ENDING_SECONDS, phaseAt, planPerformance, type PerformancePlan } from './performance';
import { audibleRoles, type MusicalState } from './state';

export interface PerformProgress {
  phase: 'fading' | 'countIn' | 'page' | 'ending' | 'done';
  page: number;
  /** 0–1 progress through the current page. */
  fraction: number;
}

/** Layers whose Veil sweeps during a build (drums stay crisp). */
const SWEEP_ROLES: LayerRole[] = ['melody', 'atmosphere', 'bass'];

/**
 * Plays inscribed pages as a performance on the engine's Transport.
 * Automation is scheduled just-in-time, two bars before each page boundary, because
 * scheduling every change up front would let later ramps cancel earlier ones.
 */
export class Performer {
  private ids: number[] = [];
  private timeouts: number[] = [];
  private plan?: PerformancePlan;
  private pages: MusicalState[] = [];
  private t0 = 0; // audio time of the count-in downbeat
  private state: PerformProgress['phase'] = 'done';

  constructor(private engine: Engine) {}

  get active() {
    return this.state !== 'done';
  }

  /** Begin a performance of `pages` (2+). `onEnd` fires after the ending has rung out. */
  start(pages: MusicalState[], onEnd: () => void) {
    this.cancel();
    const bar = this.engine.barSeconds;
    this.plan = planPerformance(pages, bar);
    this.pages = pages.map((p) => JSON.parse(JSON.stringify(p)));
    this.state = 'fading';

    // 1. Fade the live mix over half a bar.
    const now = Tone.now();
    this.engine.fadeMaster(0, now + 0.02, now + bar / 2);
    this.later(bar / 2 + 0.05, () => this.begin(onEnd));
  }

  private begin(onEnd: () => void) {
    const { engine, plan } = this;
    const set = engine.set;
    const bar = engine.barSeconds;
    if (!plan) return;

    // 2. Restart the clock at the count-in bar; layers and samples stay loaded.
    const tR = Tone.now() + 0.15;
    engine.silenceLayers(Tone.now() + 0.01);
    set.clearEnding?.(tR);
    set.setPerforming?.(true, tR);
    set.setSection?.(plan.pages[0].section, tR);
    engine.restartTransport(plan.countInBar, tR);
    engine.fadeMaster(1, tR, tR + 0.02);
    this.t0 = tR;
    this.state = 'countIn';

    // 3. One-bar count-in, then page 1 lands on the downbeat.
    set.cue?.('countIn', tR);
    engine.applyState(this.pages[0], this.pageTime(0), { ramp: 0.05 });

    // 4. Every later page and the ending are prepared two bars ahead, just in time.
    const tr = Tone.getTransport();
    plan.pages.slice(1).forEach((p) => {
      this.ids.push(tr.scheduleOnce((time) => this.prepare(p.index, time + 2 * bar), `${p.startBar - 2}:0:0`));
    });
    this.ids.push(
      tr.scheduleOnce((time) => {
        const tE = time + 2 * bar;
        set.setEnding?.(tE);
        set.cue?.('end', tE);
        this.later(tE - Tone.now() + ENDING_SECONDS, () => {
          this.state = 'done';
          this.clearScheduled();
          onEnd();
        });
      }, `${plan.endingBar - 2}:0:0`),
    );
  }

  /** Schedule page `i`, arriving at audio time `t`. */
  private prepare(i: number, t: number) {
    const { engine, plan } = this;
    const set = engine.set;
    if (!plan || !this.active) return;
    const bar = engine.barSeconds;
    const next = this.pages[i];
    const prev = this.pages[i - 1];
    const kind = plan.pages[i].transitionIn;
    set.setSection?.(plan.pages[i].section, t);

    if (kind === 'build') {
      // Darken over half a bar, then open up across the build bar while the roll and swell rise.
      const sweep = SWEEP_ROLES.filter((r) => audibleRoles(prev).includes(r));
      sweep.forEach((r) => engine.sweepVeil(r, Math.max(0.6, prev.layers[r].veil), t - 1.5 * bar, t - bar));
      set.cue?.('build', t - bar);
      set.cue?.('arrive', t);
      engine.applyState(next, t, { ramp: bar * 0.95, departFade: bar * 0.5 });
    } else if (kind === 'breakdown') {
      engine.applyState(next, t, { ramp: bar, departFade: bar });
      // Departing layers sink into the Veil as they fade.
      const leaving = audibleRoles(prev).filter((r) => !audibleRoles(next).includes(r));
      leaving.forEach((r) => engine.sweepVeil(r, 0.85, t - bar, t));
      set.cue?.('breakdown', t);
    } else {
      engine.applyState(next, t, { ramp: bar, departFade: bar * 0.5 });
    }
  }

  private pageTime(i: number) {
    return this.t0 + (this.plan!.pages[i].startBar - this.plan!.countInBar) * this.engine.barSeconds;
  }

  /** Where the performance is now (display only). */
  progress(): PerformProgress {
    if (!this.plan || this.state === 'done') return { phase: 'done', page: -1, fraction: 0 };
    if (this.state === 'fading') return { phase: 'fading', page: -1, fraction: 0 };
    const p = phaseAt(this.plan, Math.max(0, (Tone.now() - this.t0) / this.engine.barSeconds));
    return { phase: p.phase, page: p.page, fraction: Math.min(1, Math.max(0, p.fraction)) };
  }

  /** Index of the page that is (or was last) playing. */
  currentPage(): number {
    const p = this.progress();
    return Math.max(0, p.page);
  }

  /** Stop scheduling. The music keeps running; call `returnTo` to hand it back to Compose. */
  cancel() {
    this.clearScheduled();
    this.timeouts.forEach((id) => Tone.getContext().clearTimeout(id));
    this.timeouts = [];
    this.state = 'done';
  }

  /** Leave the performance: back to normal composing, with `state` landing on the next bar. */
  returnTo(state: MusicalState) {
    this.cancel();
    const { engine } = this;
    const set = engine.set;
    const t = engine.nextBoundary(1);
    const now = Tone.now();
    engine.fadeMaster(1, now + 0.01, now + 0.05);
    set.setPerforming?.(false, t);
    set.setSection?.(null, t);
    set.clearEnding?.(t);
    engine.applyState(state, t, { ramp: 0.3, departFade: engine.barSeconds / 2 });
  }

  private later(seconds: number, fn: () => void) {
    this.timeouts.push(Tone.getContext().setTimeout(fn, Math.max(0, seconds)));
  }

  private clearScheduled() {
    const tr = Tone.getTransport();
    this.ids.forEach((id) => tr.clear(id));
    this.ids = [];
  }
}
