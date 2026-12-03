import { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { SignatureDemo } from '../audio/signature/demo';
import { CinematicVoices } from '../audio/slice/cinematicVoices';
import { BAR, BPM } from '../audio/slice/music';
import { REFERENCE_GAIN, REFERENCE_STATES, referenceBar, type ReferenceState } from '../audio/slice/reference';

/**
 * `?reference`: a listening page for the cinematic musical reference (src/audio/slice/reference.ts). Not part of
 * the product journey. 1 / 2 / 3 choose a state; the change lands on the next bar line, so the music never jumps.
 * Space stops. Levels are matched: each state's output is measured while it plays and trimmed towards the
 * quietest state's level (L toggles matching off to hear the raw difference).
 */
const LABELS: Record<ReferenceState, { name: string; what: string }> = {
  enchanted: { name: '1 · Enchanted', what: 'String sections holding the chords, the piano melody, bells answering in its rests.' },
  awakening: { name: '2 · Awakening', what: 'A half-time pulse, warm 3-3-2 bass, plucked eighths under the melody, celli step back.' },
  transcendent: { name: '3 · Transcendent', what: 'Four on the floor, rolling bass, sixteenth plucks, a high violin line, pad, bells doubling the melody.' },
};
const BASE_LEVEL = 0.8;
const db = (g: number) => 20 * Math.log10(g);

export function ReferenceAudition() {
  const demo = useRef<SignatureDemo>();
  const voices = useRef<CinematicVoices>();
  const pending = useRef<ReferenceState>('enchanted');
  const playingState = useRef<ReferenceState>('enchanted');
  const matchRef = useRef(true);
  /** Measured output level per state (dB, with that state's trim taken out), as a running average. */
  const measured = useRef<Partial<Record<ReferenceState, { db: number; n: number }>>>({});
  const trim = useRef<Record<ReferenceState, number>>({ ...REFERENCE_GAIN });
  /** The master gain in force now (to take it out of the measurement). */
  const level = useRef(BASE_LEVEL);
  const levelRef = level;
  const [state, setState] = useState<ReferenceState>('enchanted');
  const [heard, setHeard] = useState<ReferenceState | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const [match, setMatch] = useState(true);
  const [bar, setBar] = useState(0);
  const [meter, setMeter] = useState<{ level: number; peak: number }>({ level: -Infinity, peak: -Infinity });

  /** The master gain for a state: a fixed starting trim, refined by measurement once each state has been heard. */
  const gainFor = (s: ReferenceState) => {
    if (!matchRef.current) return BASE_LEVEL;
    const m = measured.current;
    const ref = REFERENCE_STATES.map((x) => m[x]).filter((x): x is { db: number; n: number } => !!x && x.n > 40);
    const mine = m[s];
    if (!mine || mine.n <= 40 || ref.length < 2) return BASE_LEVEL * trim.current[s];
    const target = Math.min(...ref.map((x) => x.db));
    const g = 10 ** ((target - mine.db) / 20);
    return BASE_LEVEL * Math.max(0.35, Math.min(1.25, g));
  };

  const start = async (s: ReferenceState) => {
    pending.current = s;
    setState(s);
    if (status === 'playing' || status === 'loading') return;
    setStatus('loading');
    try {
      if (Tone.getContext().latencyHint !== 'playback') Tone.setContext(new Tone.Context({ latencyHint: 'playback' }));
      await Tone.start();
      if (!demo.current) {
        const d = new SignatureDemo();
        await d.load();
        d.setTempo(BPM);
        const v = new CinematicVoices(d);
        await v.loaded();
        demo.current = d;
        voices.current = v;
      }
      const d = demo.current;
      const v = voices.current!;
      const tr = Tone.getTransport();
      tr.stop();
      tr.cancel(0);
      tr.bpm.value = BPM;
      tr.position = 0;
      const tick = tr.PPQ / 4;
      tr.scheduleRepeat((time) => {
        const step = Math.round(tr.getTicksAtTime(time) / tick);
        const b = Math.floor(step / BAR);
        const k = step - b * BAR;
        if (k === 0) {
          playingState.current = pending.current;
          const shown = playingState.current;
          // the level for this state, ramped over the bar's first beat
          const g = gainFor(shown);
          d.rampLevel(g, 0.4, time);
          Tone.getDraw().schedule(() => (level.current = g), time + 0.4);
          Tone.getDraw().schedule(() => {
            setHeard(shown);
            setBar(b % 4);
          }, time);
        }
        for (const e of referenceBar(b, playingState.current)) if (e.at === k) v.play(e, time);
      }, '16n', 0);
      level.current = gainFor(pending.current);
      d.setLevel(level.current);
      tr.start('+0.15', 0);
      setStatus('playing');
    } catch {
      setStatus('error');
    }
  };

  const stop = () => {
    const tr = Tone.getTransport();
    tr.stop();
    tr.cancel(0);
    demo.current?.releaseEverything();
    voices.current?.releaseAll();
    const now = Tone.now();
    demo.current?.padShape(600, 0, now, now + 0.2);
    setHeard(null);
    setStatus('idle');
  };

  // measure what is heard (after the limiter), with the current trim taken out, so the trims can be matched
  useEffect(() => {
    let id = 0;
    let peakHold = -Infinity;
    let frames = 0;
    const loop = () => {
      const d = demo.current;
      if (d && status === 'playing' && heard) {
        const level = d.meter.getValue() as number;
        if (Number.isFinite(level) && level > -70) {
          const raw = level - db(levelRef.current);
          const m = (measured.current[heard] ??= { db: raw, n: 0 });
          m.n++;
          m.db += (raw - m.db) / Math.min(m.n, 400);
          peakHold = Math.max(peakHold - 0.05, level);
        }
        if (++frames % 6 === 0) setMeter({ level, peak: peakHold });
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [status, heard]);

  const keys = useRef({ start, stop, status });
  keys.current = { start, stop, status };
  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      const i = ['1', '2', '3'].indexOf(ev.key);
      if (i >= 0) return void keys.current.start(REFERENCE_STATES[i]);
      if (ev.key.toLowerCase() === 'l') {
        matchRef.current = !matchRef.current;
        setMatch(matchRef.current);
        return;
      }
      if (ev.key === ' ') {
        ev.preventDefault();
        if (keys.current.status === 'playing') keys.current.stop();
        else void keys.current.start(pending.current);
      }
    };
    window.addEventListener('keydown', down);
    return () => {
      window.removeEventListener('keydown', down);
      const tr = Tone.getTransport();
      tr.stop();
      tr.cancel(0);
      voices.current?.dispose();
      demo.current?.dispose();
    };
  }, []);

  const fmt = (x: number) => (Number.isFinite(x) ? `${x.toFixed(1)} dB` : '—');
  return (
    <main style={{ minHeight: '100vh', background: '#0b0a0d', color: '#ece6da', font: '16px/1.5 system-ui, sans-serif', padding: '48px', boxSizing: 'border-box' }}>
      <h1 style={{ fontWeight: 500, margin: '0 0 4px' }}>Cinematic reference</h1>
      <p style={{ margin: '0 0 24px', color: '#a59c8c', maxWidth: 760 }}>
        Aadd9 · E/G# · C#m7 · Bsus4–B, E major, 125 BPM, four bars repeating, the same melody in every state. Press 1, 2 or 3 (it changes at the next bar line). Space stops. L turns level matching
        on or off.
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {REFERENCE_STATES.map((s) => (
          <button
            key={s}
            onClick={() => void start(s)}
            aria-pressed={state === s}
            style={{ padding: '14px 18px', width: 250, textAlign: 'left', borderRadius: 8, cursor: 'pointer', font: 'inherit', color: 'inherit', background: state === s ? 'rgba(222,186,104,0.16)' : 'transparent', border: `1px solid ${state === s ? '#deba68' : 'rgba(222,186,104,0.35)'}` }}
          >
            <strong style={{ display: 'block', fontWeight: 600 }}>{LABELS[s].name}</strong>
            <span style={{ fontSize: 13, color: '#a59c8c' }}>{LABELS[s].what}</span>
          </button>
        ))}
        <button onClick={stop} disabled={status !== 'playing'} style={{ padding: '14px 18px', borderRadius: 8, font: 'inherit', color: 'inherit', background: 'transparent', border: '1px solid rgba(236,230,218,0.25)' }}>
          Stop (Space)
        </button>
      </div>
      <p style={{ marginTop: 20 }}>
        <label style={{ cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={match}
            onChange={(ev) => {
              matchRef.current = ev.target.checked;
              setMatch(ev.target.checked);
            }}
          />{' '}
          Match levels (L)
        </label>
      </p>
      <p style={{ marginTop: 8, color: '#a59c8c' }} role="status">
        {status === 'loading' && 'Loading the piano, strings and bells (about 19 MB the first time)…'}
        {status === 'error' && 'The audio could not start. Check sound is on and try again.'}
        {status === 'playing' && heard && `Playing: ${LABELS[heard].name} · bar ${bar + 1} of 4${heard !== state ? ` · ${LABELS[state].name} from the next bar` : ''}`}
      </p>
      {status === 'playing' && (
        <p style={{ color: '#7d7568', fontSize: 13 }}>
          Output {fmt(meter.level)} · peak {fmt(meter.peak)} (the limiter sits at −1 dB) · measured per state:{' '}
          {REFERENCE_STATES.map((s) => `${s} ${measured.current[s] && measured.current[s]!.n > 40 ? fmt(measured.current[s]!.db) : 'not yet'}`).join(' · ')}
        </p>
      )}
    </main>
  );
}
