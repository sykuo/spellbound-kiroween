/**
 * The user's spell sigil (pure: no React, no Tone): a symmetrical seal made from what they made, in the
 * constellation's 0–100 coordinates, centred on (50, 50). The same song always draws the same seal; two differ.
 *   - the melody is one petal: its notes spread across one slice of the circle (when they play → how far along the
 *     slice, how high → how far out), drawn as a flowing line and mirrored, then repeated around the centre:
 *     five times for Lunara's Lament, seven for The Hollow Requiem, three for Solenne's Ascent;
 *   - a star figure at the heart with as many points as the petals;
 *   - the rhythm is a ring of notches, one per tap;
 *   - each enchantment adds its mark (drawn by the UI from `spells`).
 */
import { BAR, TAKE, type Mood, type MotifNote, type Spells } from '../../audio/slice/music';

export interface Sigil {
  /** How many times the petal repeats around the centre. */
  fold: number;
  /** One petal and its mirror image (an SVG path, drawn pointing straight up; rotate copies by 360 / fold). */
  petal: string;
  /** The petal's note points (pointing up, like `petal`). */
  nodes: { x: number; y: number }[];
  /** The star figure at the heart (an SVG path). */
  core: string;
  /** The rhythm ring: its radius and one notch per tap. */
  ringR: number;
  marks: { x1: number; y1: number; x2: number; y2: number }[];
  spells: Spells;
}

export const SIGIL_FOLD: Record<Mood, number> = { moonlit: 5, haunted: 7, radiant: 3 };
const C = 50;
const R_IN = 9;
const R_LOW = 13;
const R_HIGH = 30;
const RING = 34.5;
const CORE = 6.5;
const f = (n: number) => Math.round(n * 100) / 100;
/** A point at angle `a` (radians, 0 = straight up, clockwise) and radius `r`. */
const at = (a: number, r: number) => ({ x: C + Math.sin(a) * r, y: C - Math.cos(a) * r });

/** An open Catmull-Rom curve through the points, as cubic Béziers. */
function curve(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return '';
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const k = 1 / 6;
    d += `C${f(p1.x + (p2.x - p0.x) * k)} ${f(p1.y + (p2.y - p0.y) * k)} ${f(p2.x - (p3.x - p1.x) * k)} ${f(p2.y - (p3.y - p1.y) * k)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return d;
}

export function sigilOf(notes: MotifNote[], taps: number[], spells: Spells, mood: Mood): Sigil {
  const fold = SIGIL_FOLD[mood];
  // half a slice for the petal, so the mirrored half fills the other half: the petal spans one slice
  const half = Math.PI / fold;
  const ordered = [...notes].sort((a, b) => a.pos - b.pos || a.key - b.key);
  // too few notes: a simple arch, so every seal has a shape
  const src = ordered.length >= 2 ? ordered : [{ key: 2, pos: 0 }, { key: 6, pos: TAKE / 2 }, { key: 3, pos: TAKE - 1 }];
  const pts = src.map((n, i) => {
    const t = ((n.pos % TAKE) + i * 0.01) / TAKE;
    return at(half * (0.12 + 0.82 * t), R_LOW + ((R_HIGH - R_LOW) * Math.max(0, Math.min(7, n.key))) / 7);
  });
  // the petal leaves the heart on the slice's centre line, flows through the notes, and returns to the heart at
  // the slice's edge; its mirror image completes it
  const side = [at(0, R_IN), ...pts, at(half, R_IN + 2)];
  const mirror = side.map((p) => ({ x: 2 * C - p.x, y: p.y }));
  const petal = `${curve(side)}${curve(mirror)}`;
  // the heart: a star with as many points as petals (every second point joined; three petals make a triangle)
  const skip = fold === 3 ? 1 : fold === 7 ? 3 : 2;
  const corner = (i: number) => at((2 * Math.PI * ((i * skip) % fold)) / fold, CORE);
  let core = `M${f(corner(0).x)} ${f(corner(0).y)}`;
  for (let i = 1; i <= fold; i++) core += `L${f(corner(i).x)} ${f(corner(i).y)}`;
  const marks = [...new Set(taps.map((t) => ((Math.round(t) % BAR) + BAR) % BAR))]
    .sort((a, b) => a - b)
    .map((t) => {
      const a = (2 * Math.PI * t) / BAR;
      const p1 = at(a, RING - 1.8);
      const p2 = at(a, RING + 1.8);
      return { x1: f(p1.x), y1: f(p1.y), x2: f(p2.x), y2: f(p2.y) };
    });
  return { fold, petal, nodes: pts.map((p) => ({ x: f(p.x), y: f(p.y) })), core: `${core}Z`, ringR: RING, marks, spells };
}
