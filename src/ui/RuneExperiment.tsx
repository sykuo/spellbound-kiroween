import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import * as Tone from 'tone';
import { Engine } from '../audio/engine';
import type { LayerRole } from '../audio/layer';
import { hybridDark, runes } from '../audio/sets/hybrid-dark';
import { DEFAULT_RUNES, RUNE_LEVELS } from '../audio/sets/hybrid-dark/harmony';
import type { MusicalState } from '../audio/state';
import { ROLE_NAME } from './words';

const SET = hybridDark;
const BACKING: LayerRole[] = ['atmosphere', 'bass', 'percussion'];
const STEP_PX = 34; // height of one rune position
const RUNE_GLYPHS = ['ᚱ', 'ᚢ', 'ᚾ', 'ᛖ'];

/**
 * Milestone 5 experiment: invent a four-rune phrase that the harp loops over the backing.
 * Higher rune = higher sound. Spellbound keeps every height in tune with the current Mood and chord.
 */
export function RuneExperiment() {
  const engine = useRef<Engine>();
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open' | 'error'>('closed');
  const [err, setErr] = useState('');
  const [live, setLive] = useState<MusicalState>();
  const [levels, setLevels] = useState<number[]>(DEFAULT_RUNES);
  const [pendingUntil, setPendingUntil] = useState(0);
  const [playing, setPlaying] = useState(-1);
  const [, setTick] = useState(0);
  const dragging = useRef<number | null>(null);

  useEffect(() => () => engine.current?.dispose(), []);
  useEffect(() => {
    if (phase !== 'open') return;
    const off = runes.onPlay(setPlaying);
    return () => {
      off();
    };
  }, [phase]);
  useEffect(() => {
    if (phase !== 'open') return;
    const id = setInterval(() => setTick((t) => t + 1), 150);
    return () => clearInterval(id);
  }, [phase]);

  async function open() {
    setPhase('opening');
    try {
      const e = new Engine(SET);
      engine.current = e;
      await e.start(['atmosphere', 'melody', 'bass']); // first await is Tone.start(), inside the click
      runes.enable(true, Tone.now());
      e.setParam('energy', '1');
      setLive(e.getState());
      setPhase('open');
    } catch (x) {
      setErr(String(x));
      setPhase('error');
    }
  }

  const refresh = () => setLive(engine.current!.getState());

  /** Set rune `i` to height `level`: heard right away as a single note, then in the loop from the next bar. */
  function moveRune(i: number, level: number) {
    const l = Math.max(0, Math.min(RUNE_LEVELS - 1, level));
    if (l === levels[i]) return;
    const next = levels.map((v, k) => (k === i ? l : v));
    setLevels(next);
    const t = engine.current!.nextBoundary(1);
    runes.set(next, t);
    runes.preview('flowing', i, next);
    setPendingUntil(t);
  }

  function reset() {
    const t = engine.current!.nextBoundary(1);
    setLevels(DEFAULT_RUNES);
    runes.set(DEFAULT_RUNES, t);
    setPendingUntil(t);
  }

  const levelFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return RUNE_LEVELS - 1 - Math.floor(((e.clientY - r.top) / r.height) * RUNE_LEVELS);
  };
  const onDown = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    dragging.current = i;
    moveRune(i, levelFromPointer(e));
  };
  const onMove = (i: number) => (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current === i) moveRune(i, levelFromPointer(e));
  };
  const onUp = () => (dragging.current = null);
  const onKey = (i: number) => (e: KeyboardEvent<HTMLDivElement>) => {
    const map: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 2, PageDown: -2 };
    if (e.key in map) moveRune(i, levels[i] + map[e.key]);
    else if (e.key === 'Home') moveRune(i, RUNE_LEVELS - 1);
    else if (e.key === 'End') moveRune(i, 0);
    else return;
    e.preventDefault();
  };

  const backHref = window.location.pathname;

  if (phase !== 'open' || !live) {
    return (
      <main className="closed">
        <p className="badge">Experiment</p>
        <h1>Rune melody</h1>
        <p>Raise and lower four runes to invent a melody. The harp sings it over and over while the grimoire plays along.</p>
        <button className="primary big" onClick={open} disabled={phase === 'opening'}>
          {phase === 'opening' ? 'The runes are waking…' : 'Begin'}
        </button>
        <p>
          <a href={backHref}>← Back to the grimoire</a>
        </p>
        {phase === 'error' && <pre className="error">{err}</pre>}
      </main>
    );
  }

  const melody = live.layers.melody;
  const pending = Tone.now() < pendingUntil;

  return (
    <main className="runes-exp">
      <header>
        <p className="badge">Experiment</p>
        <h1>Rune melody</h1>
        <p className="guide">Drag a rune up for a higher sound, down for a lower one. Your melody repeats; every height fits the music.</p>
      </header>

      <section aria-label="Your melody" className="rune-row">
        {levels.map((lvl, i) => (
          <div key={i} className="rune-col">
            <div
              className={`rune-track${playing === i ? ' playing' : ''}${pending ? ' pending' : ''}`}
              style={{ height: STEP_PX * RUNE_LEVELS }}
              role="slider"
              tabIndex={0}
              aria-label={`Rune ${i + 1}`}
              aria-orientation="vertical"
              aria-valuemin={1}
              aria-valuemax={RUNE_LEVELS}
              aria-valuenow={lvl + 1}
              aria-valuetext={`height ${lvl + 1} of ${RUNE_LEVELS}`}
              onPointerDown={onDown(i)}
              onPointerMove={onMove(i)}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onKeyDown={onKey(i)}
            >
              {Array.from({ length: RUNE_LEVELS }, (_, k) => (
                <span key={k} className="rune-notch" style={{ bottom: k * STEP_PX + STEP_PX / 2 }} />
              ))}
              <span className="rune" style={{ bottom: lvl * STEP_PX + 2, height: STEP_PX - 4 }} aria-hidden="true">
                {RUNE_GLYPHS[i]}
              </span>
            </div>
            <span className={`rune-beat${playing === i ? ' on' : ''}`} aria-hidden="true" />
          </div>
        ))}
      </section>
      <p className="hint rune-status" aria-live="polite">
        {pending ? 'Your change joins the melody on the next loop…' : 'Listening to your melody.'}
      </p>

      <div className="rune-controls">
        <div className="choice-row">
          <span className="choice-label">Melody</span>
          <button onClick={reset}>Begin again</button>
        </div>
        <label className="spell">
          <span>
            <b>Veil</b> <small>darker, softer</small>
          </span>
          <input type="range" min={0} max={1} step={0.01} value={melody.veil}
            onChange={(e) => { engine.current!.setVeil('melody', +e.target.value); refresh(); }} />
        </label>
        <label className="spell">
          <span>
            <b>Echo</b> <small>repeats that trail away</small>
          </span>
          <input type="range" min={0} max={1} step={0.01} value={melody.echo}
            onChange={(e) => { engine.current!.setEcho('melody', +e.target.value); refresh(); }} />
        </label>

        {(SET.params ?? []).map((p) => (
          <div className="choice-row" key={p.id} role="group" aria-label={p.label}>
            <span className="choice-label">{p.label}</span>
            {p.options.map((o) => (
              <button key={o.id} className={live.params[p.id] === o.id ? 'on' : ''} aria-pressed={live.params[p.id] === o.id}
                onClick={() => { engine.current!.setParam(p.id, o.id); refresh(); }}>
                {o.label}
              </button>
            ))}
          </div>
        ))}

        <div className="choice-row" role="group" aria-label="Backing">
          <span className="choice-label">Backing</span>
          {BACKING.map((r) => (
            <button key={r} className={live.layers[r].active ? 'on' : ''} aria-pressed={live.layers[r].active}
              onClick={() => { engine.current!.setActive(r, !live.layers[r].active); refresh(); }}>
              {ROLE_NAME[r]}
            </button>
          ))}
        </div>
      </div>

      <p>
        <a href={backHref}>← Back to the grimoire</a> · <a href={`${backHref}?phrase`}>Play, capture, grow experiment</a>
      </p>
      {SET.credit && <p className="credit">{SET.credit}</p>}
    </main>
  );
}
