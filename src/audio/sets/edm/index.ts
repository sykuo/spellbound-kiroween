/** Melodic house experiment set (?edm). Shares the Magic Keys phrase system and the Build-and-Drop spell. */
import type { LoopSet } from '../../layer';
import type { PhraseStyle, PhraseVoice } from '../../phrase-player';
import type { LofiFx } from '../lofi/fx';
import { BARS, BPM, EDM_HARMONY, EDM_PHRASES } from './music';
import { arp, bass, createEdmFx, drums, lead, pad, stabs } from './sound';

let voices: { chords: PhraseVoice; melody: PhraseVoice } | undefined;
let fx: LofiFx | undefined;

export const edmSet: LoopSet = {
  id: 'edm',
  label: 'Melodic house',
  bpm: BPM,
  bars: BARS,
  glue: true,
  layers: {
    melody: [{ id: 'arp', label: 'Arp', create: arp }],
    percussion: [{ id: 'drums', label: 'Drums', create: drums }],
    bass: [{ id: 'bass', label: 'Bass', create: bass }],
    atmosphere: [{ id: 'pad', label: 'Pad', create: pad }],
  },
  async createMasterFx() {
    fx = await createEdmFx();
    return fx;
  },
  async createCues(dest) {
    if (voices) Object.values(voices).forEach((v) => v.dispose());
    const [chords, melody] = await Promise.all([stabs(dest), lead(dest)]);
    voices = { chords, melody };
  },
};

export const edmFx = () => fx;

export const edmStyle: PhraseStyle = {
  bpm: BPM,
  phrases: EDM_PHRASES,
  harmony: EDM_HARMONY,
  lateness: 0, // electronic: tight to the grid
  voice: (bank) => voices?.[bank],
};
