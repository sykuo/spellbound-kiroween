import * as Tone from 'tone';
import { LayerChain, ROLES, type LayerRole, type LoopSet, type MasterFx } from './layer';
import { rampParam, setEcho, setEchoAt, setVeil, setVeilAt } from './spells';
import type { LayerSnapshot, MusicalState } from './state';

const SWAP_FADE_IN = 0.03; // seconds; new sound enters crisply on the bar
const SWAP_FADE_OUT = 0.08; // seconds; slightly softer so the old sound's reverb tail isn't chopped
/** After a swap, keep the old sound connected this long (longest note release + reverb tail),
 *  then detach it so the browser stops processing it. Housekeeping only. */
const DETACH_AFTER = 10;
const MASTER_LEVEL = 0.7;

export interface ApplyOptions {
  /** Volume, Veil and Echo ramp over this many seconds, arriving at the target time. */
  ramp?: number;
  /** Departing layers fade over this many seconds, reaching silence at the target time. */
  departFade?: number;
}

/**
 * All layers run on one Transport. "Add/remove" only opens or closes a gain gate at the
 * next bar line, so layers can never drift or restart. Within a role only the selected
 * sound triggers notes; the others keep their place on the Transport but stay silent.
 */
export class Engine {
  private chains = new Map<LayerRole, LayerChain>();
  private master?: Tone.Gain;
  private limiter?: Tone.Limiter;
  private glue?: Tone.Compressor;
  private masterFx?: MasterFx;
  private taps = new Map<LayerRole, Tone.Analyser>();
  private params = new Map<string, string>();
  /** Target (not necessarily landed yet) per-role settings; the variant lives on the chain. */
  private targets = new Map<LayerRole, Omit<LayerSnapshot, 'variant'>>();
  started = false;

  constructor(readonly set: LoopSet) {}

  get barSeconds() {
    return (60 / this.set.bpm) * 4;
  }

  /** Must be called directly from a user gesture (click). `initial`: role(s) audible from the start. */
  async start(initial: LayerRole | LayerRole[]) {
    const active = new Set(Array.isArray(initial) ? initial : [initial]);
    // Larger audio buffers than Tone's default "interactive" hint: a few ms more latency
    // (inaudible for a looping piece) in exchange for far fewer dropouts/crackle under load.
    // Must happen before any node is created. Note: the deprecated `Tone.Transport` constant
    // stays bound to the old context, so this class always uses `Tone.getTransport()`.
    if (Tone.getContext().latencyHint !== 'playback') {
      Tone.setContext(new Tone.Context({ latencyHint: 'playback' }));
    }
    await Tone.start();
    const transport = Tone.getTransport();
    transport.bpm.value = this.set.bpm;

    this.limiter = new Tone.Limiter(-1).toDestination();
    this.master = new Tone.Gain(MASTER_LEVEL);
    // Optional set-supplied insert (inert for sets that don't provide one).
    this.masterFx = await this.set.createMasterFx?.();
    let head: Tone.ToneAudioNode = this.master;
    if (this.masterFx) {
      this.master.connect(this.masterFx.input);
      head = this.masterFx.output;
    }
    if (this.set.glue) {
      // gentle bus compression so the layers sit together as one mix
      this.glue = new Tone.Compressor({ threshold: -20, ratio: 2.5, attack: 0.03, release: 0.25, knee: 8 });
      head.chain(this.glue, this.limiter);
    } else {
      head.connect(this.limiter);
    }

    this.set.init?.();
    this.params = new Map((this.set.params ?? []).map((p) => [p.id, p.default]));

    // Build every variant of every role up front and schedule them all from bar 0,
    // so a swap is always in time; only the selected one per role plays notes.
    const [built] = await Promise.all([
      Promise.all(
        ROLES.map(async (role) => ({
          role,
          layers: await Promise.all(this.set.layers[role].map(async (v) => ({ id: v.id, layer: await v.create() }))),
        })),
      ),
      this.set.createCues?.(this.master),
    ]);
    for (const { role, layers } of built) {
      const chain = new LayerChain(this.master);
      chain.gate.gain.value = active.has(role) ? 1 : 0;
      layers.forEach(({ id, layer }, i) => {
        chain.addVariant(id, layer, i === 0);
        layer.setPlaying(i === 0, 0);
        layer.start();
      });
      this.chains.set(role, chain);
      this.targets.set(role, { active: active.has(role), volume: 0.8, muted: false, veil: 0, echo: 0 });
    }
    transport.start('+0.2');
    this.started = true;
  }

