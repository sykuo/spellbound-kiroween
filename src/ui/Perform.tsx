import type { PerformProgress } from '../audio/performer';

export interface PerformBarProps {
  pageCount: number;
  performing: boolean;
  complete: boolean;
  progress: PerformProgress;
  pageName: (i: number) => string;
  canInscribe: boolean;
  replacing: boolean;
  onInscribe(): void;
  onCancelReplace(): void;
  onPerform(): void;
  onStop(): void;
}

/** Inscribe and Perform, plus a plain-language status line for the performance. */
export function PerformBar(p: PerformBarProps) {
  const status = (() => {
    if (p.performing) {
      switch (p.progress.phase) {
        case 'fading':
        case 'countIn':
          return 'The performance begins…';
        case 'page':
          return `Page ${p.progress.page + 1} of ${p.pageCount}: ${p.pageName(p.progress.page)}`;
        case 'ending':
          return 'The final chord rings out…';
      }
    }
    if (p.complete) return 'Your performance is complete. Perform again, or keep composing.';
    if (p.pageCount < 2) return p.pageCount === 0 ? 'Inscribe a moment you like as your first page.' : 'Inscribe at least one more page to perform.';
    return `${p.pageCount} pages ready to perform.`;
  })();

  return (
    <div className="perform-bar">
      {p.replacing ? (
        <button onClick={p.onCancelReplace}>Cancel</button>
      ) : (
        <button className="primary" disabled={!p.canInscribe} onClick={p.onInscribe}>
          Inscribe this moment
        </button>
      )}
      {p.performing ? (
        <button className="primary" onClick={p.onStop}>
          ■ Stop
        </button>
      ) : (
        <button className="primary" disabled={p.pageCount < 2} onClick={p.onPerform}>
          ▶ Perform
        </button>
      )}
      <p className="status" role="status">
        {p.replacing ? 'All four pages are written. Choose one to replace.' : status}
      </p>
    </div>
  );
}
