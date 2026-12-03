import { useEffect, useRef, useState, type CSSProperties } from 'react';
import * as Tone from 'tone';
import { Engine } from '../audio/engine';
import type { LayerRole } from '../audio/layer';
import { PhrasePlayer } from '../audio/phrase-player';
import { flourishStyle, leadRest, liveFx, liveSet } from '../audio/sets/edm/live';
import { BuildDrop } from '../audio/sets/lofi/spell';
import type { MusicalState } from '../audio/state';
import { Rune, type RuneRing } from './Rune';

/**
 * Performance slice (`?perform`): build a looping melodic house track part by part.
 * Each row holds one looping part; a key adds it, another key in the row swaps it, the lit key
 * removes it, all on the next bar (Lead parts wait for the start of their two bars).
 */
interface Part {
  key: string;
  role: LayerRole;
  id: string;
  name: string;
}
const ROWS: { name: string; hint: string; parts: Part[] }[] = [
  {
    name: 'Rhythm',
    hint: 'the beat',
    parts: [
      { key: 'q', role: 'percussion', id: 'pulse', name: 'Pulse' },
      { key: 'w', role: 'percussion', id: 'groove', name: 'Groove' },
      { key: 'e', role: 'bass', id: 'bass', name: 'Bass' },
    ],
  },
  {
    name: 'Harmony',
    hint: 'the chords',
    parts: [
      { key: 'a', role: 'atmosphere', id: 'stabs', name: 'Stabs' },
      { key: 's', role: 'atmosphere', id: 'sparkle', name: 'Sparkle' },
      { key: 'd', role: 'atmosphere', id: 'bounce', name: 'Bounce' },
      { key: 'f', role: 'atmosphere', id: 'wash', name: 'Wash' },
    ],
  },
  {
    name: 'Lead',
    hint: 'the tune',
    parts: [
      { key: 'j', role: 'melody', id: 'hook', name: 'Hook' },
      { key: 'k', role: 'melody', id: 'climb', name: 'Climb' },
    ],
  },
];
const PARTS = ROWS.flatMap((r) => r.parts);
const FLOURISHES = [
  { key: '1', bank: 'chords' as const, name: 'Big Chord' },
  { key: '2', bank: 'melody' as const, name: 'Home' },
];
const RUNE_RINGS: RuneRing[] = [
  { role: 'bass', hue: 215, label: 'Bass' },
  { role: 'atmosphere', hue: 278, label: 'Harmony' },
  { role: 'melody', hue: 36, label: 'Lead' },
  { role: 'percussion', hue: 345, label: 'Rhythm' },
];
const barsFor = (role: LayerRole) => (role === 'melody' ? 2 : 1);