  /** Audio time of the next multiple of `bars` bars (min safety margin so the change is never late). */
  nextBoundary(bars: number): number {
    let t = Tone.getTransport().nextSubdivision(`${bars}m`);
    if (t - Tone.now() < 0.12) t += bars * this.barSeconds;
    return t;
  }

  private nextBarTime(): number {
    return this.nextBoundary(1);
  }

  /**
   * Change a set-level parameter (e.g. Mood, Energy), quantized to the set's boundary.
   * Returns seconds until the change takes effect.
   */
  setParam(id: string, value: string): number {
    const def = this.set.params?.find((p) => p.id === id);
    if (!def || !def.options.some((o) => o.id === value)) throw new Error(`Unknown param ${id}=${value}`);
    const t = this.nextBoundary(def.quantizeBars);
    this.set.setParam?.(id, value, t);
    this.params.set(id, value);
    return t - Tone.now();
  }

  param(id: string): string | undefined {
    return this.params.get(id);
  }

  /** Hold the current value until bar time `t`, then ramp to `target` over `fade` seconds. */
  private rampAtBar(g: Tone.Param<'gain'>, t: number, target: number, fade: number) {
    const now = Tone.now();
    const cur = g.value;
    g.cancelScheduledValues(now);
    g.setValueAtTime(cur, now);
    g.setValueAtTime(cur, t);
    g.linearRampToValueAtTime(target, t + fade);
  }

  private target(role: LayerRole) {
    return this.targets.get(role)!;
  }

  /** Quantized to the next bar. Returns seconds until the change takes effect. */
  setActive(role: LayerRole, on: boolean, at?: number): number {
    const t = at ?? this.nextBarTime();
    this.rampAtBar(this.chains.get(role)!.gate.gain, t, on ? 1 : 0, 0.03);
    this.target(role).active = on;
    return t - Tone.now();
  }

  /**
   * Swap which sound fills a role, quantized to the next bar (or at `at`). The role's volume,
   * mute and spells are untouched. Returns seconds until the change takes effect.
   */
  setVariant(role: LayerRole, id: string, at?: number): number {
    const chain = this.chains.get(role)!;
    if (!chain.variants.has(id)) throw new Error(`Unknown ${role} variant: ${id}`);
    const t = at ?? this.nextBarTime();
    const wait = t - Tone.now();
    chain.selected = id;
    chain.variants.forEach(({ sel, layer }, vid) => {
      const chosen = vid === id;
      if (chosen) chain.attach(vid); // reconnect now; still silent until the bar line
      layer.setPlaying(chosen, t);
      this.rampAtBar(sel.gain, t, chosen ? 1 : 0, chosen ? SWAP_FADE_IN : SWAP_FADE_OUT);
      if (!chosen) chain.detachAfter(vid, wait + DETACH_AFTER);
    });
    return wait;
  }

  selectedVariant(role: LayerRole): string {
    return this.chains.get(role)!.selected;
  }

  setMuted(role: LayerRole, muted: boolean) {
    this.target(role).muted = muted;
    this.chains.get(role)!.mute.gain.rampTo(muted ? 0 : 1, 0.03);
  }

  setVolume(role: LayerRole, v: number) {
    this.target(role).volume = v;
    this.chains.get(role)!.vol.gain.rampTo(v, 0.05);
  }

  setVeil(role: LayerRole, intensity: number) {
    this.target(role).veil = intensity;
    setVeil(this.chains.get(role)!, intensity);
  }

  setEcho(role: LayerRole, intensity: number) {
    this.target(role).echo = intensity;
    setEcho(this.chains.get(role)!, intensity);
  }

  /** Veil on one layer reaching `intensity` at `to`, ramping from `from` (does not change the target state). */
  sweepVeil(role: LayerRole, intensity: number, from: number, to: number) {
    setVeilAt(this.chains.get(role)!, intensity, from, to);
  }

  // ───────────────────────────── Musical state ─────────────────────────────

  /** The target state: what the music will be once every queued change has landed. */
  getState(): MusicalState {
    return {
      params: Object.fromEntries(this.params),
      layers: Object.fromEntries(
        ROLES.map((r) => [r, { ...this.target(r), variant: this.selectedVariant(r) }]),
      ) as MusicalState['layers'],
    };
  }

