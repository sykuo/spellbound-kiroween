import { useEffect, useRef } from 'react';
import type { Engine } from '../audio/engine';
import type { LayerRole } from '../audio/layer';
import { lofi } from '../audio/sets/lofi';

/** Inner to outer. Each ring is driven by its own layer's real output (an analyser tap after the gate). */
export const RINGS: { role: LayerRole; hue: number; label: string }[] = [
  { role: 'bass', hue: 215, label: 'Bass' },
  { role: 'melody', hue: 36, label: 'Guitar' },
  { role: 'atmosphere', hue: 278, label: 'Haze' },
  { role: 'percussion', hue: 345, label: 'Drums' },
];
const FLOOR = 0.004; // below this a layer counts as silent: its ring stays still

export interface RuneRing {
  role: LayerRole;
  hue: number;
  label: string;
}

/**
 * The spell: a rune of waveform rings that moves with the music, strengthens with layers and flares on the drop.
 * `rings` and `subscribeDrop` default to the lo-fi slice's instruments and drop signal.
 */
export function Rune({
  engine,
  tension,
  rings = RINGS,
  subscribeDrop = lofi.onDrop,
  richness,
}: {
  engine: Engine;
  tension: () => number;
  rings?: RuneRing[];
  subscribeDrop?: (l: () => void) => () => void;
  /** Optional: how many parts are summoned. Each adds glyph marks around the rune; they burst outward on the drop. */
  richness?: () => number;
}) {
  const RINGS_ = rings;
  const richnessRef = useRef(richness);
  richnessRef.current = richness;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tensionRef = useRef(tension);
  tensionRef.current = tension;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return; // no canvas: audio keeps working, the rune just isn't drawn

    const taps = RINGS_.map((r) => engine.tap(r.role, 256));
    const levels = RINGS_.map(() => 0);
    let flareAt = -Infinity;
    const offDrop = subscribeDrop(() => (flareAt = performance.now()));
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = mq.matches;
    const onMq = () => (reduced = mq.matches);
    mq.addEventListener('change', onMq);

    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const r = canvas.getBoundingClientRect();
      w = r.width;
      h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    let raf = 0;
    let last = 0;
    let glow = 0.25;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (reduced && now - last < 250) return; // reduced motion: a calm 4 updates per second
      last = now;
      const cx = w / 2;
      const cy = h / 2;
      const R = (Math.min(w, h) / 2) * 0.9;
      ctx.clearRect(0, 0, w, h);

      let audible = 0;
      const waves = taps.map((a, i) => {
        const d = a.getValue() as Float32Array;
        let s = 0;
        for (const v of d) s += v * v;
        const rms = Math.sqrt(s / d.length);
        levels[i] = rms > levels[i] ? rms : levels[i] * 0.88 + rms * 0.12; // fast up, slow down
        if (levels[i] > FLOOR) audible++;
        return d;
      });
      glow += (0.25 + (0.75 * audible) / RINGS_.length - glow) * (reduced ? 1 : 0.08);
      const tens = tensionRef.current();
      const age = (now - flareAt) / 1000;
      const flare = reduced ? (age < 1.5 ? 1 : 0) : Math.max(0, 1 - age / 1.8) ** 2;

      // Core sigil: brightens with every layer, with the build's tension and with the drop.
      const core = Math.min(1, 0.2 + 0.5 * glow + 0.4 * tens + flare);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = `hsla(45, 90%, 75%, ${core})`;
      ctx.shadowColor = 'hsl(45, 90%, 60%)';
      ctx.shadowBlur = 8 + 30 * core;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI * 2 + (reduced ? 0 : now / 9000);
        const r = (k % 2 ? 0.07 : 0.17) * R * (1 + 0.15 * tens);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      RINGS_.forEach((ring, i) => {
        const base = R * (0.3 + 0.17 * i);
        const lvl = levels[i];
        const on = lvl > FLOOR;
        const bright = on ? Math.min(1, 0.35 + lvl * 9) : 0.16;
        ctx.strokeStyle = `hsla(${ring.hue}, 80%, ${55 + 20 * flare}%, ${Math.min(1, bright * (0.5 + 0.5 * glow) + flare * 0.5)})`;
        ctx.lineWidth = on ? Math.min(5, 1.5 + lvl * 30) : 1;
        ctx.shadowColor = `hsl(${ring.hue}, 90%, 60%)`;
        ctx.shadowBlur = on ? 6 + 26 * glow * bright + 30 * flare : 0;
        ctx.beginPath();
        if (!on || reduced) ctx.arc(cx, cy, base, 0, Math.PI * 2);
        else {
          const d = waves[i];
          const N = 160;
          const amp = R * 0.08 * Math.min(1, lvl * 14);
          const spin = (now / 1000) * 0.12 * (i % 2 ? 1 : -1);
          for (let k = 0; k <= N; k++) {
            const u = k / N;
            const idx = Math.floor(Math.abs(u * 2 - 1) * (d.length - 1)); // mirrored, so the ring closes seamlessly
            const disp = Math.max(-1, Math.min(1, d[idx] / (lvl * 2.5 + 1e-4)));
            const r = base + disp * amp;
            const a = u * Math.PI * 2 - Math.PI / 2 + spin;
            if (k) ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
            else ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          }
          ctx.closePath();
        }
        ctx.stroke();
      });

      // Glyph marks: six per summoned part, circling slowly; they flare outward on the drop.
      const parts = richnessRef.current?.() ?? 0;
      if (parts > 0) {
        const n = parts * 6;
        const spin = reduced ? 0 : now / 24000;
        const r0 = R * (0.95 + (reduced ? 0 : 0.22 * flare) + 0.03 * tens);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.strokeStyle = `hsla(45, 85%, 72%, ${Math.min(1, 0.25 + 0.45 * glow + 0.3 * tens + flare)})`;
        ctx.fillStyle = ctx.strokeStyle;
        ctx.shadowColor = 'hsl(45, 90%, 60%)';
        ctx.shadowBlur = 4 + 18 * glow + 30 * flare;
        ctx.lineWidth = 1.4;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + spin;
          const len = R * (k % 3 === 0 ? 0.06 : 0.035) * (1 + flare);
          const x = Math.cos(a);
          const y = Math.sin(a);
          ctx.beginPath();
          ctx.moveTo(x * r0, y * r0);
          ctx.lineTo(x * (r0 + len), y * (r0 + len));
          ctx.stroke();
          if (k % 3 === 0) {
            ctx.beginPath();
            ctx.arc(x * (r0 + len + 4), y * (r0 + len + 4), 1.6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }

      if (flare > 0 && !reduced) {
        // the climax: two shockwaves rolling outward from the rune
        for (const lag of [0, 0.25]) {
          const f = Math.max(0, Math.min(1, (age - lag) / 1.4));
          if (f <= 0 || f >= 1) continue;
          ctx.strokeStyle = `hsla(45, 95%, 80%, ${(1 - f) * 0.7})`;
          ctx.lineWidth = 2 + 6 * (1 - f);
          ctx.beginPath();
          ctx.arc(cx, cy, R * (0.3 + f * 0.85), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (flare > 0) {
        ctx.strokeStyle = `hsla(45, 95%, 75%, ${flare})`;
        ctx.shadowColor = 'hsl(45, 95%, 65%)';
        ctx.shadowBlur = 40 * flare;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, R * (0.92 + (reduced ? 0 : (1 - flare) * 0.08)), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mq.removeEventListener('change', onMq);
      offDrop();
      RINGS_.forEach((r) => engine.untap(r.role));
    };
  }, [engine]);

  return (
    <figure className="lofi-rune">
      <canvas ref={canvasRef} role="img" aria-label="The spell: one glowing ring for each instrument, moving with its sound" />
      <figcaption className="lofi-legend">
        {RINGS_.map((r) => (
          <span key={r.role} style={{ color: `hsl(${r.hue}, 80%, 70%)` }}>
            ● {r.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
