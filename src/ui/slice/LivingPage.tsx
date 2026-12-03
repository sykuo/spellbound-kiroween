/**
 * The living page: the ?slice artifact. One 2D canvas, drawn from the real music:
 *   - eight faint staff circles = the eight keys; one turn of the page = the two-bar phrase;
 *   - gold arcs = your phrase (angle = when, length = how long, circle = which key); they flare as they sound;
 *   - the inner wheel = your tapped beat (one bar per turn); ember ripples = kicks and claps as they play;
 *   - silver dotted filaments between the circles = the guitar's echo, lit when it plays;
 *   - the atmosphere = the chord sounding, deeper as layers join; the rim = the mix's actual waveform;
 *   - light rising up the rim = the cast's gathered energy; white-gold = the release.
 * Performance: device pixel ratio capped at 1.5, static artwork cached offscreen, at most 160 particles drawn
 * as small rects (additive, no blur, no shadows), nothing drawn while the tab is hidden. Reduced motion:
 * no particles, ripples or moving rim. The audio is never touched: events are read from the engine's queue.
 */
import { useEffect, useRef } from 'react';
import { heardAudioTime, type SliceEngine, type VisualEvent } from '../../audio/slice/engine';
import { BAR, S16, SHIMMER_AFTER, TAKE, ctxOf, echoes, lastIndex, sectionAt, tapsAt, timed, type Articulation, type MotifNote } from '../../audio/slice/music';
import { GUITAR_HIGH, GUITAR_LOW, GUITAR_PART, guitarPitchAt } from '../../audio/slice/guitarPart';
import { mod } from '../../audio/signature/score';
import { SEED_PHRASE } from '../../audio/slice/seed';
import { PULSE_LIFE, enqueue, takeDue } from './marks';

const MAX_PARTICLES = 160;
const MAX_RIPPLES = 10;
const DPR_CAP = 1.5;
type RGB = [number, number, number];
const GOLD: RGB = [240, 214, 150];
const WHITE_GOLD: RGB = [255, 244, 214];
const EMBER: RGB = [255, 150, 92];
const ROSE: RGB = [240, 120, 150];
const SILVER: RGB = [168, 230, 228];
/** The authored guitar part: cool teal glints, distinct from the gold arcs and the silver echo filaments. */
const TEAL: RGB = [96, 232, 214];
/** Notes the user changed are drawn in their own colour (a soft lilac), so "mine" never reads as the original gold. */
const MINE: RGB = [200, 178, 255];
/** The finished song: warm ivory ink and a gilded crown. */
const IVORY: RGB = [246, 236, 214];
/** The voice of the instrument: the melody's waveform, in spectral cyan. */
const SPECTRAL: RGB = [127, 227, 232];
/** Bars in the centrepiece waveform, and how often a new one is taken (seconds). */
const LEVEL_BARS = 44;
const LEVEL_EVERY = 0.055;
const VEIL: RGB = [140, 120, 230];
/** A four-point star (the motif used throughout the interface). */
function star(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  const k = r * 0.28;
  c.beginPath();
  c.moveTo(x, y - r);
  c.quadraticCurveTo(x + k, y - k, x + r, y);
  c.quadraticCurveTo(x + k, y + k, x, y + r);
  c.quadraticCurveTo(x - k, y + k, x - r, y);
  c.quadraticCurveTo(x - k, y - k, x, y - r);
  c.closePath();
  c.fill();
}
/**
 * The circle's rune alphabet: one original glyph per key (A–K), drawn from simple strokes in a −1…1 box with
 * y = −1 pointing outward from the circle. The same tune always writes the same incantation.
 */
const ring = (x: number, y: number, r: number): [number, number][] => Array.from({ length: 11 }, (_, i) => [x + Math.cos((i / 10) * Math.PI * 2) * r, y + Math.sin((i / 10) * Math.PI * 2) * r]);
const GLYPHS: [number, number][][][] = [
  // A: a stave with a hook at its crown
  [[[0, 1], [0, -1], [0.5, -0.55]]],
  // S: a stave with two rising branches
  [[[0, 1], [0, -1]], [[0, -0.55], [0.55, -0.95]], [[0, -0.05], [0.55, -0.45]]],
  // D: an arch above a stave
  [[[0, 1], [0, -0.25]], [[-0.55, 0], [0, -1], [0.55, 0]]],
  // F: a diamond on a stave
  [[[0, -1], [0.48, -0.42], [0, 0.16], [-0.48, -0.42], [0, -1]], [[0, 0.16], [0, 1]]],
  // G: a stave crossed
  [[[0, 1], [0, -1]], [[-0.5, -0.7], [0.5, -0.05]], [[0.5, -0.7], [-0.5, -0.05]]],
  // H: a crescent over a stave
  [[[0.42, -0.95], [-0.15, -0.8], [-0.45, -0.3], [-0.15, 0.18], [0.42, 0.32]], [[0, 0.26], [0, 1]]],
  // J: a triangle on a stave
  [[[0, -1], [0.52, 0.05], [-0.52, 0.05], [0, -1]], [[0, 0.05], [0, 1]]],
  // K: a ring above a stave, a bar across its foot
  [ring(0, -0.58, 0.38), [[0, -0.2], [0, 1]], [[-0.35, 0.62], [0.35, 0.62]]],
];
const MAX_GLINTS = 24;
/** The release state fades back to the idle look within this many seconds (Requirement 6.8: at most 2). */
const RELEASE_LIFE = 1.8;
/** Each chord's colour in the atmosphere. */
function chordColour(name: string): RGB {
  if (name.startsWith('E/G#')) return [236, 168, 98];
  if (name.startsWith('C#m')) return [196, 104, 168];
  if (name.startsWith('B')) return [84, 170, 196];
  if (name.startsWith('F#m')) return [72, 104, 210];
  if (name.startsWith('G#m')) return [140, 96, 220];
  if (name.startsWith('E') || name === 'A/E') return [246, 196, 112];
  return [112, 104, 226]; // Aadd9 and the floating endings
}
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  c: RGB;
  s: number;
}
interface Ripple {
  t0: number;
  c: RGB;
  v: number;
  big: boolean;
  life: number;
}
/** A heard note of the authored guitar part (or its pickup), at its loop angle on its key's circle. */
interface Glint {
  t0: number;
  pos: number;
  key: number;
  art: Articulation;
  len: number;
  vel: number;
}
/** The key circle nearest a guitar pitch (the guitar range spread over the eight keys). */
const keyOfPitch = (midi: number) => Math.max(0, Math.min(7, Math.round(((midi - GUITAR_LOW) / (GUITAR_HIGH - GUITAR_LOW)) * 7)));

