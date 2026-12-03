import type { LayerRole } from '../audio/layer';

/** Plain-language names. The main UI never shows technical terms (see product steering). */
export const ROLE_NAME: Record<LayerRole, string> = {
  melody: 'Harp',
  percussion: 'Drums',
  bass: 'Bass',
  atmosphere: 'Atmosphere',
};

/** Display order of the four sigils. */
export const SIGIL_ORDER: LayerRole[] = ['atmosphere', 'melody', 'percussion', 'bass'];

export const MOOD_COLOR: Record<string, string> = {
  haunted: '#7b8cff',
  ritual: '#d0453b',
  defiant: '#d9a62e',
};

/** Rough word for an intensity score (state.ts `intensity`, about 0–9). */
export function intensityWord(i: number): string {
  if (i < 3) return 'quiet';
  if (i < 5.5) return 'stirring';
  if (i < 7.5) return 'strong';
  return 'at its peak';
}
