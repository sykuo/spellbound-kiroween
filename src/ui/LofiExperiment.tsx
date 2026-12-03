import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import * as Tone from 'tone';
import { Engine } from '../audio/engine';
import type { LayerRole } from '../audio/layer';
import { lofi, lofiSet, type Part } from '../audio/sets/lofi';
import { PHRASE_BARS, PHRASE_STEPS, captureNotes, snapToSixteenth, withDurations, type PhraseNote } from '../audio/sets/lofi/phrase16';
import { BuildDrop } from '../audio/sets/lofi/spell';
import { nextPhraseDownbeat } from '../audio/sets/lofi/timing';
import type { MusicalState } from '../audio/state';
import { Rune } from './Rune';

const KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k'];
const LAYERS: { role: LayerRole; name: string; hint: string }[] = [
  { role: 'melody', name: 'Guitar', hint: 'your instrument' },
  { role: 'atmosphere', name: 'Haze', hint: 'soft chords' },
  { role: 'bass', name: 'Bass', hint: 'warm low notes' },
  { role: 'percussion', name: 'Drums', hint: 'a lazy beat' },
];
const nameOf = (r: LayerRole) => LAYERS.find((l) => l.role === r)!.name;

type Mode = 'free' | 'countIn' | 'recording';
interface Take {
  original: PhraseNote[];
  tightened: PhraseNote[];
  startBar: number;
}
interface Recording {
  windowStart: number;
  windowEnd: number;
  startTicks: number;
  raw: PhraseNote[];
  part: Part; // filled live so the loop can begin the instant the take ends
  previous: Part | null;
}

/** What you hear lags the audio clock by the output latency; presses are time-stamped as heard. */
function heardNow() {
  const raw = Tone.getContext().rawContext as AudioContext;
  return Tone.immediate() - Math.min(0.3, Math.max(0, raw.outputLatency || raw.baseLatency || 0));
}
const ticksPerStep = () => Tone.getTransport().PPQ / 4;

/**
 * Lo-fi spell slice (experiment): play scale-locked guitar, record or pick a phrase, layer the
 * backing in and out, and cast Build and Drop. The rune shows every instrument's real sound.
 */
