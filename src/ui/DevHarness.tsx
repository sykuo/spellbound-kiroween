import { useEffect, useRef, useState } from 'react';
import { Engine } from '../audio/engine';
import { ROLES, type LayerRole, type LoopSet } from '../audio/layer';
import { darkFantasySynth } from '../audio/sets/darkfantasy-synth';
import { hybridDark } from '../audio/sets/hybrid-dark';

interface LState {
  active: boolean;
  pending: boolean;
  variant: string;
  variantPending: boolean;
  muted: boolean;
  volume: number;
  veil: number;
  echo: number;
}

const LABEL: Record<LayerRole, string> = {
  atmosphere: 'Atmosphere',
  melody: 'Melody',
  bass: 'Bass',
  percussion: 'Percussion',
};

const SETS: LoopSet[] = [hybridDark, darkFantasySynth];

const fresh = (set: LoopSet, role: LayerRole, active: boolean): LState => ({
  active,
  pending: false,
  variant: set.layers[role][0].id,
  variantPending: false,
  muted: false,
  volume: 0.8,
  veil: 0,
  echo: 0,
});

type Layers = Record<LayerRole, LState>;
type Timer = ReturnType<typeof setTimeout>;

/** Developer-only harness (`?dev`): the original technical table, A/B against the synth set, and cue tests. */
export function DevHarness() {
  const engine = useRef<Engine>();
  const [phase, setPhase] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const [set, setSet] = useState<LoopSet>(hybridDark);
  const [initial, setInitial] = useState<LayerRole>('melody');
  const [layers, setLayers] = useState<Layers>();
  const [params, setParams] = useState<Record<string, { value: string; pending: boolean }>>({});
  const [switching, setSwitching] = useState(false);
  const [pos, setPos] = useState({ bar: 1, beat: 1 });
  const [err, setErr] = useState('');

  useEffect(() => {
    if (phase !== 'playing') return;
    const id = setInterval(() => engine.current && setPos(engine.current.position()), 100);
    return () => clearInterval(id);
  }, [phase]);

  const defaultParams = (s: LoopSet) =>
    Object.fromEntries((s.params ?? []).map((p) => [p.id, { value: p.default, pending: false }]));

  /** Build and start an engine for `s`; carries layer settings over when `carry` is given (A/B). */
  async function launch(s: LoopSet, active: LayerRole[], carry?: Layers) {
    engine.current?.dispose();
    const e = new Engine(s);
    engine.current = e;
    await e.start(active); // first await inside is Tone.start(), so this must run from a click
    const next = Object.fromEntries(ROLES.map((r) => [r, fresh(s, r, active.includes(r))])) as Layers;
    if (carry) {
      for (const r of ROLES) {
        const c = carry[r];
        Object.assign(next[r], { volume: c.volume, muted: c.muted, veil: c.veil, echo: c.echo });
        e.setVolume(r, c.volume);
        e.setMuted(r, c.muted);
        e.setVeil(r, c.veil);
        e.setEcho(r, c.echo);
      }
    }
    setSet(s);
    setLayers(next);
    setParams(defaultParams(s));
  }

  async function start() {
    setPhase('loading');
    try {
      await launch(set, [initial]);
      setPhase('playing');
    } catch (x) {
      setErr(String(x));
      setPhase('error');
    }
  }

  async function switchSet() {
    const other = SETS.find((s) => s !== set)!;
    setSwitching(true);
    try {
      await launch(other, ROLES.filter((r) => layers![r].active), layers);
    } catch (x) {
      setErr(String(x));
      setPhase('error');
    } finally {
      setSwitching(false);
    }
  }

  function patch(role: LayerRole, p: Partial<LState>) {
    setLayers((l) => ({ ...l!, [role]: { ...l![role], ...p } }));
  }

  function toggle(role: LayerRole) {
    const on = !layers![role].active;
    const wait = engine.current!.setActive(role, on);
    patch(role, { active: on, pending: true });
    setTimeout(() => patch(role, { pending: false }), wait * 1000 + 100);
  }

  // UI-only timers for pending markers; the audio changes themselves are scheduled on the Transport.
  const swapTimers = useRef<Partial<Record<LayerRole, Timer>>>({});
  function chooseSound(role: LayerRole, id: string) {
    if (layers![role].variant === id) return;
    const wait = engine.current!.setVariant(role, id);
    patch(role, { variant: id, variantPending: true });
    clearTimeout(swapTimers.current[role]);
    swapTimers.current[role] = setTimeout(() => patch(role, { variantPending: false }), wait * 1000 + 100);
  }

  const paramTimers = useRef<Record<string, Timer>>({});
  function chooseParam(id: string, value: string) {
    if (params[id]?.value === value) return;
    const wait = engine.current!.setParam(id, value);
    setParams((p) => ({ ...p, [id]: { value, pending: true } }));
    clearTimeout(paramTimers.current[id]);
    paramTimers.current[id] = setTimeout(
      () => setParams((p) => ({ ...p, [id]: { ...p[id], pending: false } })),
      wait * 1000 + 100,
    );
  }

  if (phase !== 'playing' || !layers) {
    return (
      <div>
        <h1>Spellbound — developer harness</h1>
        <p>Headphones or decent speakers recommended. You can switch between the two compositions while playing.</p>
        <p>
          Composition:{' '}
          <select value={set.id} onChange={(e) => setSet(SETS.find((s) => s.id === e.target.value)!)}>
            {SETS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>{' '}
          Start with:{' '}
          <select value={initial} onChange={(e) => setInitial(e.target.value as LayerRole)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {LABEL[r]}
              </option>
            ))}
          </select>{' '}
          <button onClick={start} disabled={phase === 'loading'}>
            {phase === 'loading' ? 'Preparing sounds…' : 'Start'}
          </button>
        </p>
        {phase === 'error' && <pre style={{ color: '#f88' }}>{err}</pre>}
      </div>
    );
  }

  const other = SETS.find((s) => s !== set)!;
  const section = set.bars === 16 ? ` · section ${pos.bar <= 8 ? 'A' : 'B'}` : '';

  return (
    <div>
      <h1>Spellbound — sound-quality experiment</h1>
      <p>
        Now playing: <b>{set.label}</b>{' '}
        <button onClick={switchSet} disabled={switching}>
          {switching ? 'Switching…' : `A/B: switch to ${other.label}`}
        </button>
      </p>
      <p>
        Bar <b>{pos.bar}</b> / {set.bars} · beat <b>{pos.beat}</b>
        {section} &nbsp;·&nbsp; Layers join/leave on the next bar. Mood changes on the next chord (2 bars), Energy
        on the next bar.
      </p>

      {(set.params ?? []).map((p) => (
        <div className="row param" key={p.id}>
          <div>{p.label}</div>
          <div className="sounds" role="group" aria-label={p.label}>
            {p.options.map((o) => {
              const chosen = params[p.id]?.value === o.id;
              return (
                <button key={o.id} className={chosen ? 'on' : ''} aria-pressed={chosen} onClick={() => chooseParam(p.id, o.id)}>
                  {o.label}
                  {chosen && params[p.id]?.pending ? ' …' : ''}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="row hdr">
        <div>Layer</div>
        <div>Sound</div>
        <div>In loop</div>
        <div>Volume</div>
        <div>Mute</div>
        <div>Veil (low-pass)</div>
        <div>Echo (delay)</div>
      </div>
      {ROLES.map((r) => {
        const s = layers[r];
        return (
          <div className="row" key={r}>
            <div>{LABEL[r]}</div>
            <div className="sounds" role="group" aria-label={`${LABEL[r]} sound`}>
              {set.layers[r].length === 1 ? (
                <span>{set.layers[r][0].label}</span>
              ) : (
                set.layers[r].map((v) => {
                  const chosen = s.variant === v.id;
                  return (
                    <button key={v.id} className={chosen ? 'on' : ''} aria-pressed={chosen} onClick={() => chooseSound(r, v.id)}>
                      {v.label}
                      {chosen && s.variantPending ? ' …' : ''}
                    </button>
                  );
                })
              )}
            </div>
            <div>
              <button className={s.active ? 'on' : ''} onClick={() => toggle(r)}>
                {s.active ? 'Remove' : 'Add'}
                {s.pending ? ' …' : ''}
              </button>
            </div>
            <input
              type="range" min={0} max={1} step={0.01} value={s.volume} aria-label={`${LABEL[r]} volume`}
              onChange={(e) => { const v = +e.target.value; engine.current!.setVolume(r, v); patch(r, { volume: v }); }}
            />
            <input
              type="checkbox" checked={s.muted} aria-label={`Mute ${LABEL[r]}`}
              onChange={(e) => { engine.current!.setMuted(r, e.target.checked); patch(r, { muted: e.target.checked }); }}
            />
            <input
              type="range" min={0} max={1} step={0.01} value={s.veil} aria-label={`${LABEL[r]} Veil`}
              onChange={(e) => { const v = +e.target.value; engine.current!.setVeil(r, v); patch(r, { veil: v }); }}
            />
            <input
              type="range" min={0} max={1} step={0.01} value={s.echo} aria-label={`${LABEL[r]} Echo`}
              onChange={(e) => { const v = +e.target.value; engine.current!.setEcho(r, v); patch(r, { echo: v }); }}
            />
          </div>
        );
      })}
      <p>
        Dev:{' '}
        <button onClick={() => console.log('[spellbound] target state', engine.current!.getState())}>Log state</button>{' '}
        {set.cue &&
          (['countIn', 'build', 'arrive', 'breakdown', 'end'] as const).map((k) => (
            <button key={k} onClick={() => set.cue!(k, engine.current!.nextBoundary(1))}>
              Cue {k}
            </button>
          ))}
      </p>
      {set.credit && <p className="credit">{set.credit}</p>}
    </div>
  );
}
