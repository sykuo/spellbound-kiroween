import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Engine } from '../audio/engine';
import type { LayerRole, LoopSet } from '../audio/layer';
import { PhrasePlayer, type PhraseStyle } from '../audio/phrase-player';
import { edmFx, edmSet, edmStyle } from '../audio/sets/edm';
import { keysSet, lofiKeysStyle } from '../audio/sets/lofi-keys';
import type { Bank } from '../audio/sets/lofi-keys/phrases';
import type { LofiFx } from '../audio/sets/lofi/fx';
import { BuildDrop } from '../audio/sets/lofi/spell';

/**
 * Magic Keys listening experiments (`?keys` lo-fi, `?edm` melodic house). Deliberately bare:
 * each key plays a short composed phrase that follows the backing's chords. Not product UI.
 */
interface LabConfig {
  title: string;
  set: LoopSet;
  style: PhraseStyle;
  backing: { role: LayerRole; name: string }[];
  startWith: LayerRole[];
  sounds?: { id: string; name: string }[];
  /** Offer Build and Drop: the master character it drives, and the layers that drop out during the build. */
  drop?: { fx: () => LofiFx | undefined; thin: LayerRole[] };
}

const LOFI: LabConfig = {
  title: 'Magic Keys (lo-fi listening test)',
  set: keysSet,
  style: lofiKeysStyle,
  backing: [
    { role: 'atmosphere', name: 'Haze' },
    { role: 'bass', name: 'Bass' },
    { role: 'percussion', name: 'Drums' },
    { role: 'melody', name: 'Guitar' },
  ],
  startWith: ['atmosphere', 'bass', 'percussion'],
  sounds: [
    { id: 'guitar', name: 'Guitar' },
    { id: 'keys', name: 'Keys' },
    { id: 'stylophone', name: 'Stylophone' },
  ],
};

const EDM: LabConfig = {
  title: 'Magic Keys (melodic house listening test)',
  set: edmSet,
  style: edmStyle,
  backing: [
    { role: 'percussion', name: 'Drums' },
    { role: 'bass', name: 'Bass' },
    { role: 'atmosphere', name: 'Pad' },
    { role: 'melody', name: 'Arp' },
  ],
  startWith: ['percussion', 'bass', 'atmosphere'],
  drop: { fx: edmFx, thin: ['percussion', 'bass'] },
};

export const MagicKeys = () => <PhraseLab config={LOFI} />;
export const EdmKeys = () => <PhraseLab config={EDM} />;

const other = (b: Bank): Bank => (b === 'chords' ? 'melody' : 'chords');

