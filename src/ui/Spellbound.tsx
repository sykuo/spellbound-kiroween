import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-500-italic.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import * as Tone from 'tone';
import { Engine } from '../audio/engine';
import type { LayerRole } from '../audio/layer';
import { beatsUntil, heardTime, partPhase, progress, type PartPhase, type PendingChange } from '../audio/live-timing';
import { PhrasePlayer } from '../audio/phrase-player';
import { alignPart, duckFor, liveFx, liveSet, onPhraseNote, playStyle } from '../audio/sets/edm/live';
import { PLAY_KEYS, type PlayKey } from '../audio/sets/edm/play';
import { BuildDrop } from '../audio/sets/lofi/spell';
import type { MusicalState } from '../audio/state';
import { RitualRune, type FamilyId, type FamilyView, type GlyphState, type Ripple, type RuneView, type Spark } from './ritual/RitualRune';
import { Tome, type TomeState } from './ritual/Tome';
import { countRender } from './perf';
import './ritual/ritual.css';

/**
 * Spellbound (default route). A clasped grimoire opens into the rune. Summon looping parts
 * (Q W E · A S D F · J K), play phrases live over them (1–8), cast Veil and Echo on a family
 * (V, C; Tab or click to aim), and Build and Drop (Space). The music never stops.
 */
interface Part {
  key: string;
  role: LayerRole;
  id: string;
  name: string;
  family: FamilyId;
}
interface Family {
  id: FamilyId;
  name: string;
  ritual: string;
  roles: LayerRole[];
}
const FAMILIES: Family[] = [
  { id: 'rhythm', name: 'Rhythm', ritual: 'Pulse', roles: ['percussion', 'bass'] },
  { id: 'harmony', name: 'Harmony', ritual: 'Aura', roles: ['atmosphere'] },
  { id: 'lead', name: 'Lead', ritual: 'Voice', roles: ['melody'] },
];
const PARTS: Part[] = [
  { key: 'q', role: 'percussion', id: 'pulse', name: 'Kick', family: 'rhythm' },
  { key: 'w', role: 'percussion', id: 'groove', name: 'Groove', family: 'rhythm' },
  { key: 'e', role: 'bass', id: 'bass', name: 'Bass', family: 'rhythm' },
  { key: 'a', role: 'atmosphere', id: 'stabs', name: 'Stabs', family: 'harmony' },
  { key: 's', role: 'atmosphere', id: 'sparkle', name: 'Sparkle', family: 'harmony' },
  { key: 'd', role: 'atmosphere', id: 'bounce', name: 'Bounce', family: 'harmony' },
  { key: 'f', role: 'atmosphere', id: 'wash', name: 'Wash', family: 'harmony' },
  { key: 'j', role: 'melody', id: 'hook', name: 'Hook', family: 'lead' },
  { key: 'k', role: 'melody', id: 'climb', name: 'Climb', family: 'lead' },
];
const VEIL = 0.65;
const ECHO = 0.5;
const FADE = 0.9; // seconds a dismissed glyph takes to dissolve
const PRESS_MS = 170;

/** The audio time coming out of the speakers right now. */
function heardNow() {
  const raw = Tone.getContext().rawContext as AudioContext;
  return heardTime(raw.currentTime, raw.outputLatency ?? 0, raw.baseLatency ?? 0);
}

function Sigil({ id }: { id: FamilyId }) {
  return (
    <svg viewBox="-12 -12 24 24" className="rt-sigil" aria-hidden>
      <circle r="10" />
      {id === 'rhythm' && [0, 1, 2, 3].map((k) => <line key={k} x1="0" y1="-4" x2="0" y2="-8" transform={`rotate(${k * 90})`} />)}
      {id === 'harmony' && <polygon points="0,-7 6.06,3.5 -6.06,3.5" />}
      {id === 'lead' && <path d="M -7 2 Q -3.5 -6 0 0 T 7 -2" />}
    </svg>
  );
}

/**
 * A progress bar that fills from now until audio time `at` by itself (a CSS animation started
 * once at mount), so it needs no re-renders while it runs.
 */
