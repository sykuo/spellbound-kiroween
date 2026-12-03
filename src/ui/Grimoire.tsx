import { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { onActivity } from '../audio/activity';
import { Engine } from '../audio/engine';
import type { LayerRole } from '../audio/layer';
import { Performer, type PerformProgress } from '../audio/performer';
import { hybridDark } from '../audio/sets/hybrid-dark';
import { autoName, cloneState, diffStates, nudge, type MusicalState } from '../audio/state';
import { Compose } from './Compose';
import { MAX_PAGES, Pages, type PageView } from './Pages';
import { PerformBar } from './Perform';
import { ROLE_NAME } from './words';

const SET = hybridDark;

interface Page {
  id: number;
  state: MusicalState;
  customName?: string;
}

type Mode = 'compose' | 'perform' | 'complete';

const optionLabel = (paramId: string, value: string) =>
  SET.params?.find((p) => p.id === paramId)?.options.find((o) => o.id === value)?.label ?? value;

/**
 * Compose → Inscribe → Perform. Orchestrates the engine, the performer and the three UI parts.
 * All musical timing lives in the engine and performer; this component only polls for display.
 */
export function Grimoire() {
  const engine = useRef<Engine>();
  const performer = useRef<Performer>();
  const sigilRefs = useRef<Partial<Record<LayerRole, HTMLDivElement | null>>>({});
  const pending = useRef(new Map<string, { at: number; msg?: string }>());
  const nextId = useRef(1);

  const [phase, setPhase] = useState<'closed' | 'opening' | 'open' | 'error'>('closed');
  const [err, setErr] = useState('');
  const [live, setLive] = useState<MusicalState>();
  const [pages, setPages] = useState<Page[]>([]);
  const [mode, setMode] = useState<Mode>('compose');
  const [selected, setSelected] = useState<LayerRole>('melody');
  const [replacing, setReplacing] = useState(false);
  const [recallPending, setRecallPending] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const [progress, setProgress] = useState<PerformProgress>({ phase: 'done', page: -1, fraction: 0 });
  const [, setTick] = useState(0);

  // Display ticker: expire pending markers (announcing what landed) and follow the performance.
  useEffect(() => {
    if (phase !== 'open') return;
    const id = setInterval(() => {
      const now = Tone.now();
      for (const [k, v] of pending.current) {
        if (now >= v.at) {
          pending.current.delete(k);
          if (v.msg) setAnnounce(v.msg);
          if (k === 'recall') setRecallPending(null);
        }
      }
      if (performer.current?.active) setProgress(performer.current.progress());
      setTick((t) => t + 1);
    }, 100);
    return () => clearInterval(id);
  }, [phase]);

  // Sigils pulse when their layer actually plays a note (display only).
  useEffect(() => {
    if (phase !== 'open') return;
    return onActivity((role) => {
      const el = sigilRefs.current[role];
      if (!el || !engine.current?.audibleNow(role)) return;
      el.classList.remove('pulse');
      void el.offsetWidth; // restart the animation
      el.classList.add('pulse');
    });
  }, [phase]);

  useEffect(() => () => engine.current?.dispose(), []);

  async function open() {
    setPhase('opening');
    try {
      const e = new Engine(SET);
      engine.current = e;
      await e.start(['atmosphere']); // first await inside is Tone.start(), so this runs from the click
      performer.current = new Performer(e);
      setLive(e.getState());
      setAnnounce('The grimoire is open. Atmosphere is playing.');
      setPhase('open');
    } catch (x) {
      setErr(String(x));
      setPhase('error');
    }
  }

  const refresh = () => setLive(engine.current!.getState());
  const markPending = (key: string, wait: number, msg?: string) => pending.current.set(key, { at: Tone.now() + wait, msg });

  /** Any composing action during or after a performance hands the music back to Compose first. */
  function ensureCompose() {
    if (mode === 'compose') return;
    const p = performer.current!;
    const idx = mode === 'perform' ? Math.min(p.currentPage(), pages.length - 1) : pages.length - 1;
    p.returnTo(pages[idx].state);
    setMode('compose');
    setProgress({ phase: 'done', page: -1, fraction: 0 });
    setAnnounce('Back to composing.');
  }

  function act(fn: (e: Engine) => void) {
    ensureCompose();
    fn(engine.current!);
    refresh();
  }

  // ── Compose actions ──
  const toggle = (role: LayerRole) =>
    act((e) => {
      const on = !e.getState().layers[role].active;
      const wait = e.setActive(role, on);
      markPending(`layer:${role}`, wait, `${ROLE_NAME[role]} ${on ? 'joins' : 'leaves'} the music.`);
      if (on) setSelected(role);
    });
  const setParam = (id: string, value: string) =>
    act((e) => {
      const wait = e.setParam(id, value);
      markPending(`param:${id}`, wait, `${optionLabel(id, value)} ${id} takes hold.`);
    });
  const setStyle = (role: LayerRole, id: string) =>
    act((e) => {
      if (e.selectedVariant(role) === id) return;
      const wait = e.setVariant(role, id);
      const label = SET.layers[role].find((v) => v.id === id)?.label ?? id;
      markPending(`style:${role}`, wait, `${ROLE_NAME[role]} plays ${label}.`);
    });

  // ── Pages ──
  function inscribe() {
    if (pages.length >= MAX_PAGES) {
      setReplacing(true);
      return;
    }
    const state = engine.current!.getState(); // the target, including changes still on their way
    setPages((ps) => [...ps, { id: nextId.current++, state }]);
    setAnnounce(`Inscribed page ${pages.length + 1}.`);
  }
  function replace(i: number) {
    const state = engine.current!.getState();
    setPages((ps) => ps.map((p, k) => (k === i ? { id: nextId.current++, state } : p)));
    setReplacing(false);
    setAnnounce(`Page ${i + 1} rewritten.`);
  }
  function recall(i: number) {
    act((e) => {
      const before = e.getState();
      const target = cloneState(pages[i].state);
      const t = e.nextBoundary(2); // mood and layers land together on the next chord change
      e.applyState(target, t, { ramp: 0.4, departFade: 0.5 });
      const d = diffStates(before, target);
      const wait = t - Tone.now();
      [...d.entering, ...d.leaving].forEach((r) => markPending(`layer:${r}`, wait));
      d.changedParams.forEach((id) => markPending(`param:${id}`, wait));
      d.styleChanged.forEach((r) => markPending(`style:${r}`, wait));
      markPending('recall', wait, `Page ${i + 1} returns.`);
      setRecallPending(i);
    });
  }
  const move = (i: number, dir: -1 | 1) =>
    setPages((ps) => {
      const j = i + dir;
      if (j < 0 || j >= ps.length) return ps;
      const next = [...ps];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const remove = (i: number) => setPages((ps) => ps.filter((_, k) => k !== i));
  const rename = (i: number, name: string) =>
    setPages((ps) => ps.map((p, k) => (k === i ? { ...p, customName: name || undefined } : p)));

  // ── Perform ──
  function perform() {
    if (pages.length < 2) return;
    setReplacing(false);
    pending.current.clear();
    performer.current!.start(
      pages.map((p) => cloneState(p.state)),
      () => {
        setMode('complete');
        setProgress({ phase: 'done', page: -1, fraction: 0 });
        setAnnounce('Your performance is complete.');
      },
    );
    setMode('perform');
    setProgress(performer.current!.progress());
    setAnnounce('Your performance begins.');
  }
  function stop() {
    const p = performer.current!;
    const idx = Math.min(p.currentPage(), pages.length - 1);
    p.returnTo(pages[idx].state);
    setMode('compose');
    setProgress({ phase: 'done', page: -1, fraction: 0 });
    refresh();
    setAnnounce(`Stopped. Composing from page ${idx + 1}.`);
  }

  // ── Render ──
  if (phase !== 'open' || !live) {
    return (
      <main className="closed">
        <h1>Spellbound</h1>
        <p>A grimoire of living music. Summon sounds, cast spells, and inscribe the moments of your own piece.</p>
        <p className="hint">Headphones or good speakers recommended.</p>
        <button className="primary big" onClick={open} disabled={phase === 'opening'}>
          {phase === 'opening' ? 'The pages are stirring…' : 'Open the grimoire'}
        </button>
        {phase === 'error' && <pre className="error">{err}</pre>}
        <p className="hint">
          Experiments: <a href={`${window.location.pathname}?runes`}>invent a melody with runes</a> ·{' '}
          <a href={`${window.location.pathname}?phrase`}>play, capture and grow a melody</a>
        </p>
      </main>
    );
  }

  const states = pages.map((p) => p.state);
  const views: PageView[] = pages.map((p, i) => ({ id: p.id, state: p.state, name: p.customName ?? autoName(states, i) }));
  const performing = mode === 'perform';

  const now = Tone.now();
  const lands = [...pending.current.values()].map((v) => v.at).filter((t) => t > now);
  const beat = engine.current!.barSeconds / 4;
  const countdown = lands.length && !performing ? Math.ceil((Math.max(...lands) - now) / beat) : null;

  const activeCount = Object.values(live.layers).filter((l) => l.active).length;
  const guide =
    pages.length === 0
      ? activeCount <= 1
        ? 'Summon a layer to begin your story. Try the Harp.'
        : 'When you like what you hear, inscribe it as your first page.'
      : nudge(states);

  return (
    <main className="grimoire">
      <header>
        <h1>Spellbound</h1>
        <p className="hint">
          Experiments: <a href={`${window.location.pathname}?runes`}>invent a melody with runes</a> ·{' '}
          <a href={`${window.location.pathname}?phrase`}>play, capture and grow a melody</a>
        </p>
        {guide && guide !== dismissed && !performing && (
          <p className="guide">
            {guide}{' '}
            {pages.length > 0 && (
              <button className="link" onClick={() => setDismissed(guide)} aria-label="Dismiss suggestion">
                Dismiss
              </button>
            )}
          </p>
        )}
      </header>

      <div className="spread">
        <Compose
          set={SET}
          live={live}
          isPending={(k) => pending.current.has(k)}
          countdown={countdown}
          selected={selected}
          sigilRefs={sigilRefs}
          onSelect={setSelected}
          onToggle={toggle}
          onParam={setParam}
          onStyle={setStyle}
          onVeil={(r, v) => act((e) => e.setVeil(r, v))}
          onEcho={(r, v) => act((e) => e.setEcho(r, v))}
          onVolume={(r, v) => act((e) => e.setVolume(r, v))}
          onMute={(r, m) => act((e) => e.setMuted(r, m))}
        />

        <section className="book" aria-labelledby="pages-title">
          <h2 id="pages-title">Your pages</h2>
          <Pages
            pages={views}
            moodLabel={(v) => optionLabel('mood', v)}
            energyLabel={(v) => optionLabel('energy', v)}
            playing={performing && progress.phase === 'page' ? progress.page : -1}
            playingFraction={progress.fraction}
            performing={performing}
            replacing={replacing}
            recallPending={recallPending}
            onRecall={recall}
            onMove={move}
            onRemove={remove}
            onRename={rename}
            onReplace={replace}
          />
          <PerformBar
            pageCount={pages.length}
            performing={performing}
            complete={mode === 'complete'}
            progress={progress}
            pageName={(i) => views[i]?.name ?? ''}
            canInscribe={!performing}
            replacing={replacing}
            onInscribe={inscribe}
            onCancelReplace={() => setReplacing(false)}
            onPerform={perform}
            onStop={stop}
          />
        </section>
      </div>

      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      {SET.credit && <p className="credit">{SET.credit}</p>}
    </main>
  );
}
