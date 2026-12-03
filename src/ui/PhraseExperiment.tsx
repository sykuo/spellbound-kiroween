import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import * as Tone from 'tone';
import { Engine } from '../audio/engine';
import { hybridDark, phrase, type PhraseLoop } from '../audio/sets/hybrid-dark';
import { HEARTBEATS, LOOP_BARS, LOOP_STEPS, type Heartbeat } from '../audio/sets/hybrid-dark/foundation';
import { EARLY_TOLERANCE, PADS, captureNotes, polish, type PhraseNote } from '../audio/sets/hybrid-dark/phrase';
import type { MusicalState } from '../audio/state';

const SET = hybridDark;
const KEYS = ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k'];
const GLYPHS = ['ᚠ', 'ᚢ', 'ᚦ', 'ᚨ', 'ᚱ', 'ᚲ', 'ᚷ', 'ᚹ'];

type Mode = 'free' | 'countIn' | 'recording' | 'looping';
interface Take {
  original: PhraseNote[];
  polished: PhraseNote[];
  startBar: number;
}
interface Recording {
  windowStart: number; // audio time the take begins (after the count-in)
  windowEnd: number;
  startTicks: number;
  raw: PhraseNote[];
  loop: PhraseLoop; // filled live, so the loop can begin the instant recording ends
  previous: PhraseLoop | null;
}
/** The player's composition: which layers are sounding. */
interface Layers {
  melody: boolean;
  heartbeat: Heartbeat | null; // last chosen rhythm (null = never chosen)
  heartbeatOn: boolean;
  enchant: boolean;
  enchanted: boolean; // has ever been enchanted (shows the layer)
  atmosphere: boolean;
  bass: boolean;
}

/** Output latency: what you hear lags the audio clock by this much. Used to time-stamp presses as heard. */
function outputLatency(): number {
  const raw = Tone.getContext().rawContext as AudioContext;
  return Math.min(0.3, Math.max(0, raw.outputLatency || raw.baseLatency || 0));
}
const heardNow = () => Tone.immediate() - outputLatency();
const stepTicks = () => Tone.getTransport().PPQ / 4;
const ENERGY_WORDS = ['silent', 'hushed', 'stirring', 'growing', 'alive', 'blazing', 'blazing'];

/**
 * Guided loop experiment: play the runes, capture a 4-bar melody, then grow it into a layered
 * loop. One key and one 4-bar harmonic foundation keep everything cohesive; the melody is always
 * what the player played (timing gently tightened, on-beat clashes softened by a semitone).
 */