export function Fill({ className, start, at, heard }: { className: string; start: number; at: number; heard: number }) {
  const [anim] = useState(() => ({ from: progress(start, at, heard), secs: Math.max(0.05, at - Math.max(heard, start)) }));
  return <span className={`${className} fill-anim`} style={{ '--from': `${(anim.from * 100).toFixed(1)}%`, animationDuration: `${anim.secs.toFixed(3)}s` } as CSSProperties} />;
}

interface DropPlan {
  buildStart: number;
  dropTime: number;
  held: Partial<Record<LayerRole, string>>; // what the build silences (shown dimmed, returning on the drop)
  chosen: LayerRole[];
}

export function Spellbound() {
  const engine = useRef<Engine>();
  const player = useRef<PhrasePlayer>();
  const spell = useRef<BuildDrop>();
  const offNote = useRef<() => void>();
  const pending = useRef(new Map<LayerRole, PendingChange>());
  const landedAt = useRef(new Map<string, number>()); // part → audio time first heard
  const leftAt = useRef(new Map<string, number>()); // part → audio time it stopped
  const sparks = useRef<Spark[]>([]);
  const ripples = useRef<Ripple[]>([]);
  const pressed = useRef(new Map<string, number>()); // key → performance.now()
  const drop = useRef<DropPlan | null>(null);
  const lastDrop = useRef(-Infinity);
  const milestones = useRef({ played: false, cast: false });
  const openWall = useRef(-1e9);
  const targetRef = useRef<FamilyId>('rhythm');
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open' | 'closing' | 'error'>('closed');
  const [tome, setTome] = useState<TomeState>('closed');
  const [err, setErr] = useState('');
  const [state, setState] = useState<MusicalState>();
  const [target, setTargetState] = useState<FamilyId>('rhythm');
  const [dropped, setDropped] = useState(false);
  const [flash, setFlash] = useState(0);
  const [, setTick] = useState(0);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  countRender('Spellbound');

  const setTarget = (f: FamilyId) => {
    targetRef.current = f;
    setTargetState(f);
  };
  const refresh = () => {
    if (engine.current) setState(engine.current.getState());
    setTick((n) => n + 1);
  };
  const press = (key: string) => pressed.current.set(key, performance.now());
  const ripple = (band: Ripple['band']) => {
    const now = performance.now();
    ripples.current = ripples.current.filter((r) => now - r.at < 1000);
    ripples.current.push({ band, at: now });
  };

  /** Move pending changes and the drop into the past once they are heard. */
  const resolve = (heard: number) => {
    for (const [role, p] of pending.current) {
      if (heard < p.at) continue;
      pending.current.delete(role);
      if (p.leaving) leftAt.current.set(p.id, p.at);
      else {
        landedAt.current.set(p.id, p.at);
        leftAt.current.delete(p.id);
        if (p.prev) leftAt.current.set(p.prev, p.at);
      }
    }
    const d = drop.current;
    if (d && heard >= d.dropTime) {
      drop.current = null;
      lastDrop.current = d.dropTime;
      const s = engine.current?.getState();
      if (s) for (const r of d.chosen) if (s.layers[r].active) landedAt.current.set(s.layers[r].variant, d.dropTime); // everything re-inks on the drop
      setDropped(true);
      setFlash((n) => n + 1);
    }
    if (sparks.current.length > 200) sparks.current = sparks.current.filter((s) => s.time > heard - 2);
  };

  /** The part of `role` that is audible right now (a pending change hasn't landed yet). */
  const audibleVariant = (role: LayerRole, cur: MusicalState['layers'][LayerRole], heard: number) => {
    const p = pending.current.get(role);
    if (p && heard < p.at) return p.leaving ? p.id : p.prev;
    return cur.active ? cur.variant : undefined;
  };

  // ── Opening: unclasp, swing the cover, dissolve into the rune ──
  const open = async () => {
    if (phaseRef.current !== 'closed' && phaseRef.current !== 'error') return;
    setPhase('opening');
    setTome('unclasping');
    const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
    try {
      const e = new Engine(liveSet);
      const started = e.start(['percussion']); // first await is Tone.start, so this runs from the gesture
      await Promise.all([started, wait(700)]);
      engine.current = e;
      // the Kick starts sealed inside the book and clears as it opens (target state untouched)
      const now = Tone.now();
      e.sweepVeil('percussion', 0.92, now, now + 0.01);
      e.sweepVeil('percussion', 0, now + 0.6, now + 0.6 + 2 * e.barSeconds);
      player.current = new PhrasePlayer(playStyle);
      offNote.current = onPhraseNote((bank, midi, vel, time, dur) => sparks.current.push({ bank, midi, vel, time, dur }));
      spell.current = new BuildDrop(e, liveFx, () => {}, { thin: ['percussion', 'bass'] });
      landedAt.current.set('pulse', heardNow() + 0.2);
      milestones.current = { played: false, cast: false };
      setTarget('rhythm');
      setDropped(false);
      setTome('opening');
      await wait(900);
      openWall.current = performance.now();
      setPhase('open');
      refresh();
      await wait(500);
      setTome('gone');
    } catch (x) {
      setErr(String(x));
      setTome('closed');
      setPhase('error');
    }
  };

  const close = () => {
    if (phaseRef.current !== 'open') return;
    setPhase('closing');
    engine.current?.fadeMaster(0, Tone.now(), Tone.now() + 0.8);
    window.setTimeout(() => {
      offNote.current?.();
      player.current?.stop('chords');
      player.current?.stop('melody');
      player.current = undefined;
      spell.current?.dispose();
      spell.current = undefined;
      engine.current?.dispose();
      engine.current = undefined;
      pending.current.clear();
      landedAt.current.clear();
      leftAt.current.clear();
      sparks.current = [];
      drop.current = null;
      lastDrop.current = -Infinity;
      setState(undefined);
      setTome('closed');
      setPhase('closed');
    }, 900);
  };

  // ── Summon: add, swap or dismiss a looping part (it joins on the next bar line) ──
  const summon = (part: Part) => {
    const e = engine.current;
    if (!e || phaseRef.current !== 'open') return;
    press(part.key);
    ripple(part.family);
    setTarget(part.family);
    const heard = heardNow();
    const cur = e.getState().layers[part.role];
    const at = e.nextBoundary(1);
    const sounding = audibleVariant(part.role, cur, heard);
    const p0 = pending.current.get(part.role);
    if (cur.active && cur.variant === part.id) {
      if (p0 && !p0.leaving && p0.id === part.id && heard < p0.at) {
        // pressed again before it was heard: cancel the summon
        if (p0.prev) e.setVariant(part.role, p0.prev, at);
        else e.setActive(part.role, false, at);
        pending.current.delete(part.role);
      } else {
        e.setActive(part.role, false, at);
        pending.current.set(part.role, { start: heard, at, id: part.id, leaving: true });
      }
    } else {
      if (cur.variant !== part.id) e.setVariant(part.role, part.id, at);
      if (!cur.active) e.setActive(part.role, true, at);
      if (sounding === part.id) pending.current.delete(part.role); // it never stopped
      else {
        alignPart(part.role, at); // 2-bar parts start from their beginning on this bar
        leftAt.current.delete(part.id);
        pending.current.set(part.role, { start: heard, at, id: part.id, leaving: false, prev: sounding });
      }
    }
    refresh();
  };

  // ── Play: a phrase over everything, on the beat; its looping family steps back meanwhile ──
  const play = (k: PlayKey) => {
    const p = player.current;
    if (!p || phaseRef.current !== 'open') return;
    press(k.key);
    ripple(k.bank === 'chords' ? 'harmony' : 'lead');
    p.trigger(k.bank, k.key);
    const span = p.span(k.bank);
    if (span) duckFor(k.bank, span.start - 0.01, span.end);
    milestones.current.played = true;
    refresh();
  };

  // ── Cast: Veil and Echo on the aimed family ──
  const castOn = (kind: 'veil' | 'echo') => {
    const e = engine.current;
    if (!e || phaseRef.current !== 'open') return;
    press(kind === 'veil' ? 'v' : 'c');
    ripple(targetRef.current);
    const fam = FAMILIES.find((f) => f.id === targetRef.current)!;
    const layers = e.getState().layers;
    const on = fam.roles.some((r) => layers[r][kind] > 0);
    for (const r of fam.roles) kind === 'veil' ? e.setVeil(r, on ? 0 : VEIL) : e.setEcho(r, on ? 0 : ECHO);
    milestones.current.cast = true;
    refresh();
  };

  const castDrop = () => {
    const e = engine.current;
    if (!e || !spell.current || phaseRef.current !== 'open' || drop.current) return;
    press(' ');
    ripple('core');
    const heard = heardNow();
    const layers = e.getState().layers;
    const held: DropPlan['held'] = {};
    for (const r of ['percussion', 'bass'] as LayerRole[]) {
      const v = audibleVariant(r, layers[r], heard);
      if (v) held[r] = v;
    }
    const chosen = new Set(PARTS.map((p) => p.role).filter((r) => layers[r].active));
    chosen.add('percussion');
    chosen.add('bass');
    const times = spell.current.cast([...chosen]);
    if (times) {
      e.setVariant('percussion', 'groove', times.dropTime); // the drop always lands on the full Groove
      drop.current = { buildStart: times.buildStartTime, dropTime: times.dropTime, held, chosen: [...chosen] };
    }
    refresh();
  };

  // ── Keyboard: the instrument ──
  useEffect(() => {
    const down = (ev: KeyboardEvent) => {
      if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = ev.key.toLowerCase();
      if (phaseRef.current === 'closed' || phaseRef.current === 'error') {
        if (k === 'enter' || k === ' ') {
          ev.preventDefault();
          void open();
        }
        return;
      }
      if (phaseRef.current !== 'open') return;
      const part = PARTS.find((p) => p.key === k);
      const pk = PLAY_KEYS.find((x) => x.key === k);
      if (part) summon(part);
      else if (pk) play(pk);
      else if (k === 'v') castOn('veil');
      else if (k === 'c') castOn('echo');
      else if (k === ' ') castDrop();
      else if (k === 'tab') {
        const i = FAMILIES.findIndex((f) => f.id === targetRef.current);
        setTarget(FAMILIES[(i + (ev.shiftKey ? FAMILIES.length - 1 : 1)) % FAMILIES.length].id);
        refresh();
      } else if (k === 'escape') close();
      else return;
      ev.preventDefault();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  // Display ticker: resolve what has been heard; re-render only when something shown has changed.
  const shown = useRef('');
  useEffect(() => {
    const id = window.setInterval(() => {
      const e = engine.current;
      if (!e) return;
      const heard = heardNow();
      resolve(heard);
      const s = e.getState();
      const wall = performance.now();
      const beat = e.barSeconds / 4;
      const d = drop.current;
      const sig = [
        ...Object.values(s.layers).map((l) => `${l.active ? 1 : 0}${l.variant}${l.veil > 0 ? 'v' : ''}${l.echo > 0 ? 'e' : ''}`),
        ...[...pending.current.values()].map((p) => `${p.id}${p.leaving ? '-' : '+'}${beatsUntil(p.at, heard, beat)}`),
        d ? `rise${beatsUntil(d.dropTime, heard, beat) <= 4 ? beatsUntil(d.dropTime, heard, beat) : ''}${heard >= d.buildStart ? 'h' : ''}` : '',
        [...pressed.current].filter(([, t]) => wall - t < PRESS_MS).map(([k]) => k).join(''),
        [...landedAt.current].filter(([, t]) => heard >= t && heard - t < 0.7).map(([k]) => k).join(''),
        JSON.stringify(player.current?.status() ?? {}),
        targetRef.current,
      ].join('|');
      if (sig !== shown.current) {
        shown.current = sig;
        setState(s);
        setTick((n) => n + 1);
      }
    }, 50);
    return () => window.clearInterval(id);
  }, []);

  useEffect(
    () => () => {
      offNote.current?.();
      spell.current?.dispose();
      engine.current?.dispose();
    },
    [],
  );

  // ── How each part should be shown now ──
  const partView = (p: Part, s: MusicalState | undefined, heard: number): { phase: PartPhase; held: boolean; pend?: PendingChange } => {
    const l = s?.layers[p.role];
    const pend = pending.current.get(p.role);
    const d = drop.current;
    if (d && d.held[p.role] === p.id) return { phase: 'on', held: heard >= d.buildStart };
    return { phase: partPhase(p.id, !!l && l.active && l.variant === p.id, pend, heard), held: false, pend };
  };

  const heardStep = (heard: number) => {
    const tr = Tone.getTransport();
    const steps = Math.max(0, tr.getTicksAtTime(Math.max(0, heard)) / (tr.PPQ / 4));
    return Math.floor(steps) % 16;
  };

  // ── What the rune shows, read every animation frame ──
  const runeView = (): RuneView => {
    const e = engine.current;
    const heard = heardNow();
    resolve(heard);
    const s = e?.getState();
    const families: FamilyView[] = FAMILIES.map((f) => {
      const glyphs: GlyphState[] = [];
      for (const p of PARTS.filter((x) => x.family === f.id)) {
        const pv = partView(p, s, heard);
        if (pv.phase === 'joining') glyphs.push({ id: p.id, role: p.role, state: 'sketch', p: progress(pv.pend!.start, pv.pend!.at, heard), landedAt: -Infinity });
        else if (pv.phase === 'on' || pv.phase === 'leaving') glyphs.push({ id: p.id, role: p.role, state: 'on', p: 1, landedAt: landedAt.current.get(p.id) ?? -Infinity, held: pv.held });
        else {
          const left = leftAt.current.get(p.id);
          if (left !== undefined && heard - left < FADE) glyphs.push({ id: p.id, role: p.role, state: 'fade', p: (heard - left) / FADE, landedAt: -Infinity });
        }
      }
      return {
        id: f.id,
        roles: f.roles,
        target: f.id === targetRef.current,
        veil: !!s && f.roles.some((r) => s.layers[r].veil > 0),
        echo: !!s && f.roles.some((r) => s.layers[r].echo > 0),
        glyphs,
      };
    });
    const sounding = (role: LayerRole) =>
      PARTS.some((p) => {
        if (p.role !== role) return false;
        const pv = partView(p, s, heard);
        return (pv.phase === 'on' || pv.phase === 'leaving') && !pv.held;
      });
    const d = drop.current;
    const beat = e ? e.barSeconds / 4 : 0.5;
    return {
      heard,
      families,
      complete: (['percussion', 'bass', 'atmosphere', 'melody'] as LayerRole[]).every(sounding),
      rising: !!d,
      tension: d ? progress(d.buildStart, d.dropTime, heard) : 0,
      beatsLeft: d ? beatsUntil(d.dropTime, heard, beat) : 0,
      dropTime: lastDrop.current,
      openAt: openWall.current,
      step: e ? heardStep(heard) : -1,
      sparks: sparks.current,
      ripples: ripples.current,
    };
  };

  // ── Display ──
  const e = engine.current;
  const isOpen = phase === 'open';
  const heard = e ? heardNow() : 0;
  const wall = performance.now();
  const beatSec = e ? e.barSeconds / 4 : 0.5;
  const d = drop.current;
  const rising = !!d;
  const tension = d ? progress(d.buildStart, d.dropTime, heard) : 0;
  const beatsLeft = d ? beatsUntil(d.dropTime, heard, beatSec) : 0;
  const isPressed = (key: string) => wall - (pressed.current.get(key) ?? -1e9) < PRESS_MS;
  const status = player.current?.status() ?? {};
  const L = state?.layers;
  const targetFam = FAMILIES.find((f) => f.id === target)!;
  const spellOn = (kind: 'veil' | 'echo') => !!L && targetFam.roles.some((r) => L[r][kind] > 0);
  const when = (at: number) => {
    const b = beatsUntil(at, heard, beatSec);
    return b <= 1 ? 'next beat' : `in ${b} beats`;
  };

  // Gentle guidance: one next step at a time, with the suggested keys glowing.
  let guide: ReactNode = null;
  let suggest: string[] = [];
  if (L && isOpen) {
    const m = milestones.current;
    if (rising) guide = beatsLeft > 4 ? <>Rising… keep playing</> : <>The drop lands in {beatsLeft}…</>;
    else if (dropped)
      guide = (
        <>
          It plays on. Keep playing <kbd>1</kbd>–<kbd>8</kbd>, change parts, or rise again <kbd>Space</kbd>
        </>
      );
    else if (!(L.percussion.active && L.percussion.variant === 'groove')) {
      guide = (
        <>
          Summon the Groove: press <kbd>W</kbd>
        </>
      );
      suggest = ['w'];
    } else if (!L.atmosphere.active) {
      guide = (
        <>
          Summon a Harmony: <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> or <kbd>F</kbd>
        </>
      );
      suggest = ['a', 's', 'd', 'f'];
    } else if (!m.played) {
      guide = (
        <>
          Now play it yourself: tap a pad or press <kbd>1</kbd>–<kbd>8</kbd>
        </>
      );
      suggest = PLAY_KEYS.map((k) => k.key);
    } else if (!L.melody.active) {
      guide = (
        <>
          Give it a Voice: <kbd>J</kbd> or <kbd>K</kbd>
        </>
      );
      suggest = ['j', 'k'];
    } else if (!m.cast) {
      guide = (
        <>
          Cast a spell on {targetFam.name}: <kbd>V</kbd> darkens, <kbd>C</kbd> echoes
        </>
      );
      suggest = ['v', 'c'];
    } else {
      guide = (
        <>
          Gather it all and rise: <kbd>Space</kbd>
        </>
      );
      suggest = [' '];
    }
  }

  const seal = (p: Part) => {
    const pv = partView(p, state, heard);
    const justLanded = heard - (landedAt.current.get(p.id) ?? -Infinity) < 0.7 && heard >= (landedAt.current.get(p.id) ?? Infinity);
    const text =
      pv.phase === 'joining'
        ? `joins ${when(pv.pend!.at)}`
        : pv.phase === 'leaving'
          ? `leaves ${when(pv.pend!.at)}`
          : pv.held
            ? 'returns on the drop'
            : pv.phase === 'on'
              ? 'playing'
              : '';
    const fill = pv.phase === 'joining' || pv.phase === 'leaving' ? pv.pend! : null;
    const cls = [
      'rt-seal',
      pv.phase,
      pv.held && 'held',
      isPressed(p.key) && 'pressed',
      justLanded && 'landed',
      suggest.includes(p.key) && 'suggest',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <button key={p.key} className={cls} onPointerDown={() => summon(p)} aria-pressed={pv.phase === 'on' || pv.phase === 'leaving'} title={`${p.name} (${p.key.toUpperCase()})`}>
        {fill && <Fill key={fill.start} className="rt-seal-fill" start={fill.start} at={fill.at} heard={heard} />}
        <span className="rt-key">{p.key.toUpperCase()}</span>
        <span className="rt-seal-name">{p.name}</span>
        <span className="rt-seal-state">{text}</span>
      </button>
    );
  };

  const pad = (k: PlayKey) => {
    const st = status[k.bank];
    const on = st?.key === k.key;
    const cls = ['rt-pad', k.bank, on && (st!.queued ? 'queued' : 'sounding'), isPressed(k.key) && 'pressed', suggest.includes(k.key) && 'suggest'].filter(Boolean).join(' ');
    return (
      <button key={k.key} className={cls} style={{ '--pulse': on && !st!.queued ? '0.5' : '0' } as CSSProperties} onPointerDown={() => play(k)} title={`${k.name} (${k.key})`}>
        <span className="rt-pad-key">{k.key}</span>
        <span className="rt-pad-name">{k.name}</span>
      </button>
    );
  };

  return (
    <div className={['rt', isOpen && 'is-open', rising && 'rising'].filter(Boolean).join(' ')}>
      <div className="rt-rune">{e && (isOpen || phase === 'closing') && <RitualRune engine={e} view={runeView} />}</div>

      <div className="rt-hud">
        <div className="rt-brand display">Spellbound</div>
        <button className="rt-close" onClick={close} title="Close the grimoire (Esc)">
          Close the grimoire
        </button>

        <aside className="rt-col rt-summon" aria-label="Summon parts">
          <div className="rt-col-title">
            <span className="display">Summon</span> parts that keep playing
          </div>
          {FAMILIES.map((f) => {
            const veiled = !!L && f.roles.some((r) => L[r].veil > 0);
            const echoing = !!L && f.roles.some((r) => L[r].echo > 0);
            return (
              <section key={f.id} className={`rt-fam${target === f.id ? ' target' : ''}`}>
                <button className="rt-fam-head" onClick={() => setTarget(f.id)} title="Aim Veil and Echo here (Tab)">
                  <Sigil id={f.id} />
                  <span className="rt-fam-name display">{f.name}</span>
                  <span className="rt-fam-ritual display">{f.ritual}</span>
                  <span className="rt-chips">
                    {veiled && <span className="rt-chip veil">veiled</span>}
                    {echoing && <span className="rt-chip echo">echo</span>}
                  </span>
                </button>
                <div className="rt-seals">{PARTS.filter((p) => p.family === f.id).map(seal)}</div>
              </section>
            );
          })}
        </aside>

        <aside className="rt-col rt-cast" aria-label="Cast spells">
          <div className="rt-col-title">
            <span className="display">Cast</span> change the sound
          </div>
          <div className="rt-aim">
            on <strong className="display">{targetFam.name}</strong> <span>· Tab or click a family to aim</span>
          </div>
          {(['veil', 'echo'] as const).map((kind) => (
            <button
              key={kind}
              className={['rt-spell', kind, spellOn(kind) && 'on', isPressed(kind === 'veil' ? 'v' : 'c') && 'pressed', suggest.includes(kind === 'veil' ? 'v' : 'c') && 'suggest'].filter(Boolean).join(' ')}
              onPointerDown={() => castOn(kind)}
              aria-pressed={spellOn(kind)}
            >
              <span className="rt-key">{kind === 'veil' ? 'V' : 'C'}</span>
              <span className="rt-spell-text">
                <span className="rt-spell-name display">{kind === 'veil' ? 'Veil' : 'Echo'}</span>
                <span className="rt-spell-sub">{kind === 'veil' ? 'darkens' : 'echoes'} {targetFam.name}</span>
              </span>
            </button>
          ))}
          <button
            className={['rt-spell', 'drop', rising && 'rising', isPressed(' ') && 'pressed', suggest.includes(' ') && 'suggest'].filter(Boolean).join(' ')}
            onPointerDown={castDrop}
            disabled={rising}
          >
            <span className="rt-key wide">Space</span>
            <span className="rt-spell-text">
              <span className="rt-spell-name display">Build &amp; Drop</span>
              <span className="rt-spell-sub">{rising ? (beatsLeft <= 4 ? `drop in ${beatsLeft}` : 'rising…') : 'the big moment'}</span>
            </span>
            {d && <Fill key={d.dropTime} className="rt-rise" start={d.buildStart} at={d.dropTime} heard={heard} />}
          </button>
        </aside>

        <div className="rt-guide display" aria-live="polite">
          {guide}
        </div>

        <section className="rt-play" aria-label="Play phrases">
          <div className="rt-play-title">
            <span className="display">Play</span> tap or press <kbd>1</kbd>–<kbd>8</kbd> · always in tune, on the beat
          </div>
          <div className="rt-pads">
            {(['chords', 'melody'] as const).map((bank) => (
              <div key={bank} className={`rt-pad-group ${bank}`}>
                <div className="rt-pad-label">{bank === 'chords' ? 'Chords' : 'Melody'}</div>
                <div className="rt-pad-row">{PLAY_KEYS.filter((k) => k.bank === bank).map(pad)}</div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div key={flash} className={`rt-flash${flash ? ' go' : ''}`} aria-hidden />
      <Tome state={tome} onOpen={() => void open()} busy={phase === 'opening'} />
      {phase === 'error' && <pre className="error">{err}</pre>}
    </div>
  );
}
