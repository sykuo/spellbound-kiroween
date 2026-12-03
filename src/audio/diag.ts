/**
 * Audio diagnostics (developer tool, ?diag). Renders parts of the performance set offline, faster
 * than real time, and reports peak/RMS levels and render cost, so clipping and CPU load can be
 * measured rather than guessed. Uses the real layer factories and master chain; changes nothing.
 */
import * as Tone from 'tone';
import type { Layer, LayerRole, LoopSet } from './layer';

export interface PartPick {
  role: LayerRole;
  variant: string;
}
export interface RenderReport {
  label: string;
  seconds: number;
  /** Peak and RMS (dBFS) where the layers sum, before any master processing. */
  sumPeakDb: number;
  sumRmsDb: number;
  /** Fraction of samples above 0 dBFS at the sum (would clip without the limiter). */
  overFraction: number;
  /** Render wall time divided by audio duration (1.0 = one full CPU core in real time). */
  cpuRatio: number;
}

const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const CHAIN_VOL = 0.8; // LayerChain default volume
const MASTER_LEVEL = 0.7; // Engine master level

function measure(buf: Tone.ToneAudioBuffer) {
  let peak = 0;
  let sq = 0;
  let over = 0;
  let n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
      if (a > 1) over++;
      sq += d[i] * d[i];
      n++;
    }
  }
  return { peak, rms: Math.sqrt(sq / Math.max(1, n)), over: over / Math.max(1, n) };
}

/**
 * Render `bars` bars of the chosen parts at the engine's gain staging (chain volume × master level),
 * without the master insert, glue or limiter, so the true summed level is visible.
 * `built` optionally builds extra variants (unselected, silent) to measure their CPU cost too.
 */
export async function renderParts(set: LoopSet, picks: PartPick[], bars: number, label: string, buildAll = false): Promise<RenderReport> {
  const seconds = (60 / set.bpm) * 4 * bars;
  const t0 = performance.now();
  const buf = await Tone.Offline(async ({ transport }) => {
    transport.bpm.value = set.bpm;
    const sum = new Tone.Gain(MASTER_LEVEL).toDestination();
    set.init?.();
    const layers: Layer[] = [];
    for (const role of Object.keys(set.layers) as LayerRole[]) {
      for (const v of set.layers[role]) {
        const chosen = picks.some((p) => p.role === role && p.variant === v.id);
        if (!chosen && !buildAll) continue;
        const layer = await v.create();
        layer.setPlaying(chosen, 0);
        if (chosen) layer.output.connect(new Tone.Gain(CHAIN_VOL).connect(sum));
        layer.start();
        layers.push(layer);
      }
    }
    transport.start(0);
  }, seconds, 2, 48000);
  const wall = (performance.now() - t0) / 1000;
  const m = measure(buf);
  return { label, seconds, sumPeakDb: db(m.peak), sumRmsDb: db(m.rms), overFraction: m.over, cpuRatio: wall / seconds };
}

/** Render the full chosen mix through a master chain built by `master` (input → … → destination). */
export async function renderThroughMaster(
  set: LoopSet,
  picks: PartPick[],
  bars: number,
  label: string,
  master: (dest: Tone.ToneAudioNode) => Promise<Tone.ToneAudioNode>,
): Promise<RenderReport & { outPeakDb: number }> {
  const seconds = (60 / set.bpm) * 4 * bars;
  const t0 = performance.now();
  let sumPeak = 0;
  const buf = await Tone.Offline(async ({ transport }) => {
    transport.bpm.value = set.bpm;
    const input = await master(Tone.getDestination());
    const sum = new Tone.Gain(MASTER_LEVEL).connect(input);
    set.init?.();
    for (const p of picks) {
      const v = set.layers[p.role].find((x) => x.id === p.variant)!;
      const layer = await v.create();
      layer.setPlaying(true, 0);
      layer.output.connect(new Tone.Gain(CHAIN_VOL).connect(sum));
      layer.start();
    }
    transport.start(0);
  }, seconds, 2, 48000);
  const wall = (performance.now() - t0) / 1000;
  const m = measure(buf);
  sumPeak = m.peak;
  return { label, seconds, sumPeakDb: db(sumPeak), sumRmsDb: db(m.rms), overFraction: m.over, cpuRatio: wall / seconds, outPeakDb: db(m.peak) };
}
