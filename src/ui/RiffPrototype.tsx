import { useEffect, useRef, useState, type CSSProperties } from 'react';
import * as Tone from 'tone';
import { FRAGMENT_NAMES, ORIGINAL, SLOTS, assign, changedSlots, describe, fragmentPeaks, isOriginal, position, type Arrangement, type RiffMode } from '../audio/riff/riff';
import { RiffPlayer } from '../audio/riff/riffPlayer';

/**
 * `?riff`: rearrange a recorded guitar phrase (experiment, local evaluation only; not part of the product journey).
 * Four slots hold the phrase's four 2-bar fragments A–D. Pick a slot (1–4), then a fragment (A–D keys or the
 * buttons) to put there; repeats are allowed. O / M: Original or Mine. Enter: Keep. Backspace: Retry. Space: play
 * or stop. Changes land at the next fragment, so the music never jumps.
 */
const GOLD = '#deba68';
const CYAN = '#7fe3e8';
const MUTED = '#a59c8c';

export function RiffPrototype() {
  const player = useRef<RiffPlayer>();
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [mine, setMine] = useState<Arrangement>(ORIGINAL);
  const [mode, setMode] = useState<RiffMode>('mine');
  const [heardMode, setHeardMode] = useState<RiffMode>('mine');
  const [selected, setSelected] = useState(0);
  const [kept, setKept] = useState(false);
  const [chords, setChords] = useState(true);
  const [now, setNow] = useState<{ slot: number; frag: number; through: number } | null>(null);
  const [peaks, setPeaks] = useState<number[][]>([]);

  // keep the engine's view in step with the screen (it reads these at each fragment boundary)
  useEffect(() => {
    if (player.current) player.current.mine = mine;
  }, [mine]);
  useEffect(() => {
    if (player.current) player.current.mode = mode;
  }, [mode]);

  const ensure = async () => {
    if (player.current) return player.current;
    setStatus('loading');
    if (Tone.getContext().latencyHint !== 'playback') Tone.setContext(new Tone.Context({ latencyHint: 'playback' }));
    await Tone.start();
    const p = new RiffPlayer();
    try {
      await p.load();
    } catch (x) {
      p.dispose();
      throw x;
    }
    p.mine = mine;
    p.mode = mode;
    p.onFragment = (slot, frag) => {
      setHeardMode(p.mode);
      setNow({ slot, frag, through: 0 });
    };
    // the left channel is enough for the outline (toMono() would turn the guitar itself mono)
    const ch = p.lead!.getChannelData(0);
    setPeaks(FRAGMENT_NAMES.map((_, f) => fragmentPeaks(ch, p.lead!.sampleRate, f)));
    player.current = p;
    setStatus('ready');
    return p;
  };

  const toggle = async () => {
    try {
      const p = await ensure();
      if (p.playing) {
        p.stop();
        setPlaying(false);
        setNow(null);
      } else {
        p.start();
        setPlaying(true);
      }
    } catch (x) {
      setStatus('error');
      setError(String(x instanceof Error ? x.message : x));
    }
  };

  const place = (frag: number) => {
    if (kept) return;
    setMine((m) => assign(m, selected, frag));
    setMode('mine');
    setSelected((s) => (s + 1) % SLOTS);
  };
  const retry = () => {
    setMine(ORIGINAL);
    setKept(false);
    setMode('mine');
    setSelected(0);
  };
  const keep = () => setKept(true);

  // the moving position within the current fragment
  useEffect(() => {
    let id = 0;
    const loop = () => {
      const p = player.current;
      if (p?.playing) {
        const tr = Tone.getTransport();
        const pos = position(tr.seconds);
        setNow((n) => (n && Math.abs(n.through - pos.through) > 0.01 ? { ...n, through: pos.through } : n));
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);

  const keys = useRef<Record<string, () => void>>({});
  keys.current = {
    ' ': () => void toggle(),
    '1': () => setSelected(0),
    '2': () => setSelected(1),
    '3': () => setSelected(2),
    '4': () => setSelected(3),
    a: () => place(0),
    b: () => place(1),
    c: () => place(2),
    d: () => place(3),
    o: () => setMode('original'),
    m: () => setMode('mine'),
    enter: keep,
    backspace: retry,
  };
  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
      const f = keys.current[ev.key.toLowerCase()];
      if (!f) return;
      ev.preventDefault();
      f();
    };
    window.addEventListener('keydown', down);
    return () => {
      window.removeEventListener('keydown', down);
      player.current?.dispose();
    };
  }, []);

  const changed = changedSlots(mine);
  /** What the slots show: what is being heard while playing, the chosen mode while stopped. */
  const shownMode = playing ? heardMode : mode;
  const btn = (on: boolean, accent = GOLD): CSSProperties => ({
    padding: '8px 14px',
    borderRadius: 999,
    font: 'inherit',
    fontSize: 14,
    cursor: 'pointer',
    color: on ? '#0b0a0d' : '#ece6da',
    background: on ? accent : 'transparent',
    border: `1px solid ${on ? accent : 'rgba(222,186,104,0.4)'}`,
  });

  return (
    <main style={{ minHeight: '100vh', background: '#0b0a0d', color: '#ece6da', font: '16px/1.5 system-ui, sans-serif', padding: '40px 48px', boxSizing: 'border-box' }}>
      <h1 style={{ fontWeight: 500, margin: '0 0 4px' }}>Make the riff yours</h1>
      <p style={{ margin: '0 0 6px', color: MUTED, maxWidth: 780 }}>
        A recorded guitar phrase, cut into four pieces. Pick a place (1–4), then the piece to play there (A–D). Repeat a piece, swap two, and listen: each change plays from the next piece.
      </p>
      <p style={{ margin: '0 0 24px', color: '#6f685c', fontSize: 13 }}>Local listening test · guitar by RJ Pasin (not cleared for publishing)</p>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 22 }}>
        <button onClick={() => void toggle()} disabled={status === 'loading'} style={btn(!playing)}>
          {status === 'loading' ? 'Loading…' : playing ? 'Stop' : 'Play'} <kbd>Space</kbd>
        </button>
        <span style={{ display: 'inline-flex', gap: 4 }} role="group" aria-label="Original or Mine">
          <button onClick={() => setMode('original')} aria-pressed={mode === 'original'} style={btn(mode === 'original', CYAN)}>
            Original <kbd>O</kbd>
          </button>
          <button onClick={() => setMode('mine')} aria-pressed={mode === 'mine'} style={btn(mode === 'mine', CYAN)}>
            Mine <kbd>M</kbd>
          </button>
        </span>
        <label style={{ color: MUTED, fontSize: 14, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={chords}
            onChange={(ev) => {
              setChords(ev.target.checked);
              player.current?.setChords(ev.target.checked);
            }}
          />{' '}
          Chords underneath
        </label>
        {playing && heardMode !== mode && <span style={{ color: MUTED, fontSize: 13 }}>switching at the next piece…</span>}
      </div>

      {/* the riff: four places */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(150px, 220px))', gap: 12 }} role="group" aria-label="Your riff">
        {mine.map((f, slot) => {
          const live = playing && now?.slot === slot;
          const shownFrag = shownMode === 'original' ? slot : f;
          return (
            <button
              key={slot}
              onClick={() => setSelected(slot)}
              aria-pressed={selected === slot}
              aria-label={`Place ${slot + 1}: piece ${FRAGMENT_NAMES[f]}${changed[slot] ? ' (changed)' : ''}`}
              style={{
                position: 'relative',
                padding: '12px 12px 10px',
                borderRadius: 10,
                textAlign: 'left',
                cursor: kept ? 'default' : 'pointer',
                font: 'inherit',
                color: 'inherit',
                background: live ? 'rgba(127,227,232,0.08)' : 'rgba(236,230,218,0.03)',
                border: `${selected === slot && !kept ? 2 : 1}px solid ${selected === slot && !kept ? GOLD : live ? CYAN : 'rgba(222,186,104,0.25)'}`,
              }}
            >
              <span style={{ fontSize: 12, color: MUTED }}>Place {slot + 1}</span>
              <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <strong style={{ fontSize: 30, fontWeight: 500, color: changed[slot] && shownMode === 'mine' ? CYAN : GOLD }}>{FRAGMENT_NAMES[shownFrag]}</strong>
                {changed[slot] && shownMode === 'mine' && <span style={{ fontSize: 12, color: CYAN }}>changed</span>}
              </span>
              <Wave peaks={peaks[shownFrag]} colour={live ? CYAN : GOLD} through={live ? (now?.through ?? 0) : -1} />
            </button>
          );
        })}
      </div>

      {/* the pieces to choose from */}
      <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ color: MUTED, fontSize: 14 }}>{kept ? 'Kept.' : `Put in place ${selected + 1}:`}</span>
        {FRAGMENT_NAMES.map((n, f) => (
          <button key={n} onClick={() => place(f)} disabled={kept} style={{ ...btn(false), opacity: kept ? 0.4 : 1, padding: '6px 12px' }} aria-label={`Piece ${n}`}>
            <strong style={{ color: GOLD }}>{n}</strong> <kbd>{n}</kbd>
          </button>
        ))}
      </div>

      <div style={{ marginTop: 22, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button onClick={keep} disabled={kept} style={btn(!kept)}>
          Keep <kbd>Enter</kbd>
        </button>
        <button onClick={retry} style={btn(false)}>
          Retry <kbd>⌫</kbd>
        </button>
        <span style={{ color: MUTED, fontSize: 14 }} role="status">
          Your riff: <strong style={{ color: isOriginal(mine) ? GOLD : CYAN }}>{describe(mine)}</strong>
          {isOriginal(mine) ? ' (the original order)' : ''}
          {kept ? ' · kept' : ''}
        </span>
      </div>

      {status === 'error' && (
        <div role="alert" style={{ marginTop: 24, padding: 14, border: '1px solid rgba(240,120,150,0.6)', borderRadius: 8, maxWidth: 780 }}>
          <strong>The guitar recordings could not be loaded.</strong>
          <p style={{ margin: '6px 0 0', color: MUTED, fontSize: 14 }}>
            They are kept on this computer only (assets/imports/pasin-guitar/, not in Git) and served by the dev server (npm run dev). See docs/experiments/guitar-riff-creation.md. ({error})
          </p>
        </div>
      )}
    </main>
  );
}

/** A fragment's outline, with the playing position when it is the one sounding. */
function Wave({ peaks, colour, through }: { peaks?: number[]; colour: string; through: number }) {
  const W = 190;
  const H = 34;
  if (!peaks?.length) return <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true" />;
  const step = W / peaks.length;
  return (
    <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {peaks.map((p, i) => {
        const h = Math.max(1, p * (H - 4));
        return <rect key={i} x={i * step} y={(H - h) / 2} width={Math.max(1, step - 1)} height={h} fill={colour} opacity={through >= 0 && i / peaks.length <= through ? 0.95 : 0.4} />;
      })}
      {/* bar line between the fragment's two bars */}
      <line x1={W / 2} x2={W / 2} y1={0} y2={H} stroke="rgba(236,230,218,0.18)" />
    </svg>
  );
}
