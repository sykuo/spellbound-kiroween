import { useEffect, useRef } from 'react';
import type { Engine } from '../../audio/engine';
import type { LayerRole } from '../../audio/layer';
import { BAND, ENERGY, GLYPHS, GOLD } from './glyphs';

/**
 * The rune: a picture of the composition (display only).
 *   core seal  – gains geometry as families join; complete when every part of the track sounds
 *   3 rings    – Rhythm (inner), Harmony (middle), Lead (outer); dormant and broken until summoned,
 *                closing as a summoned part approaches and sealing the moment it is heard
 *   glyphs     – one per part, inside its family's band, moving with that part's real audio
 *   clock      – 16 ticks round the edge, the heard sixteenth lit; the build fills an arc above it
 * Everything musical is judged against the *heard* audio time; presses answer instantly.
 *
 * Performance (measured with ?perf): no canvas filters, glyphs are a few consolidated paths, the
 * static frame is cached, the pixel ratio is capped at 1.25, and if real frame intervals stay
 * long the glow is switched off.
 */
export type FamilyId = 'rhythm' | 'harmony' | 'lead';
export interface GlyphState {
  id: string; // part id, also the glyph id
  role: LayerRole;
  state: 'sketch' | 'on' | 'fade';
  p: number; // sketch: progress towards being heard; fade: progress of fading out; on: 1
  landedAt: number; // audio time it was first heard (ink-in flash)
  held?: boolean; // silenced by the build, returning on the drop
}
export interface FamilyView {
  id: FamilyId;
  roles: LayerRole[];
  target: boolean; // Veil and Echo aim here
  veil: boolean;
  echo: boolean;
  glyphs: GlyphState[];
}
export interface Spark {
  bank: 'chords' | 'melody';
  midi: number;
  vel: number;
  time: number; // audio time the note sounds
  dur: number;
}
export interface Ripple {
  band: FamilyId | 'core';
  at: number; // performance.now() of the press
}
export interface RuneView {
  heard: number; // audio time being heard now
  families: FamilyView[];
  complete: boolean; // drums, bass, harmony and lead all sounding
  rising: boolean;
  tension: number; // 0..1 while rising
  beatsLeft: number; // beats until the drop while rising
  dropTime: number; // audio time of the latest drop (-Infinity if none)
  openAt: number; // performance.now() when the grimoire opened
  step: number; // heard sixteenth 0..15 (-1 unknown)
  sparks: Spark[];
  ripples: Ripple[];
}

const ROLES: LayerRole[] = ['percussion', 'bass', 'atmosphere', 'melody'];
const TAU = Math.PI * 2;
const TOP = -Math.PI / 2;
const RING: Record<FamilyId, number> = { rhythm: BAND.rhythm, harmony: BAND.harmony, lead: BAND.lead };
const INNER: Record<FamilyId, number> = { rhythm: 0.13, harmony: 0.375, lead: 0.565 };
const ECHO_LAG = 0.37; // seconds: about a dotted eighth, the echo's own spacing
const MAX_DPR = 1.25;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const approach = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * Math.min(1, rate * dt);

/** Stroke a closed polygon, drawn in up to `frac` of its perimeter. */
function polygon(ctx: CanvasRenderingContext2D, n: number, r: number, rot: number, frac: number) {
  if (frac <= 0) return;
  const pts = Array.from({ length: n + 1 }, (_, k) => {
    const a = rot + (k * TAU) / n;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  const total = n * frac;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let k = 1; k <= n; k++) {
    const seg = Math.min(1, total - (k - 1));
    if (seg <= 0) break;
    const [x0, y0] = pts[k - 1];
    const [x1, y1] = pts[k];
    ctx.lineTo(x0 + (x1 - x0) * seg, y0 + (y1 - y0) * seg);
  }
  ctx.stroke();
}

/** The parts of the rune that never change: rim, dormant rings, the clock's base ticks. */
function drawStatic(ctx: CanvasRenderingContext2D, R: number) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = GOLD(0.28);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.95, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([R * 0.05, R * 0.035]);
  ctx.strokeStyle = GOLD(0.12);
  for (const r of Object.values(RING)) {
    ctx.beginPath();
    ctx.arc(0, 0, r * R, 0, TAU);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const major of [false, true]) {
    ctx.strokeStyle = GOLD(major ? 0.5 : 0.22);
    ctx.lineWidth = major ? 1.8 : 1;
    ctx.beginPath();
    for (let k = 0; k < 16; k++) {
      if ((k % 4 === 0) !== major) continue;
      const a = TOP + (k * TAU) / 16;
      const r1 = R * (major ? 0.87 : 0.845);
      ctx.moveTo(Math.cos(a) * R * 0.81, Math.sin(a) * R * 0.81);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    }
    ctx.stroke();
  }
}

