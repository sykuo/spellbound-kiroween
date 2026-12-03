import { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { renderParts, renderThroughMaster, type PartPick, type RenderReport } from '../audio/diag';
import { Engine } from '../audio/engine';
import { liveSet } from '../audio/sets/edm/live';
import { createEdmFx, mix } from '../audio/sets/edm/sound';

/**
 * Developer tool (?diag): measure levels and render cost of the performance set offline, and
 * A/B the original and clean mixes live with the same arrangement (identical notes).
 */
const P = (role: PartPick['role'], variant: string): PartPick => ({ role, variant });
const SOLO: [string, PartPick[]][] = [
  ['Groove', [P('percussion', 'groove')]],
  ['Bass', [P('bass', 'bass')]],
  ['Stabs', [P('atmosphere', 'stabs')]],
  ['Sparkle', [P('atmosphere', 'sparkle')]],
  ['Wash', [P('atmosphere', 'wash')]],
  ['Hook', [P('melody', 'hook')]],
  ['Climb', [P('melody', 'climb')]],
];
const FULL_A = [P('percussion', 'groove'), P('bass', 'bass'), P('atmosphere', 'stabs'), P('melody', 'hook')];
const FULL_B = [P('percussion', 'groove'), P('bass', 'bass'), P('atmosphere', 'wash'), P('melody', 'climb')];

/** The engine's master chain for this set: set insert, glue compressor, limiter. */
const engineMaster = async (dest: Tone.ToneAudioNode) => {
  const fx = await createEdmFx();
  const glue = new Tone.Compressor({ threshold: -20, ratio: 2.5, attack: 0.03, release: 0.25, knee: 8 });
  const lim = new Tone.Limiter(-1);
  fx.output.chain(glue, lim, dest);
  return fx.input;
};

type Row = RenderReport & { outPeakDb?: number; profile: string };

export function AudioDiag() {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<'original' | 'clean' | null>(null);
  const engine = useRef<Engine>();

  useEffect(() => () => engine.current?.dispose(), []);

  const run = async () => {
    setBusy(true);
    await Tone.start();
    const out: Row[] = [];
    const push = (profile: string, r: RenderReport & { outPeakDb?: number }) => {
      out.push({ ...r, profile });
      setRows([...out]);
    };
    for (const profile of ['original', 'clean'] as const) {
      mix.profile = profile;
      for (const [label, picks] of SOLO) push(profile, await renderParts(liveSet, picks, 4, label));
      push(profile, await renderParts(liveSet, FULL_A, 8, 'Full A (Groove, Bass, Stabs, Hook)'));
      push(profile, await renderParts(liveSet, FULL_B, 8, 'Full B (Groove, Bass, Wash, Climb)'));
      push(profile, await renderThroughMaster(liveSet, FULL_A, 8, 'Full A through the master chain', engineMaster));
    }
    mix.profile = 'clean';
    (window as unknown as { __diag: unknown }).__diag = out;
    setBusy(false);
  };

  // Live A/B: the same full arrangement, rebuilt with the chosen mix profile.
  const listen = async (profile: 'original' | 'clean') => {
    engine.current?.dispose();
    mix.profile = profile;
    const e = new Engine(liveSet);
    await e.start(['percussion', 'bass', 'atmosphere', 'melody']);
    e.setVariant('percussion', 'groove', Tone.now() + 0.05);
    engine.current = e;
    mix.profile = 'clean';
    setPlaying(profile);
  };
  const stop = () => {
    engine.current?.dispose();
    engine.current = undefined;
    setPlaying(null);
  };

  const f = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : '-inf');
  const cell = { padding: '4px 12px' };
  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 24, color: '#ddd', background: '#111', minHeight: '100vh' }}>
      <h1>Audio diagnostics</h1>
      <section style={{ marginBottom: 20 }}>
        <h2>Listen: original vs clean mix</h2>
        <p>Groove, Bass, Stabs and Hook, identical notes. Switch while listening; each switch restarts the loop.</p>
        <button onClick={() => void listen('original')} disabled={playing === 'original'}>
          Original mix
        </button>{' '}
        <button onClick={() => void listen('clean')} disabled={playing === 'clean'}>
          Clean mix
        </button>{' '}
        <button onClick={stop} disabled={!playing}>
          Stop
        </button>
        <span style={{ marginLeft: 12 }}>{playing ? `Playing: ${playing}` : ''}</span>
      </section>
      <h2>Measure</h2>
      <p>Offline renders at the engine's gain staging. Peaks above 0 dBFS at the sum would clip without a limiter.</p>
      <button onClick={run} disabled={busy}>
        {busy ? 'Rendering…' : 'Run diagnostics'}
      </button>
      <table style={{ marginTop: 16, borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {['Mix', 'Render', 'Peak dBFS', 'RMS dBFS', 'Samples over 0 dB', 'CPU (render ÷ audio time)'].map((h) => (
              <th key={h} style={{ ...cell, textAlign: 'left', borderBottom: '1px solid #444' }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.profile + r.label}>
              <td style={cell}>{r.profile}</td>
              <td style={cell}>{r.label}</td>
              <td style={cell}>{f(r.sumPeakDb)}</td>
              <td style={cell}>{f(r.sumRmsDb)}</td>
              <td style={cell}>{(r.overFraction * 100).toFixed(2)}%</td>
              <td style={cell}>{r.cpuRatio.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
