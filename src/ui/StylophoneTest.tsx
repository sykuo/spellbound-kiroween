import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import * as Tone from 'tone';
import { STYLOPHONE_VARIANTS, Stylophone, type StylophoneParams } from '../audio/instruments/stylophone';

/**
 * Sound-comparison test for a Stylophone-like lead (`?stylo`). Not product UI: one stylus strip,
 * three starting sounds, adjustable settings, and a fixed test run so each sound hears the same notes.
 */

const BPM = 80;
const BEAT = 60 / BPM;
const LOW = 57; // A3; 20 keys up to E5, like the toy's range
const KEY_COUNT = 20;
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const isSharp = (m: number) => NAMES[m % 12].includes('#');

const SLIDERS: { key: keyof StylophoneParams; label: string; min: number; max: number; step: number }[] = [
  { key: 'tone', label: 'Tone (soft → buzzy)', min: 0, max: 1, step: 0.01 },
  { key: 'width', label: 'Buzz shape (thin → hollow)', min: 0.1, max: 0.5, step: 0.01 },
  { key: 'vibratoDepth', label: 'Vibrato depth (cents)', min: 0, max: 60, step: 1 },
  { key: 'vibratoRate', label: 'Vibrato speed (Hz)', min: 2, max: 9, step: 0.1 },
  { key: 'cutoff', label: 'Filter brightness (Hz)', min: 400, max: 8000, step: 10 },
  { key: 'resonance', label: 'Filter resonance', min: 0.5, max: 8, step: 0.1 },
  { key: 'body', label: 'Small-speaker body (dB)', min: 0, max: 10, step: 0.5 },
  { key: 'delay', label: 'Delay', min: 0, max: 0.6, step: 0.01 },
  { key: 'reverb', label: 'Reverb', min: 0, max: 0.7, step: 0.01 },
  { key: 'volume', label: 'Volume (dB)', min: -30, max: -4, step: 0.5 },
];

/** Fixed test run (beats, A minor): taps up, a held note, a stylus slide, a hold, staccato taps. */
interface TestNote {
  at: number;
  dur: number;
  midi: number;
  slide?: number[]; // further pitches every sixteenth inside the same touch
}
const TEST_RUN: TestNote[] = [
  ...[57, 59, 60, 62, 64, 67, 69].map((midi, i) => ({ at: i * 0.5, dur: 0.35, midi })),
  { at: 4, dur: 1.9, midi: 69 },
  { at: 6, dur: 1.95, midi: 69, slide: [67, 64, 62, 60, 62, 64, 64] },
  { at: 8, dur: 3.6, midi: 64 },
  ...[57, 57, 60, 57, 64, 57, 67, 57].map((midi, i) => ({ at: 12 + i * 0.25, dur: 0.12, midi })),
  { at: 14, dur: 1.5, midi: 57 },
];
const TEST_BEATS = 16;

const fresh = () => Object.fromEntries(STYLOPHONE_VARIANTS.map((v) => [v.id, { ...v.params }])) as Record<string, StylophoneParams>;