export function LofiExperiment() {
  const engine = useRef<Engine>();
  const spell = useRef<BuildDrop>();
  const rec = useRef<Recording | null>(null);
  const currentPart = useRef<Part | null>(null);
  const pending = useRef(new Map<string, number>());
  const padRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open' | 'error'>('closed');
  const [err, setErr] = useState('');
  const [live, setLive] = useState<MusicalState>();
  const [mode, setMode] = useState<Mode>('free');
  const [take, setTake] = useState<Take | null>(null);
  const [version, setVersion] = useState<'tightened' | 'played'>('tightened');
  const [playing, setPlaying] = useState<string | null>(null); // what the guitar loop is
  const [message, setMessage] = useState('');
  const [chosen, setChosen] = useState<Set<LayerRole>>(new Set(['atmosphere', 'bass', 'percussion']));
  const [, setTick] = useState(0);

  useEffect(
    () => () => {
      spell.current?.dispose();
      engine.current?.dispose();
    },
    [],
  );

  const flash = (pad: number) => {
    const el = padRefs.current[pad];
    if (!el) return;
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  };

  // UI ticker (display only): pending markers, end of a take, the drop countdown.
  useEffect(() => {
    if (phase !== 'open') return;
    const id = setInterval(() => {
      const r = rec.current;
      if (r) {
        const t = heardNow();
        if (t >= r.windowEnd + 0.05) finishRecording();
        else if (t >= r.windowStart) setMode((m) => (m === 'recording' ? m : 'recording'));
      }
      setLive(engine.current!.getState());
      setTick((x) => x + 1);
    }, 50);
    return () => clearInterval(id);
  });

  useEffect(() => (phase === 'open' ? lofi.onNote(flash) : undefined), [phase]);

  // Computer keyboard: A S D F G H J K, low to high.
  useEffect(() => {
    if (phase !== 'open') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const pad = KEYS.indexOf(e.key.toLowerCase());
      if (pad < 0) return;
      e.preventDefault();
      hit(pad);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function begin() {
    setPhase('opening');
    try {
      const e = new Engine(lofiSet);
      engine.current = e;
      await e.start(['melody']); // first await is Tone.start(), inside the click; guitar starts alone
      spell.current = new BuildDrop(e, lofi.fx, lofi.emitDrop);
      setLive(e.getState());
      setPhase('open');
    } catch (x) {
      setErr(String(x));
      setPhase('error');
    }
  }

  const nextBar = () => engine.current!.nextBoundary(1);
  const isPending = (k: string) => (pending.current.get(k) ?? 0) > Tone.now();

  function hit(pad: number) {
    lofi.play(pad);
    flash(pad);
    const r = rec.current;
    if (!r) return;
    const step = (Tone.getTransport().getTicksAtTime(heardNow()) - r.startTicks) / ticksPerStep();
    if (step < -1 || step >= PHRASE_STEPS) return;
    r.raw.push({ pad, step });
    r.part.notes = withDurations(snapToSixteenth(captureNotes(r.raw, PHRASE_STEPS)));
  }

  function record() {
    const e = engine.current!;
    const bar = e.barSeconds;
    const start = nextBar(); // the count-in bar
    for (let k = 0; k < 4; k++) lofi.click(start + (k * bar) / 4, k === 0);
    const windowStart = start + bar;
    const windowEnd = windowStart + PHRASE_BARS * bar;
    const tr = Tone.getTransport();
    const startTicks = tr.getTicksAtTime(windowStart);
    const part: Part = { notes: [], startBar: Math.round(startTicks / (tr.PPQ * 4)) };
    lofi.setPart(null, windowStart);
    lofi.setPart(part, windowEnd);
    rec.current = { windowStart, windowEnd, startTicks, raw: [], part, previous: currentPart.current };
    setMessage('');
    setMode('countIn');
  }

  function finishRecording() {
    const r = rec.current!;
    rec.current = null;
    setMode('free');
    const original = captureNotes(r.raw, PHRASE_STEPS);
    if (!original.length) {
      lofi.setPart(r.previous, nextBar());
      setMessage("We didn't hear any notes. Press Record and play after the four clicks.");
      return;
    }
    const t: Take = { original, tightened: snapToSixteenth(original), startBar: r.part.startBar };
    r.part.notes = withDurations(t.tightened);
    currentPart.current = r.part;
    setTake(t);
    setVersion('tightened');
    setPlaying('your melody');
  }

  function chooseVersion(v: 'tightened' | 'played') {
    if (!take || v === version) return;
    const part: Part = { notes: withDurations(v === 'tightened' ? take.tightened : take.original), startBar: take.startBar };
    if (playing === 'your melody') lofi.setPart(part, nextBar());
    currentPart.current = part;
    setVersion(v);
  }

  /** A ready-made phrase starts on the next phrase downbeat, so it lines up with the chords it was written for. */
  function startPremade(id: string) {
    const p = lofi.premade.find((x) => x.id === id)!;
    const ref = Tone.now() + 0.12;
    const tr = Tone.getTransport();
    const nowBar = tr.getTicksAtTime(ref) / (tr.PPQ * 4);
    const db = nextPhraseDownbeat(nowBar);
    const at = ref + (db - nowBar) * engine.current!.barSeconds;
    const part: Part = { notes: withDurations(p.notes), startBar: db };
    lofi.setPart(part, at);
    currentPart.current = part;
    pending.current.set('part', at);
    setPlaying(p.label);
  }

  function silenceLoop() {
    lofi.setPart(null, nextBar());
    setPlaying(null);
  }
  function playMine() {
    if (!take) return;
    const part: Part = { notes: withDurations(version === 'tightened' ? take.tightened : take.original), startBar: take.startBar };
    const t = nextBar();
    lofi.setPart(part, t);
    currentPart.current = part;
    pending.current.set('part', t);
    setPlaying('your melody');
  }

  function toggleLayer(role: LayerRole) {
    const e = engine.current!;
    const on = !e.getState().layers[role].active;
    const wait = e.setActive(role, on);
    pending.current.set(`layer:${role}`, Tone.now() + wait);
  }

  function cast() {
    const s = spell.current!;
    const out = LAYERS.map((l) => l.role).filter((r) => chosen.has(r) && !live!.layers[r].active);
    if (!s.cast(out)) setMessage('A drop is already on its way.');
    else setMessage('');
  }

  const back = window.location.pathname;
  if (phase !== 'open' || !live) {
    return (
      <main className="closed">
        <p className="badge">Experiment</p>
        <h1>Lo-fi spell</h1>
        <p>Play a warm guitar, bring in the haze, bass and drums, and cast a spell that builds and drops.</p>
        <button className="primary big" onClick={begin} disabled={phase === 'opening'}>
          {phase === 'opening' ? 'Warming up…' : 'Begin'}
        </button>
        <p className="hint">Headphones recommended.</p>
        <p>
          <a href={back}>← Back to the grimoire</a>
        </p>
        {phase === 'error' && <pre className="error">{err}</pre>}
      </main>
    );
  }

  // ── Display state ──
  const e = engine.current!;
  const now = Tone.now();
  const r = rec.current;
  const bar = e.barSeconds;
  const t = heardNow();
  const beatsLeft = r && t < r.windowStart ? Math.max(1, Math.ceil((r.windowStart - t) / (bar / 4))) : 0;
  const recLeft = r && t >= r.windowStart ? Math.max(0, Math.ceil(r.windowEnd - t)) : 0;
  const drop = spell.current?.pending() ?? null;
  const guitarOn = live.layers.melody.active;
  const outRoles = LAYERS.map((l) => l.role).filter((ro) => !live.layers[ro].active);

  const status = (() => {
    if (mode === 'countIn') return beatsLeft > 4 ? 'Get ready…' : `Get ready… ${beatsLeft}`;
    if (mode === 'recording') return `Recording: play now. ${recLeft} seconds left, then it loops.`;
    if (message) return message;
    if (!guitarOn) return 'The guitar is resting. Bring it back to play.';
    if (playing) return `The guitar is looping ${playing}. Play along, or shape the music below.`;
    return 'Play the guitar with keys A S D F G H J K, or tap the strings. No note is wrong.';
  })();

  return (
    <main className="lofi-exp">
      <header>
        <p className="badge">Experiment</p>
        <h1>Lo-fi spell</h1>
      </header>

      <Rune engine={e} tension={() => spell.current?.tension() ?? 0} />

      <p className={`phrase-status ${mode}`} role="status" aria-live="polite">
        {mode === 'recording' && <span className="rec-dot" aria-hidden="true" />} {status}
      </p>

      <div className={`pads${guitarOn ? '' : ' resting'}`} role="group" aria-label="Guitar strings, low to high">
        {KEYS.map((k, p) => (
          <button
            key={k}
            ref={(el) => {
              padRefs.current[p] = el;
            }}
            className="pad"
            style={{ ['--h' as string]: String(p / 7) }}
            disabled={!guitarOn}
            aria-label={`String ${p + 1} of 8 (key ${k.toUpperCase()})`}
            onPointerDown={(ev: RPointerEvent<HTMLButtonElement>) => {
              ev.preventDefault();
              hit(p);
            }}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                if (!ev.repeat) hit(p);
              }
            }}
          >
            <span className="pad-glyph" aria-hidden="true">
              ⌇
            </span>
            <span className="pad-key" aria-hidden="true">
              {k.toUpperCase()}
            </span>
          </button>
        ))}
      </div>

      <section className="lofi-section" aria-label="Your melody">
        <h2>Your melody</h2>
        <div className="choice-row">
          <button className="primary record" onClick={record} disabled={!!r || !guitarOn}>
            ● {take ? 'Record again' : 'Record'}
          </button>
          {take && !r && (
            <span role="group" aria-label="Timing">
              <button className={version === 'tightened' ? 'on' : ''} aria-pressed={version === 'tightened'} onClick={() => chooseVersion('tightened')}>
                Tightened
              </button>
              <button className={version === 'played' ? 'on' : ''} aria-pressed={version === 'played'} onClick={() => chooseVersion('played')}>
                As played
              </button>
            </span>
          )}
        </div>
        <div className="choice-row" role="group" aria-label="Ready-made phrases">
          <span className="choice-label">Or try</span>
          {lofi.premade.map((p) => (
            <button key={p.id} className={playing === p.label ? 'on' : ''} aria-pressed={playing === p.label} onClick={() => startPremade(p.id)} disabled={!!r}>
              {p.label}
              {playing === p.label && isPending('part') ? ' …' : ''} <small>{p.hint}</small>
            </button>
          ))}
          {take && playing !== 'your melody' && (
            <button onClick={playMine} disabled={!!r}>
              Your melody{isPending('part') && playing === 'your melody' ? ' …' : ''}
            </button>
          )}
          {playing && (
            <button onClick={silenceLoop} disabled={!!r}>
              Stop the loop
            </button>
          )}
        </div>
      </section>

      <section className="lofi-section" aria-label="Layers">
        <h2>The music</h2>
        <div className="choice-row" role="group" aria-label="Layers">
          {LAYERS.map((l) => {
            const on = live.layers[l.role].active;
            const locked = !!drop && drop.chosen.includes(l.role);
            return (
              <button key={l.role} className={on ? 'on' : ''} aria-pressed={on} onClick={() => toggleLayer(l.role)} disabled={locked}>
                {l.name}
                {isPending(`layer:${l.role}`) || locked ? ' …' : ''} <small>{l.hint}</small>
              </button>
            );
          })}
        </div>
        <p className="hint">Each change joins on the next beat of the loop.</p>
      </section>

      <section className="lofi-section lofi-spell" aria-label="Build and Drop">
        <h2>Build and Drop</h2>
        <p className="hint">The music thins out and rises, then everything you choose lands at once.</p>
        {outRoles.length > 0 && (
          <div className="choice-row" role="group" aria-label="Bring in on the drop">
            <span className="choice-label">Bring in</span>
            {outRoles.map((ro) => (
              <button
                key={ro}
                className={chosen.has(ro) ? 'on' : ''}
                aria-pressed={chosen.has(ro)}
                disabled={!!drop}
                onClick={() =>
                  setChosen((c) => {
                    const n = new Set(c);
                    if (n.has(ro)) n.delete(ro);
                    else n.add(ro);
                    return n;
                  })
                }
              >
                {nameOf(ro)}
              </button>
            ))}
          </div>
        )}
        <button className="primary cast" onClick={cast} disabled={!!drop}>
          ✦ Cast Build and Drop
        </button>{' '}
        <span className="lofi-countdown" aria-live="polite">
          {drop
            ? now < drop.buildStartTime
              ? 'Gathering…'
              : `The drop lands in ${Math.max(1, Math.ceil(drop.dropTime - now))} seconds`
            : ''}
        </span>
      </section>

      <p>
        <a href={back}>← Back to the grimoire</a>
      </p>
      <p className="credit">{lofiSet.credit}</p>
    </main>
  );
}
