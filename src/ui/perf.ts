/**
 * Dev-only performance instrumentation, active with `?perf` on any route. Measures what the player
 * actually experiences, not JavaScript drawing-command time:
 *   frames   – intervals between animation frames (a frame that takes longer to render delays the next)
 *   long     – long tasks (>50 ms on the main thread) and long animation frames (incl. render time)
 *   input    – Event Timing: key/pointer press to the next painted frame (trusted input only)
 *   renders  – React renders per component
 *   audio    – base/output latency, the scheduler look-ahead, and phrase-press timing (phraseStats)
 * Exposed as `window.__perf` (mark, report) for automated runs; `PerfOverlay` shows it live.
 */
import * as Tone from 'tone';
import { phraseStats } from '../audio/phrase-player';

export const PERF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('perf');

interface Frame {
  t: number;
  dt: number;
}
interface Long {
  t: number;
  dur: number;
  render?: number;
}
interface Input {
  t: number;
  name: string;
  dur: number;
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const r1 = (x: number) => Math.round(x * 10) / 10;

class Monitor {
  frames: Frame[] = [];
  longTasks: Long[] = [];
  longFrames: Long[] = [];
  inputs: Input[] = [];
  renders: { t: number; name: string }[] = [];
  marks: { name: string; t: number }[] = [];
  private started = false;
  private last = 0;

  start() {
    if (this.started) return;
    this.started = true;
    const loop = (t: number) => {
      if (this.last) this.frames.push({ t, dt: t - this.last });
      this.last = t;
      if (this.frames.length > 20000) this.frames.splice(0, 5000);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    const observe = (type: string, fn: (e: PerformanceEntry) => void, extra: Record<string, unknown> = {}) => {
      try {
        new PerformanceObserver((list) => list.getEntries().forEach(fn)).observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
      } catch {
        /* not supported in this browser */
      }
    };
    observe('longtask', (e) => this.longTasks.push({ t: e.startTime, dur: e.duration }));
    observe('long-animation-frame', (e) => {
      const f = e as PerformanceEntry & { renderStart?: number };
      this.longFrames.push({ t: e.startTime, dur: e.duration, render: f.renderStart ? e.startTime + e.duration - f.renderStart : undefined });
    });
    observe('event', (e) => {
      if (['keydown', 'pointerdown', 'pointerup', 'keyup', 'click'].includes(e.name)) this.inputs.push({ t: e.startTime, name: e.name, dur: e.duration });
    }, { durationThreshold: 16 });
  }

  mark(name: string) {
    this.marks.push({ name, t: performance.now() });
  }

  render(name: string) {
    if (this.started) this.renders.push({ t: performance.now(), name });
  }

  /** Statistics for the window [from, to] (performance.now() times). */
  window(from: number, to: number) {
    const fr = this.frames.filter((f) => f.t >= from && f.t <= to).map((f) => f.dt);
    const secs = Math.max(0.001, (to - from) / 1000);
    const lt = this.longTasks.filter((x) => x.t >= from && x.t <= to);
    const lf = this.longFrames.filter((x) => x.t >= from && x.t <= to);
    const inp = this.inputs.filter((x) => x.t >= from && x.t <= to).map((x) => x.dur);
    const rn = this.renders.filter((x) => x.t >= from && x.t <= to);
    const byName: Record<string, number> = {};
    for (const r of rn) byName[r.name] = (byName[r.name] ?? 0) + 1;
    return {
      seconds: r1(secs),
      fps: r1(fr.length / secs),
      frameMs: { p50: r1(pct(fr, 50)), p95: r1(pct(fr, 95)), p99: r1(pct(fr, 99)), max: r1(Math.max(0, ...fr)) },
      slowFrames: { over33: fr.filter((d) => d > 33.4).length, over50: fr.filter((d) => d > 50).length, of: fr.length },
      longTasks: { count: lt.length, totalMs: Math.round(lt.reduce((s, x) => s + x.dur, 0)), maxMs: Math.round(Math.max(0, ...lt.map((x) => x.dur))) },
      longFrames: { count: lf.length, maxMs: Math.round(Math.max(0, ...lf.map((x) => x.dur))), maxRenderMs: Math.round(Math.max(0, ...lf.map((x) => x.render ?? 0))) },
      inputToPaintMs: { n: inp.length, p50: Math.round(pct(inp, 50)), p95: Math.round(pct(inp, 95)), max: Math.round(Math.max(0, ...inp)) },
      rendersPerSec: Object.fromEntries(Object.entries(byName).map(([k, v]) => [k, r1(v / secs)])),
    };
  }

  audio() {
    const ctx = Tone.getContext();
    const raw = ctx.rawContext as AudioContext & { playoutStats?: Record<string, number> };
    const d = phraseStats.firstDelays;
    return {
      baseLatencyMs: Math.round((raw.baseLatency ?? 0) * 1000),
      outputLatencyMs: Math.round((raw.outputLatency ?? 0) * 1000),
      lookAheadMs: Math.round(ctx.lookAhead * 1000),
      playout: raw.playoutStats ? { ...raw.playoutStats } : 'not reported by this browser',
      phrase: {
        presses: phraseStats.triggers,
        pickups: phraseStats.pickups,
        firstNoteMissing: phraseStats.firstMissed,
        firstSoundAfterPressMs: { p50: Math.round(pct(d, 50) * 1000), p95: Math.round(pct(d, 95) * 1000), max: Math.round(Math.max(0, ...d) * 1000) },
      },
    };
  }

  /** One window per marked phase (each mark runs until the next). */
  report() {
    const end = performance.now();
    const phases = this.marks.map((m, i) => ({ phase: m.name, ...this.window(m.t, this.marks[i + 1]?.t ?? end) }));
    return { phases, audio: this.audio() };
  }
}

export const perf = new Monitor();

if (PERF) {
  perf.start();
  (window as unknown as { __perf: unknown }).__perf = {
    mark: (n: string) => perf.mark(n),
    report: () => perf.report(),
    resetPhrase: () => phraseStats.reset(),
  };
}

/** Count a render of `name` (no-op unless ?perf). */
export const countRender = (name: string) => {
  if (PERF) perf.render(name);
};
