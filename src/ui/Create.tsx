import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-500-italic.css';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import * as Tone from 'tone';
import { Engine } from '../audio/engine';
import type { LayerRole } from '../audio/layer';
import { beatsUntil, heardTime } from '../audio/live-timing';
import {
  EMPTY_SONG,
  NOTE_KEYS,
  PARTS,
  TAKE_BARS,
  asPlayed,
  finishTake,
  keepWindow,
  layerLoop,
  layerNotes,
  loopPosition,
  nextStep,
  recentPlayed,
  withMuted,
  withTake,
  withVersion,
  withoutLastNote,
  withoutTake,
  type Loop,
  type Part,
  type PhraseNote,
  type Played,
  type Song,
} from '../audio/sets/edm/create';
import {
  createSet,
  liveFx,
  myLoops,
  onLoopNote,
  performanceNow,
  playMyNote,
  resetPerformance,
  setSoundProfile,
  startBloom,
  startChop,
  stopBloom,
  stopChop,
  type SoundProfile,
} from '../audio/sets/edm/live';
import { CHOP_LEN } from '../audio/sets/edm/perform';
import { BuildDrop } from '../audio/sets/lofi/spell';
import { countRender } from './perf';
import './ritual/ritual.css';
import './create.css';

/**
 * Creation-first prototype (`?create`, Phase 1): play freely, Keep what you like, add a bass, perform.
 * The book always listens: no recording mode. Keep takes the last two bars you played; Undo drops the
 * last note of the kept phrase. Bass keys follow the chords. "Shaped" adds timing polish and phrase
 * shape; "As played" is exactly what you played.
 * Keys: A S D F G H J K notes, Enter keep, Backspace undo, M / B instrument, X play or mute,
 * P shaped / as played, hold Q Chop, hold E Bloom, Space rise, 1 2 backing, V before / new sound, Esc close.
 * Everything also works by pointer and touch.
 */
type Chords = 'wash' | 'stabs' | 'bounce';
type Beat = 'pulse' | 'groove';
type Hold = 'chop' | 'bloom';
const CHORDS: { id: Chords; label: string }[] = [
  { id: 'wash', label: 'Glow' },
  { id: 'stabs', label: 'Bright' },
  { id: 'bounce', label: 'Bounce' },
];
const NAME: Record<Part, string> = { melody: 'Melody', bass: 'Bass' };
const ROLE: Record<Part, LayerRole> = { melody: 'melody', bass: 'bass' };
const STEPS = TAKE_BARS * 16;
const BLOOM_PAD = 0.55; // the chords step back a little while Bloom opens above them (no louder overall)
const suffix = (p: SoundProfile) => (p === 'new' ? '2' : '');

function heardNow() {
  const raw = Tone.getContext().rawContext as AudioContext;
  return heardTime(raw.currentTime, raw.outputLatency ?? 0, raw.baseLatency ?? 0);
}
const ticksPerStep = () => Tone.getTransport().PPQ / 4;
const heardSteps = () => Math.max(0, Tone.getTransport().getTicksAtTime(Math.max(0, heardNow()))) / ticksPerStep();
const pulse = (el: Element | null | undefined, frames: Keyframe[], duration: number) => el?.animate(frames, { duration, easing: 'ease-out' });
const sameNotes = (a: PhraseNote[], b: PhraseNote[]) => a.length === b.length && a.every((n, i) => n.pad === b[i].pad && Math.abs(n.step - b[i].step) < 1e-6);

