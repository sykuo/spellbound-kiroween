/**
 * The closed grimoire: a dark tome bound with fine gold linework and a clasp. Opening it unclasps
 * the strap, swings the cover open, and the book dissolves into the rune (display only).
 */
export type TomeState = 'closed' | 'unclasping' | 'opening' | 'gone';

const TICKS = Array.from({ length: 28 }, (_, k) => k);

function Sigil() {
  // central seal: double ring, a band of ticks and a seven-pointed star (same star as the rune's core)
  const star = Array.from({ length: 8 }, (_, k) => {
    const a = -Math.PI / 2 + ((k * 3) % 7) * ((Math.PI * 2) / 7);
    return `${(Math.cos(a) * 30).toFixed(2)},${(Math.sin(a) * 30).toFixed(2)}`;
  }).join(' ');
  return (
    <g className="tome-sigil">
      <circle r="78" />
      <circle r="70" className="thin" />
      {TICKS.map((k) => {
        const a = (k / TICKS.length) * Math.PI * 2;
        const r0 = 70;
        const r1 = k % 7 === 0 ? 60 : 65;
        return <line key={k} x1={Math.cos(a) * r0} y1={Math.sin(a) * r0} x2={Math.cos(a) * r1} y2={Math.sin(a) * r1} className="thin" />;
      })}
      <circle r="44" className="thin" />
      <polyline points={star} className="star" />
    </g>
  );
}

export function Tome({ state, onOpen, busy }: { state: TomeState; onOpen: () => void; busy: boolean }) {
  return (
    <div className={`tome tome-${state}`} aria-hidden={state === 'gone'}>
      <div className="tome-book">
        <div className="tome-page">
          <svg viewBox="-190 -250 380 500" className="tome-page-art" aria-hidden>
            <g transform="translate(0,-10)">
              <Sigil />
            </g>
          </svg>
        </div>
        <div className="tome-cover">
          <svg viewBox="-190 -250 380 500" aria-hidden>
            <rect x="-176" y="-236" width="352" height="472" rx="6" className="frame" />
            <rect x="-166" y="-226" width="332" height="452" rx="3" className="thin" />
            {[
              [-166, -226, 1, 1],
              [166, -226, -1, 1],
              [-166, 226, 1, -1],
              [166, 226, -1, -1],
            ].map(([x, y, sx, sy], i) => (
              <path key={i} className="thin" d={`M ${x} ${y + sy * 46} Q ${x + sx * 6} ${y + sy * 6} ${x + sx * 46} ${y}  M ${x + sx * 14} ${y + sy * 14} l ${sx * 10} ${sy * 10}`} />
            ))}
            <line x1="-120" y1="-150" x2="120" y2="-150" className="thin" />
            <g transform="translate(0,-10)">
              <Sigil />
            </g>
            <line x1="-120" y1="150" x2="120" y2="150" className="thin" />
          </svg>
          <div className="tome-title display">Spellbound</div>
        </div>
        <div className="tome-clasp">
          <svg viewBox="0 0 64 120" aria-hidden>
            <rect x="2" y="30" width="58" height="60" rx="4" className="strap" />
            <rect x="10" y="44" width="30" height="32" rx="3" className="buckle" pathLength={1} />
            <circle cx="25" cy="60" r="4" className="buckle" />
          </svg>
        </div>
      </div>
      <div className="tome-prompt">
        <button className="tome-open" onClick={onOpen} disabled={busy || state !== 'closed'}>
          {busy ? 'The clasp loosens…' : 'Open the grimoire'}
          {!busy && <kbd>Enter</kbd>}
        </button>
        <p>Headphones recommended. Click to explore; the keyboard is the fastest way to play.</p>
      </div>
    </div>
  );
}
