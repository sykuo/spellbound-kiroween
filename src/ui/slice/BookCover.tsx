/**
 * A grimoire's cover ornaments (original SVG, $0): each book's own emblem, drawn in its colour.
 *   Lunara's Lament – a crescent moon in a ring of small stars;
 *   The Hollow Requiem – a cracked bell under a pointed arch, three tears beneath;
 *   Solenne's Ascent – a sun rising over the horizon, its rays fanned upward.
 */
import type { Mood } from '../../audio/slice/music';

const star = (x: number, y: number, r: number) => {
  const k = r * 0.3;
  return `M${x} ${y - r}Q${x + k} ${y - k} ${x + r} ${y}Q${x + k} ${y + k} ${x} ${y + r}Q${x - k} ${y + k} ${x - r} ${y}Q${x - k} ${y - k} ${x} ${y - r}Z`;
};

/** `id` keeps the crescent's mask unique when an emblem appears twice (the cover and the first page). */
export function BookEmblem({ mood, id = 'cover' }: { mood: Mood; id?: string }) {
  return (
    <svg className="sl-book-emblem" viewBox="0 0 64 64" aria-hidden="true">
      <circle className="frame" cx="32" cy="32" r="29" />
      <circle className="frame thin" cx="32" cy="32" r="25.5" />
      {mood === 'moonlit' && (
        <g>
          {/* the crescent: a full moon with a second, offset circle cut out of it */}
          <mask id={`sl-moon-cut-${id}`}>
            <circle cx="29" cy="32" r="15" fill="#fff" />
            <circle cx="36" cy="27" r="13" fill="#000" />
          </mask>
          <circle className="fill" cx="29" cy="32" r="15" mask={`url(#sl-moon-cut-${id})`} />
          {[
            [44, 22, 1.8],
            [48, 33, 1.2],
            [43, 44, 1.5],
            [22, 12, 1],
            [14, 40, 1.1],
          ].map(([x, y, r], i) => (
            <path key={i} className="spark" d={star(x, y, r)} />
          ))}
        </g>
      )}
      {mood === 'haunted' && (
        <g>
          <path className="line" d="M18 46V26a14 14 0 0 1 28 0v20" />
          <path className="fill" d="M32 19c-5 0-8 4-8 9v7l-3 5h22l-3-5v-7c0-5-3-9-8-9z" />
          <path className="crack" d="M33 21l-2 5l2 3l-2 5" />
          <circle className="fill" cx="32" cy="42.5" r="1.8" />
          {[26, 32, 38].map((x, i) => (
            <path key={x} className="tear" d={`M${x} ${49 + (i % 2) * 2}q-1.6 2.6 0 3.6q1.6-1 0-3.6z`} />
          ))}
        </g>
      )}
      {mood === 'radiant' && (
        <g>
          {Array.from({ length: 9 }, (_, i) => {
            const a = Math.PI + (i / 8) * Math.PI;
            const r0 = 13;
            const r1 = i % 2 ? 20 : 24;
            return <line key={i} className="ray" x1={32 + Math.cos(a) * r0} y1={38 + Math.sin(a) * r0} x2={32 + Math.cos(a) * r1} y2={38 + Math.sin(a) * r1} />;
          })}
          <path className="fill" d="M21 38a11 11 0 0 1 22 0z" />
          <line className="line" x1="12" y1="38.5" x2="52" y2="38.5" />
          <line className="line thin" x1="18" y1="43" x2="46" y2="43" />
          <line className="line thin" x1="24" y1="47" x2="40" y2="47" />
        </g>
      )}
    </svg>
  );
}