export function PhraseExperiment() {
  const engine = useRef<Engine>();
  const rec = useRef<Recording | null>(null);
  const currentLoop = useRef<PhraseLoop | null>(null);
  const pending = useRef(new Map<string, number>());
  const padRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [phase, setPhase] = useState<'closed' | 'opening' | 'open' | 'error'>('closed');
  const [err, setErr] = useState('');
  const [live, setLive] = useState<MusicalState>();
  const [mode, setMode] = useState<Mode>('free');
  const [take, setTake] = useState<Take | null>(null);
  const [version, setVersion] = useState<'original' | 'polished'>('polished');
  const [empty, setEmpty] = useState(false);
  const [lit, setLit] = useState(-1); // index of the looped note sounding now
  const [rawPreview, setRawPreview] = useState<PhraseNote[]>([]);
  const [layers, setLayers] = useState<Layers>({
    melody: true, heartbeat: null, heartbeatOn: false, enchant: false, enchanted: false, atmosphere: true, bass: false,
  });
  const [, setTick] = useState(0);

  useEffect(() => () => engine.current?.dispose(), []);

  const flash = (pad: number) => {
    const el = padRefs.current[pad];
    if (!el) return;
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  };

  // Display ticker + end-of-recording detection.
  useEffect(() => {
    if (phase !== 'open') return;
    const id = setInterval(() => {
      const r = rec.current;
      if (r) {
        const t = heardNow();
        if (t >= r.windowEnd + 0.05) finishRecording();
        else if (t >= r.windowStart) setMode((m) => (m === 'recording' ? m : 'recording'));
      }
      setTick((x) => x + 1);
    }, 50);
    return () => clearInterval(id);
  });

  useEffect(() => {
    if (phase !== 'open') return;
    const off = phrase.onPlay((i) => {
      setLit(i);
      const n = currentLoop.current?.notes[i];
      if (n) flash(n.pad);
    });
    return () => {
      off();
    };
  }, [phase]);

  // Computer keyboard: A S D F G H J K play the runes (low to high).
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

  async function open() {
    setPhase('opening');
    try {
      const e = new Engine(SET);
      engine.current = e;
      await e.start(['atmosphere', 'melody']); // first await is Tone.start(), inside the click
      const now = Tone.now();
      phrase.enable(true, now);
      phrase.setFoundation(true, now);
      e.setParam('energy', '1');
      setLive(e.getState());
      setPhase('open');
    } catch (x) {
      setErr(String(x));
      setPhase('error');
    }
  }

  const refresh = () => setLive(engine.current!.getState());
  const nextBar = () => engine.current!.nextBoundary(1);
  const isPending = (k: string) => (pending.current.get(k) ?? 0) > Tone.now();
  const markPending = (k: string, t: number) => pending.current.set(k, t);

  /** A rune press: sound now; if recording, remember exactly when it was heard. */
  function hit(pad: number) {
    phrase.play(pad);
    flash(pad);
    const r = rec.current;
    if (!r) return;
    const step = (Tone.getTransport().getTicksAtTime(heardNow()) - r.startTicks) / stepTicks();
    if (step < -EARLY_TOLERANCE || step >= LOOP_STEPS) return;
    r.raw.push({ pad, step });
    const captured = captureNotes(r.raw, LOOP_STEPS);
    // The loop reads this live, so playback starts right on time, already tightened.
    r.loop.notes = polish(captured, LOOP_STEPS);
    setRawPreview(captured);
  }

  function record() {
    const e = engine.current!;
    const bar = e.barSeconds;
    const start = nextBar(); // count-in bar
    for (let k = 0; k < 4; k++) phrase.click(start + (k * bar) / 4, k === 0);
    const windowStart = start + bar;
    const windowEnd = windowStart + LOOP_BARS * bar;
    const startTicks = Tone.getTransport().getTicksAtTime(windowStart);
    const loop: PhraseLoop = { notes: [], startBar: Math.round(startTicks / (Tone.getTransport().PPQ * 4)), bars: LOOP_BARS };
    // The old melody keeps playing through the count-in, then steps aside for the new take.
    phrase.setLoop(null, windowStart);
    phrase.setLoop(loop, windowEnd);
    rec.current = { windowStart, windowEnd, startTicks, raw: [], loop, previous: layers.melody ? currentLoop.current : null };
    setRawPreview([]);
    setEmpty(false);
    setLit(-1);
    setMode('countIn');
  }

  function finishRecording() {
    const r = rec.current!;
    rec.current = null;
    const original = captureNotes(r.raw, LOOP_STEPS);
    if (!original.length) {
      phrase.setLoop(r.previous, nextBar()); // bring back the last melody, if any
      setEmpty(true);
      setMode(take ? 'looping' : 'free');
      return;
    }
    const next: Take = { original, polished: polish(original, LOOP_STEPS), startBar: r.loop.startBar };
    r.loop.notes = next.polished;
    currentLoop.current = r.loop;
    setTake(next);
    setVersion('polished');
    setLayers((l) => ({ ...l, melody: true }));
    setMode('looping');
  }

  function choose(v: 'original' | 'polished') {
    if (!take || v === version) return;
    const loop: PhraseLoop = { notes: v === 'polished' ? take.polished : take.original, startBar: take.startBar, bars: LOOP_BARS };
    currentLoop.current = loop;
    if (layers.melody) phrase.setLoop(loop, nextBar());
    setVersion(v);
  }

  // ── Growing the composition (every change lands on the next bar line) ──
  function toggleMelody() {
    const t = nextBar();
    const on = !layers.melody;
    phrase.setLoop(on ? currentLoop.current : null, t);
    markPending('melody', t);
    setLayers((l) => ({ ...l, melody: on }));
  }
  function chooseHeartbeat(hb: Heartbeat) {
    const e = engine.current!;
    const t = nextBar();
    if (layers.heartbeatOn && layers.heartbeat === hb) {
      phrase.setHeartbeat(null, t);
      e.setActive('percussion', false);
      setLayers((l) => ({ ...l, heartbeatOn: false }));
    } else {
      phrase.setHeartbeat(hb, t);
      if (!layers.heartbeatOn) e.setActive('percussion', true);
      setLayers((l) => ({ ...l, heartbeat: hb, heartbeatOn: true }));
    }
    markPending('heartbeat', t);
  }
  function toggleHeartbeat() {
    if (layers.heartbeat) chooseHeartbeat(layers.heartbeat);
  }
  function toggleEnchant() {
    const t = nextBar();
    const on = !layers.enchant;
    phrase.setEnchant(on, t);
    markPending('enchant', t);
    setLayers((l) => ({ ...l, enchant: on, enchanted: l.enchanted || on }));
  }
  function toggleRole(role: 'atmosphere' | 'bass') {
    const on = !layers[role];
    engine.current!.setActive(role, on);
    markPending(role, nextBar());
    setLayers((l) => ({ ...l, [role]: on }));
  }

  const back = window.location.pathname;
  if (phase !== 'open' || !live) {
    return (
      <main className="closed">
        <p className="badge">Experiment</p>
        <h1>Play, capture, grow</h1>
        <p>Play the runes, catch a melody of your own, and grow it into music.</p>
        <button className="primary big" onClick={open} disabled={phase === 'opening'}>
          {phase === 'opening' ? 'Tuning the harp…' : 'Begin'}
        </button>
        <p>
          <a href={back}>← Back to the grimoire</a>
        </p>
        {phase === 'error' && <pre className="error">{err}</pre>}
      </main>
    );
  }

  // ── Derived display state ──
  const e = engine.current!;
  const bar = e.barSeconds;
  const t = heardNow();
  const r = rec.current;
  const heardStep = Tone.getTransport().getTicksAtTime(t) / stepTicks();
  const shown: PhraseNote[] = r ? rawPreview : take ? (version === 'polished' ? take.polished : take.original) : [];
  let playhead: number | null = null;
  if (r && t >= r.windowStart) playhead = Math.min(LOOP_STEPS, (t - r.windowStart) / (bar / 16));
  else if (!r && take && layers.melody) playhead = (((heardStep - take.startBar * 16) % LOOP_STEPS) + LOOP_STEPS) % LOOP_STEPS;
  const beatsLeft = r && t < r.windowStart ? Math.max(1, Math.ceil((r.windowStart - t) / (bar / 4))) : 0;
  const busy = !!r;

  const statusText = (() => {
    if (mode === 'countIn') return beatsLeft > 4 ? 'Get ready…' : `Get ready… ${beatsLeft}`;
    if (mode === 'recording') return `Recording: play your melody now. ${LOOP_BARS} bars, then it loops.`;
    if (empty) return "We didn't hear any notes. Press Record and play after the count of four.";
    if (take) return 'Your melody is looping. Keep playing over it any time.';
    return 'Play the runes with keys A S D F G H J K, or tap them. Find a few notes you like, then press Record.';
  })();

  // The next creative opportunity: one line, two invitations, never a fixed path.
  const triedBeat = layers.heartbeat !== null;
  const triedEnchant = layers.enchanted;
  const invitation = !triedBeat && !triedEnchant
    ? { title: 'Your melody has taken shape.', line: 'What will it become?' }
    : triedBeat && !triedEnchant
      ? { title: 'Now it has a pulse.', line: 'Enchant your melody and hear it sing in harmony.' }
      : !triedBeat && triedEnchant
        ? { title: 'Now it sings in harmony.', line: 'Give it a heartbeat and feel it move.' }
        : { title: 'Your composition is alive.', line: 'Silence a layer and bring it back. Hear the music fall and rise.' };

  const audible = [
    take && layers.melody,
    layers.heartbeatOn,
    take && layers.melody && layers.enchant,
    layers.atmosphere,
    layers.bass,
  ].filter(Boolean).length + (layers.heartbeatOn && layers.heartbeat === 'racing' ? 1 : 0);

  const layerButton = (key: string, label: string, on: boolean, onClick: () => void, note?: string) => (
    <button key={key} className={on ? 'on' : ''} aria-pressed={on} onClick={onClick} disabled={busy}>
      {label}
      {isPending(key) ? ' …' : ''}
      {note && <small> {note}</small>}
    </button>
  );

  return (
    <main className="phrase-exp">
      <header>
        <p className="badge">Experiment</p>
        <h1>Play, capture, grow</h1>
      </header>

      <p className={`phrase-status ${mode}`} role="status" aria-live="polite">
        {mode === 'recording' && <span className="rec-dot" aria-hidden="true" />} {statusText}
      </p>

      <div className="pads" role="group" aria-label="Harp runes, low to high">
        {Array.from({ length: PADS }, (_, p) => (
          <button
            key={p}
            ref={(el) => {
              padRefs.current[p] = el;
            }}
            className="pad"
            style={{ ['--h' as string]: String(p / (PADS - 1)) }}
            aria-label={`Rune ${p + 1} of ${PADS} (key ${KEYS[p].toUpperCase()})`}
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
              {GLYPHS[p]}
            </span>
            <span className="pad-key" aria-hidden="true">
              {KEYS[p].toUpperCase()}
            </span>
          </button>
        ))}
      </div>

      <section className="phrase-view" aria-label="Your melody">
        <svg viewBox={`0 0 640 ${PADS * 14 + 8}`} preserveAspectRatio="none" role="img"
          aria-label={shown.length ? `Your melody: ${shown.length} notes over ${LOOP_BARS} bars` : 'No melody recorded yet'}>
          {Array.from({ length: LOOP_BARS * 4 + 1 }, (_, b) => (
            <line key={b} x1={(b / (LOOP_BARS * 4)) * 640} x2={(b / (LOOP_BARS * 4)) * 640} y1={0} y2={PADS * 14 + 8}
              stroke={b % 4 === 0 ? '#5a4a7a' : '#2a2238'} strokeWidth={b % 4 === 0 ? 2 : 1} />
          ))}
          {version === 'polished' && !r && take?.original.map((n, i) => (
            <circle key={`o${i}`} cx={(n.step / LOOP_STEPS) * 640} cy={(PADS - 1 - n.pad) * 14 + 11} r={4} fill="none" stroke="#6b5a8e" />
          ))}
          {shown.map((n, i) => (
            <circle key={i} cx={(n.step / LOOP_STEPS) * 640} cy={(PADS - 1 - n.pad) * 14 + 11} r={lit === i && !r ? 7 : 5}
              fill={lit === i && !r ? '#fff' : '#c79bff'} />
          ))}
          {playhead !== null && (
            <line x1={(playhead / LOOP_STEPS) * 640} x2={(playhead / LOOP_STEPS) * 640} y1={0} y2={PADS * 14 + 8}
              stroke={r ? '#ff6b6b' : '#e7c9ff'} strokeWidth={2} />
          )}
        </svg>
        {take && !r && (
          <div className="choice-row" role="group" aria-label="Timing">
            <span className="choice-label">Timing</span>
            <button className={version === 'polished' ? 'on' : ''} aria-pressed={version === 'polished'} onClick={() => choose('polished')}>
              Tightened
            </button>
            <button className={version === 'original' ? 'on' : ''} aria-pressed={version === 'original'} onClick={() => choose('original')}>
              As played
            </button>
            <span className="hint">
              {version === 'polished' ? 'Your notes, nudged toward the beat. Hollow circles show where you played them.' : 'Exactly as you played it.'}
            </span>
          </div>
        )}
      </section>

      <div className="perform-bar">
        <button className="primary record" onClick={record} disabled={busy}>
          ● {take ? 'Record a new melody' : 'Record'}
        </button>
        {take && !r && <span className="hint">Your other layers keep playing while you record.</span>}
      </div>

      {take && (
        <section className="grow" aria-label="Grow your melody">
          <h2>{invitation.title}</h2>
          <p className="hint">{invitation.line}</p>
          <div className="invitations">
            <div className={`invite${!triedBeat ? ' fresh' : ''}`}>
              <h3>Give it a heartbeat</h3>
              <p className="hint">A rhythm beneath your melody. Try one; it joins on the next beat. Tap it again to take it away.</p>
              <div className="choice-row" role="group" aria-label="Heartbeat">
                {HEARTBEATS.map((h) => {
                  const on = layers.heartbeatOn && layers.heartbeat === h.id;
                  return (
                    <button key={h.id} className={on ? 'on' : ''} aria-pressed={on} onClick={() => chooseHeartbeat(h.id)} disabled={busy}>
                      {h.label}
                      {on && isPending('heartbeat') ? ' …' : ''}
                      <small> {h.hint}</small>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className={`invite${!triedEnchant ? ' fresh' : ''}`}>
              <h3>Enchant your melody</h3>
              <p className="hint">A softer voice sings beneath yours, shaped note by note from what you played.</p>
              <button className={layers.enchant ? 'on' : ''} aria-pressed={layers.enchant} onClick={toggleEnchant} disabled={busy || !layers.melody}>
                {layers.enchant ? 'Enchanted' : 'Enchant'}
                {isPending('enchant') ? ' …' : ''}
              </button>
              {!layers.melody && <span className="hint"> Bring your melody back to enchant it.</span>}
            </div>
          </div>

          <h3>Your composition</h3>
          <div className="choice-row" role="group" aria-label="Layers">
            {layerButton('melody', 'Your melody', layers.melody, toggleMelody)}
            {layers.heartbeat && layerButton('heartbeat', 'Heartbeat', layers.heartbeatOn, toggleHeartbeat)}
            {layers.enchanted && layerButton('enchant', 'Harmony', layers.enchant, toggleEnchant)}
            {layerButton('atmosphere', 'Atmosphere', layers.atmosphere, () => toggleRole('atmosphere'))}
            {layerButton('bass', 'Deep bass', layers.bass, () => toggleRole('bass'))}
          </div>
          <p className="energy-meter" aria-live="polite">
            <span aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} className={i < audible ? 'dot on' : 'dot'} />
              ))}
            </span>{' '}
            The music feels <b>{ENERGY_WORDS[audible]}</b>.
          </p>
          <details className="finetune">
            <summary>Spells on your melody</summary>
            <label className="spell">
              <span><b>Veil</b> <small>darker, softer</small></span>
              <input type="range" min={0} max={1} step={0.01} value={live.layers.melody.veil}
                onChange={(ev) => { e.setVeil('melody', +ev.target.value); refresh(); }} />
            </label>
            <label className="spell">
              <span><b>Echo</b> <small>repeats that trail away</small></span>
              <input type="range" min={0} max={1} step={0.01} value={live.layers.melody.echo}
                onChange={(ev) => { e.setEcho('melody', +ev.target.value); refresh(); }} />
            </label>
          </details>
        </section>
      )}

      <p>
        <a href={back}>← Back to the grimoire</a> · <a href={`${back}?runes`}>Rune melody experiment</a>
      </p>
      {SET.credit && <p className="credit">{SET.credit}</p>}
    </main>
  );
}