export function LivePerform() {
  const engine = useRef<Engine>();
  const player = useRef<PhrasePlayer>();
  const spell = useRef<BuildDrop>();
  const pending = useRef(new Map<LayerRole, number>());
  const dropListeners = useRef(new Set<() => void>());
  const [phase, setPhase] = useState<'stopped' | 'starting' | 'playing'>('stopped');
  const [state, setState] = useState<MusicalState>();
  const [, setTick] = useState(0);

  const refresh = () => {
    if (engine.current) setState(engine.current.getState());
    setTick((n) => n + 1);
  };

  const press = (part: Part) => {
    const e = engine.current;
    if (!e) return;
    const cur = e.getState().layers[part.role];
    const t = e.nextBoundary(barsFor(part.role));
    if (cur.active && cur.variant === part.id) e.setActive(part.role, false, t);
    else {
      if (cur.variant !== part.id) e.setVariant(part.role, part.id, t);
      if (!cur.active) e.setActive(part.role, true, t);
    }
    pending.current.set(part.role, t);
    refresh();
  };

  const flourish = (f: (typeof FLOURISHES)[number]) => {
    const p = player.current;
    if (!p) return;
    if (f.bank === 'melody') {
      p.trigger('melody', f.key, 16); // on the next bar, so the Lead loop can rest cleanly
      const span = p.span('melody');
      if (span) {
        leadRest.set(true, span.start - 0.01);
        leadRest.set(false, span.end - 0.01);
      }
    } else p.trigger('chords', f.key);
    refresh();
  };

  const castDrop = () => {
    const e = engine.current;
    if (!e || !spell.current) return;
    const layers = e.getState().layers;
    const chosen = new Set(PARTS.map((p) => p.role).filter((r) => layers[r].active));
    chosen.add('percussion');
    chosen.add('bass');
    const times = spell.current.cast([...chosen]);
    if (times) e.setVariant('percussion', 'groove', times.dropTime); // the drop always lands on the full groove
    refresh();
  };

  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = ev.key.toLowerCase();
      const part = PARTS.find((p) => p.key === k);
      const fl = FLOURISHES.find((f) => f.key === k);
      if (part) press(part);
      else if (fl) flourish(fl);
      else if (ev.key === ' ') castDrop();
      else return;
      ev.preventDefault();
    };
    window.addEventListener('keydown', down);
    const id = window.setInterval(refresh, 150); // display only
    return () => {
      window.removeEventListener('keydown', down);
      window.clearInterval(id);
    };
  }, []);

  useEffect(
    () => () => {
      spell.current?.dispose();
      engine.current?.dispose();
    },
    [],
  );

  const play = async () => {
    setPhase('starting');
    const e = new Engine(liveSet);
    await e.start(['percussion']); // begin with the Pulse alone
    engine.current = e;
    player.current = new PhrasePlayer(flourishStyle);
    spell.current = new BuildDrop(e, liveFx, () => dropListeners.current.forEach((l) => l()), { thin: ['percussion', 'bass'] });
    setPhase('playing');
    refresh();
  };

  const stop = () => {
    player.current?.stop('chords');
    player.current?.stop('melody');
    player.current = undefined;
    spell.current?.dispose();
    spell.current = undefined;
    engine.current?.dispose();
    engine.current = undefined;
    pending.current.clear();
    setState(undefined);
    setPhase('stopped');
  };

  const now = Tone.now();
  const waiting = (role: LayerRole) => (pending.current.get(role) ?? 0) > now;
  const dropping = !!spell.current?.pending();
  const fStatus = player.current?.status() ?? {};

  const btn = (on: boolean, wait = false, extra: CSSProperties = {}): CSSProperties => ({
    padding: '12px 10px',
    minWidth: 92,
    marginRight: 8,
    marginBottom: 8,
    borderRadius: 8,
    border: '1px solid #6b5a8a',
    background: on ? '#6b5a8a' : 'transparent',
    outline: wait ? '2px dashed #d9c27a' : undefined,
    color: 'inherit',
    cursor: 'pointer',
    ...extra,
  });

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', color: '#e8e2f0', background: '#14101c', minHeight: '100vh', padding: 24 }}>
      <style>{'.perform-rune canvas{width:100%;height:360px;display:block}.perform-rune figcaption{display:flex;gap:12px;justify-content:center;font-size:13px}'}</style>
      <h1 style={{ marginTop: 0 }}>Build a track (listening test)</h1>
      <p style={{ maxWidth: 720, opacity: 0.8 }}>
        Press a key to add a part; it joins on the next beat of the loop. Another key in the same row swaps it. Press a lit key again to take it out.
        Flourishes play once. When it's full, press Space to build and drop.
      </p>

      <section style={{ margin: '14px 0' }}>
        {phase === 'playing' ? (
          <button style={btn(true)} onClick={stop}>
            Stop
          </button>
        ) : (
          <button style={btn(true)} onClick={play} disabled={phase === 'starting'}>
            {phase === 'starting' ? 'Starting…' : 'Play'}
          </button>
        )}
      </section>

      <div style={{ display: 'flex', gap: 32, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div>
          {ROWS.map((row) => (
            <section key={row.name} style={{ marginBottom: 12 }}>
              <div style={{ marginBottom: 6 }}>
                <strong>{row.name}</strong> <span style={{ opacity: 0.6 }}>· {row.hint}</span>
              </div>
              {row.parts.map((p) => {
                const l = state?.layers[p.role];
                const on = !!l && l.active && l.variant === p.id;
                const isNext = waiting(p.role) && (on || (!l?.active && l?.variant === p.id));
                return (
                  <button key={p.key} disabled={phase !== 'playing'} onPointerDown={() => press(p)} style={btn(on, isNext)}>
                    <strong style={{ display: 'block', fontSize: 18 }}>{p.key.toUpperCase()}</strong>
                    {p.name}
                  </button>
                );
              })}
            </section>
          ))}

          <section style={{ marginBottom: 12 }}>
            <div style={{ marginBottom: 6 }}>
              <strong>Flourishes</strong> <span style={{ opacity: 0.6 }}>· play once</span>
            </div>
            {FLOURISHES.map((f) => {
              const s = fStatus[f.bank];
              return (
                <button key={f.key} disabled={phase !== 'playing'} onPointerDown={() => flourish(f)} style={btn(!!s && !s.queued, !!s?.queued)}>
                  <strong style={{ display: 'block', fontSize: 18 }}>{f.key}</strong>
                  {f.name}
                </button>
              );
            })}
          </section>

          <section>
            <button disabled={phase !== 'playing' || dropping} onPointerDown={castDrop} style={btn(dropping, false, { minWidth: 200 })}>
              <strong style={{ display: 'block', fontSize: 18 }}>Space</strong>
              {dropping ? 'Building…' : 'Build and Drop'}
            </button>
          </section>
        </div>

        <div className="perform-rune" style={{ width: 380 }}>
          {engine.current && phase === 'playing' && (
            <Rune
              engine={engine.current}
              tension={() => spell.current?.tension() ?? 0}
              rings={RUNE_RINGS}
              subscribeDrop={(l) => {
                dropListeners.current.add(l);
                return () => dropListeners.current.delete(l);
              }}
            />
          )}
        </div>
      </div>
    </main>
  );
}