  /**
   * Apply a whole musical state so it lands together at audio time `t`. Entering layers open
   * on the downbeat; departing layers fade out to silence by `t`; levels and spells ramp to arrive at `t`.
   */
  applyState(state: MusicalState, t: number, opts: ApplyOptions = {}) {
    const now = Tone.now() + 0.01;
    const from = (len: number) => Math.max(now, t - len);
    const ramp = opts.ramp ?? 0.1;
    const departFade = opts.departFade ?? 0.03;

    for (const [id, value] of Object.entries(state.params)) {
      if (!this.set.params?.some((p) => p.id === id)) continue;
      this.set.setParam?.(id, value, t);
      this.params.set(id, value);
    }

    for (const role of ROLES) {
      const s = state.layers[role];
      const chain = this.chains.get(role)!;
      const cur = this.target(role);
      if (chain.variants.has(s.variant) && s.variant !== chain.selected) this.setVariant(role, s.variant, t);

      const gate = chain.gate.gain;
      if (s.active && !cur.active) rampParam(gate, t, t + 0.03, 1);
      else if (!s.active && cur.active) rampParam(gate, from(departFade), t + 0.01, 0);
      else rampParam(gate, from(0.03), t, s.active ? 1 : 0); // reassert (e.g. after a silence)

      rampParam(chain.vol.gain, from(ramp), t, s.volume);
      rampParam(chain.mute.gain, from(0.03), t, s.muted ? 0 : 1);
      setVeilAt(chain, s.veil, from(ramp), t);
      setEchoAt(chain, s.echo, from(ramp), t);
      this.targets.set(role, { active: s.active, volume: s.volume, muted: s.muted, veil: s.veil, echo: s.echo });
    }
  }

  /** Whether a layer is audible right now (display only: reads the live gate, mute and volume). */
  audibleNow(role: LayerRole): boolean {
    const c = this.chains.get(role);
    return !!c && c.gate.gain.value > 0.3 && c.mute.gain.value > 0.3 && c.vol.gain.value > 0.05;
  }

  /**
   * Display only: a waveform analyser fed from the role's gate output (after spells, volume,
   * mute and gate). The analyser has no output, so the audio is unaltered.
   */
  tap(role: LayerRole, size = 256): Tone.Analyser {
    let a = this.taps.get(role);
    if (!a) {
      a = new Tone.Analyser({ type: 'waveform', size, smoothing: 0 });
      this.chains.get(role)!.gate.connect(a);
      this.taps.set(role, a);
    }
    return a;
  }

  /** Idempotent; safe after dispose(). */
  untap(role: LayerRole) {
    this.taps.get(role)?.dispose();
    this.taps.delete(role);
  }

  /** Close every layer gate at `t` (no change to the target state). */
  silenceLayers(t: number) {
    this.chains.forEach((c) => rampParam(c.gate.gain, t, t + 0.02, 0));
  }

  /** Fade the whole mix to `level` (0–1) between `from` and `to`. */
  fadeMaster(level: number, from: number, to: number) {
    if (this.master) rampParam(this.master.gain, from, to, level * MASTER_LEVEL);
  }

  /**
   * Restart the musical clock at transport bar `bar`, starting at audio time `at`.
   * Layers and samples stay loaded; per-bar callbacks re-align to the new position automatically.
   */
  restartTransport(bar: number, at: number) {
    const tr = Tone.getTransport();
    tr.stop();
    tr.start(at, `${bar}:0:0`);
  }

  /** 1-based bar within the loop and beat within the bar (for display only). */
  position(): { bar: number; beat: number; beatFraction: number } {
    const s = Math.max(0, Tone.getTransport().seconds);
    const bars = s / this.barSeconds;
    const beats = (bars % 1) * 4;
    return {
      bar: (Math.floor(bars) % this.set.bars) + 1,
      beat: Math.floor(beats) + 1,
      beatFraction: beats % 1,
    };
  }

  dispose() {
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    this.taps.forEach((a) => a.dispose());
    this.taps.clear();
    this.chains.forEach((c) => c.dispose());
    this.chains.clear();
    this.master?.dispose();
    this.glue?.dispose();
    this.masterFx?.dispose();
    this.masterFx = undefined;
    this.limiter?.dispose();
    this.started = false;
  }
}