function PhraseLab({ config }: { config: LabConfig }) {
  const engine = useRef<Engine>();
  const player = useRef<PhrasePlayer>();
  const spell = useRef<BuildDrop>();
  const [phase, setPhase] = useState<'stopped' | 'starting' | 'playing'>('stopped');
  const [bank, setBank] = useState<Bank>('chords');
  const [sound, setSound] = useState(config.sounds?.[0].id ?? '');
  const [backing, setBacking] = useState<Set<LayerRole>>(new Set(config.startWith));
  const [status, setStatus] = useState<ReturnType<PhrasePlayer['status']>>({});
  const [dropping, setDropping] = useState(false);
  const keys = config.style.phrases[bank];

  const press = (b: Bank, key: string) => {
    if (!player.current) return;
    player.current.trigger(b, key);
    setStatus(player.current.status());
  };

  // Keyboard: the phrase keys play the selected bank; Shift + key plays the other bank (for mixing).
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const b = e.shiftKey ? other(bank) : bank;
      if (!config.style.phrases[b].some((p) => p.key === key)) return;
      e.preventDefault();
      press(b, key);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [bank]);

  // Display only: poll what is sounding and which layers are (going to be) on.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!player.current || !engine.current) return;
      setStatus(player.current.status());
      const layers = engine.current.getState().layers;
      setBacking(new Set(config.backing.map((b) => b.role).filter((r) => layers[r].active)));
      setDropping(!!spell.current?.pending());
    }, 100);
    return () => window.clearInterval(id);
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
    const e = new Engine(config.set);
    await e.start([...backing]);
    engine.current = e;
    const p = new PhrasePlayer(config.style);
    p.melodySound = sound;
    player.current = p;
    if (config.drop) spell.current = new BuildDrop(e, config.drop.fx, () => {}, { thin: config.drop.thin });
    setPhase('playing');
  };

  const stop = () => {
    player.current?.stop('chords');
    player.current?.stop('melody');
    player.current = undefined;
    spell.current?.dispose();
    spell.current = undefined;
    engine.current?.dispose();
    engine.current = undefined;
    setStatus({});
    setDropping(false);
    setPhase('stopped');
  };

  const toggleBacking = (role: LayerRole) => {
    const on = !backing.has(role);
    const next = new Set(backing);
    if (on) next.add(role);
    else next.delete(role);
    setBacking(next);
    engine.current?.setActive(role, on);
  };

  const chooseSound = (s: string) => {
    setSound(s);
    player.current?.setMelodySound(s);
  };

  // The drop brings every backing layer in together on the next 4-bar phrase downbeat.
  const castDrop = () => {
    if (spell.current?.cast(config.backing.map((b) => b.role))) setDropping(true);
  };

  const btn = (on: boolean, extra: CSSProperties = {}): CSSProperties => ({
    padding: '8px 14px',
    marginRight: 8,
    marginBottom: 8,
    borderRadius: 6,
    border: '1px solid #6b5a8a',
    background: on ? '#6b5a8a' : 'transparent',
    color: 'inherit',
    cursor: 'pointer',
    ...extra,
  });
  const row: CSSProperties = { margin: '14px 0' };
  const nameOf = (b: Bank) => (status[b] ? config.style.phrases[b].find((p) => p.key === status[b]!.key)?.name : '—');

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', color: '#e8e2f0', background: '#14101c', minHeight: '100vh', padding: 24 }}>
      <h1 style={{ marginTop: 0 }}>{config.title}</h1>
      <p style={{ maxWidth: 680, opacity: 0.8 }}>
        Each key plays a short phrase that follows the music's chords. Press {keys.map((p) => p.key.toUpperCase()).join(' ')}, or click the keys. Hold
        Shift to play from the other set of phrases without switching.
      </p>

      <section style={row}>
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

      <section style={row}>
        <span style={{ marginRight: 8 }}>Phrases:</span>
        <button style={btn(bank === 'chords')} onClick={() => setBank('chords')}>
          Chords
        </button>
        <button style={btn(bank === 'melody')} onClick={() => setBank('melody')}>
          Melodies
        </button>
      </section>

      <section style={{ ...row, display: 'grid', gridTemplateColumns: `repeat(${keys.length}, minmax(80px, 1fr))`, gap: 8, maxWidth: keys.length * 112 }}>
        {keys.map((p) => {
          const s = status[bank];
          const on = s?.key === p.key;
          return (
            <button
              key={p.key}
              disabled={phase !== 'playing'}
              onPointerDown={() => press(bank, p.key)}
              style={btn(on && !s?.queued, { margin: 0, padding: '16px 6px', outline: on && s?.queued ? '2px dashed #d9c27a' : undefined })}
            >
              <strong style={{ display: 'block', fontSize: 20 }}>{p.key.toUpperCase()}</strong>
              <span style={{ fontSize: 13 }}>{p.name}</span>
            </button>
          );
        })}
      </section>
      <p style={{ opacity: 0.7, marginTop: -4 }}>
        Now: chords {nameOf('chords')} · melody {nameOf('melody')}
      </p>

      {config.sounds && (
        <section style={row}>
          <span style={{ marginRight: 8 }}>Melody sound:</span>
          {config.sounds.map((s) => (
            <button key={s.id} style={btn(sound === s.id)} onClick={() => chooseSound(s.id)}>
              {s.name}
            </button>
          ))}
        </section>
      )}

      <section style={row}>
        <span style={{ marginRight: 8 }}>Backing:</span>
        {config.backing.map((b) => (
          <button key={b.role} style={btn(backing.has(b.role))} onClick={() => toggleBacking(b.role)}>
            {b.name}
          </button>
        ))}
      </section>

      {config.drop && (
        <section style={row}>
          <button style={btn(dropping)} onClick={castDrop} disabled={phase !== 'playing' || dropping}>
            {dropping ? 'Building…' : 'Build and Drop'}
          </button>
        </section>
      )}
    </main>
  );
}
