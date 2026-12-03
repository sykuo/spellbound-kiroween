import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-500-italic.css';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import * as Tone from 'tone';
import { Engine } from '../audio/engine';
import type { LayerRole } from '../audio/layer';
import type { MusicalState } from '../audio/state';
import { beatsUntil, heardTime, partPhase, progress, type PendingChange } from '../audio/live-timing';
import { PhrasePlayer } from '../audio/phrase-player';
import { OFFERS, ORDER, START, continueShift, currentOffer, hintFor, melodyOpen, riseReady, transformsOpen, type Choice, type Journey, type OfferId } from '../audio/sets/edm/journey';
import { alignPart, duckFor, liveFx, liveSet, onPhraseNote, playStyle, setPhraseEcho } from '../audio/sets/edm/live';
import { PLAY_KEYS } from '../audio/sets/edm/play';
import type { Bank, MelodyPhrase } from '../audio/sets/lofi-keys/phrases';
import { BuildDrop } from '../audio/sets/lofi/spell';
import { countRender } from './perf';
import { RitualRune, type FamilyId, type FamilyView, type GlyphState, type Ripple, type RuneView, type Spark } from './ritual/RitualRune';
import { Tome, type TomeState } from './ritual/Tome';
import { Fill } from './Spellbound';
import './ritual/ritual.css';
import './play.css';

/**
 * Play-first prototype (`?play`). Four stones you can play from the first second; the track grows
 * from choices offered as you play (a heartbeat, a colour, a voice); hold Veil or Echo to transform;
 * rise into the drop; the music keeps going. Keys: A S D F (chords), J K L ; (melody), hold Q / E,
 * 1 / 2 for an offer, Space to rise, Esc to close. Everything also works by pointer and touch.
 */
interface Stone {
  key: string;
  play: string; // the phrase key in the shared phrase bank
  bank: Bank;
  name: string;
}
const STONE_KEYS = ['a', 's', 'd', 'f', 'j', 'k', 'l', ';'];
const STONES: Stone[] = PLAY_KEYS.map((k, i) => ({ key: STONE_KEYS[i], play: k.key, bank: k.bank, name: k.name }));
const phraseOf = (s: Stone) => PLAY_KEYS.find((k) => k.key === s.play)!.phrase;
const BACKING: LayerRole[] = ['percussion', 'bass', 'atmosphere', 'melody'];
const FAMILIES: { id: FamilyId; roles: LayerRole[] }[] = [
  { id: 'rhythm', roles: ['percussion', 'bass'] },
  { id: 'harmony', roles: ['atmosphere'] },
  { id: 'lead', roles: ['melody'] },
];
const VARIANTS: Record<LayerRole, string[]> = { percussion: ['pulse', 'groove'], bass: ['bass'], atmosphere: ['stabs', 'sparkle', 'bounce', 'wash'], melody: ['hook', 'climb'] };
const VEIL = 0.65;
const FADE = 0.9;

function heardNow() {
  const raw = Tone.getContext().rawContext as AudioContext;
  return heardTime(raw.currentTime, raw.outputLatency ?? 0, raw.baseLatency ?? 0);
}

interface DropPlan {
  buildStart: number;
  dropTime: number;
  held: Partial<Record<LayerRole, string>>;
  chosen: LayerRole[];
}

