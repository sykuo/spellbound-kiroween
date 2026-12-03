/** Three ready-made guitar phrases (provisional, tuned by ear later). Pads 0..7, steps over 4 bars. */
import type { PhraseNote } from '../hybrid-dark/phrase';

export interface Premade {
  id: string;
  label: string;
  hint: string;
  notes: PhraseNote[];
}

type Bar = [step: number, pad: number][];
const bars = (perBar: Bar[]): PhraseNote[] => perBar.flatMap((bar, b) => bar.map(([step, pad]) => ({ pad, step: b * 16 + step })));
const rolling: Bar = [[0, 0], [2, 2], [4, 4], [6, 5], [8, 7], [10, 5], [12, 4], [14, 2]];

export const PREMADE: Premade[] = [
  {
    id: 'drift',
    label: 'Drift',
    hint: 'slow, falling',
    notes: bars([[[0, 7], [8, 5]], [[0, 4], [8, 3]], [[0, 4], [8, 2]], [[0, 1], [8, 0]]]),
  },
  { id: 'lull', label: 'Lull', hint: 'a rolling pattern', notes: bars([rolling, rolling, rolling, rolling]) },
  {
    id: 'sway',
    label: 'Sway',
    hint: 'hopping, off the beat',
    notes: bars([
      [[0, 4], [3, 5], [6, 4], [10, 2], [12, 3]],
      [[0, 5], [3, 7], [6, 5], [10, 4], [12, 3]],
      [[0, 4], [3, 2], [6, 1], [10, 2], [12, 4]],
      [[0, 3], [3, 4], [6, 5], [10, 4], [14, 2]],
    ]),
  },
];
