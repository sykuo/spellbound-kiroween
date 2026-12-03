import * as Tone from 'tone';
import type { Layer, LayerRole } from '../../layer';
import { BARS } from './music';

export type Ev<T> = { time: string } & T;

/** Looping Part on the shared Transport. Loop length = whole composition. */
export function loopingPart<T>(events: Ev<T>[], cb: (time: number, ev: Ev<T>) => void) {
  const part = new Tone.Part<Ev<T>>((time, ev) => cb(time as number, ev as Ev<T>), events as any);
  part.loop = true;
  part.loopStart = 0;
  part.loopEnd = `${BARS}m`;
  return part;
}

export function makeLayer(
  role: LayerRole,
  output: Tone.ToneAudioNode,
  part: Tone.Part<any>,
  disposables: { dispose(): unknown }[],
  extraStart?: () => void,
): Layer {
  // On/off timeline for note triggering, evaluated at each event's exact scheduled time,
  // so a switch at a bar line is sample-accurate (no race with the Transport lookahead).
  let playing = true;
  let changes: { t: number; on: boolean }[] = [];
  const inner = part.callback;
  part.callback = (time, ev) => {
    while (changes.length && changes[0].t <= time + 1e-4) playing = changes.shift()!.on;
    if (playing) inner(time, ev);
  };

  return {
    role,
    output,
    start() {
      part.start(0);
      extraStart?.();
    },
    setPlaying(on, time) {
      changes = changes.filter((c) => c.t < time);
      changes.push({ t: time, on });
    },
    dispose() {
      part.dispose();
      disposables.forEach((d) => d.dispose());
      output.dispose();
    },
  };
}
