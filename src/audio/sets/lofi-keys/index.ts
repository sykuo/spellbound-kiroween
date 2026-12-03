/**
 * Magic Keys set (experiment, ?keys): the lo-fi backing (Guitar, Haze, Bass, Drums, vinyl character)
 * plus always-available phrase voices that the player triggers from the keyboard.
 * Reuses the lo-fi set's harmony, layers and master character without changing them.
 */
import type { LoopSet } from '../../layer';
import type { PhraseStyle } from '../../phrase-player';
import { createLofiFx } from '../lofi/fx';
import { BARS, BPM } from '../lofi/harmony';
import { bass, drums, haze } from '../lofi/layers';
import { LOFI_HARMONY, PHRASES } from './phrases';
import { ePiano, guitarComp, pluck, stylo, type Voice } from './voices';

interface Voices {
  keys: Voice;
  guitar: Voice;
  stylophone: Voice;
}
let voices: Voices | undefined;

export const keysSet: LoopSet = {
  id: 'lofi-keys',
  label: 'Magic Keys',
  bpm: BPM,
  bars: BARS,
  glue: true,
  layers: {
    melody: [{ id: 'comp', label: 'Guitar', create: guitarComp }],
    percussion: [{ id: 'drums', label: 'Drums', create: drums }],
    bass: [{ id: 'bass', label: 'Bass', create: bass }],
    atmosphere: [{ id: 'haze', label: 'Haze', create: haze }],
  },
  createMasterFx: createLofiFx,
  // The phrase voices go straight to the master bus (through the lo-fi character), not through a layer gate.
  async createCues(dest) {
    if (voices) Object.values(voices).forEach((v) => v.dispose());
    const [keys, guitar, stylophone] = await Promise.all([ePiano(dest), pluck(dest), stylo(dest)]);
    voices = { keys, guitar, stylophone };
  },
};

export const lofiKeysStyle: PhraseStyle = {
  bpm: BPM,
  phrases: PHRASES,
  harmony: LOFI_HARMONY,
  lateness: 0.01, // slightly behind the beat, as lo-fi players do
  voice: (bank, sound) => (voices ? (bank === 'chords' ? voices.keys : voices[(sound || 'guitar') as keyof Voices]) : undefined),
};