/** A small deterministic random source, so the inscriptions are the same every time. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface CastHandlers {
  /** Called while drawing upward with the new energy (0–1). */
  onCharge(v: number): void;
  canCast(): boolean;
  charge(): number;
}

export function LivingPage({ engine, cast, reduced }: { engine: SliceEngine; cast: CastHandlers; reduced: boolean }) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const castRef = useRef(cast);
  castRef.current = cast;

  useEffect(() => {
    const cv = canvas.current!;
    const box = holder.current!;
    const ctx = cv.getContext('2d', { alpha: true })!;
    let S = 300;
    let dpr = 1;
    let cache: HTMLCanvasElement | null = null;
    const particles: Particle[] = [];
    const ripples: Ripple[] = [];
    const glints: Glint[] = [];
    const pending: VisualEvent[] = [];
    let lastSeq = 0;
    /** Flare per motif note (by index), per echo (by index), per beat notch. */
    let noteFlare: number[] = [];
    let echoFlare: number[] = [];
    const notchFlare = new Array<number>(BAR).fill(0);
    let heart = 0;
    let energy = 0.1;
    /** 0–1: how far the page has stepped back for the spell (the cast and Replay). */
    let focus = 0;
    let atmos: RGB = [112, 104, 226];
    let atmosTarget: RGB = atmos;
    let lastT = performance.now();
    let releaseT0: number | null = null;
    /** Notes the user just changed: a short ring opens at the new note. */
    const bursts: { t0: number; slot: number }[] = [];
    let lastRep = '';
    let snareT0 = -1e9;
    let raf = 0;
    /** The centrepiece: a rolling history of the mix's loudness, drawn as mirrored bars across the heart. */
    const levels = new Array<number>(LEVEL_BARS).fill(0);
    let levelClock = 0;
    /** Shimmer: four-point stars that flash where each answering note sounds. */
    const sparks: { t0: number; pos: number; key: number }[] = [];
    /** Runes written by keys played freely (not recorded): they fade. */
    const liveRunes: { t0: number; pos: number; key: number }[] = [];
    let gesture: { y0: number; c0: number; trail: { x: number; y: number }[] } | null = null;

    const geom = () => {
      const cx = S / 2;
      const cy = S / 2;
      const r0 = S * 0.2;
      const gap = S * 0.031;
      return { cx, cy, r0, gap, rKey: (k: number) => r0 + k * gap, rim: S * 0.452, beatR: S * 0.155, heartR: S * 0.075 };
    };
    /** The Cast_Affordance handle: bottom centre of the page. */
    const handle0 = () => ({ x: S / 2, y: S * 0.9, r: S * 0.045 });
    const angle = (pos: number) => -Math.PI / 2 + (2 * Math.PI * pos) / TAKE;
    /** Carve a key's rune at a moment of the phrase, on a circle of radius r, standing upright (crown outward). */
    const rune = (key: number, pos: number, r: number, size: number, c: RGB, alpha: number, lw: number) => {
      if (alpha < 0.005) return;
      const { cx, cy } = geom();
      const a = angle(pos);
      ctx.save();
      ctx.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.rotate(a + Math.PI / 2);
      ctx.strokeStyle = rgba(c, alpha);
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const line of GLYPHS[Math.max(0, Math.min(GLYPHS.length - 1, Math.round(key)))]) {
        ctx.beginPath();
        line.forEach(([x, y], i) => (i ? ctx.lineTo(x * size, y * size) : ctx.moveTo(x * size, y * size)));
        ctx.stroke();
      }
      ctx.restore();
    };

    const buildCache = () => {
      const c = document.createElement('canvas');
      c.width = Math.round(S * dpr);
      c.height = Math.round(S * dpr);
      const g = c.getContext('2d')!;
      g.scale(dpr, dpr);
      const { cx, cy, rKey, rim, beatR, heartR } = geom();
      g.lineCap = 'round';
      // the page's ground: a soft vellum disc
      const ground = g.createRadialGradient(cx, cy, S * 0.05, cx, cy, rim);
      ground.addColorStop(0, 'rgba(30,26,34,0.95)');
      ground.addColorStop(1, 'rgba(12,11,15,0.92)');
      g.fillStyle = ground;
      g.beginPath();
      g.arc(cx, cy, rim, 0, Math.PI * 2);
      g.fill();
      // (the melody's rune band is drawn live, so it can brighten with the spell; no per-key lanes)
      void rKey;
      // rim rings and the two-bar ticks (bar lines long, beats medium)
      for (const [r, a] of [[rim, 0.4], [rim - S * 0.012, 0.14]] as const) {
        g.strokeStyle = rgba(GOLD, a);
        g.lineWidth = r === rim ? 1.3 : 0.8;
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }
      for (let s = 0; s < TAKE; s++) {
        const a = angle(s);
        const len = s % 16 === 0 ? S * 0.03 : s % 4 === 0 ? S * 0.016 : S * 0.007;
        g.strokeStyle = rgba(GOLD, s % 16 === 0 ? 0.6 : s % 4 === 0 ? 0.32 : 0.16);
        g.lineWidth = s % 16 === 0 ? 1.4 : 1;
        const r1 = rim - S * 0.012;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        g.lineTo(cx + Math.cos(a) * (r1 - len), cy + Math.sin(a) * (r1 - len));
        g.stroke();
      }
      // the beat wheel: sixteen notches, the downbeats stronger
      g.strokeStyle = rgba(GOLD, 0.12);
      g.beginPath();
      g.arc(cx, cy, beatR, 0, Math.PI * 2);
      g.stroke();
      for (let s = 0; s < BAR; s++) {
        const a = -Math.PI / 2 + (2 * Math.PI * s) / BAR;
        g.strokeStyle = rgba(GOLD, s % 4 === 0 ? 0.3 : 0.14);
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * (beatR - S * 0.008), cy + Math.sin(a) * (beatR - S * 0.008));
        g.lineTo(cx + Math.cos(a) * (beatR + S * 0.008), cy + Math.sin(a) * (beatR + S * 0.008));
        g.stroke();
      }
      // the heart: two plain rings (no glyphs)
      g.strokeStyle = rgba(GOLD, 0.3);
      g.lineWidth = 1;
      for (const r of [heartR, heartR * 0.55]) {
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }
      cache = c;
    };

    const resize = () => {
      const r = box.getBoundingClientRect();
      const size = Math.max(160, Math.floor(Math.min(r.width, r.height)));
      if (size === S && cache) return;
      S = size;
      dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
      cv.width = Math.round(S * dpr);
      cv.height = Math.round(S * dpr);
      cv.style.width = `${S}px`;
      cv.style.height = `${S}px`;
      buildCache();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(box);
    resize();

    const spawn = (x: number, y: number, c: RGB, n: number, speed: number, dirX = 0, dirY = 0, life = 1.1) => {
      if (reduced) return;
      for (let i = 0; i < n && particles.length < MAX_PARTICLES; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = speed * (0.4 + Math.random() * 0.8);
        particles.push({ x, y, vx: Math.cos(a) * v + dirX, vy: Math.sin(a) * v + dirY, life: 0, max: life * (0.6 + Math.random() * 0.6), c, s: 1 + Math.random() * 1.6 });
      }
    };
    /** age = seconds since the sound was heard, so the pulse starts on the heard time. */
    const ripple = (c: RGB, v: number, big = false, age = 0) => {
      heart = Math.min(1, heart + v * 0.8);
      if (reduced) return;
      ripples.push({ t0: performance.now() - age * 1000, c, v, big, life: big ? 1.6 : PULSE_LIFE });
      if (ripples.length > MAX_RIPPLES) ripples.shift();
    };

    /** A heard event: light what it belongs to. */
    const handle = (e: VisualEvent, notes: MotifNote[], echoPos: { pos: number; key: number }[], phase: number, step: number, age: number) => {
      const { cx, cy, rKey, gap, rim } = geom();
      const at = (pos: number, r: number) => ({ x: cx + Math.cos(angle(pos)) * r, y: cy + Math.sin(angle(pos)) * r });
      const runeR = rim - S * 0.085;
      if (e.type === 'note' && e.shimmer && e.key !== undefined && e.pos !== undefined) {
        sparks.push({ t0: performance.now() - age * 1000, pos: e.pos, key: e.key });
        if (sparks.length > 16) sparks.shift();
        return;
      }
      if (e.type === 'note' && e.motif && e.key !== undefined && e.pos !== undefined) {
        // exact match first, then the nearest note on that key (so a flare never gets lost to rounding)
        let i = notes.findIndex((n) => n.key === e.key && Math.abs(mod(n.pos, TAKE) - e.pos!) < 0.01);
        if (i < 0) {
          let best = 0.75;
          notes.forEach((n, j) => {
            const d = Math.abs(mod(n.pos, TAKE) - e.pos!);
            if (n.key === e.key && Math.min(d, TAKE - d) < best) {
              best = Math.min(d, TAKE - d);
              i = j;
            }
          });
        }
        if (i >= 0 && e.inst === 'piano') {
          noteFlare[i] = 1;
          // embers rise off the rune as it is heard
          const p = at(e.pos, runeR);
          const a = angle(e.pos);
          spawn(p.x, p.y, GOLD, 3 + Math.round(energy * 4), S * 0.025, Math.cos(a) * S * 0.05, Math.sin(a) * S * 0.05);
        }
      } else if (e.type === 'note' && e.inst === 'guitar' && e.key === undefined) {
        // the authored part or its pickup: a glint at its loop angle, on the circle nearest its pitch
        if (engine.guitarPartOn() || engine.plan.guitarPart.on) {
          const pos = mod(Math.round(step * 4) / 4, TAKE);
          const key = keyOfPitch(e.midi);
          glints.push({ t0: performance.now() - age * 1000, pos, key, art: e.art ?? 'lift', len: Math.max(0.5, e.dur), vel: e.vel });
          if (glints.length > MAX_GLINTS) glints.shift();
          const p = at(pos, rKey(key));
          spawn(p.x, p.y, TEAL, e.art === 'mute' ? 1 : 2, S * 0.015);
        }
      } else if (e.type === 'note' && e.inst === 'guitar' && e.key !== undefined && e.pos !== undefined) {
        const i = echoPos.findIndex((x) => x.key === e.key && Math.abs(x.pos - e.pos!) < 0.01);
        if (i >= 0) echoFlare[i] = 1;
        const r = rKey(e.key) - gap / 2;
        const p = at(e.pos, r);
        const a = angle(e.pos);
        spawn(p.x, p.y, SILVER, 3, S * 0.02, -Math.sin(a) * S * 0.06, Math.cos(a) * S * 0.06, 0.9);
      } else if (e.type === 'live') {
        const p = at(phase, runeR);
        spawn(p.x, p.y, WHITE_GOLD, 6, S * 0.05);
        // while recording, the note is carved for good (it is in the take); otherwise it is written for a moment
        if (!engine.take) {
          liveRunes.push({ t0: performance.now() - age * 1000, pos: phase, key: e.key });
          if (liveRunes.length > 24) liveRunes.shift();
        }
        heart = Math.min(1, heart + 0.25);
      } else if (e.type === 'tap') {
        ripple(EMBER, 0.9, false, age);
        notchFlare[mod(Math.round(step), BAR)] = 1;
      } else if (e.type === 'drum') {
        if (e.kind === 'kick') {
          ripple(EMBER, e.vel, false, age);
          notchFlare[mod(Math.round(step), BAR)] = 1;
        } else if (e.kind === 'clap' || e.kind === 'snare') {
          ripple(ROSE, e.vel * 0.6, false, age);
          snareT0 = performance.now() - age * 1000;
        }
        else if (e.kind === 'crash') {
          ripple(WHITE_GOLD, 1, true);
          spawn(cx, cy, WHITE_GOLD, 50, S * 0.32, 0, 0, 1.6);
        }
      } else if (e.type === 'chord') atmosTarget = chordColour(e.name);
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      const p = engine.plan;
      const h = engine.heardStep();
      const playing = engine.mode !== 'stopped';
      const { cx, cy, rKey: rKey0, gap, rim, beatR, heartR } = geom();
      /** The band the melody's runes are carved in. */
      const runeR = rim - S * 0.085;
      /** The cast reshapes the page: the key circles draw together while gathering and in the breath, then open outward at the release. */
      let conv = 0;
      let rScale = 1;
      const rKey = (k: number) => {
        const b = rKey0(k);
        return (b + (rKey0(3.5) - b) * conv) * rScale;
      };

      // what is on the page
      const take = engine.take;
      const motif = p.motif;
      const notes: MotifNote[] = take
        ? take.notes.map((n, i) => (Object.values(take.open).includes(i) ? { ...n, len: Math.max(0.25, Math.min(h, take.end) - (take.start + n.pos)) } : n))
        : motif && !p.muted
          ? timed(motif.notes, p.timing)
          : [];
      if (noteFlare.length !== notes.length) noteFlare = new Array(notes.length).fill(0);
      const guitarOn = !!motif && engine.guitarOn();
      const ech = guitarOn && !take && !p.muted && motif ? echoes(timed(motif.notes, p.timing)) : [];
      if (echoFlare.length !== ech.length) echoFlare = new Array(ech.length).fill(0);
      const origin = take ? take.start : p.releaseBar !== null && h >= p.releaseBar * BAR ? p.releaseBar * BAR : p.riseBar !== null && h >= p.riseBar * BAR ? p.riseBar * BAR : (motif?.origin ?? 0);
      const phase = mod(h - origin, TAKE);
      const sec = sectionAt(Math.floor(Math.max(0, h) / BAR), p.riseBar, p.releaseBar);
      const bar = Math.floor(Math.max(0, h) / BAR);
      const sounding = tapsAt(bar, p);
      const beatOn = !!sounding || (!!p.beat && !p.beatMuted) || p.riseBar !== null;
      const partOn = engine.guitarPartOn();
      const layers = (motif ? 1 : 0) + (beatOn ? 1 : 0) + (guitarOn || partOn ? 1 : 0);
      const charge = castRef.current.charge();

      // heard events (the queue is filled by the scheduler a little ahead of time)
      const tHeard = heardAudioTime();
      const vis = engine.vis;
      for (let i = vis.length - 1; i >= 0 && vis[i].seq > lastSeq; i--) pending.push(vis[i]);
      if (vis.length) lastSeq = Math.max(lastSeq, vis[vis.length - 1].seq);
      const { due, rest } = takeDue(pending, tHeard);
      pending.length = 0;
      pending.push(...enqueue([], rest));
      for (const { rec: e, age } of due) handle(e, notes, ech, phase, h - age / S16, age);

      // the waveform and its loudness
      const wave = reduced ? null : engine.waveform();
      let rms = 0;
      if (wave) {
        for (let i = 0; i < wave.length; i += 4) rms += wave[i] * wave[i];
        rms = Math.sqrt(rms / (wave.length / 4));
      }
      // the release state: stamped when the heard position first crosses the release bar, back to idle within RELEASE_LIFE
      if (p.releaseBar === null) releaseT0 = null;
      else if (releaseT0 === null && h >= p.releaseBar * BAR && playing) releaseT0 = now;
      const relAge = releaseT0 === null ? Infinity : (now - releaseT0) / 1000;
      const rel = relAge < RELEASE_LIFE ? 1 - relAge / RELEASE_LIFE : 0;
      /** Gathering charge, 0 to 1, only before the release lands. */
      const gather = p.releaseBar === null ? Math.max(0, Math.min(1, charge)) : 0;
      const base =
        sec.name === 'release' ? 0.4 + 0.5 * rel : sec.name === 'anticipation' ? 0.25 + 0.55 * charge : sec.name === 'afterglow' ? 0.4 : sec.name === 'final' ? 0.25 : 0.08 + 0.07 * layers;
      const target = playing ? Math.min(1, base + rms * 1.2) : 0.12;
      energy = lerp(energy, target, Math.min(1, dt * 3));
      atmos = mix(atmos, atmosTarget, Math.min(1, dt * 1.5));
      heart = Math.max(0, heart - dt * 2.2);
      for (let i = 0; i < noteFlare.length; i++) noteFlare[i] = Math.max(0, noteFlare[i] - dt * 1.4);
      for (let i = 0; i < echoFlare.length; i++) echoFlare[i] = Math.max(0, echoFlare[i] - dt * 1.6);
      for (let i = 0; i < BAR; i++) notchFlare[i] = Math.max(0, notchFlare[i] - dt * 3);
      const ink = mix(GOLD, WHITE_GOLD, Math.min(1, rel * 0.85 + gather * 0.7));
      // the cast, timed by the transport: gathering (the charge), the breath bar just before the release, the release
      const planned = p.releaseBar !== null && h < p.releaseBar * BAR;
      const inBreath = sec.name === 'anticipation' && sec.breath;
      const breathQ = inBreath ? Math.max(0, Math.min(1, mod(h, BAR) / BAR)) : 0;
      const tension = planned ? 1 : gather;
      conv = rel > 0.003 ? 0 : inBreath ? 0.34 + 0.14 * breathQ : 0.3 * tension;
      rScale = 1 + 0.14 * rel * rel;
      /** The finished song: after the release has passed, and on the Replay page. */
      const completed = p.releaseBar !== null && (!playing || sec.name === 'afterglow' || sec.name === 'final');
      // from the cast on (and on Replay), the user's spell is the centrepiece: the melody's arcs, its waveform, the
      // centre bars and the hand step back, so the constellation and its sigil read clearly
      focus = lerp(focus, p.riseBar !== null || completed ? 1 : 0, Math.min(1, dt * 2.5));
      const quiet = 1 - 0.75 * focus;
      const seedShaped = !take && notes.length === SEED_PHRASE.notes.length;
      const rep = engine.replacements;
      const repKey = JSON.stringify(rep);
      if (repKey !== lastRep) {
        if (lastRep && engine.creating) {
          const before = JSON.parse(lastRep) as Record<string, number>;
          for (let s = 0; s < SEED_PHRASE.slots.length; s++) if (before[s] !== rep[s] && rep[s] !== undefined) bursts.push({ t0: now, slot: s });
          if (bursts.length > 6) bursts.splice(0, bursts.length - 6);
        }
        lastRep = repKey;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, S, S);

      // the atmosphere: the chord's colour, deeper with each layer and with the music's energy
      const atmosA = (beatOn ? 0.1 : 0.04) + 0.05 * layers + 0.28 * energy + 0.16 * gather + 0.2 * rel;
      const g = ctx.createRadialGradient(cx, cy, S * 0.05, cx, cy, S * 0.5);
      g.addColorStop(0, rgba(atmos, atmosA));
      g.addColorStop(0.7, rgba(atmos, atmosA * 0.35));
      g.addColorStop(1, rgba(atmos, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      if (cache) {
        // the page's fine lanes and wheels fade back while the spell is the centrepiece (the rim stays)
        ctx.globalAlpha = 1 - 0.55 * focus;
        ctx.drawImage(cache, 0, 0, S, S);
        ctx.globalAlpha = 1;
      }
      // the centrepiece: the mix's loudness over the last few seconds, as mirrored bars across the heart (newest on
      // the right), softly behind the heart's rings and glow; clipped to a circle inside the rhythm wheel
      levelClock += dt;
      while (levelClock >= LEVEL_EVERY) {
        levelClock -= LEVEL_EVERY;
        levels.shift();
        levels.push(playing ? Math.min(1, rms * 4.2) : 0);
      }
      {
        const R = beatR * 0.92 * (1 - 0.35 * focus);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, R, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalCompositeOperation = 'lighter';
        const w = (2 * R) / LEVEL_BARS;
        for (let i = 0; i < LEVEL_BARS; i++) {
          const x = cx - R + (i + 0.5) * w;
          const edge = Math.sqrt(Math.max(0, R * R - (x - cx) * (x - cx)));
          const h = Math.max(S * 0.004, Math.min(edge * 0.92, levels[i] * R * 0.95));
          const fresh = 0.35 + 0.65 * (i / LEVEL_BARS);
          ctx.fillStyle = rgba(p.spells.veil ? mix(SPECTRAL, VEIL, 0.6) : mix(SPECTRAL, WHITE_GOLD, 0.35), (0.12 + 0.3 * energy + 0.25 * rel) * fresh * (1 - 0.5 * focus));
          ctx.fillRect(x - w * 0.28, cy - h, w * 0.56, h * 2);
        }
        ctx.restore();
      }
      // the breath before the release: the page darkens as the last bar runs out
      if (inBreath) {
        // circular, fading out before the canvas edge, so the darkening has no square boundary either
        const dim = ctx.createRadialGradient(cx, cy, 0, cx, cy, S * 0.5);
        dim.addColorStop(0, `rgba(6,5,8,${(0.45 * breathQ).toFixed(3)})`);
        dim.addColorStop(0.85, `rgba(6,5,8,${(0.3 * breathQ).toFixed(3)})`);
        dim.addColorStop(1, 'rgba(6,5,8,0)');
        ctx.fillStyle = dim;
        ctx.fillRect(0, 0, S, S);
      }

      ctx.lineCap = 'round';
      ctx.globalCompositeOperation = 'lighter';

      // each layer leaves its own lasting mark on the page: the groove an ember wheel, the guitar a teal band
      if (beatOn && focus < 0.95) {
        ctx.strokeStyle = rgba(EMBER, (0.22 + 0.25 * heart) * quiet);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, beatR, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (partOn) {
        ctx.setLineDash([2, 6]);
        ctx.strokeStyle = rgba(TEAL, 0.3);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, rKey(7) + gap * 0.9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // the snare and clap: eight short spokes around the wheel, gone in a moment
      const snQ = (now - snareT0) / 300;
      if (snQ >= 0 && snQ < 1 && !reduced) {
        ctx.strokeStyle = rgba(ROSE, 0.7 * (1 - snQ));
        ctx.lineWidth = 1.4;
        for (let s = 0; s < 8; s++) {
          const a = (s / 8) * Math.PI * 2 + Math.PI / 8;
          const r0 = beatR + S * 0.018;
          const r1 = r0 + S * (0.02 + 0.015 * snQ);
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
          ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
          ctx.stroke();
        }
      }
      // the breath: a bright ring closes in from the rim to the heart over the bar before the release
      if (inBreath) {
        const r = lerp(rim, heartR, breathQ);
        ctx.strokeStyle = rgba(WHITE_GOLD, 0.35 + 0.55 * breathQ);
        ctx.lineWidth = 1.5 + 2 * breathQ;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      // the release: rays thrown outward from the heart as the page opens
      if (rel > 0.003) {
        const reach = lerp(rim * 0.55, rim * 1.06, Math.sqrt(1 - rel));
        ctx.strokeStyle = rgba(WHITE_GOLD, 0.55 * rel);
        ctx.lineWidth = 1.2;
        for (let s = 0; s < 28; s++) {
          const a = (s / 28) * Math.PI * 2 + (reduced ? 0 : 0.25 * (1 - rel));
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * heartR * 1.3, cy + Math.sin(a) * heartR * 1.3);
          ctx.lineTo(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
          ctx.stroke();
        }
      }
      // the finished song: a gilded crown ring with seven seals and a crowned star, the page's lasting change
      if (completed) {
        const cr = rim + S * 0.022;
        ctx.strokeStyle = rgba(GOLD, 0.55);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.stroke();
        for (let s = 0; s < 7; s++) {
          const a = -Math.PI / 2 + (s / 7) * Math.PI * 2;
          const x = cx + Math.cos(a) * cr;
          const y = cy + Math.sin(a) * cr;
          const d = S * 0.012;
          ctx.fillStyle = rgba(IVORY, 0.85);
          ctx.beginPath();
          ctx.moveTo(x, y - d);
          ctx.lineTo(x + d * 0.7, y);
          ctx.lineTo(x, y + d);
          ctx.lineTo(x - d * 0.7, y);
          ctx.closePath();
          ctx.fill();
        }
        // the heart stays lit: the song is complete
        ctx.strokeStyle = rgba(IVORY, 0.55);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, heartR * 1.25, 0, Math.PI * 2);
        ctx.stroke();
      }

      // the release lights the whole page
      const glowA = (Math.max(0, energy - 0.35) * 0.22 + gather * 0.2 + rel * 0.25) * (1 - 0.7 * focus);
      if (glowA > 0.005) {
        // the rune band's rings catch the light
        ctx.lineWidth = 1 + gather + rel;
        for (const r of [runeR - S * 0.034, runeR + S * 0.034]) {
          ctx.strokeStyle = rgba(mix(atmos, WHITE_GOLD, 0.6), glowA);
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // gathering: the whole rim brightens in proportion to the charge (static, so it also serves reduced motion)
      if (gather > 0.005) {
        ctx.strokeStyle = rgba(WHITE_GOLD, 0.05 + 0.4 * gather);
        ctx.lineWidth = 1 + 1.5 * gather;
        ctx.beginPath();
        ctx.arc(cx, cy, rim, 0, Math.PI * 2);
        ctx.stroke();
      }
      // the release: one bright bloom ring and a brief white-gold wash, gone within RELEASE_LIFE
      if (rel > 0.003) {
        // light from the circle outward, falling to nothing before the canvas edge (a non-zero outer stop painted with
        // fillRect lit the whole square: the rectangular bloom)
        const wash = ctx.createRadialGradient(cx, cy, 0, cx, cy, rim);
        wash.addColorStop(0, rgba(WHITE_GOLD, 0.35 * rel * rel));
        wash.addColorStop(0.6, rgba(WHITE_GOLD, 0.12 * rel * rel));
        wash.addColorStop(1, rgba(WHITE_GOLD, 0));
        ctx.fillStyle = wash;
        ctx.fillRect(0, 0, S, S);
        const q = 1 - rel;
        const br = reduced ? rim : S * (0.06 + 0.42 * Math.sqrt(q));
        ctx.strokeStyle = rgba(WHITE_GOLD, reduced ? 0.7 * rel : 0.95 * rel * rel);
        ctx.lineWidth = reduced ? 3 : 4 * rel + 1;
        ctx.beginPath();
        ctx.arc(cx, cy, br, 0, Math.PI * 2);
        ctx.stroke();
      }

      // the rim: the mix's actual waveform
      if (wave && playing) {
        ctx.strokeStyle = rgba(mix(GOLD, atmos, 0.35), 0.12 + energy * 0.25);
        ctx.lineWidth = 1;
        ctx.beginPath();
        const n = 128;
        const amp = S * (0.03 + 0.05 * energy);
        for (let i = 0; i <= n; i++) {
          const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
          const w = wave[(i * 2) % wave.length] ?? 0;
          const r = rim + S * 0.006 + w * amp;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // the cast: light climbing both sides of the rim from the bottom
      // (only while gathering: once released, the light has gone into the music)
      if (p.releaseBar === null && (charge > 0.005 || sec.name === 'anticipation')) {
        const reach = Math.PI * Math.max(charge, 0.02);
        ctx.lineWidth = 3;
        ctx.strokeStyle = rgba(WHITE_GOLD, 0.35 + 0.5 * charge);
        ctx.beginPath();
        ctx.arc(cx, cy, rim, Math.PI / 2, Math.PI / 2 + reach);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, rim, Math.PI / 2 - reach, Math.PI / 2);
        ctx.stroke();
        if (!reduced && Math.random() < charge * 0.9) {
          const side = Math.random() < 0.5 ? 1 : -1;
          const a = Math.PI / 2 + side * reach * Math.random();
          spawn(cx + Math.cos(a) * rim, cy + Math.sin(a) * rim, WHITE_GOLD, 1, S * 0.01, 0, -S * (0.08 + 0.15 * charge), 1.4);
        }
      }

      // the Cast_Affordance: a glowing rune at the foot of the page; press it and draw upward
      if (castRef.current.canCast() && motif && p.releaseBar === null) {
        const { x: hx, y: hy, r: hr } = handle0();
        const begun = charge > 0.005 || p.riseBar !== null;
        const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 420);
        const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, hr * 2.2);
        glow.addColorStop(0, rgba(WHITE_GOLD, 0.28 + 0.2 * pulse + 0.3 * charge));
        glow.addColorStop(1, rgba(WHITE_GOLD, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(hx, hy, hr * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = rgba(WHITE_GOLD, 0.45 + 0.3 * pulse);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(hx, hy, hr, 0, Math.PI * 2);
        ctx.stroke();
        // charge progress around the handle
        if (begun) {
          ctx.strokeStyle = rgba(WHITE_GOLD, 0.95);
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(hx, hy, hr + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, charge));
          ctx.stroke();
        }
        // upward chevrons, rising
        ctx.strokeStyle = rgba(WHITE_GOLD, 0.6 + 0.35 * pulse);
        ctx.lineWidth = 1.8;
        const drift = reduced ? 0 : ((now / 900) % 1) * hr * 0.3;
        for (let k = 0; k < 2; k++) {
          const y = hy + hr * 0.35 - k * hr * 0.5 - drift;
          ctx.beginPath();
          ctx.moveTo(hx - hr * 0.42, y + hr * 0.26);
          ctx.lineTo(hx, y - hr * 0.1);
          ctx.lineTo(hx + hr * 0.42, y + hr * 0.26);
          ctx.stroke();
        }
        // (the instruction lives in the Cast panel, not as a label on the circle)
      }

      // the guitar: silver dotted filaments between the circles, in your rests
      if (ech.length) {
        ctx.setLineDash([1.5, 4]);
        ech.forEach((e, i) => {
          const r = rKey(e.key) - gap / 2;
          ctx.strokeStyle = rgba(SILVER, 0.28 + 0.6 * echoFlare[i]);
          ctx.lineWidth = 1.4 + 1.6 * echoFlare[i];
          ctx.beginPath();
          ctx.arc(cx, cy, r, angle(e.pos), angle(e.pos + e.len));
          ctx.stroke();
        });
        ctx.setLineDash([]);
      }

      // the authored guitar: its notes as a faint persistent pattern (small diamonds on the circle of each pitch),
      // and the notes just heard as bright strokes: ring leaves a fading trail, lift a short stroke, mute a tick
      if (partOn) {
        const cc = ctxOf(p);
        for (const n of GUITAR_PART.notes) {
          const k = keyOfPitch(guitarPitchAt(n, n.pos, cc));
          const a = angle(mod(n.pos, TAKE));
          const r = rKey(k) - gap * 0.5;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          const d = n.art === 'mute' ? 1.6 : 2.6 + n.len * 0.25;
          ctx.strokeStyle = rgba(TEAL, 0.2 + 0.18 * n.vel);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y - d);
          ctx.lineTo(x + d, y);
          ctx.lineTo(x, y + d);
          ctx.lineTo(x - d, y);
          ctx.closePath();
          ctx.stroke();
        }
      }
      for (let i = glints.length - 1; i >= 0; i--) {
        const gl = glints[i];
        const life = gl.art === 'ring' ? 1.4 : gl.art === 'lift' ? 0.8 : 0.45;
        const q = (performance.now() - gl.t0) / 1000 / life;
        if (q >= 1) {
          glints.splice(i, 1);
          continue;
        }
        const a0 = angle(gl.pos);
        const r = rKey(gl.key) - gap * 0.5;
        const fade = (1 - q) * (1 - q);
        if (gl.art === 'mute') {
          ctx.strokeStyle = rgba(TEAL, 0.9 * fade);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a0) * (r - gap * 0.4), cy + Math.sin(a0) * (r - gap * 0.4));
          ctx.lineTo(cx + Math.cos(a0) * (r + gap * 0.4), cy + Math.sin(a0) * (r + gap * 0.4));
          ctx.stroke();
        } else {
          const span = gl.art === 'ring' ? Math.min(gl.len, 8) + q * 6 : Math.min(gl.len, 3);
          const w = gl.art === 'ring' ? 2.2 : 1.6;
          // a diamond head and a thin stroke trailing behind it
          ctx.strokeStyle = rgba(TEAL, (0.35 + 0.55 * gl.vel) * fade);
          ctx.lineWidth = w;
          ctx.beginPath();
          ctx.arc(cx, cy, r, angle(gl.pos - (gl.art === 'ring' ? q * 6 : 0)), angle(gl.pos + span * (1 - q * 0.5)));
          ctx.stroke();
          const d = 3 + 2.5 * fade;
          ctx.fillStyle = rgba(WHITE_GOLD, 0.8 * fade);
          const x = cx + Math.cos(a0) * r;
          const y = cy + Math.sin(a0) * r;
          ctx.beginPath();
          ctx.moveTo(x, y - d);
          ctx.lineTo(x + d, y);
          ctx.lineTo(x, y + d);
          ctx.lineTo(x - d, y);
          ctx.closePath();
          ctx.fill();
        }
      }

      // ── the summoning circle: the melody is an incantation carved as runes in a band around the circle ──
      // Each note is its key's rune, at the moment it plays in the phrase (angle), standing upright on the band. Held
      // notes draw a faint carved line after their rune. A rune flares as it is heard. Keys played freely leave runes
      // that fade; recorded ones stay carved. Each enchantment adds its own mark to the band.
      const sp = p.spells;
      const dim = 1 - 0.35 * focus;
      const bandIn = runeR - S * 0.034;
      const bandOut = runeR + S * 0.034;
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(GOLD, (0.22 + 0.25 * gather + 0.3 * rel + (notes.length ? 0.08 : 0)) * dim);
      for (const r of [bandIn, bandOut]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      // small studs on the band's rings, one per beat of the phrase
      ctx.fillStyle = rgba(GOLD, 0.3 * dim);
      for (let s = 0; s < TAKE; s += 4) {
        const a = angle(s);
        for (const r of [bandIn, bandOut]) {
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, s % 16 === 0 ? 1.6 : 1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Veil: a violet mist laid over the band
      if (sp.veil) {
        const haze = ctx.createRadialGradient(cx, cy, bandIn - S * 0.03, cx, cy, bandOut + S * 0.03);
        haze.addColorStop(0, rgba(VEIL, 0));
        haze.addColorStop(0.5, rgba(VEIL, 0.2));
        haze.addColorStop(1, rgba(VEIL, 0));
        ctx.fillStyle = haze;
        ctx.beginPath();
        ctx.arc(cx, cy, bandOut + S * 0.03, 0, Math.PI * 2);
        ctx.fill();
      }
      const li = lastIndex(notes);
      const slotOf = new Map<number, number>();
      if (seedShaped) SEED_PHRASE.slots.forEach((ni, s) => slotOf.set(ni, s));
      const showSlots = engine.slotArmed && seedShaped;
      // Echo: the incantation repeats as a faint inner line of smaller runes, a moment behind
      if (sp.echo) notes.forEach((n) => rune(n.key, n.pos - 1, runeR - S * 0.062, S * 0.012, sp.veil ? VEIL : IVORY, 0.3 * dim, 1));
      notes.forEach((n, i) => {
        let f = noteFlare[i] ?? 0;
        if (i === li && (sec.name === 'final' || (!playing && p.releaseBar !== null))) f = Math.max(f, 0.6);
        const slot = slotOf.get(i);
        const mine = slot !== undefined && rep[slot] !== undefined && engine.melodyMode === 'mine';
        const c0 = take ? WHITE_GOLD : mine ? MINE : completed ? IVORY : ink;
        const c = sp.veil ? mix(c0, VEIL, 0.45) : c0;
        // a held note's carved line along the band, after its rune
        if (n.len > 1.6) {
          ctx.strokeStyle = rgba(c, (0.16 + 0.3 * f) * dim);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(cx, cy, runeR + S * 0.026, angle(n.pos + 0.9), angle(n.pos + Math.min(n.len, TAKE - 1)));
          ctx.stroke();
        }
        if (f > 0.05) rune(n.key, n.pos, runeR, S * 0.02 * (1 + 0.3 * f), c, 0.22 * f * dim, 4.5);
        rune(n.key, n.pos, runeR, S * 0.019 * (1 + 0.25 * f), mix(c, WHITE_GOLD, 0.6 * f), (0.6 + 0.15 * energy + 0.4 * f) * dim, 1.3 + 0.9 * f);
      });
      // runes from keys played freely: written for a moment, then fading
      for (let i = liveRunes.length - 1; i >= 0; i--) {
        const lr = liveRunes[i];
        const q = (now - lr.t0) / 1600;
        if (q >= 1) {
          liveRunes.splice(i, 1);
          continue;
        }
        const fade = (1 - q) * (1 - q);
        if (q < 0.3) rune(lr.key, lr.pos, runeR, S * 0.021, WHITE_GOLD, 0.25 * (1 - q / 0.3), 5);
        rune(lr.key, lr.pos, runeR, S * 0.019, mix(GOLD, WHITE_GOLD, fade), 0.85 * fade, 1.3);
      }
      // Shimmer: a star flashes on the band beside the note it answers, and a crown of small stars circles the band
      for (let i = sparks.length - 1; i >= 0; i--) {
        const sk = sparks[i];
        const q = (performance.now() - sk.t0) / 900;
        if (q >= 1 || q < 0) {
          if (q >= 1) sparks.splice(i, 1);
          continue;
        }
        const a = angle(sk.pos + SHIMMER_AFTER + 0.8);
        const r = bandOut + S * 0.02;
        ctx.fillStyle = rgba(WHITE_GOLD, 0.95 * (1 - q));
        star(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, S * (0.01 + 0.01 * (reduced ? 0.5 : Math.sin(q * Math.PI))));
      }
      if (sp.shimmer) {
        ctx.fillStyle = rgba(WHITE_GOLD, 0.4 * dim);
        for (let s = 0; s < 16; s++) {
          const a = -Math.PI / 2 + (s / 16) * Math.PI * 2 + (reduced ? 0 : now / 12000);
          star(ctx, cx + Math.cos(a) * (bandOut + S * 0.02), cy + Math.sin(a) * (bandOut + S * 0.02), S * 0.005);
        }
      }

      // the glowing note (the one a key press changes): a bright ring on it, and along its spoke a small dot on every
      // key circle whose note fits there, the same keys marked on the keyboard below
      if (showSlots) {
        const ni = SEED_PHRASE.slots[engine.chosenSlot];
        const n = notes[ni];
        if (n) {
          const r = rKey(n.key);
          const a0 = angle(n.pos);
          const a1 = angle(n.pos + Math.max(0.35, Math.min(n.len, TAKE)));
          const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now / 260);
          ctx.strokeStyle = rgba(ROSE, 0.25);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a0) * (rKey(0) - gap * 0.6), cy + Math.sin(a0) * (rKey(0) - gap * 0.6));
          ctx.lineTo(cx + Math.cos(a0) * (rKey(7) + gap * 0.6), cy + Math.sin(a0) * (rKey(7) + gap * 0.6));
          ctx.stroke();
          ctx.strokeStyle = rgba(ROSE, 0.55 + 0.35 * pulse);
          ctx.lineWidth = 5 + 2 * pulse;
          ctx.beginPath();
          ctx.arc(cx, cy, r, a0, a1);
          ctx.stroke();
          ctx.strokeStyle = rgba(WHITE_GOLD, 0.35 + 0.4 * pulse);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, 7 + 4 * pulse, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // a note just changed: a ring opens at its new place
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        const q = (now - b.t0) / 700;
        const n = notes[SEED_PHRASE.slots[b.slot]];
        if (q >= 1 || !n) {
          bursts.splice(i, 1);
          continue;
        }
        const r = rKey(n.key);
        const a = angle(n.pos);
        ctx.strokeStyle = rgba(MINE, 0.9 * (1 - q));
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, reduced ? 10 : 5 + 22 * q, 0, Math.PI * 2);
        ctx.stroke();
      }
      // the hand: where the phrase is
      // the quill: a point of light moving along the band where the phrase is now, a short trail of light behind it
      // (it brightens and pulses while the book waits to record)
      if (playing && focus < 0.5) {
        const a = angle(phase);
        const waiting = engine.armed && !take;
        const k = waiting ? 0.6 + 0.4 * Math.sin(now / 200) : take ? 1 : 0.6;
        ctx.strokeStyle = rgba(WHITE_GOLD, 0.35 * k);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, runeR + S * 0.034, a - 0.32, a);
        ctx.stroke();
        const x = cx + Math.cos(a) * (runeR + S * 0.034);
        const y = cy + Math.sin(a) * (runeR + S * 0.034);
        const halo = ctx.createRadialGradient(x, y, 0, x, y, S * 0.03);
        halo.addColorStop(0, rgba(WHITE_GOLD, 0.55 * k));
        halo.addColorStop(1, rgba(WHITE_GOLD, 0));
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(x, y, S * 0.03, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = rgba(WHITE_GOLD, 0.95 * k);
        star(ctx, x, y, S * 0.009);
      }
      if (take) {
        // the take fills the rim as it is written
        const prog = Math.max(0, Math.min(1, (h - take.start) / TAKE));
        ctx.strokeStyle = rgba(WHITE_GOLD, 0.7);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, rim - S * 0.02, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
        ctx.stroke();
      }

      // the beat wheel: your taps, lit as they play
      const taps = sounding?.taps ?? p.beat?.taps ?? (p.riseBar !== null ? [0, 10] : []);
      const bt = engine.beatTake;
      const shown = bt ? [...new Set(bt.taps.map((t) => mod(Math.round(t - bt.start), BAR)))] : beatOn ? taps : [];
      for (const s of shown) {
        const a = -Math.PI / 2 + (2 * Math.PI * s) / BAR;
        const f = notchFlare[s];
        // the rhythm ring: each tap is a small four-point star set in the inner ring, flaring with each kick
        ctx.fillStyle = rgba(bt ? WHITE_GOLD : EMBER, (0.65 + 0.35 * f) * (1 - 0.3 * focus));
        star(ctx, cx + Math.cos(a) * beatR, cy + Math.sin(a) * beatR, S * (0.009 + 0.007 * f));
      }
      if (playing && (beatOn || bt)) {
        const a = -Math.PI / 2 + (2 * Math.PI * mod(h, BAR)) / BAR;
        ctx.fillStyle = rgba(EMBER, 0.5);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * (beatR + S * 0.02), cy + Math.sin(a) * (beatR + S * 0.02), 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // ripples from the heart: the beat as it plays
      const tNow = performance.now();
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        const q = (tNow - rp.t0) / 1000 / rp.life;
        if (q >= 1) {
          ripples.splice(i, 1);
          continue;
        }
        const r = S * (0.08 + (rp.big ? 0.42 : 0.3) * Math.sqrt(q));
        ctx.strokeStyle = rgba(rp.c, (1 - q) * (1 - q) * rp.v * (rp.big ? 0.8 : 0.45) * (rp.big ? 1 : 1 - 0.6 * focus));
        ctx.lineWidth = rp.big ? 2.5 : 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (heart > 0.01) {
        ctx.fillStyle = rgba(mix(EMBER, WHITE_GOLD, energy), heart * 0.35);
        ctx.beginPath();
        ctx.arc(cx, cy, S * 0.03 * (1 + heart), 0, Math.PI * 2);
        ctx.fill();
        // the kick: the heart's ring flashes ember and swells with each beat
        ctx.strokeStyle = rgba(EMBER, heart * 0.7);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, heartR * (1 + 0.25 * heart), 0, Math.PI * 2);
        ctx.stroke();
      }

      // particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const q = particles[i];
        q.life += dt;
        if (q.life >= q.max) {
          particles[i] = particles[particles.length - 1];
          particles.pop();
          continue;
        }
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.vx *= 0.97;
        q.vy *= 0.97;
        const a = 1 - q.life / q.max;
        ctx.fillStyle = rgba(q.c, a * 0.85);
        ctx.fillRect(q.x - q.s / 2, q.y - q.s / 2, q.s, q.s);
      }

      // the casting trail
      if (gesture && gesture.trail.length > 1) {
        ctx.strokeStyle = rgba(WHITE_GOLD, 0.6);
        ctx.lineWidth = 2;
        ctx.beginPath();
        gesture.trail.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    };
    raf = requestAnimationFrame(frame);

    // the cast: press on the page and draw upward
    const local = (ev: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    const down = (ev: PointerEvent) => {
      if (!castRef.current.canCast()) return;
      const pt = local(ev);
      // only the handle (and the foot of the page around it) begins the gesture
      const hd = handle0();
      if (Math.abs(pt.x - hd.x) > S * 0.22 || pt.y < hd.y - hd.r * 3 || pt.y > S) return;
      ev.preventDefault();
      cv.setPointerCapture(ev.pointerId);
      gesture = { y0: pt.y, c0: castRef.current.charge(), trail: [pt] };
    };
    const move = (ev: PointerEvent) => {
      if (!gesture) return;
      const pt = local(ev);
      gesture.trail.push(pt);
      if (gesture.trail.length > 14) gesture.trail.shift();
      castRef.current.onCharge(gesture.c0 + (gesture.y0 - pt.y) / (S * 0.6));
    };
    const up = () => {
      gesture = null;
    };
    cv.addEventListener('pointerdown', down);
    cv.addEventListener('pointermove', move);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('lostpointercapture', up);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      cv.removeEventListener('pointerdown', down);
      cv.removeEventListener('pointermove', move);
      cv.removeEventListener('pointerup', up);
      cv.removeEventListener('pointercancel', up);
      cv.removeEventListener('lostpointercapture', up);
    };
  }, [engine, reduced]);

  return (
    <div className="lp" ref={holder}>
      <canvas ref={canvas} className="lp-canvas" role="img" aria-label="Your summoning circle: your melody carved as runes, with your rhythm and spells, drawn as they play." />
    </div>
  );
}
