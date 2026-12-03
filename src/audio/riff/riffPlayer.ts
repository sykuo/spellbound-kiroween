/**
 * `?riff` playback on Tone.js: the dry guitar phrase is read fragment by fragment from one buffer, each fragment a
 * one-shot source started exactly on the Transport's fragment boundary with a 4 ms fade in and a 20 ms fade out.
 * Because the fragments are dry, the reverb and dotted-eighth echo are applied live after the cut: tails ring
 * naturally across a rearranged boundary instead of being chopped out of a wet recording. The chord recording loops
 * underneath, synced to the same Transport.
 */
import * as Tone from 'tone';
import { CHORD_BED_SEC, FADE_IN_SEC, FADE_OUT_SEC, FRAG_SEC, ORIGINAL, RIFF_BPM, RIFF_FILES, plan, type Arrangement, type RiffMode } from './riff';

/** Where the dev server serves git-ignored evaluation audio (see scripts/vite-local-audio.mjs). */
export const LOCAL_AUDIO = '/local-audio/';
const url = (rel: string) => LOCAL_AUDIO + rel.split('/').map(encodeURIComponent).join('/');

export class RiffPlayer {
  mode: RiffMode = 'mine';
  mine: Arrangement = ORIGINAL;
  chordsOn = true;
  lead?: Tone.ToneAudioBuffer;
  private chordBuf?: Tone.ToneAudioBuffer;
  private master = new Tone.Gain(0.9);
  private comp = new Tone.Compressor({ threshold: -18, ratio: 2.5, attack: 0.01, release: 0.2, knee: 6 });
  private limiter = new Tone.Limiter(-1);
  private leadBus = new Tone.Gain(1.9);
  private reverb = new Tone.Reverb({ decay: 2.8, preDelay: 0.02, wet: 1 });
  private reverbSend = new Tone.Gain(0.32);
  private delay = new Tone.FeedbackDelay({ delayTime: (60 / RIFF_BPM) * 0.75, feedback: 0.28, wet: 1 });
  private delayLp = new Tone.Filter({ type: 'lowpass', frequency: 3800 });
  private delaySend = new Tone.Gain(0.2);
  private chordGain = new Tone.Gain(0.55);
  private chords?: Tone.Player;
  private sources = new Set<Tone.ToneBufferSource>();
  private repeatId: number | null = null;
  /** The slot and fragment playing at each boundary, for the screen. */
  onFragment: (slot: number, frag: number, k: number) => void = () => {};

  async load() {
    this.master.chain(this.comp, this.limiter, Tone.getDestination());
    this.leadBus.connect(this.master);
    this.leadBus.connect(this.reverbSend);
    this.reverbSend.connect(this.reverb);
    this.reverb.connect(this.master);
    this.leadBus.connect(this.delaySend);
    this.delaySend.chain(this.delay, this.delayLp, this.master);
    this.delayLp.connect(this.reverbSend);
    this.chordGain.connect(this.master);
    const [lead, chords] = await Promise.all([Tone.ToneAudioBuffer.fromUrl(url(RIFF_FILES.lead)), Tone.ToneAudioBuffer.fromUrl(url(RIFF_FILES.chords))]);
    if (lead.duration < 4 * FRAG_SEC - 0.01) throw new Error(`the guitar phrase is shorter than expected (${lead.duration.toFixed(2)} s)`);
    this.lead = lead;
    this.chordBuf = chords;
    this.chords = new Tone.Player({ url: chords, loop: true, loopStart: 0, loopEnd: Math.min(CHORD_BED_SEC, chords.duration), fadeIn: 0.01, fadeOut: 0.05 }).connect(this.chordGain);
    await this.reverb.ready;
  }

  setChords(on: boolean) {
    this.chordsOn = on;
    this.chordGain.gain.rampTo(on ? 0.55 : 0, 0.15);
  }

  start() {
    const tr = Tone.getTransport();
    tr.stop();
    tr.cancel(0);
    tr.bpm.value = RIFF_BPM;
    tr.position = 0;
    this.chords?.unsync().sync().start(0);
    this.repeatId = tr.scheduleRepeat((time) => {
      const k = Math.round(tr.getSecondsAtTime(time) / FRAG_SEC);
      const p = plan(k, this.mode, this.mine);
      this.playFragment(p.offset, p.duration, time);
      Tone.getDraw().schedule(() => this.onFragment(p.slot, p.frag, k), time);
    }, FRAG_SEC, 0);
    tr.start('+0.15', 0);
  }

  /** One fragment: a fresh one-shot source (so a fragment can follow itself), faded at both edges. */
  private playFragment(offset: number, duration: number, time: number) {
    if (!this.lead) return;
    const src = new Tone.ToneBufferSource({ url: this.lead, fadeIn: FADE_IN_SEC, fadeOut: FADE_OUT_SEC, curve: 'linear' }).connect(this.leadBus);
    this.sources.add(src);
    // Tone disposes a finished one-shot by itself; only forget it here
    src.onended = () => this.sources.delete(src);
    // Tone starts the fade-out at the stop time, so stop early by the fade: it ends exactly on the next boundary
    src.start(time, offset, duration - FADE_OUT_SEC);
  }

  stop() {
    const tr = Tone.getTransport();
    tr.stop();
    tr.cancel(0);
    this.repeatId = null;
    this.chords?.unsync();
    this.chords?.stop();
    const now = Tone.now();
    for (const s of this.sources) s.stop(now + 0.03);
  }

  get playing() {
    return this.repeatId !== null;
  }

  dispose() {
    this.stop();
    this.chords?.dispose();
    this.chordBuf?.dispose();
    this.lead?.dispose();
    [this.leadBus, this.reverb, this.reverbSend, this.delay, this.delayLp, this.delaySend, this.chordGain, this.master, this.comp, this.limiter].forEach((n) => n.dispose());
  }
}