export function StylophoneTest() {
  const synth = useRef<Stylophone>();
  const part = useRef<Tone.Part>();
  const lastKey = useRef<number | null>(null);
  const [ready, setReady] = useState<'no' | 'starting' | 'yes'>('no');
  const [variant, setVariant] = useState(STYLOPHONE_VARIANTS[0].id);
  const [all, setAll] = useState(fresh);
  const [octave, setOctave] = useState(0);
  const [running, setRunning] = useState(false);
  const [down, setDown] = useState<number | null>(null);
  const params = all[variant];

  useEffect(
    () => () => {
      part.current?.dispose();
      Tone.getTransport().stop();
      synth.current?.dispose();
    },
    [],
  );

  const start = async () => {
    setReady('starting');
    await Tone.start();
    Tone.getTransport().bpm.value = BPM;
    synth.current = new Stylophone(params);
    await synth.current.ready;
    setReady('yes');
  };

  const choose = (id: string) => {
    setVariant(id);
    synth.current?.set(all[id]);
  };

  const change = (key: keyof StylophoneParams, value: number) => {
    setAll((a) => ({ ...a, [variant]: { ...a[variant], [key]: value } }));
    synth.current?.set({ [key]: value });
  };

  const reset = () => {
    const base = STYLOPHONE_VARIANTS.find((v) => v.id === variant)!.params;
    setAll((a) => ({ ...a, [variant]: { ...base } }));
    synth.current?.set(base);
  };

  const toggleRun = () => {
    const t = Tone.getTransport();
    if (running) {
      t.stop();
      part.current?.dispose();
      part.current = undefined;
      synth.current?.noteOff();
      setRunning(false);
      return;
    }
    const p = new Tone.Part((time: number, n: TestNote) => {
      const s = synth.current!;
      s.playAt(n.midi + octave * 12, time, n.dur * BEAT);
      n.slide?.forEach((m, i) => s.pitchAt(m + octave * 12, time + (i + 1) * BEAT * 0.25));
    }, TEST_RUN.map((n) => ({ ...n, time: n.at * BEAT })));
    p.loop = true;
    p.loopEnd = TEST_BEATS * BEAT;
    p.start(0);
    part.current = p;
    t.position = 0;
    t.start('+0.1');
    setRunning(true);
  };

  // Stylus strip: touching plays, dragging slides across keys without re-touching.
  const keyAt = (e: RPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(KEY_COUNT - 1, Math.floor(((e.clientX - r.left) / r.width) * KEY_COUNT)));
  };
  const touch = (k: number) => {
    if (lastKey.current === k) return;
    lastKey.current = k;
    setDown(k);
    synth.current?.noteOn(LOW + k + octave * 12);
  };
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (ready !== 'yes') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    lastKey.current = null;
    touch(keyAt(e));
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (lastKey.current !== null) touch(keyAt(e));
  };
  const onUp = () => {
    lastKey.current = null;
    setDown(null);
    synth.current?.noteOff();
  };

  const box: CSSProperties = { fontFamily: 'system-ui, sans-serif', color: '#e8e2f0', background: '#14101c', minHeight: '100vh', padding: 24 };
  const btn = (on: boolean): CSSProperties => ({
    padding: '8px 14px',
    marginRight: 8,
    marginBottom: 8,
    borderRadius: 6,
    border: '1px solid #6b5a8a',
    background: on ? '#6b5a8a' : 'transparent',
    color: 'inherit',
    cursor: 'pointer',
  });

  return (
    <main style={box}>
      <h1 style={{ marginTop: 0 }}>Stylophone sound test</h1>
      <p style={{ maxWidth: 640, opacity: 0.8 }}>
        Pick a sound, then press "Test run" to hear the same notes on each one (switch sounds while it plays). Or drag across the strip to play it
        like a stylus. Every setting is adjustable; the numbers at the bottom tell me exactly what you liked.
      </p>

      {ready !== 'yes' ? (
        <button style={btn(true)} onClick={start} disabled={ready === 'starting'}>
          {ready === 'starting' ? 'Starting…' : 'Start sound'}
        </button>
      ) : (
        <>
          <section>
            {STYLOPHONE_VARIANTS.map((v) => (
              <button key={v.id} style={btn(v.id === variant)} onClick={() => choose(v.id)} title={v.hint}>
                {v.name}
                <span style={{ display: 'block', fontSize: 12, opacity: 0.75 }}>{v.hint}</span>
              </button>
            ))}
          </section>

          <section style={{ margin: '12px 0' }}>
            <button style={btn(running)} onClick={toggleRun}>
              {running ? 'Stop test run' : 'Test run'}
            </button>
            <span style={{ marginLeft: 8 }}>Octave: </span>
            {[-1, 0, 1].map((o) => (
              <button key={o} style={btn(o === octave)} onClick={() => setOctave(o)} disabled={running}>
                {o > 0 ? `+${o}` : o}
              </button>
            ))}
          </section>

          <div
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            style={{ display: 'flex', height: 90, maxWidth: 900, userSelect: 'none', touchAction: 'none', cursor: 'crosshair', border: '2px solid #888', borderRadius: 6, overflow: 'hidden' }}
          >
            {Array.from({ length: KEY_COUNT }, (_, k) => {
              const m = LOW + k + octave * 12;
              return (
                <div
                  key={k}
                  style={{
                    flex: 1,
                    borderRight: k < KEY_COUNT - 1 ? '1px solid #222' : undefined,
                    background: down === k ? '#d9c27a' : isSharp(m) ? '#8d8d95' : '#c9c9d1',
                    color: '#222',
                    fontSize: 11,
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'center',
                    paddingBottom: 4,
                  }}
                >
                  {NAMES[m % 12]}
                </div>
              );
            })}
          </div>

          <section style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) 1fr 70px', gap: '6px 12px', maxWidth: 760, marginTop: 20, alignItems: 'center' }}>
            {SLIDERS.map((s) => (
              <label key={s.key} style={{ display: 'contents' }}>
                <span>{s.label}</span>
                <input type="range" min={s.min} max={s.max} step={s.step} value={params[s.key]} onChange={(e) => change(s.key, Number(e.target.value))} />
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{params[s.key]}</span>
              </label>
            ))}
          </section>
          <button style={{ ...btn(false), marginTop: 12 }} onClick={reset}>
            Reset this sound
          </button>

          <pre style={{ marginTop: 16, padding: 12, background: '#0c0a12', borderRadius: 6, maxWidth: 760, whiteSpace: 'pre-wrap', fontSize: 12 }}>
            {variant}: {JSON.stringify(params)}
          </pre>
        </>
      )}
    </main>
  );
}
