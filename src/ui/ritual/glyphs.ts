/**
 * The rune's glyph system (display only). The rune has three concentric bands, one per family:
 * Rhythm (inner), Harmony (middle) and Lead (outer). Each summoned part engraves its own glyph inside
 * its family's band. Every draw function takes the glyph's draw-in progress `p` (0..1), its part's
 * live audio level and waveform, and the clock.
 *
 * Performance: each glyph is a handful of consolidated paths (one stroke or fill call per path),
 * never hundreds of separately glowing segments, and glow is a single multiplier the rune can lower.
 */
export interface GlyphCtx {
  ctx: CanvasRenderingContext2D;
  R: number; // rune radius in px
  p: number; // draw-in progress 0..1
  lvl: number; // live audio level 0..1
  wave: Float32Array | null; // live waveform (-1..1), may be null
  t: number; // seconds
  step: number; // current sixteenth in the bar, 0..15 (-1 if unknown)
  alpha: number; // overall opacity
  glow: number; // glow multiplier (0 = no shadow blur)
}

export const GOLD = (a: number) => `rgba(222, 186, 104, ${Math.max(0, Math.min(1, a))})`;
export const ENERGY = (a: number) => `rgba(130, 225, 255, ${Math.max(0, Math.min(1, a))})`;
const TAU = Math.PI * 2;
const TOP = -Math.PI / 2;

/** Family band boundaries (fractions of the rune radius): the ring each family's glyphs sit inside. */
export const BAND = { rhythm: 0.355, harmony: 0.545, lead: 0.735 } as const;

/** Gold ink with an energy glow that rises with the audio level. */
function ink(g: GlyphCtx, width: number, boost = 0) {
  const { ctx, lvl, alpha, glow } = g;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = GOLD(alpha * (0.55 + 0.45 * lvl + boost));
  ctx.fillStyle = ctx.strokeStyle;
  ctx.shadowColor = ENERGY(0.9);
  ctx.shadowBlur = glow * (2 + 14 * lvl * alpha + 10 * boost);
}

/** Waveform sample at fraction u (0..1), mirrored so closed rings meet seamlessly. */
const sample = (wave: Float32Array | null, u: number) => (wave ? wave[Math.floor(Math.abs(u * 2 - 1) * (wave.length - 1))] : 0);

const radials = (ctx: CanvasRenderingContext2D, lines: [number, number, number][]) => {
  ctx.beginPath();
  for (const [a, r0, r1] of lines) {
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
  }
  ctx.stroke();
};

/**
 * A tapered polyline drawn as `chunks` strokes, each at the width of its middle, so a pen-like
 * stroke costs a few calls instead of one per segment.
 */