export function RitualRune({ engine, view }: { engine: Engine; view: () => RuneView }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const taps = Object.fromEntries(ROLES.map((r) => [r, engine.tap(r, 256)])) as Record<LayerRole, ReturnType<Engine['tap']>>;
    const levels: Record<LayerRole, number> = { percussion: 0, bass: 0, atmosphere: 0, melody: 0 };
    const history: { t: number; lv: Record<LayerRole, number> }[] = [];
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const frame0 = document.createElement('canvas'); // cached static layer
    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
      const r = canvas.getBoundingClientRect();
      w = r.width;
      h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      frame0.width = canvas.width;
      frame0.height = canvas.height;
      const f = frame0.getContext('2d');
      if (f) {
        f.setTransform(dpr, 0, 0, dpr, w / 2 * dpr, h / 2 * dpr);
        drawStatic(f, (Math.min(w, h) / 2) * 0.9);
      }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const rnd = Math.random;
    const motes = Array.from({ length: 48 }, () => ({ a: rnd() * TAU, r: 0.45 + rnd() * 0.85, vr: 0, va: (rnd() - 0.5) * 0.08, size: 0.7 + rnd() * 1.2, cyan: rnd() < 0.25 }));
    const seal = [0, 0, 0, 0, 0];
    const veilShown: Record<FamilyId, number> = { rhythm: 0, harmony: 0, lead: 0 };
    const echoShown: Record<FamilyId, number> = { rhythm: 0, harmony: 0, lead: 0 };
    let completeShown = 0;
    // adaptive quality from *real* frame intervals (which include rendering), not draw-command time
    let frameMs = 16.7;
    let lowFx = false;
    let lastKick = 0;
    let burstFor = -Infinity;
    let raf = 0;
    let prev = performance.now();

    const lagged = (role: LayerRole, t: number) => {
      for (let i = history.length - 1; i >= 0; i--) if (history[i].t <= t) return history[i].lv[role];
      return 0;
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const interval = now - prev;
      const dt = Math.min(0.05, interval / 1000);
      prev = now;
      const reduced = mq.matches;
      const v = viewRef.current();
      frameMs = frameMs * 0.95 + Math.min(500, interval) * 0.05;
      if (!lowFx && frameMs > 26 && now - v.openAt > 4000) {
        lowFx = true;
        canvas.dataset.lowfx = 'true';
      }
      const glow = lowFx ? 0 : 1;
      const sb = (n: number) => (ctx.shadowBlur = n * glow);
      const t = now / 1000;
      const cx = w / 2;
      const cy = h / 2;
      const R = (Math.min(w, h) / 2) * 0.9;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // ── live audio levels (fast up, slow down), waveforms, and a short history for Echo ──
      const waves = {} as Record<LayerRole, Float32Array>;
      for (const r of ROLES) {
        const d = taps[r].getValue() as Float32Array;
        waves[r] = d;
        let s = 0;
        for (let i = 0; i < d.length; i += 2) s += d[i] * d[i];
        const rms = Math.min(1, Math.sqrt((2 * s) / d.length) * 7);
        levels[r] = rms > levels[r] ? rms : levels[r] * 0.9 + rms * 0.1;
      }
      history.push({ t, lv: { ...levels } });
      while (history.length && history[0].t < t - 1) history.shift();
      const total = (levels.percussion + levels.bass + levels.atmosphere + levels.melody) / 4;

      const open = ease((now - v.openAt) / 2200);
      const tens = v.rising ? v.tension : 0;
      const flareAge = v.heard - v.dropTime;
      const flare = flareAge >= 0 && flareAge < 1.6 ? (1 - flareAge / 1.6) ** 2 : 0;
      const spin = reduced ? 0 : t * (0.015 + 0.22 * tens);

      const ringOf = (f: FamilyView) =>
        Math.max(0, ...f.glyphs.map((g) => (g.state === 'on' ? (g.held ? 0.35 : 1) : g.state === 'sketch' ? clamp01(g.p) : 1 - clamp01(g.p))));
      const sealed = v.families.filter((f) => f.glyphs.some((g) => g.state === 'on' && !g.held)).length;
      for (let k = 1; k < seal.length; k++) seal[k] = approach(seal[k], (k <= 3 ? sealed >= k : v.complete) ? 1 : 0, 3.5, dt);
      seal[0] = open;
      completeShown = approach(completeShown, v.complete ? 1 : 0, 2, dt);
      for (const f of v.families) {
        veilShown[f.id] = approach(veilShown[f.id], f.veil ? 1 : 0, 6, dt);
        echoShown[f.id] = approach(echoShown[f.id], f.echo ? 1 : 0, 6, dt);
      }

      const live = v.sparks
        .map((s) => ({ s, a: (v.heard - s.time) / (s.bank === 'chords' ? 0.8 : 0.65) }))
        .filter(({ a }) => a >= 0 && a < 1);
      const sparkBoost: Record<FamilyId, number> = { rhythm: 0, harmony: 0, lead: 0 };
      for (const { s, a } of live) {
        const band = s.bank === 'chords' ? 'harmony' : 'lead';
        sparkBoost[band] = Math.max(sparkBoost[band], (1 - a) * s.vel);
      }

      // ── backdrop ──
      // The glow must fade to nothing inside the canvas: a radius past the canvas's short side
      // left it visibly cut off by the canvas edges (a rectangle around the rune).
      const glowR = Math.min(w, h) / 2 - 1;
      const glowA = flare > 0.25 ? 0.12 + 0.4 * flare : 0.04 + 0.1 * total + 0.12 * tens + 0.05 * completeShown;
      const glowC = flare > 0.25 ? GOLD : ENERGY;
      const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, glowR));
      bg.addColorStop(0, glowC(glowA));
      bg.addColorStop(0.45, glowC(glowA * 0.45));
      bg.addColorStop(0.8, glowC(glowA * 0.08));
      bg.addColorStop(1, glowC(0));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // ── motes (batched: two fills) ──
      const kick = levels.percussion;
      const hit = kick - lastKick > 0.12;
      lastKick = kick;
      const burst = flare > 0 && burstFor !== v.dropTime;
      if (burst) burstFor = v.dropTime;
      if (!reduced) {
        const ma = (0.14 + 0.3 * total + 0.55 * flare + 0.2 * tens) * open;
        for (const cyan of [false, true]) {
          ctx.fillStyle = cyan ? ENERGY(ma) : GOLD(ma);
          ctx.beginPath();
          for (const m of motes) {
            if (m.cyan !== cyan) continue;
            if (hit) m.vr -= 0.04 * (0.5 + m.r);
            if (burst) m.vr += 0.9 + rnd() * 0.8;
            m.vr = m.vr * 0.94 - tens * 0.02;
            m.r += (m.vr + 0.01 * Math.sin(t + m.a)) * dt;
            m.a += m.va * (1 + tens * 6) * dt;
            if (m.r < 0.3 || m.r > 1.5) {
              m.r = 0.5 + rnd() * 0.9;
              m.vr = 0;
            }
            const x = cx + Math.cos(m.a) * m.r * R;
            const y = cy + Math.sin(m.a) * m.r * R;
            ctx.moveTo(x + m.size, y);
            ctx.arc(x, y, m.size, 0, TAU);
          }
          ctx.fill();
        }
      }

      // ── cached static frame (rim, dormant rings, base ticks) ──
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = open;
      const sc = 1 - 0.05 * tens + 0.035 * flare;
      const fw = frame0.width;
      const fh = frame0.height;
      ctx.drawImage(frame0, (fw - fw * sc) / 2, (fh - fh * sc) / 2, fw * sc, fh * sc);
      ctx.restore();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.lineCap = 'round';
      ctx.shadowColor = ENERGY(0.8);

      // the finished circle: second rim and filigree (one path)
      if (completeShown > 0.01) {
        ctx.strokeStyle = GOLD(0.35 * completeShown + 0.4 * flare);
        ctx.lineWidth = 1;
        sb(3 + 12 * flare);
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.975, TOP, TOP + TAU * completeShown);
        ctx.stroke();
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let k = 0; k < 64 * completeShown; k++) {
          const a = TOP + (k * TAU) / 64 + spin * 0.3;
          ctx.moveTo(Math.cos(a) * R * 0.95, Math.sin(a) * R * 0.95);
          ctx.lineTo(Math.cos(a) * R * (k % 4 ? 0.962 : 0.975), Math.sin(a) * R * (k % 4 ? 0.962 : 0.975));
        }
        ctx.stroke();
      }
      // the heard sixteenth, and the build's countdown ticks
      if (v.step >= 0) {
        const a = TOP + (v.step * TAU) / 16;
        ctx.strokeStyle = GOLD(0.95);
        sb(10);
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * R * 0.81, Math.sin(a) * R * 0.81);
        ctx.lineTo(Math.cos(a) * R * 0.885, Math.sin(a) * R * 0.885);
        ctx.stroke();
      }
      if (v.rising && v.beatsLeft <= 4) {
        ctx.strokeStyle = ENERGY(0.9);
        ctx.lineWidth = 2;
        sb(10);
        ctx.beginPath();
        for (let b = 4 - v.beatsLeft; b < 4; b++) {
          const a = TOP + (b * TAU) / 4;
          ctx.moveTo(Math.cos(a) * R * 0.81, Math.sin(a) * R * 0.81);
          ctx.lineTo(Math.cos(a) * R * 0.87, Math.sin(a) * R * 0.87);
        }
        ctx.stroke();
      }
      // the build: a gold arc filling round the clock
      if (v.rising && tens > 0) {
        ctx.strokeStyle = GOLD(0.55 + 0.4 * tens);
        ctx.shadowColor = GOLD(1);
        sb(8 + 16 * tens);
        ctx.lineWidth = 2 + 3 * tens;
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.9, TOP, TOP + TAU * tens);
        ctx.stroke();
        const ha = TOP + TAU * tens;
        ctx.fillStyle = ENERGY(0.9);
        ctx.shadowColor = ENERGY(1);
        ctx.beginPath();
        ctx.arc(Math.cos(ha) * R * 0.9, Math.sin(ha) * R * 0.9, 3 + 4 * tens, 0, TAU);
        ctx.fill();
        ctx.shadowColor = ENERGY(0.8);
      }

      // ── the three family bands ──
      for (const f of v.families) {
        const ring = ringOf(f);
        const lvl = Math.max(...f.roles.map((r) => levels[r]));
        const boost = sparkBoost[f.id] + flare * 0.6;
        const r = RING[f.id] * R;
        const veil = veilShown[f.id];
        const echo = echoShown[f.id];

        if (veil > 0.01) {
          // Veil: the band sinks under a dark mist (one fill)
          ctx.shadowBlur = 0;
          ctx.fillStyle = `rgba(6, 6, 10, ${0.6 * veil})`;
          ctx.beginPath();
          ctx.arc(0, 0, r, 0, TAU);
          ctx.arc(0, 0, INNER[f.id] * R, 0, TAU, true);
          ctx.fill();
        }
        if (ring > 0) {
          const dim = 1 - 0.55 * veil;
          ctx.strokeStyle = GOLD((0.45 + 0.4 * lvl + 0.4 * boost) * dim);
          ctx.shadowColor = ENERGY(0.9);
          sb((4 + 14 * lvl + 16 * boost) * dim);
          ctx.lineWidth = 1.2 + 1.6 * lvl + 2 * boost;
          ctx.beginPath();
          ctx.arc(0, 0, r, TOP, TOP + TAU * ring);
          ctx.stroke();
        }
        if (f.target) {
          ctx.strokeStyle = GOLD(0.55);
          sb(4);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(0, 0, r + R * 0.014, TOP + 0.35, TOP + TAU - 0.35);
          ctx.stroke();
          ctx.fillStyle = GOLD(0.95);
          ctx.beginPath();
          ctx.moveTo(0, -r - R * 0.004);
          ctx.lineTo(R * 0.016, -r - R * 0.03);
          ctx.lineTo(0, -r - R * 0.056);
          ctx.lineTo(-R * 0.016, -r - R * 0.03);
          ctx.closePath();
          ctx.fill();
        }

        for (const g of f.glyphs) {
          const draw = GLYPHS[g.id];
          if (!draw) continue;
          const glvl = levels[g.role];
          const landing = clamp01(1 - (v.heard - g.landedAt) / 0.7);
          if (g.state === 'sketch') {
            ctx.save();
            ctx.setLineDash([2, 5]);
            draw({ ctx, R, p: 1, lvl: 0, wave: null, t, step: -1, alpha: 0.25, glow: 0 });
            ctx.setLineDash([]);
            draw({ ctx, R, p: ease(g.p), lvl: 0, wave: null, t, step: -1, alpha: 0.8, glow });
            ctx.restore();
            continue;
          }
          const alpha = (g.state === 'fade' ? 1 - g.p : 1) * (g.held ? 0.3 : 1) * (1 - 0.6 * veil);
          const l = g.held ? 0 : Math.min(1, glvl + landing * 0.9 + boost);
          if (echo > 0.01 && !g.held) {
            // Echo: one trailing ghost, a dotted eighth behind, without glow
            ctx.save();
            const s = 1 + 0.06 * echo;
            ctx.rotate(0.08 * echo);
            ctx.scale(s, s);
            draw({ ctx, R, p: 1, lvl: lagged(g.role, t - ECHO_LAG), wave: null, t: t - ECHO_LAG, step: -1, alpha: alpha * echo * 0.45, glow: 0 });
            ctx.restore();
          }
          ctx.save();
          const s = 1 + 0.07 * landing;
          ctx.scale(s, s);
          draw({ ctx, R, p: 1, lvl: l, wave: waves[g.role], t, step: v.step, alpha, glow: glow * (1 - 0.7 * veil) });
          ctx.restore();
        }
      }

      // ── the core seal ──
      const tap = Math.max(0, ...v.ripples.filter((p) => p.band === 'core').map((p) => 1 - (now - p.at) / 320));
      const sealScale = 1 + 0.05 * levels.percussion + 0.12 * tap + 0.3 * flare;
      ctx.save();
      ctx.rotate(-spin * 1.5);
      ctx.scale(sealScale, sealScale);
      ctx.strokeStyle = GOLD(0.65 + 0.35 * Math.max(tap, flare, completeShown * 0.5));
      ctx.fillStyle = ctx.strokeStyle;
      ctx.shadowColor = ENERGY(0.9);
      sb(6 + 14 * levels.percussion + 20 * flare + 8 * completeShown);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.085, TOP, TOP + TAU * seal[0]);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, R * (0.012 + 0.006 * levels.percussion), 0, TAU);
      ctx.fill();
      polygon(ctx, 3, R * 0.112, TOP, seal[1]);
      polygon(ctx, 3, R * 0.112, TOP + Math.PI, seal[2]);
      if (seal[3] > 0.01) {
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.05, TOP, TOP + TAU * seal[3]);
        for (let k = 0; k < 6 * seal[3]; k++) {
          const a = TOP + (k * TAU) / 6;
          ctx.moveTo(Math.cos(a) * R * 0.05, Math.sin(a) * R * 0.05);
          ctx.lineTo(Math.cos(a) * R * 0.085, Math.sin(a) * R * 0.085);
        }
        ctx.stroke();
      }
      polygon(ctx, 6, R * 0.128, TOP, seal[4]);
      ctx.restore();

      // ── played notes (no per-note glow) ──
      ctx.shadowBlur = 0;
      for (const { s, a } of live) {
        if (s.bank === 'chords') {
          const ang = TOP + ((s.midi % 12) / 12) * TAU;
          const r = RING.harmony * R;
          const span = 0.12 + 0.2 * a;
          ctx.strokeStyle = GOLD((1 - a) * (0.6 + 0.4 * s.vel));
          ctx.lineWidth = 1.5 + 3.5 * (1 - a);
          ctx.beginPath();
          ctx.arc(0, 0, r, ang - span, ang + span);
          ctx.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
          ctx.lineTo(Math.cos(ang) * (r - R * 0.07 * (1 - a)), Math.sin(ang) * (r - R * 0.07 * (1 - a)));
          ctx.stroke();
        } else {
          const ang = TOP + (((s.midi - 60) / 28) % 1) * TAU;
          const r = RING.lead * R + R * 0.03 * a;
          ctx.fillStyle = ENERGY((1 - a) * (0.7 + 0.3 * s.vel));
          ctx.beginPath();
          ctx.arc(Math.cos(ang) * r, Math.sin(ang) * r, (3 + 4 * s.vel) * (1 - 0.5 * a), 0, TAU);
          ctx.fill();
          ctx.strokeStyle = ENERGY((1 - a) * 0.6);
          ctx.lineWidth = 2 * (1 - a) + 0.5;
          ctx.beginPath();
          ctx.arc(0, 0, r, ang - 0.28 * (1 - a) - 0.05, ang);
          ctx.stroke();
        }
      }

      // ── instant answers to every press ──
      for (const p of v.ripples) {
        if (p.band === 'core') continue;
        const a = (now - p.at) / 380;
        if (a < 0 || a >= 1) continue;
        const r = RING[p.band] * R * (1 + (reduced ? 0 : 0.07 * a));
        ctx.strokeStyle = GOLD(0.85 * (1 - a));
        ctx.lineWidth = 3 * (1 - a) + 0.5;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.stroke();
      }

      // ── the drop: rays (two paths) and shockwaves ──
      if (flare > 0 && !reduced) {
        ctx.save();
        ctx.rotate(spin * 3);
        ctx.lineWidth = 1.5;
        for (const odd of [0, 1]) {
          ctx.strokeStyle = (odd ? ENERGY : GOLD)(flare * 0.6);
          ctx.beginPath();
          for (let k = odd; k < 36; k += 2) {
            const a = (k / 36) * TAU;
            const len = R * (0.35 + 0.6 * (k % 3 === 0 ? 1 : 0.6)) * (0.6 + 0.4 * (1 - flare));
            ctx.moveTo(Math.cos(a) * R * 0.14, Math.sin(a) * R * 0.14);
            ctx.lineTo(Math.cos(a) * (R * 0.14 + len), Math.sin(a) * (R * 0.14 + len));
          }
          ctx.stroke();
        }
        ctx.restore();
        for (const [lag, color] of [
          [0, GOLD],
          [0.12, ENERGY],
          [0.3, GOLD],
        ] as const) {
          const f = clamp01((flareAge - lag) / 0.9);
          if (f <= 0 || f >= 1) continue;
          ctx.strokeStyle = color((1 - f) * 0.95);
          sb(16);
          ctx.lineWidth = 2 + 10 * (1 - f);
          ctx.beginPath();
          ctx.arc(0, 0, R * (0.12 + f * 1.3), 0, TAU);
          ctx.stroke();
        }
      }
      ctx.restore();
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      ROLES.forEach((r) => engine.untap(r));
    };
  }, [engine]);

  return <canvas ref={canvasRef} className="rr-canvas" role="img" aria-label="The rune: its rings and glyphs are the parts you have summoned, moving with their sound" />;
}
