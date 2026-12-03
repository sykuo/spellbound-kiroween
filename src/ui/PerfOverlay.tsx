import { useEffect, useState } from 'react';
import { perf } from './perf';

/** Dev-only (?perf): live numbers for the last 5 seconds, so lag can be measured on any machine. */
export function PerfOverlay() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 500);
    return () => window.clearInterval(id);
  }, []);
  const now = performance.now();
  const w = perf.window(now - 5000, now);
  const a = perf.audio();
  const row = (k: string, v: string) => (
    <div>
      <span style={{ color: '#8f897f' }}>{k}</span> {v}
    </div>
  );
  return (
    <div
      style={{
        position: 'fixed',
        right: 8,
        bottom: 8,
        zIndex: 9999,
        font: '11px/1.45 ui-monospace, Consolas, monospace',
        color: '#e8e2d6',
        background: 'rgba(0,0,0,0.78)',
        border: '1px solid #444',
        borderRadius: 6,
        padding: '6px 9px',
        pointerEvents: 'none',
        whiteSpace: 'pre',
      }}
    >
      {row('fps', `${w.fps}  frame p50 ${w.frameMs.p50} p95 ${w.frameMs.p95} max ${w.frameMs.max} ms`)}
      {row('slow', `>33ms ${w.slowFrames.over33}/${w.slowFrames.of}  long tasks ${w.longTasks.count} (${w.longTasks.totalMs} ms)`)}
      {row('input→paint', `p50 ${w.inputToPaintMs.p50} p95 ${w.inputToPaintMs.p95} ms (n ${w.inputToPaintMs.n})`)}
      {row('renders/s', JSON.stringify(w.rendersPerSec))}
      {row('audio', `base ${a.baseLatencyMs} out ${a.outputLatencyMs} lookahead ${a.lookAheadMs} ms`)}
      {row('phrase', `first sound p50 ${a.phrase.firstSoundAfterPressMs.p50} p95 ${a.phrase.firstSoundAfterPressMs.p95} ms, missing ${a.phrase.firstNoteMissing}/${a.phrase.presses}`)}
    </div>
  );
}
