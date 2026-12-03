import { useState } from 'react';
import { intensity, type MusicalState } from '../audio/state';
import { MOOD_COLOR, ROLE_NAME, SIGIL_ORDER, intensityWord } from './words';

export const MAX_PAGES = 4;
const MAX_INTENSITY = 9;

export interface PageView {
  id: number;
  state: MusicalState;
  name: string;
}

export interface PagesProps {
  pages: PageView[];
  moodLabel: (id: string) => string;
  energyLabel: (id: string) => string;
  /** Index of the page being performed, or -1. */
  playing: number;
  playingFraction: number;
  performing: boolean;
  replacing: boolean;
  recallPending: number | null;
  onRecall(i: number): void;
  onMove(i: number, dir: -1 | 1): void;
  onRemove(i: number): void;
  onRename(i: number, name: string): void;
  onReplace(i: number): void;
}

/** The four pages of the story, with a line tracing how intense each moment is. */
export function Pages(p: PagesProps) {
  const [renaming, setRenaming] = useState<number | null>(null);
  const locked = p.performing;
  const slots = Array.from({ length: MAX_PAGES }, (_, i) => p.pages[i]);
  const levels = p.pages.map((pg) => intensity(pg.state));

  return (
    <div className="pages-wrap">
      <ol className="pages" aria-label="Your pages">
        {slots.map((pg, i) => {
          if (!pg)
            return (
              <li key={`empty-${i}`} className="page empty">
                <span className="page-num">{i + 1}</span>
                <span className="hint">Empty page</span>
              </li>
            );
          const energy = Number(pg.state.params.energy ?? 0);
          const isPlaying = p.playing === i;
          return (
            <li
              key={pg.id}
              className={`page${isPlaying ? ' playing' : ''}`}
              style={{ borderTopColor: MOOD_COLOR[pg.state.params.mood] ?? '#888' }}
              aria-current={isPlaying ? 'step' : undefined}
            >
              <div className="page-head">
                <span className="page-num">{i + 1}</span>
                {renaming === i ? (
                  <input
                    className="page-rename"
                    aria-label={`Name for page ${i + 1}`}
                    defaultValue={pg.name}
                    autoFocus
                    maxLength={24}
                    onBlur={(e) => {
                      p.onRename(i, e.target.value.trim());
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                ) : (
                  <span className="page-name">{pg.name}</span>
                )}
              </div>
              <div className="page-sigils" aria-label="Layers">
                {SIGIL_ORDER.map((r) => (
                  <span key={r} className={pg.state.layers[r].active ? 'mini on' : 'mini'} title={ROLE_NAME[r]}>
                    {ROLE_NAME[r][0]}
                  </span>
                ))}
              </div>
              <div className="page-meta">
                {p.moodLabel(pg.state.params.mood)} · {p.energyLabel(pg.state.params.energy)}
                <span className="energy-bars" aria-hidden="true">
                  {[0, 1, 2].map((k) => (
                    <span key={k} className={k <= energy ? 'bar on' : 'bar'} />
                  ))}
                </span>
              </div>
              <span className="sr-only">
                Layers: {SIGIL_ORDER.filter((r) => pg.state.layers[r].active).map((r) => ROLE_NAME[r]).join(', ') || 'none'}.
              </span>
              {isPlaying && (
                <div className="page-progress" aria-hidden="true">
                  <div style={{ width: `${Math.round(p.playingFraction * 100)}%` }} />
                </div>
              )}
              {p.replacing ? (
                <button className="summon" onClick={() => p.onReplace(i)}>
                  Replace this page
                </button>
              ) : (
                <div className="page-actions">
                  <button disabled={locked} onClick={() => p.onRecall(i)} aria-label={`Recall page ${i + 1}`}>
                    {p.recallPending === i ? 'Returning…' : 'Recall'}
                  </button>
                  <button disabled={locked || i === 0} onClick={() => p.onMove(i, -1)} aria-label={`Move page ${i + 1} earlier`}>
                    ◀
                  </button>
                  <button disabled={locked || i === p.pages.length - 1} onClick={() => p.onMove(i, 1)} aria-label={`Move page ${i + 1} later`}>
                    ▶
                  </button>
                  <button disabled={locked} onClick={() => setRenaming(i)} aria-label={`Rename page ${i + 1}`}>
                    ✎
                  </button>
                  <button disabled={locked} onClick={() => p.onRemove(i)} aria-label={`Remove page ${i + 1}`}>
                    ✕
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <svg className="energy-line" viewBox="0 0 400 60" preserveAspectRatio="none" role="img"
        aria-label={levels.length ? `Story shape: ${levels.map(intensityWord).join(', then ')}` : 'Story shape: no pages yet'}>
        {levels.length > 1 && (
          <polyline
            fill="none"
            stroke="#a77be8"
            strokeWidth="2"
            points={levels.map((v, i) => `${50 + i * 100},${55 - (v / MAX_INTENSITY) * 50}`).join(' ')}
          />
        )}
        {levels.map((v, i) => (
          <circle key={i} cx={50 + i * 100} cy={55 - (v / MAX_INTENSITY) * 50} r={p.playing === i ? 6 : 4} fill="#d8d0e8" />
        ))}
      </svg>
    </div>
  );
}