export function Play() {
  const engine = useRef<Engine>();
  const player = useRef<PhrasePlayer>();
  const spell = useRef<BuildDrop>();
  const offNote = useRef<() => void>();
  const pending = useRef(new Map<LayerRole, PendingChange>());
  const landedAt = useRef(new Map<string, number>());
  const leftAt = useRef(new Map<string, number>());
  const sparks = useRef<Spark[]>([]);
  const ripples = useRef<Ripple[]>([]);
  const held = useRef(new Set<string>()); // stones held down
  const stoneEls = useRef(new Map<string, HTMLButtonElement>());
  const fxHeld = useRef({ veil: false, echo: false });
  const priorVeil = useRef<number[]>([]);
  const lastMelody = useRef<{ phrase: MelodyPhrase; shift: number; startTime: number; lengthBeats: number } | null>(null);
  const drop = useRef<DropPlan | null>(null);
  const lastDrop = useRef(-Infinity);
  const openWall = useRef(-1e9);
  const journeyRef = useRef<Journey>(START);
  const [journey, setJourneyState] = useState<Journey>(START);
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open' | 'closing' | 'error'>('closed');
  const [tome, setTome] = useState<TomeState>('closed');
  const [err, setErr] = useState('');
  const [state, setState] = useState<MusicalState>();
  const [fx, setFx] = useState({ veil: false, echo: false });
  const [flash, setFlash] = useState(0);
  const [, setTick] = useState(0);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  countRender('Play');

  const journeyUpdate = (f: (j: Journey) => Journey) => {
    journeyRef.current = f(journeyRef.current);
    setJourneyState(journeyRef.current);
  };
  const refresh = () => {
    if (engine.current) setState(engine.current.getState());
    setTick((n) => n + 1);
  };
  const ripple = (band: Ripple['band']) => {
    const now = performance.now();
    ripples.current = ripples.current.filter((r) => now - r.at < 1000);
    ripples.current.push({ band, at: now });
  };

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
      if (s) for (const r of d.chosen) if (s.layers[r].active) landedAt.current.set(s.layers[r].variant, d.dropTime);
      journeyUpdate((j) => ({ ...j, drops: j.drops + 1 }));
      setFlash((n) => n + 1);
    }
    if (sparks.current.length > 200) sparks.current = sparks.current.filter((s) => s.time > heard - 2);
  };

  const audibleVariant = (role: LayerRole, cur: MusicalState['layers'][LayerRole], heard: number) => {
    const p = pending.current.get(role);
    if (p && heard < p.at) return p.leaving ? p.id : p.prev;
    return cur.active ? cur.variant : undefined;
  };

  // ── open / close ──
  const open = async () => {
    if (phaseRef.current !== 'closed' && phaseRef.current !== 'error') return;
    setPhase('opening');
    setTome('unclasping');
    const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
    try {
      const e = new Engine(liveSet);
      await Promise.all([e.start(['percussion']), wait(700)]);
      engine.current = e;
      const now = Tone.now();
      e.sweepVeil('percussion', 0.92, now, now + 0.01);
      e.sweepVeil('percussion', 0, now + 0.6, now + 0.6 + 2 * e.barSeconds);
      player.current = new PhrasePlayer(playStyle);
      offNote.current = onPhraseNote((bank, midi, vel, time, dur) => sparks.current.push({ bank, midi, vel, time, dur }));
      spell.current = new BuildDrop(e, liveFx, () => {}, { thin: ['percussion', 'bass'] });
      landedAt.current.set('pulse', heardNow() + 0.2);
      journeyUpdate(() => START);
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

  const releaseAll = () => {
    held.current.forEach((k) => stoneEls.current.get(k)?.classList.remove('held'));
    held.current.clear();
    holdFx('veil', false);
    holdFx('echo', false);
  };

  const close = () => {
    if (phaseRef.current !== 'open') return;
    releaseAll();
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
      lastMelody.current = null;
      setState(undefined);
      setTome('closed');
      setPhase('closed');
    }, 900);
  };

  // ── play a stone ──
  const playStone = (s: Stone, atStep?: number) => {
    const p = player.current;
    const e = engine.current;
    if (!p || !e) return;
    let shift = 0;
    const phrase = phraseOf(s);
    if (s.bank === 'melody') {
      const lm = lastMelody.current;
      const beat = e.barSeconds / 4;
      shift = continueShift(lm, lm ? (Tone.immediate() - lm.startTime) / beat : 0, phrase as MelodyPhrase);
    }
    p.trigger(s.bank, s.play, 4, { atStep, shift });
    const span = p.span(s.bank);
    if (!span) return;
    duckFor(s.bank, span.start - 0.01, span.end);
    if (s.bank === 'melody') lastMelody.current = { phrase: phrase as MelodyPhrase, shift: span.shift, startTime: span.start, lengthBeats: phrase.bars * 4 };
    // held: the phrase repeats seamlessly from its end (decided half a beat before, on the one clock)
    const tr = Tone.getTransport();
    tr.scheduleOnce(() => {
      if (!held.current.has(s.key)) return;
      const cur = player.current?.span(s.bank);
      if (!cur || cur.key !== s.play || cur.endStep !== span.endStep) return;
      playStone(s, span.endStep);
    }, `${Math.round((span.endStep - 2) * (tr.PPQ / 4))}i`);
  };

  const pressStone = (s: Stone) => {
    if (phaseRef.current !== 'open' || held.current.has(s.key)) return;
    held.current.add(s.key);
    stoneEls.current.get(s.key)?.classList.add('held'); // instant, before React renders
    ripple(s.bank === 'chords' ? 'harmony' : 'lead');
    playStone(s);
    journeyUpdate((j) => (s.bank === 'chords' ? { ...j, chordPlays: j.chordPlays + 1 } : { ...j, melodyPlays: j.melodyPlays + 1 }));
  };
  const releaseStone = (s: Stone) => {
    held.current.delete(s.key);
    stoneEls.current.get(s.key)?.classList.remove('held');
  };

  // ── choose a part (lands on the next bar line) ──
  const setPart = (role: LayerRole, variant: string | null, at: number) => {
    const e = engine.current!;
    const heard = heardNow();
    const cur = e.getState().layers[role];
    if (variant === null) {
      if (cur.active) {
        e.setActive(role, false, at);
        pending.current.set(role, { start: heard, at, id: cur.variant, leaving: true });
      }
      return;
    }
    if (cur.active && cur.variant === variant) return;
    const sounding = audibleVariant(role, cur, heard);
    if (cur.variant !== variant) e.setVariant(role, variant, at);
    if (!cur.active) e.setActive(role, true, at);
    alignPart(role, at);
    leftAt.current.delete(variant);
    pending.current.set(role, { start: heard, at, id: variant, leaving: false, prev: sounding === variant ? undefined : sounding });
  };

  const choose = (offer: OfferId, c: Choice | null) => {
    const e = engine.current;
    if (!e || phaseRef.current !== 'open') return;
    const at = e.nextBoundary(1);
    const roles = new Set(OFFERS[offer].choices.flatMap((x) => x.parts.map((p) => p.role)));
    for (const role of roles) setPart(role, c?.parts.find((p) => p.role === role)?.variant ?? null, at);
    ripple(offer === 'beat' ? 'rhythm' : offer === 'colour' ? 'harmony' : 'lead');
    journeyUpdate((j) => {
      const chosen = { ...j.chosen };
      if (c) chosen[offer] = c.id;
      else delete chosen[offer];
      return { ...j, chosen };
    });
    refresh();
  };

  /** After the drop: cycle a slot to its other choice (the voice can also go quiet). */
  const cycle = (offer: OfferId) => {
    const choices = OFFERS[offer].choices;
    const cur = journeyRef.current.chosen[offer];
    const options: (Choice | null)[] = offer === 'voice' ? [...choices, null] : [...choices];
    const i = options.findIndex((c) => (c ? c.id === cur : cur === undefined));
    choose(offer, options[(i + 1) % options.length]);
  };

  // ── hold to transform ──
  function holdFx(kind: 'veil' | 'echo', on: boolean) {
    const e = engine.current;
    if (fxHeld.current[kind] === on) return;
    fxHeld.current[kind] = on;
    if (e) {
      if (kind === 'veil') {
        if (on) {
          const L = e.getState().layers;
          priorVeil.current = BACKING.map((r) => L[r].veil);
          BACKING.forEach((r) => e.setVeil(r, VEIL));
        } else BACKING.forEach((r, i) => e.setVeil(r, priorVeil.current[i] ?? 0));
      } else setPhraseEcho(on);
    }
    if (on) journeyUpdate((j) => ({ ...j, transforms: j.transforms + 1 }));
    setFx({ ...fxHeld.current });
  }

  const rise = () => {
    const e = engine.current;
    if (!e || !spell.current || phaseRef.current !== 'open' || drop.current) return;
    if (!riseReady(journeyRef.current) && journeyRef.current.drops === 0) return;
    ripple('core');
    const heard = heardNow();
    const layers = e.getState().layers;
    const heldParts: DropPlan['held'] = {};
    for (const r of ['percussion', 'bass'] as LayerRole[]) {
      const v = audibleVariant(r, layers[r], heard);
      if (v) heldParts[r] = v;
    }
    const chosen = new Set(BACKING.filter((r) => layers[r].active));
    chosen.add('percussion');
    const times = spell.current.cast([...chosen]);
    if (times) {
      e.setVariant('percussion', 'groove', times.dropTime);
      drop.current = { buildStart: times.buildStartTime, dropTime: times.dropTime, held: heldParts, chosen: [...chosen] };
    }
    refresh();
  };

  // ── keyboard ──
  useEffect(() => {
    // Enter activates a focused control; Space always means Rise.
    const isButtonKey = (ev: KeyboardEvent) => ev.key === 'Enter' && (ev.target as HTMLElement)?.tagName === 'BUTTON';
    const down = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = ev.key.toLowerCase();
      if (phaseRef.current === 'closed' || phaseRef.current === 'error') {
        if ((k === 'enter' || k === ' ') && !ev.repeat) {
          ev.preventDefault();
          void open();
        }
        return;
      }
      if (phaseRef.current !== 'open' || isButtonKey(ev)) return;
      const stone = STONES.find((s) => s.key === k);
      if (stone) {
        ev.preventDefault();
        if (!ev.repeat) pressStone(stone);
        return;
      }
      if (k === 'q' || k === 'e') {
        ev.preventDefault();
        holdFx(k === 'q' ? 'veil' : 'echo', true);
        return;
      }
      if (ev.repeat) return;
      const j = journeyRef.current;
      if (k === '1' || k === '2' || k === '3') {
        if (j.drops > 0) {
          const slot = ORDER[Number(k) - 1];
          if (slot) cycle(slot);
        } else {
          const offer = currentOffer(j);
          if (offer && k !== '3') choose(offer, OFFERS[offer].choices[Number(k) - 1]);
        }
      } else if (k === ' ') {
        (document.activeElement as HTMLElement | null)?.blur?.();
        rise();
      } else if (k === 'escape') close();
      else return;
      ev.preventDefault();
    };
    const up = (ev: KeyboardEvent) => {
      const k = ev.key.toLowerCase();
      const stone = STONES.find((s) => s.key === k);
      if (stone) releaseStone(stone);
      if (k === 'q') holdFx('veil', false);
      if (k === 'e') holdFx('echo', false);
    };
    const lost = () => releaseAll();
    const vis = () => document.visibilityState === 'hidden' && releaseAll();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', lost);
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', lost);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  // ── display ticker: re-render only when something shown changed ──
  const shown = useRef('');
  useEffect(() => {
    const id = window.setInterval(() => {
      const e = engine.current;
      if (!e) return;
      const heard = heardNow();
      resolve(heard);
      const s = e.getState();
      const beat = e.barSeconds / 4;
      const d = drop.current;
      const sig = [
        ...Object.values(s.layers).map((l) => `${l.active ? 1 : 0}${l.variant}`),
        ...[...pending.current.values()].map((p) => `${p.id}${p.leaving ? '-' : '+'}`),
        d ? `rise${Math.min(5, beatsUntil(d.dropTime, heard, beat))}${heard >= d.buildStart ? 'h' : ''}` : '',
        JSON.stringify(player.current?.status() ?? {}),
      ].join('|');
      if (sig !== shown.current) {
        shown.current = sig;
        setState(s);
        setTick((n) => n + 1);
      }
    }, 60);
    return () => window.clearInterval(id);
  }, []);

  // ── stones glow with every note they actually sound (direct style writes, no React) ──
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const p = player.current;
      if (!p) return;
      const heard = heardNow();
      const st = p.status();
      const lastNote: Record<Bank, number> = { chords: -Infinity, melody: -Infinity };
      for (const s of sparks.current) if (s.time <= heard && s.time > lastNote[s.bank]) lastNote[s.bank] = s.time;
      for (const s of STONES) {
        const el = stoneEls.current.get(s.key);
        if (!el) continue;
        const on = st[s.bank]?.key === s.play && !st[s.bank]!.queued;
        const g = on ? 0.3 + 0.7 * Math.max(0, 1 - (heard - lastNote[s.bank]) / 0.3) : 0;
        el.style.setProperty('--glow', g.toFixed(2));
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(
    () => () => {
      offNote.current?.();
      spell.current?.dispose();
      engine.current?.dispose();
    },
    [],
  );

  // ── the halo (the rune, smaller) ──
  const partView = (role: LayerRole, id: string, s: MusicalState | undefined, heard: number) => {
    const d = drop.current;
    if (d && d.held[role] === id) return { phase: 'on' as const, held: heard >= d.buildStart, pend: undefined };
    const l = s?.layers[role];
    const pend = pending.current.get(role);
    return { phase: partPhase(id, !!l && l.active && l.variant === id, pend, heard), held: false, pend };
  };
  const runeView = (): RuneView => {
    const e = engine.current;
    const heard = heardNow();
    resolve(heard);
    const s = e?.getState();
    const families: FamilyView[] = FAMILIES.map((f) => {
      const glyphs: GlyphState[] = [];
      for (const role of f.roles)
        for (const id of VARIANTS[role]) {
          const pv = partView(role, id, s, heard);
          if (pv.phase === 'joining') glyphs.push({ id, role, state: 'sketch', p: progress(pv.pend!.start, pv.pend!.at, heard), landedAt: -Infinity });
          else if (pv.phase === 'on' || pv.phase === 'leaving') glyphs.push({ id, role, state: 'on', p: 1, landedAt: landedAt.current.get(id) ?? -Infinity, held: pv.held });
          else {
            const left = leftAt.current.get(id);
            if (left !== undefined && heard - left < FADE) glyphs.push({ id, role, state: 'fade', p: (heard - left) / FADE, landedAt: -Infinity });
          }
        }
      return { id: f.id, roles: f.roles, target: false, veil: fxHeld.current.veil, echo: fxHeld.current.echo && f.id !== 'rhythm', glyphs };
    });
    const sounding = (role: LayerRole) => VARIANTS[role].some((id) => {
      const pv = partView(role, id, s, heard);
      return (pv.phase === 'on' || pv.phase === 'leaving') && !pv.held;
    });
    const d = drop.current;
    const beat = e ? e.barSeconds / 4 : 0.5;
    const tr = Tone.getTransport();
    return {
      heard,
      families,
      complete: BACKING.every(sounding),
      rising: !!d,
      tension: d ? progress(d.buildStart, d.dropTime, heard) : 0,
      beatsLeft: d ? beatsUntil(d.dropTime, heard, beat) : 0,
      dropTime: lastDrop.current,
      openAt: openWall.current,
      step: e ? Math.floor(Math.max(0, tr.getTicksAtTime(Math.max(0, heard)) / (tr.PPQ / 4))) % 16 : -1,
      sparks: sparks.current,
      ripples: ripples.current,
    };
  };

  // ── render ──
  const e = engine.current;
  const isOpen = phase === 'open';
  const heard = e ? heardNow() : 0;
  const beatSec = e ? e.barSeconds / 4 : 0.5;
  const d = drop.current;
  const beatsLeft = d ? beatsUntil(d.dropTime, heard, beatSec) : 0;
  const j = journey;
  const offer = isOpen ? currentOffer(j) : null;
  const showMelody = melodyOpen(j);
  const showFx = transformsOpen(j);
  const canRise = riseReady(j) || j.drops > 0;

  const slotState = (o: OfferId) => {
    const roles = new Set(OFFERS[o].choices.flatMap((c) => c.parts.map((p) => p.role)));
    let joining = false;
    let on = false;
    for (const role of roles)
      for (const id of VARIANTS[role]) {
        const pv = partView(role, id, state, heard);
        if (pv.phase === 'joining') joining = true;
        if ((pv.phase === 'on' || pv.phase === 'leaving') && !(role === 'percussion' && id === 'pulse')) on = true;
      }
    return joining ? 'joining' : on ? 'on' : 'off';
  };

  const stoneProps = (s: Stone) => ({
    ref: (el: HTMLButtonElement | null) => {
      if (el) stoneEls.current.set(s.key, el);
      else stoneEls.current.delete(s.key);
    },
    className: `pl-stone ${s.bank}`,
    'aria-label': `${s.name}, ${s.bank === 'chords' ? 'chords' : 'melody'} stone, key ${s.key.toUpperCase()}`,
    onPointerDown: (ev: ReactPointerEvent<HTMLButtonElement>) => {
      ev.preventDefault(); // no focus steal (keys keep working), no touch scrolling
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
      pressStone(s);
    },
    onPointerUp: () => releaseStone(s),
    onPointerCancel: () => releaseStone(s),
    onLostPointerCapture: () => releaseStone(s),
    onKeyDown: (ev: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (ev.key === 'Enter' && !ev.repeat) pressStone(s);
    },
    onKeyUp: (ev: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (ev.key === 'Enter') releaseStone(s);
    },
  });

  const fxProps = (kind: 'veil' | 'echo') => ({
    className: `pl-fx ${kind}${fx[kind] ? ' on' : ''}`,
    'aria-pressed': fx[kind],
    onPointerDown: (ev: ReactPointerEvent<HTMLButtonElement>) => {
      ev.preventDefault();
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
      holdFx(kind, true);
    },
    onPointerUp: () => holdFx(kind, false),
    onPointerCancel: () => holdFx(kind, false),
    onLostPointerCapture: () => holdFx(kind, false),
    onKeyDown: (ev: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (ev.key === 'Enter') holdFx(kind, true);
    },
    onKeyUp: (ev: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (ev.key === 'Enter') holdFx(kind, false);
    },
  });

  return (
    <div className={['rt', 'pl', isOpen && 'is-open'].filter(Boolean).join(' ')}>
      <div className="pl-top">
        <div className="pl-brand display">Spellbound</div>
        {isOpen && (
          <button className="pl-close" onClick={close} title="Close (Esc)">
            Close
          </button>
        )}
      </div>

      {isOpen && (
        <main className="pl-main">
          <div className="pl-halo">{e && <RitualRune engine={e} view={runeView} />}</div>

          <div className="pl-track" aria-label="Your track">
            {ORDER.map((o, i) => {
              const c = OFFERS[o].choices.find((x) => x.id === j.chosen[o]);
              const st = slotState(o);
              const after = j.drops > 0;
              return (
                <button key={o} className={`pl-slot ${st}${after ? ' change' : ''}`} disabled={!after} onClick={() => cycle(o)} title={after ? `Change (${i + 1})` : undefined}>
                  <span className="pl-slot-name">{OFFERS[o].slot}</span>
                  <span className="pl-slot-value display">{c ? c.label : '·'}</span>
                  {after && <kbd>{i + 1}</kbd>}
                </button>
              );
            })}
          </div>

          <div className="pl-hint display" aria-live="polite">
            {hintFor(j, !!d, beatsLeft)}
          </div>

          <div className="pl-next">
            {offer && !d && (
              <div className="pl-offer" role="group" aria-label={OFFERS[offer].title}>
                <div className="pl-offer-title display">{OFFERS[offer].title}</div>
                <div className="pl-offer-row">
                  {OFFERS[offer].choices.map((c, i) => (
                    <button key={c.id} className="pl-choice" onClick={() => choose(offer, c)}>
                      <kbd>{i + 1}</kbd>
                      <span className="pl-choice-label display">{c.label}</span>
                      <span className="pl-choice-hint">{c.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {(!offer || offer === 'voice' || d) && canRise && (
              <button className={`pl-rise${d ? ' rising' : ''}`} onClick={rise} disabled={!!d}>
                {d && <Fill key={d.dropTime} className="pl-rise-fill" start={d.buildStart} at={d.dropTime} heard={heard} />}
                <span className="display">{d ? (beatsLeft <= 4 ? `Drop in ${beatsLeft}` : 'Rising…') : j.drops > 0 ? 'Rise again' : 'Rise'}</span>
                {!d && <kbd>Space</kbd>}
              </button>
            )}
          </div>

          <div className="pl-stage">
            {showFx && (
              <button {...fxProps('veil')}>
                <span className="display">Veil</span>
                <span className="pl-fx-sub">hold Q</span>
              </button>
            )}
            <div className="pl-stones" role="group" aria-label="Chord stones">
              {STONES.filter((s) => s.bank === 'chords').map((s) => (
                <button key={s.key} {...stoneProps(s)}>
                  <span className="pl-stone-key">{s.key.toUpperCase()}</span>
                  <span className="pl-stone-name">{s.name}</span>
                </button>
              ))}
            </div>
            {showMelody && (
              <div className="pl-stones melody-row" role="group" aria-label="Melody stones">
                {STONES.filter((s) => s.bank === 'melody').map((s) => (
                  <button key={s.key} {...stoneProps(s)}>
                    <span className="pl-stone-key">{s.key.toUpperCase()}</span>
                    <span className="pl-stone-name">{s.name}</span>
                  </button>
                ))}
              </div>
            )}
            {showFx && (
              <button {...fxProps('echo')}>
                <span className="display">Echo</span>
                <span className="pl-fx-sub">hold E</span>
              </button>
            )}
          </div>
          <div className="pl-legend">{showMelody ? 'Chords · A S D F      Melody · J K L ;' : 'A S D F'} · hold a stone to keep it going</div>
        </main>
      )}

      <div key={flash} className={`rt-flash${flash ? ' go' : ''}`} aria-hidden />
      <Tome state={tome} onOpen={() => void open()} busy={phase === 'opening'} />
      {phase === 'error' && <pre className="error">{err}</pre>}
    </div>
  );
}
