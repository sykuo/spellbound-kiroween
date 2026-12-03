import type { RefObject } from 'react';
import type { LayerRole, LoopSet } from '../audio/layer';
import type { MusicalState } from '../audio/state';
import { ROLE_NAME, SIGIL_ORDER } from './words';

export interface ComposeProps {
  set: LoopSet;
  live: MusicalState;
  isPending: (key: string) => boolean;
  /** Beats until the next queued change lands, or null if nothing is queued. */
  countdown: number | null;
  selected: LayerRole;
  sigilRefs: RefObject<Partial<Record<LayerRole, HTMLDivElement | null>>>;
  onSelect(role: LayerRole): void;
  onToggle(role: LayerRole): void;
  onParam(id: string, value: string): void;
  onStyle(role: LayerRole, id: string): void;
  onVeil(role: LayerRole, v: number): void;
  onEcho(role: LayerRole, v: number): void;
  onVolume(role: LayerRole, v: number): void;
  onMute(role: LayerRole, muted: boolean): void;
}

/** The live spell circle: summon layers, set Mood and Energy, shape the selected layer. */
export function Compose(p: ComposeProps) {
  const sel = p.live.layers[p.selected];
  const styles = p.set.layers[p.selected];
  const selName = ROLE_NAME[p.selected];

  return (
    <section className="circle" aria-labelledby="circle-title">
      <h2 id="circle-title">The spell circle</h2>

      <div className="sigils">
        {SIGIL_ORDER.map((role) => {
          const l = p.live.layers[role];
          const pending = p.isPending(`layer:${role}`);
          const status = pending ? (l.active ? 'Joining…' : 'Leaving…') : l.active ? 'Playing' : 'Asleep';
          return (
            <div
              key={role}
              ref={(el) => {
                p.sigilRefs.current![role] = el;
              }}
              className={`sigil${l.active ? ' awake' : ''}${pending ? ' pending' : ''}${p.selected === role ? ' selected' : ''}`}
            >
              <button
                className="sigil-face"
                aria-pressed={p.selected === role}
                aria-label={`${ROLE_NAME[role]}: ${status}. Select to shape it.`}
                onClick={() => p.onSelect(role)}
              >
                <span className="sigil-glyph" aria-hidden="true">
                  ✦
                </span>
                <span className="sigil-name">{ROLE_NAME[role]}</span>
                <span className="sigil-status">{status}</span>
              </button>
              <button className={l.active ? '' : 'summon'} onClick={() => p.onToggle(role)}>
                {l.active ? 'Banish' : 'Summon'}
              </button>
            </div>
          );
        })}
      </div>

      {(p.set.params ?? []).map((param) => (
        <div className="choice-row" key={param.id} role="group" aria-label={param.label}>
          <span className="choice-label">{param.label}</span>
          {param.options.map((o) => {
            const chosen = p.live.params[param.id] === o.id;
            return (
              <button key={o.id} className={chosen ? 'on' : ''} aria-pressed={chosen} onClick={() => p.onParam(param.id, o.id)}>
                {o.label}
                {chosen && p.isPending(`param:${param.id}`) ? ' …' : ''}
              </button>
            );
          })}
        </div>
      ))}

      <div className="shaping" aria-label={`Shaping ${selName}`}>
        <h3>Shaping: {selName}</h3>
        {!sel.active && <p className="hint">{selName} is asleep. Summon it to hear your spells.</p>}
        {styles.length > 1 && (
          <div className="choice-row" role="group" aria-label={`${selName} style`}>
            <span className="choice-label">Style</span>
            {styles.map((v) => {
              const chosen = sel.variant === v.id;
              return (
                <button key={v.id} className={chosen ? 'on' : ''} aria-pressed={chosen} onClick={() => p.onStyle(p.selected, v.id)}>
                  {v.label}
                  {chosen && p.isPending(`style:${p.selected}`) ? ' …' : ''}
                </button>
              );
            })}
          </div>
        )}
        <label className="spell">
          <span>
            <b>Veil</b> <small>darker, softer</small>
          </span>
          <input type="range" min={0} max={1} step={0.01} value={sel.veil} onChange={(e) => p.onVeil(p.selected, +e.target.value)} />
        </label>
        <label className="spell">
          <span>
            <b>Echo</b> <small>repeats that trail away</small>
          </span>
          <input type="range" min={0} max={1} step={0.01} value={sel.echo} onChange={(e) => p.onEcho(p.selected, +e.target.value)} />
        </label>
        <details className="finetune">
          <summary>Fine-tune</summary>
          <label className="spell">
            <span>Volume</span>
            <input type="range" min={0} max={1} step={0.01} value={sel.volume} onChange={(e) => p.onVolume(p.selected, +e.target.value)} />
          </label>
          <label>
            <input type="checkbox" checked={sel.muted} onChange={(e) => p.onMute(p.selected, e.target.checked)} /> Mute {selName}
          </label>
          <p className="hint">Veil is a low-pass filter. Echo is a tempo-synced delay. Changes join the music on the beat.</p>
        </details>
      </div>

      <div className="soon" aria-hidden="true">
        {p.countdown !== null ? (
          <>
            Changing soon{' '}
            {Array.from({ length: Math.max(p.countdown, 4) }, (_, i) => (
              <span key={i} className={i < p.countdown! ? 'dot on' : 'dot'} />
            ))}
          </>
        ) : (
          <span className="quiet">Everything you hear is in place.</span>
        )}
      </div>
    </section>
  );
}
