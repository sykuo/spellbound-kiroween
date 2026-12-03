/** The lo-fi set (experiment, ?lofi). Shares no mutable state with the other sets. */
import type { LoopSet } from '../../layer';
import { createLofiFx, type LofiFx } from './fx';
import { BARS, BPM } from './harmony';
import { bass, drums, guitar, guitarPart, haze, noteListeners, playLive, type Part } from './layers';
import { PREMADE } from './premade';
import { GUITAR_CREDIT } from './samples.gen';

let fx: LofiFx | undefined;
const dropListeners = new Set<() => void>();

export const lofiSet: LoopSet = {
  id: 'lofi',
  label: 'Lo-fi',
  bpm: BPM,
  bars: BARS,
  glue: true,
  layers: {
    melody: [{ id: 'guitar', label: 'Guitar', create: guitar }],
    percussion: [{ id: 'drums', label: 'Drums', create: drums }],
    bass: [{ id: 'bass', label: 'Bass', create: bass }],
    atmosphere: [{ id: 'haze', label: 'Haze', create: haze }],
  },
  async createMasterFx() {
    fx = await createLofiFx();
    return fx;
  },
  init() {
    guitarPart.reset(null);
  },
  credit: GUITAR_CREDIT,
};

export type { Part };

/** Experiment API for the lo-fi view. */
export const lofi = {
  /** Play a pad right now (no waiting for the beat), in tune with the chord under it. */
  play: playLive,
  /** Loop this guitar part from audio time `time` (null = silence). */
  setPart(part: Part | null, time: number) {
    guitarPart.set(part, time);
  },
  premade: PREMADE,
  /** A count-in tick at audio time `time`. */
  click(time: number, accent: boolean) {
    fx?.click(time, accent);
  },
  fx: () => fx,
  /** Display only: fired on the animation frame when the drop lands. */
  onDrop(l: () => void) {
    dropListeners.add(l);
    return () => {
      dropListeners.delete(l);
    };
  },
  emitDrop() {
    dropListeners.forEach((l) => l());
  },
  /** Display only: fired when a looped guitar note sounds. */
  onNote(l: (pad: number) => void) {
    noteListeners.add(l);
    return () => {
      noteListeners.delete(l);
    };
  },
};