function tapered(g: GlyphCtx, n: number, point: (u: number) => [number, number], width: (u: number) => number, chunks: number) {
  const { ctx } = g;
  if (n < 1) return;
  const per = Math.max(1, Math.ceil(n / chunks));
  for (let c = 0; c * per < n; c++) {
    const k0 = c * per;
    const k1 = Math.min(n, k0 + per);
    ink(g, width((k0 + k1) / 2 / n));
    ctx.beginPath();
    for (let k = k0; k <= k1; k++) {
      const [x, y] = point(k / n);
      if (k === k0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

export type GlyphDraw = (g: GlyphCtx) => void;

export const GLYPHS: Record<string, GlyphDraw> = {
  // ── Rhythm (inside 0.355) ──

  /** Kick: four heavy notches round the core, a heartbeat. */
  pulse(g) {
    const { ctx, R, p, lvl } = g;
    ink(g, 3 + lvl * 5);
    const lines: [number, number, number][] = [];
    for (let k = 0; k < 4 && k / 4 < p; k++) lines.push([TOP + (k * TAU) / 4, R * 0.155, R * (0.215 + 0.04 * lvl)]);
    radials(ctx, lines);
  },

  /** Groove: a ring of sixteen fine dots; the dot under the current sixteenth lights up. */
  groove(g) {
    const { ctx, R, p, lvl, step } = g;
    const n = Math.floor(16 * p + 1e-6);
    const at = (k: number) => [Math.cos(TOP + (k * TAU) / 16) * R * 0.305, Math.sin(TOP + (k * TAU) / 16) * R * 0.305];
    ink(g, 1);
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      if (k === step && lvl > 0.02) continue;
      const [x, y] = at(k);
      ctx.moveTo(x, y);
      ctx.arc(x, y, k % 4 === 0 ? 2.6 : 1.7, 0, TAU);
    }
    ctx.fill();
    if (step >= 0 && step < n && lvl > 0.02) {
      ink(g, 1, 0.6);
      const [x, y] = at(step);
      ctx.beginPath();
      ctx.arc(x, y, (step % 4 === 0 ? 2.6 : 1.7) + 2.5, 0, TAU);
      ctx.fill();
    }
  },

  /** Bass: a closed crescent round the core, its weight gathered low and swelling with the bass. */
  bass(g) {
    const { R, p, lvl } = g;
    const N = 96;
    const r = R * 0.25;
    tapered(
      g,
      Math.floor(N * p),
      (u) => {
        const a = Math.PI / 2 + u * TAU; // start at the bottom
        return [Math.cos(a) * r, Math.sin(a) * r];
      },
      (u) => 0.8 + R * (0.018 + 0.03 * lvl) * (0.12 + 0.88 * Math.max(0, Math.sin(Math.PI / 2 + u * TAU)) ** 2),
      12,
    );
  },

  // ── Harmony (0.38 – 0.53) ──

  /** Stabs: four off-beat triangles, pointing outward between the cardinal lines. */
  stabs(g) {
    const { ctx, R, p, lvl } = g;
    ink(g, 1.4);
    const r = R * 0.455;
    const s = R * (0.035 + 0.025 * lvl);
    ctx.beginPath();
    for (let k = 0; k < 4 && k / 4 < p; k++) {
      const a = TOP + TAU / 8 + (k * TAU) / 4;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const pt = (x: number, y: number): [number, number] => [x * c - y * sn, x * sn + y * c];
      const [x0, y0] = pt(r + s, 0);
      const [x1, y1] = pt(r - s * 0.6, -s * 0.8);
      const [x2, y2] = pt(r - s * 0.6, s * 0.8);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
    }
    ctx.stroke();
  },

  /** Sparkle: twelve star points in an even ring, twinkling in turn with the arpeggio. */
  sparkle(g) {
    const { ctx, R, p, lvl, t } = g;
    ink(g, 1, lvl * 0.25);
    ctx.beginPath();
    for (let k = 0; k < 12 && k / 12 < p; k++) {
      const a = TOP + (k * TAU) / 12;
      const r = R * (k % 2 ? 0.425 : 0.49);
      const tw = 0.5 + 0.5 * Math.sin(t * 6 - k * 0.9);
      const s = R * (0.012 + 0.016 * tw * (0.4 + lvl));
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      ctx.moveTo(x - s, y);
      ctx.lineTo(x + s, y);
      ctx.moveTo(x, y - s);
      ctx.lineTo(x, y + s);
    }
    ctx.stroke();
  },

  /** Bounce: notches in the 3-3-2 rhythm the chords play. */
  bounce(g) {
    const { ctx, R, p, lvl } = g;
    const slots = [0, 3, 6, 8, 11, 14]; // 3-3-2, twice round the ring
    const heavy: [number, number, number][] = [];
    const light: [number, number, number][] = [];
    for (let k = 0; k < 16 && k / 16 < p; k++) {
      const a = TOP + (k * TAU) / 16;
      if (slots.includes(k)) heavy.push([a, R * 0.425, R * (0.5 + 0.025 * lvl)]);
      else light.push([a, R * 0.425, R * 0.45]);
    }
    ink(g, 1);
    radials(ctx, light);
    ink(g, 3 + 3 * lvl, lvl * 0.3);
    radials(ctx, heavy);
  },

  /** Wash: a soft halo breathing with the pad. */
  wash(g) {
    const { ctx, R, p, lvl, wave, alpha, glow } = g;
    ctx.lineWidth = R * 0.06;
    ctx.strokeStyle = ENERGY(alpha * (0.07 + 0.25 * lvl));
    ctx.shadowColor = ENERGY(0.8);
    ctx.shadowBlur = 10 * alpha * glow;
    ctx.beginPath();
    const N = 72;
    const n = Math.floor(N * p);
    for (let k = 0; k <= n; k++) {
      const u = k / N;
      const a = TOP + u * TAU;
      const r = R * (0.465 + 0.02 * sample(wave, u) * (0.3 + lvl * 3));
      if (k) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.stroke();
  },

  // ── Lead (0.57 – 0.72) ──

  /** Hook: a calligraphic line written round the band, moving with the melody. */
  hook(g) {
    const { R, p, lvl, wave } = g;
    const N = 120;
    const span = TAU * 0.84;
    tapered(
      g,
      Math.floor(N * p),
      (u) => {
        const a = TOP + 0.3 + u * span;
        const r = R * (0.64 + 0.012 * Math.sin(u * TAU * 5) + 0.025 * sample(wave, u) * (0.4 + lvl * 2));
        return [Math.cos(a) * r, Math.sin(a) * r];
      },
      (u) => 0.8 + 3.2 * Math.sin(u * Math.PI) * (0.6 + lvl), // thick in the middle, like a pen stroke
      8,
    );
  },

  /** Climb: a rising spiral that stays inside the Lead band. */
  climb(g) {
    const { ctx, R, p, lvl, wave } = g;
    ink(g, 1.2 + 2 * lvl);
    const N = 140;
    const n = Math.floor(N * p);
    ctx.beginPath();
    for (let k = 0; k <= n; k++) {
      const u = k / N;
      const a = TOP + u * TAU * 1.25;
      const r = R * (0.585 + 0.115 * u + 0.008 * sample(wave, u) * (1 + lvl * 3));
      if (k) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.stroke();
  },
};
