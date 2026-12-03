import * as Tone from 'tone';

export type LayerRole = 'melody' | 'bass' | 'percussion' | 'atmosphere';
export const ROLES: LayerRole[] = ['atmosphere', 'melody', 'bass', 'percussion'];

/** A single musical layer. The engine only knows this interface, never a concrete sound. */
export interface Layer {
  readonly role: LayerRole;
  /** Dry layer signal. Nothing else is exposed. */
  readonly output: Tone.ToneAudioNode;
  /** Schedule the layer's looping material on the shared Transport (call before Transport starts). */
  start(): void;
  /**
   * From audio-context time `time` on, trigger notes (true) or stay silent (false).
   * The layer keeps its place on the Transport either way, so re-enabling is always in sync.
   */
  setPlaying(on: boolean, time: number): void;
  dispose(): void;
}

export type LayerFactory = () => Promise<Layer>;

/** One selectable sound for a role. Synth- or sample-backed; the engine can't tell. */
export interface LayerVariant {
  id: string;
  /** Short, non-technical name shown to the user. */
  label: string;
  create: LayerFactory;
}

/** A set-level musical parameter (e.g. Mood, Energy) offered to the user. */
export interface SetParam {
  id: string;
  label: string;
  options: { id: string; label: string }[];
  default: string;
  /** Changes take effect on the next multiple of this many bars. */
  quantizeBars: number;
}

export interface LoopSet {
  id: string;
  label: string;
  bpm: number;
  bars: number;
  /** Variants per role; index 0 is the default. All share bpm, key and loop length. */
  layers: Record<LayerRole, LayerVariant[]>;
  /** Optional set-level parameters. The engine quantizes; the set applies at the exact audio time. */
  params?: SetParam[];
  setParam?(id: string, value: string, time: number): void;
  /** Reset set state before layers are built (called on every engine start). */
  init?(): void;
  /** Add a gentle "glue" compressor on the master bus for this set. */
  glue?: boolean;
  /** Short credit line shown in the UI (e.g. sample library attribution). */
  credit?: string;
  /** Optional insert between the master gain and the glue/limiter (e.g. lo-fi character). */
  createMasterFx?(): Promise<MasterFx>;

  // ── Performance hooks (optional; all times are exact audio times) ──
  /** Build an always-available voice for transition cues, routed to `dest` (not gated by any layer). */
  createCues?(dest: Tone.ToneAudioNode): Promise<void>;
  /** Play a transition cue. 'countIn' and 'build' start at `time` and peak one bar later. */
  cue?(kind: CueKind, time: number): void;
  /** Force the musical section from `time` on (null = follow the natural cycle). */
  setSection?(section: 'A' | 'B' | null, time: number): void;
  /** While performing, layers leave transition effects to the cue voice. */
  setPerforming?(on: boolean, time: number): void;
  /** Play a resolution bar starting at `time`, then rest (silence, tails ring out). */
  setEnding?(time: number): void;
  /** Leave the rest after an ending; music resumes from `time`. */
  clearEnding?(time: number): void;
}

/** A master-bus effect insert supplied by a set. */
export interface MasterFx {
  input: Tone.ToneAudioNode;
  output: Tone.ToneAudioNode;
  dispose(): void;
}

export type CueKind = 'countIn' | 'build' | 'arrive' | 'breakdown' | 'end';

/**
 * Per-role signal chain, identical for every role so spells cannot leak:
 * variant → select gain ┐
 * variant → select gain ┼→ Veil (lowpass) → Echo (delay) → volume → mute → gate (add/remove) → master
 * Spells, volume and mute sit after the select stage, so they survive a sound swap.
 */
export class LayerChain {
  readonly filter = new Tone.Filter({ type: 'lowpass', frequency: 18000, rolloff: -24, Q: 1 });
  readonly delay = new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.45, wet: 0 });
  readonly vol = new Tone.Gain(0.8);
  readonly mute = new Tone.Gain(1);
  readonly gate = new Tone.Gain(0);
  /**
   * Variant id → layer + its select gain. Unselected variants stop triggering notes and,
   * once their tails have died away, are detached from the graph so the browser stops
   * processing them (synths, reverbs) entirely.
   */
  readonly variants = new Map<string, { layer: Layer; sel: Tone.Gain; connected: boolean; detachTimer?: number }>();
  selected = '';

  constructor(dest: Tone.ToneAudioNode) {
    this.filter.chain(this.delay, this.vol, this.mute, this.gate, dest);
  }

  addVariant(id: string, layer: Layer, selected: boolean) {
    const sel = new Tone.Gain(selected ? 1 : 0);
    layer.output.connect(sel);
    this.variants.set(id, { layer, sel, connected: false });
    if (selected) {
      this.selected = id;
      this.attach(id);
    }
  }

  /** Reconnect a variant to the role chain now (its select gain decides whether it's heard). */
  attach(id: string) {
    const v = this.variants.get(id)!;
    if (v.detachTimer !== undefined) Tone.getContext().clearTimeout(v.detachTimer);
    v.detachTimer = undefined;
    if (!v.connected) v.sel.connect(this.filter);
    v.connected = true;
  }

  /** Disconnect a variant after `delay` seconds (unless re-attached meanwhile). Housekeeping only, not musical timing. */
  detachAfter(id: string, delay: number) {
    const v = this.variants.get(id)!;
    if (!v.connected || v.detachTimer !== undefined) return;
    v.detachTimer = Tone.getContext().setTimeout(() => {
      v.detachTimer = undefined;
      if (this.selected === id) return;
      v.sel.disconnect(this.filter);
      v.connected = false;
    }, delay);
  }

  dispose() {
    this.variants.forEach(({ layer, sel, detachTimer }) => {
      if (detachTimer !== undefined) Tone.getContext().clearTimeout(detachTimer);
      layer.dispose();
      sel.dispose();
    });
    this.variants.clear();
    [this.filter, this.delay, this.vol, this.mute, this.gate].forEach((n) => n.dispose());
  }
}
