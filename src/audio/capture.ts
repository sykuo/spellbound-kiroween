/**
 * Records exactly what the listener hears (the mix after the limiter) into a WAV file, as it plays.
 * An AudioWorklet copies the samples off the audio thread in blocks; nothing is sent while not recording.
 * It adds no sound of its own (its output is silent) and never touches the music's timing.
 *
 * Reliability:
 *   - each recording has its own number (`gen`): blocks still in flight from an earlier recording are ignored;
 *   - a recording begins at an exact audio time (the song's first moment), so nothing before it is kept;
 *   - the end is counted in samples on the audio thread (`finishAfter`), so it completes even while the page is
 *     hidden (the browser pauses animation frames, not audio).
 */
import * as Tone from 'tone';
import { encodeWav, fadeOut, firstSound, joinBlocks } from './wav';

const NAME = 'spellbound-capture';
const WORKLET = `
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.held = false;
    this.gen = 0;
    this.from = 0;
    this.left = -1;
    this.n = 0;
    this.l = new Float32Array(16384);
    this.r = new Float32Array(16384);
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'start') { this.on = true; this.held = false; this.gen = m.gen; this.from = m.at; this.left = -1; this.n = 0; }
      else if (m.type === 'stop') this.stop();
      else if (m.type === 'stopIn') { if (this.on) this.left = Math.max(0, m.frames); }
      else if (m.type === 'cancel') { this.on = false; this.left = -1; this.n = 0; }
      else if (m.type === 'hold') this.held = m.on;
    };
  }
  flush() {
    if (this.n) this.port.postMessage({ type: 'block', gen: this.gen, l: this.l.slice(0, this.n), r: this.r.slice(0, this.n) });
    this.n = 0;
  }
  stop() {
    if (this.on) this.flush();
    this.on = false;
    this.left = -1;
    this.port.postMessage({ type: 'done', gen: this.gen });
  }
  process(inputs) {
    const i = inputs[0];
    if (this.on && !this.held && i && i.length && currentTime >= this.from) {
      const a = i[0], b = i[1] || i[0];
      const take = this.left >= 0 ? Math.min(a.length, this.left) : a.length;
      if (this.n + take > this.l.length) this.flush();
      this.l.set(take < a.length ? a.subarray(0, take) : a, this.n);
      this.r.set(take < b.length ? b.subarray(0, take) : b, this.n);
      this.n += take;
      if (this.left >= 0) {
        this.left -= take;
        if (this.left <= 0) this.stop();
      }
    }
    return true;
  }
}
registerProcessor('${NAME}', Capture);
`;

/** The last moment of the file fades out over this long, so it never ends on a click. */
const FADE_SEC = 0.35;

export class WavCapture {
  private node: AudioWorkletNode | null = null;
  private left: Float32Array[] = [];
  private right: Float32Array[] = [];
  private done: (() => void) | null = null;
  private gen = 0;
  /** True while samples are being kept. */
  recording = false;

  /** Load the worklet and listen to `source`. Resolves false (saving unavailable) if the browser refuses. */
  async init(source: Tone.ToneAudioNode): Promise<boolean> {
    if (this.node) return true;
    try {
      const ctx = Tone.getContext();
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await ctx.addAudioWorkletModule(url);
      const node = ctx.createAudioWorkletNode(NAME, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
      node.port.onmessage = (e: MessageEvent) => {
        const m = e.data as { type: string; gen: number; l?: Float32Array; r?: Float32Array };
        // anything from an earlier recording (a block still in flight when a new one began) is ignored
        if (m.gen !== this.gen) return;
        if (m.type === 'done') {
          this.done?.();
          this.done = null;
        } else if (m.type === 'block' && this.recording && m.l && m.r) {
          this.left.push(m.l);
          this.right.push(m.r);
        }
      };
      source.connect(node);
      // a silent output into the destination keeps the node running in every browser
      Tone.connect(node, Tone.getDestination());
      this.node = node;
      return true;
    } catch {
      return false;
    }
  }
  get available() {
    return !!this.node;
  }

  /** Start a new recording from audio time `at` (raw context seconds; default: now). */
  start(at = Tone.getContext().rawContext.currentTime) {
    if (!this.node) return;
    this.gen++;
    this.left = [];
    this.right = [];
    this.done = null;
    this.recording = true;
    this.node.port.postMessage({ type: 'start', gen: this.gen, at });
  }
  /** Hold (pause) or carry on recording, keeping what was recorded. */
  hold(on: boolean) {
    if (this.node && this.recording) this.node.port.postMessage({ type: 'hold', on });
  }
  cancel() {
    if (!this.node || !this.recording) return;
    this.gen++;
    this.recording = false;
    this.done = null;
    this.left = [];
    this.right = [];
    this.node.port.postMessage({ type: 'cancel' });
  }
  /**
   * Keep recording for `seconds` more (counted in samples on the audio thread, so it finishes even while the page
   * is hidden), then hand back the WAV. Resolves null if the recording was cancelled or replaced meanwhile.
   */
  finishAfter(seconds: number): Promise<Blob | null> {
    const node = this.node;
    if (!node || !this.recording) return Promise.resolve(null);
    const gen = this.gen;
    return new Promise<void>((resolve) => {
      this.done = resolve;
      node.port.postMessage({ type: 'stopIn', frames: Math.round(Math.max(0, seconds) * Tone.getContext().sampleRate) });
    }).then(() => (gen === this.gen ? this.encode() : null));
  }
  /** Stop now and hand back the recording as a WAV file (null if nothing was recorded). */
  async finish(): Promise<Blob | null> {
    const node = this.node;
    if (!node || !this.recording) return null;
    const gen = this.gen;
    await new Promise<void>((resolve) => {
      this.done = resolve;
      node.port.postMessage({ type: 'stop' });
    });
    return gen === this.gen ? this.encode() : null;
  }
  private encode(): Blob | null {
    this.recording = false;
    const l = joinBlocks(this.left);
    const r = joinBlocks(this.right);
    this.left = [];
    this.right = [];
    if (!l.length) return null;
    const rate = Tone.getContext().sampleRate;
    const from = firstSound(l, r, rate);
    const ls = l.subarray(from);
    const rs = r.subarray(from);
    fadeOut(ls, rs, Math.round(FADE_SEC * rate));
    return new Blob([encodeWav(ls, rs, rate)], { type: 'audio/wav' });
  }
}