export function Create() {
  const engine = useRef<Engine>();
  const spell = useRef<BuildDrop>();
  const played = useRef<Record<Part, Played[]>>({ melody: [], bass: [] });
  const current = useRef<Record<Part, Loop | null>>({ melody: null, bass: null });
  const keyEls = useRef<(HTMLButtonElement | null)[]>([]);
  const laneDots = useRef<Record<Part, (HTMLSpanElement | null)[]>>({ melody: [], bass: [] });
  const heads = useRef<Record<Part, HTMLDivElement | null>>({ melody: null, bass: null });
  const keepBtn = useRef<HTMLButtonElement | null>(null);
  const held = useRef<Record<Hold, boolean>>({ chop: false, bloom: false });
  const padVol = useRef(0.8);
  const pending = useRef(new Map<string, number>()); // control id → audio time it lands
  const offNote = useRef<() => void>();
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open' | 'error'>('closed');
  const [err, setErr] = useState('');
  const [song, setSongState] = useState<Song>(EMPTY_SONG);
  const songRef = useRef(song);
  const [instrument, setInstrumentState] = useState<Part>('melody');
  const instrumentRef = useRef<Part>('melody');
  /** What Keep would take now, per instrument (as played, steps from its start), for display. */
  const [listening, setListening] = useState<Record<Part, PhraseNote[]>>({ melody: [], bass: [] });
  const [flash, setFlash] = useState<{ part: Part; text: string } | null>(null);
  const [beat, setBeatState] = useState<Beat>('pulse');
  const [chords, setChordsState] = useState<Chords>('wash');
  const backing = useRef({ beat: 'pulse' as Beat, chords: 'wash' as Chords });
  const [sound, setSoundState] = useState<SoundProfile>('current');
  const soundRef = useRef<SoundProfile>('current');
  const [holds, setHolds] = useState<Record<Hold, boolean>>({ chop: false, bloom: false });
  const [heardFx, setHeardFx] = useState<{ chopAt: number | null; bloom: boolean }>({ chopAt: null, bloom: false });
  const [, setTick] = useState(0);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  countRender('Create');

  const setSong = (s: Song) => {
    songRef.current = s;
    setSongState(s);
  };
  const setInstrument = (p: Part) => {
    instrumentRef.current = p;
    setInstrumentState(p);
  };
  const nextBar = () => engine.current!.nextBoundary(1);
  const say = (part: Part, text: string) => {
    setFlash({ part, text });
    window.setTimeout(() => setFlash((f) => (f?.text === text ? null : f)), 1600);
  };

  /** Recompute what Keep would take for `part` (only re-render if it changed). */
  const refreshListening = (part: Part) => {
    const w = keepWindow(played.current[part], heardSteps());
    const notes = w ? asPlayed(w.raw) : [];
    setListening((l) => (sameNotes(l[part], notes) ? l : { ...l, [part]: notes }));
  };

  // ── open / close ──
  const open = async () => {
    if (phaseRef.current !== 'closed' && phaseRef.current !== 'error') return;
    setPhase('opening');
    try {
      const e = new Engine(createSet);
      await e.start(['percussion', 'atmosphere', 'melody', 'bass']);
      const s = suffix(soundRef.current);
      const t0 = Tone.now() + 0.05;
      e.setVariant('atmosphere', 'wash' + s, t0);
      if (s) {
        e.setVariant('percussion', 'pulse' + s, t0);
        e.setVariant('melody', 'mine' + s, t0);
        e.setVariant('bass', 'mine' + s, t0);
      }
      setSoundProfile(soundRef.current);
      engine.current = e;
      spell.current = new BuildDrop(e, liveFx, () => {}, { thin: ['percussion', 'bass'] });
      offNote.current = onLoopNote((part, index, pad) => {
        pulse(laneDots.current[part][index], [{ transform: 'translate(-50%, 50%) scale(1.9)', opacity: 1 }, { transform: 'translate(-50%, 50%) scale(1)', opacity: 0.85 }], 320);
        if (part === instrumentRef.current) pulse(keyEls.current[pad], [{ boxShadow: '0 0 24px var(--key-glow)' }, { boxShadow: '0 0 0 transparent' }], 380);
      });
      setPhase('open');
    } catch (x) {
      setErr(String(x));
      setPhase('error');
    }
  };

  const releaseAll = () => {
    keyEls.current.forEach((el) => el?.classList.remove('held'));
    hold('chop', false);
    hold('bloom', false);
  };

  const close = () => {
    if (phaseRef.current !== 'open') return;
    releaseAll();
    const e = engine.current;
    e?.fadeMaster(0, Tone.now(), Tone.now() + 0.6);
    window.setTimeout(() => {
      offNote.current?.();
      spell.current?.dispose();
      spell.current = undefined;
      e?.dispose();
      engine.current = undefined;
      resetPerformance();
      played.current = { melody: [], bass: [] };
      current.current = { melody: null, bass: null };
      pending.current.clear();
      setSong(EMPTY_SONG);
      setListening({ melody: [], bass: [] });
      setInstrument('melody');
      backing.current = { beat: 'pulse', chords: 'wash' };
      setBeatState('pulse');
      setChordsState('wash');
      setHeardFx({ chopAt: null, bloom: false });
      setPhase('closed');
    }, 700);
  };

  // ── Play: a note sounds at once, and the book remembers when it was heard ──
  const hit = (pad: number) => {
    if (phaseRef.current !== 'open') return;
    const part = instrumentRef.current;
    playMyNote(pad, 0.85, part);
    pulse(keyEls.current[pad], [{ transform: 'translateY(3px) scale(0.97)', filter: 'brightness(1.6)' }, { transform: 'none', filter: 'none' }], 220);
    const now = heardSteps();
    played.current[part] = [...recentPlayed(played.current[part], now), { pad, step: now }];
    refreshListening(part);
  };

  // ── Keep: the last two bars you played become this instrument's loop, from the next bar ──
  const applyTake = (part: Part, next: Song) => {
    const loop = layerLoop(next[part], part);
    current.current[part] = loop;
    myLoops[part].set(loop, nextBar());
    setSong(next);
  };
  const keep = () => {
    const e = engine.current;
    if (!e) return;
    const part = instrumentRef.current;
    const w = keepWindow(played.current[part], heardSteps());
    const take = w && finishTake(w.raw, w.startBar);
    if (!take) {
      say(part, 'Play something first');
      return;
    }
    if (songRef.current[part].muted) e.setMuted(ROLE[part], false); // a new idea is heard
    const s = withMuted(withTake(songRef.current, part, take), part, false);
    applyTake(part, s);
    played.current[part] = []; // kept: what you play next is a new idea
    refreshListening(part);
    say(part, 'Kept');
    pulse(keepBtn.current, [{ transform: 'scale(1.08)' }, { transform: 'scale(1)' }], 260);
  };
  /** Undo: drop the last note of the kept phrase. */
  const undo = () => {
    const part = instrumentRef.current;
    const t = songRef.current[part].take;
    if (!t || !engine.current) return;
    const u = withoutLastNote(t);
    applyTake(part, u ? withTake(songRef.current, part, u) : withoutTake(songRef.current, part));
    say(part, u ? 'Last note removed' : 'Cleared');
  };

  // ── per layer: shaped / as played (next bar line), play / mute (at once) ──
  const chooseVersion = (part: Part, v: 'original' | 'polished') => {
    const s = songRef.current;
    if (!s[part].take || s[part].version === v) return;
    applyTake(part, withVersion(s, part, v));
  };
  const toggleMute = (part: Part) => {
    const s = songRef.current;
    if (!s[part].take || !engine.current) return;
    const muted = !s[part].muted;
    engine.current.setMuted(ROLE[part], muted);
    setSong(withMuted(s, part, muted));
  };

  // ── backing: compatible parts from the melodic house engine, each landing on the next bar ──
  const change = (id: string, f: (e: Engine, at: number) => void) => {
    const e = engine.current;
    if (!e || spell.current?.pending()) return;
    const at = nextBar();
    f(e, at);
    pending.current.set(id, at);
    setTick((n) => n + 1);
  };
  const toggleBeat = () => {
    const b: Beat = backing.current.beat === 'pulse' ? 'groove' : 'pulse';
    change('beat', (e, at) => e.setVariant('percussion', b + suffix(soundRef.current), at));
    backing.current.beat = b;
    setBeatState(b);
  };
  const cycleChords = () => {
    const i = CHORDS.findIndex((c) => c.id === backing.current.chords);
    const c = CHORDS[(i + 1) % CHORDS.length].id;
    change('chords', (e, at) => e.setVariant('atmosphere', c + suffix(soundRef.current), at));
    backing.current.chords = c;
    setChordsState(c);
  };

  // ── A/B: the same takes in the current or the new sound, swapped on the next bar ──
  const toggleSound = () => {
    const e = engine.current;
    if (!e || spell.current?.pending()) return;
    const p: SoundProfile = soundRef.current === 'current' ? 'new' : 'current';
    const s = suffix(p);
    change('sound', (en, at) => {
      en.setVariant('percussion', backing.current.beat + s, at);
      en.setVariant('atmosphere', backing.current.chords + s, at);
      en.setVariant('melody', 'mine' + s, at);
      en.setVariant('bass', 'mine' + s, at);
    });
    setSoundProfile(p);
    soundRef.current = p;
    setSoundState(p);
  };

  // ── Perform: hold to apply, release to return ──
  function hold(kind: Hold, on: boolean) {
    if (held.current[kind] === on) return;
    const e = engine.current;
    if (on && (!e || !(songRef.current.melody.take || songRef.current.bass.take))) return;
    if (on && kind === 'chop' && !songRef.current.melody.take) return;
    held.current[kind] = on;
    if (kind === 'chop') {
      if (on) startChop();
      else stopChop();
    } else if (on) {
      startBloom();
      if (e) {
        padVol.current = e.getState().layers.atmosphere.volume;
        e.setVolume('atmosphere', padVol.current * BLOOM_PAD);
      }
    } else {
      stopBloom();
      e?.setVolume('atmosphere', padVol.current);
    }
    setHolds({ ...held.current });
  }

  // ── Drop ──
  const rise = () => {
    const e = engine.current;
    const s = songRef.current;
    if (!e || !spell.current || spell.current.pending() || !(s.melody.take || s.bass.take)) return;
    const L = e.getState().layers;
    const chosen = (['percussion', 'bass', 'atmosphere', 'melody'] as LayerRole[]).filter((r) => L[r].active);
    const times = spell.current.cast(chosen);
    if (times && backing.current.beat === 'pulse') {
      e.setVariant('percussion', 'groove' + suffix(soundRef.current), times.dropTime); // the drop lands with the full beat
      backing.current.beat = 'groove';
      setBeatState('groove');
    }
    setTick((n) => n + 1);
  };

  // ── keyboard ──
  useEffect(() => {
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
      if (phaseRef.current !== 'open') return;
      if (k === 'enter' && (ev.target as HTMLElement)?.tagName === 'BUTTON' && ev.target !== keepBtn.current) return; // a focused control
      const pad = (NOTE_KEYS as readonly string[]).indexOf(k);
      if (pad >= 0) {
        ev.preventDefault();
        if (!ev.repeat) {
          keyEls.current[pad]?.classList.add('held');
          hit(pad);
        }
        return;
      }
      if (k === 'q' || k === 'e') {
        ev.preventDefault();
        hold(k === 'q' ? 'chop' : 'bloom', true);
        return;
      }
      if (ev.repeat) return;
      const part = instrumentRef.current;
      const any = !!(songRef.current.melody.take || songRef.current.bass.take);
      if (k === 'enter') keep();
      else if (k === 'backspace') undo();
      else if (k === 'm') setInstrument('melody');
      else if (k === 'b') setInstrument('bass');
      else if (k === 'x') toggleMute(part);
      else if (k === 'p') chooseVersion(part, songRef.current[part].version === 'polished' ? 'original' : 'polished');
      else if (k === 'v') toggleSound();
      else if (k === '1' && any) toggleBeat();
      else if (k === '2' && any) cycleChords();
      else if (k === ' ') {
        (document.activeElement as HTMLElement | null)?.blur?.();
        rise();
      } else if (k === 'escape') close();
      else return;
      ev.preventDefault();
    };
    const up = (ev: KeyboardEvent) => {
      const k = ev.key.toLowerCase();
      const pad = (NOTE_KEYS as readonly string[]).indexOf(k);
      if (pad >= 0) keyEls.current[pad]?.classList.remove('held');
      if (k === 'q') hold('chop', false);
      if (k === 'e') hold('bloom', false);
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

  // ── ticker: landed changes, what Chop/Bloom are doing, listening going stale (re-render only on change) ──
  const shown = useRef('');
  useEffect(() => {
    const id = window.setInterval(() => {
      const e = engine.current;
      if (!e) return;
      const heard = heardNow();
      for (const [k, at] of pending.current) if (heard >= at) pending.current.delete(k);
      PARTS.forEach(refreshListening); // what Keep would take fades once it is no longer recent
      const pf = performanceNow();
      const beatSec = e.barSeconds / 4;
      const d = spell.current?.pending();
      const sig = [
        [...pending.current.keys()].join(','),
        d ? `${beatsUntil(d.dropTime, heard, beatSec)}${heard >= d.buildStartTime ? 'h' : ''}` : '',
        pf.chop ? `c${pf.chop.at}` : '',
        pf.bloom ? 'b' : '',
      ].join('|');
      if (sig !== shown.current) {
        shown.current = sig;
        setHeardFx({ chopAt: pf.chop?.at ?? null, bloom: pf.bloom });
        setTick((n) => n + 1);
      }
    }, 120);
    return () => window.clearInterval(id);
  }, []);

  // ── playheads (direct style writes, no React) ──
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!engine.current) return;
      const steps = heardSteps();
      for (const part of PARTS) {
        const el = heads.current[part];
        if (!el) continue;
        const l = current.current[part];
        el.style.opacity = l ? '1' : '0';
        if (l) el.style.left = `${(loopPosition(l, steps) * 100).toFixed(2)}%`;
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
      resetPerformance();
    },
    [],
  );

  // ── render ──
  if (phase !== 'open') {
    return (
      <div className="rt cr cr-closed">
        <div className="cr-intro">
          <div className="cr-brand display">Spellbound</div>
          <h1 className="display">Make your own song.</h1>
          <p>Play a melody and a bass on keys that always fit. The book is always listening: keep what you like, let go of the rest.</p>
          <button className="cr-begin display" onClick={() => void open()} disabled={phase === 'opening'}>
            {phase === 'opening' ? 'Waking the music…' : 'Begin'}
          </button>
          <p className="cr-small">or press Enter</p>
          {phase === 'error' && <pre className="error">{err}</pre>}
        </div>
      </div>
    );
  }

  const e = engine.current;
  const heard = heardNow();
  const beatSec = e ? e.barSeconds / 4 : 0.5;
  const d = spell.current?.pending() ?? null;
  const dropLeft = d ? beatsUntil(d.dropTime, heard, beatSec) : 0;
  const any = !!(song.melody.take || song.bass.take);
  const step = nextStep(song, instrument);
  const hearing = listening[instrument].length > 0;

  const status = (() => {
    if (d) return dropLeft <= 4 ? `The drop lands in ${dropLeft}…` : 'Rising… keep playing';
    if (heardFx.chopAt !== null) return 'Chop';
    if (heardFx.bloom) return 'Bloom';
    if (hearing && !song[instrument].take) return 'Like it? Keep it';
    switch (step) {
      case 'melody':
        return 'Play anything. The book is listening';
      case 'add-bass':
        return hearing ? 'Keep a new idea, or add a bass' : 'Your melody plays on. Now add a bass';
      case 'bass':
        return 'Play a bass along. Every key follows the chords';
      default:
        return 'Your track. Keep playing, keep new ideas, or rise';
    }
  })();

  const keyProps = (pad: number) => ({
    ref: (el: HTMLButtonElement | null) => {
      keyEls.current[pad] = el;
    },
    className: 'cr-key',
    style: { '--i': pad } as CSSProperties,
    'aria-label': `${NAME[instrument]} note ${pad + 1}, key ${NOTE_KEYS[pad].toUpperCase()}`,
    onPointerDown: (ev: ReactPointerEvent<HTMLButtonElement>) => {
      ev.preventDefault(); // no focus steal, no touch scrolling
      ev.currentTarget.classList.add('held');
      hit(pad);
    },
    onPointerUp: (ev: ReactPointerEvent<HTMLButtonElement>) => ev.currentTarget.classList.remove('held'),
    onPointerLeave: (ev: ReactPointerEvent<HTMLButtonElement>) => ev.currentTarget.classList.remove('held'),
    onPointerCancel: (ev: ReactPointerEvent<HTMLButtonElement>) => ev.currentTarget.classList.remove('held'),
    onKeyDown: (ev: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (ev.key === 'Enter' && !ev.repeat) hit(pad);
    },
  });
  const holdProps = (kind: Hold) => ({
    className: `cr-hold ${kind}${holds[kind] ? ' on' : ''}${(kind === 'chop' ? heardFx.chopAt !== null : heardFx.bloom) ? ' sounding' : ''}`,
    'aria-pressed': holds[kind],
    disabled: kind === 'chop' && !song.melody.take,
    onPointerDown: (ev: ReactPointerEvent<HTMLButtonElement>) => {
      ev.preventDefault();
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
      hold(kind, true);
    },
    onPointerUp: () => hold(kind, false),
    onPointerCancel: () => hold(kind, false),
    onLostPointerCapture: () => hold(kind, false),
    onKeyDown: (ev: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (ev.key === 'Enter') hold(kind, true);
    },
    onKeyUp: (ev: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (ev.key === 'Enter') hold(kind, false);
    },
  });
  const noFocus = (ev: ReactPointerEvent<HTMLButtonElement>) => ev.preventDefault();
  const isPending = (id: string) => pending.current.has(id);
  const dot = (n: PhraseNote) => ({ left: `${(n.step / STEPS) * 100}%`, bottom: `${((n.pad + 0.5) / 8) * 100}%` });

  const lane = (part: Part) => {
    const L = song[part];
    const sel = instrument === part;
    const notes = layerNotes(L, part) ?? [];
    const listen = sel ? listening[part] : [];
    const invite = part === 'bass' && step === 'add-bass';
    const chopBand = part === 'melody' && heardFx.chopAt !== null && L.take ? heardFx.chopAt : null;
    const note = flash?.part === part ? flash.text : null;
    return (
      <section
        key={part}
        className={`cr-layer ${part}${sel ? ' sel' : ''}${L.muted ? ' muted' : ''}${listen.length ? ' hearing' : ''}`}
        aria-label={`Your ${NAME[part].toLowerCase()}`}
        onPointerDown={() => !sel && setInstrument(part)}
      >
        <div className="cr-layer-head">
          <button className={`cr-inst${sel ? ' on' : ''}${invite ? ' invite' : ''}`} onClick={() => setInstrument(part)} onPointerDown={noFocus} aria-pressed={sel}>
            <span className="display">{invite ? 'Add a bass' : NAME[part]}</span>
            <kbd>{part === 'melody' ? 'M' : 'B'}</kbd>
          </button>
          {sel && (
            <button
              ref={keepBtn}
              className={`cr-keep${listen.length ? ' ready' : ''}`}
              onClick={keep}
              onPointerDown={noFocus}
              disabled={!listen.length}
              title="Keep the last two bars you played (Enter)"
            >
              Keep
              <kbd>Enter</kbd>
            </button>
          )}
          {sel && L.take && (
            <button className="cr-undo" onClick={undo} onPointerDown={noFocus} title="Remove the last note of the kept phrase (Backspace)">
              Undo
              <kbd>⌫</kbd>
            </button>
          )}
          {note && <span className="cr-flash">{note}</span>}
          <span className="cr-spacer" />
          {sel && L.take && (
            <div className="cr-secondary">
              <button className="cr-mute" onClick={() => toggleMute(part)} onPointerDown={noFocus} aria-pressed={!L.muted} title="Play or mute (X)">
                {L.muted ? 'Muted' : 'On'}
              </button>
              <button className="cr-timing" onClick={() => chooseVersion(part, L.version === 'polished' ? 'original' : 'polished')} onPointerDown={noFocus} title="Shaped or exactly as played (P)">
                {L.version === 'polished' ? 'Shaped' : 'As played'}
              </button>
            </div>
          )}
        </div>
        <div className="cr-lane">
          <div className="cr-inner">
            <div className="cr-grid" aria-hidden>
              {Array.from({ length: TAKE_BARS * 4 }, (_, b) => (
                <span key={b} className={b % 4 === 0 ? 'bar' : ''} style={{ left: `${(b / (TAKE_BARS * 4)) * 100}%` }} />
              ))}
            </div>
            {chopBand !== null && <div className="cr-chopband" style={{ left: `${(chopBand / STEPS) * 100}%`, width: `${(CHOP_LEN / STEPS) * 100}%` }} aria-hidden />}
            {notes.map((n, i) => (
              <span
                key={`${L.version}${i}`}
                ref={(el) => {
                  laneDots.current[part][i] = el;
                }}
                className="cr-note"
                style={{ ...dot(n), '--i': n.pad } as CSSProperties}
              />
            ))}
            {listen.map((n, i) => (
              <span key={`l${i}`} className="cr-note listen" style={dot(n)} aria-hidden />
            ))}
            <div
              ref={(el) => {
                heads.current[part] = el;
              }}
              className="cr-head"
              aria-hidden
            />
          </div>
          {!L.take && !listen.length && <div className="cr-empty">{sel ? 'play, and what you play appears here' : `your ${NAME[part].toLowerCase()}`}</div>}
        </div>
      </section>
    );
  };

  return (
    <div className={`rt cr is-open inst-${instrument}${step === 'song' ? ' performing' : ''}`}>
      <div className="cr-top">
        <div className="cr-brand display">Spellbound</div>
        <div className="cr-top-right">
          <div className="cr-sound" role="group" aria-label="Sound (V)" title="Compare the sound of your takes (V)">
            <span className="cr-sub">Sound</span>
            <button className={sound === 'current' ? 'on' : ''} onClick={() => sound !== 'current' && toggleSound()} onPointerDown={noFocus} disabled={!!d}>
              Before
            </button>
            <button className={sound === 'new' ? 'on' : ''} onClick={() => sound !== 'new' && toggleSound()} onPointerDown={noFocus} disabled={!!d}>
              New
            </button>
            <kbd>V</kbd>
          </div>
          <button className="cr-close" onClick={close} onPointerDown={noFocus} title="Close (Esc)">
            Close
          </button>
        </div>
      </div>

      <main className="cr-main">
        <div className="cr-status display" aria-live="polite">
          {status}
        </div>

        <div className="cr-layers wide">{PARTS.map(lane)}</div>

        {any && (
          <div className={`cr-perform${step === 'song' ? ' primary' : ''}`}>
            <button {...holdProps('chop')}>
              <span className="display">Chop</span>
              <kbd>hold Q</kbd>
            </button>
            <button className={`cr-rise${d ? ' rising' : ''}`} onClick={rise} onPointerDown={noFocus} disabled={!!d}>
              <span className="display">{d ? (dropLeft <= 4 ? `Drop in ${dropLeft}` : 'Rising…') : 'Rise'}</span>
              {!d && <kbd>Space</kbd>}
            </button>
            <button {...holdProps('bloom')}>
              <span className="display">Bloom</span>
              <kbd>hold E</kbd>
            </button>
          </div>
        )}

        <div className="cr-play">
          <div className="cr-keys" role="group" aria-label={`${NAME[instrument]} notes, low to high`}>
            {NOTE_KEYS.map((key, pad) => (
              <button key={key} {...keyProps(pad)}>
                <span className="cr-key-letter">{key.toUpperCase()}</span>
              </button>
            ))}
          </div>
          <div className="cr-under">
            <span className="cr-now">
              Playing <span className={`display ${instrument}`}>{NAME[instrument]}</span>
            </span>
            {any && (
              <span className="cr-backing">
                <button className={isPending('beat') ? 'joining' : ''} onClick={toggleBeat} onPointerDown={noFocus} disabled={!!d}>
                  Beat · {beat === 'pulse' ? 'Light' : 'Full'} <kbd>1</kbd>
                </button>
                <button className={isPending('chords') ? 'joining' : ''} onClick={cycleChords} onPointerDown={noFocus} disabled={!!d}>
                  Chords · {CHORDS.find((c) => c.id === chords)!.label} <kbd>2</kbd>
                </button>
              </span>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
