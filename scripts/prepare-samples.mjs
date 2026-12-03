#!/usr/bin/env node
/**
 * Reproducibly builds the hybrid-dark sample set from the Versilian Community Sample
 * Library (VCSL, CC0 1.0), pinned to one commit. No dependencies (Node >= 18 fetch).
 *
 * For each source file: download → decode WAV (PCM 16/24/32 or float32) → mix to mono →
 * trim leading silence → cut at decay/max length with fade-out → normalize → write 16-bit WAV.
 * Pitched percussion (timpani) gets its pitch estimated (YIN) so the sampler can retune it;
 * the harp (whose file names state the note) is used to sanity-check that estimator.
 *
 * Output: public/audio/hybrid-dark/** and src/audio/sets/hybrid-dark/samples.gen.ts
 * Usage:  npm run prepare-samples
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'public', 'audio', 'hybrid-dark');
const MANIFEST = join(ROOT, 'src', 'audio', 'sets', 'hybrid-dark', 'samples.gen.ts');

export const VCSL_COMMIT = 'c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e';
const rawUrl = (path) =>
  `https://raw.githubusercontent.com/sgossner/VCSL/${VCSL_COMMIT}/${path.split('/').map(encodeURIComponent).join('/')}`;

const HARP = 'Chordophones/Composite Chordophones/Concert Harp';
const TIMP = 'Membranophones/Struck Membranophones/Timpani 1';
const BD = 'Membranophones/Struck Membranophones/Bass Drum 1';
const FRAME = 'Membranophones/Struck Membranophones/Frame Drum';
const CYM = 'Idiophones/Struck Idiophones/Suspended Cymbal 1';
const GONG = 'Idiophones/Struck Idiophones/Gong 1';

/** out: path under OUT_DIR. pitch: estimate pitch in [fmin,fmax] Hz. expect: known note (harp). */
const SOURCES = [
  ...[['A2', 'mf1'], ['C3', 'mf3'], ['E3', 'mf1'], ['G3', 'mf1'], ['B3', 'mf1'], ['D4', 'mf1'],
    ['F4', 'mf1'], ['A4', 'mf1'], ['C5', 'mf1'], ['E5', 'mf1'], ['G5', 'mf1'], ['B5', 'mf1']].map(([n, dyn]) => ({
    out: `harp/${n}.wav`, src: `${HARP}/KSHarp_${n}_${dyn}.wav`, maxSec: 2.6, fade: 0.4,
    pitch: [60, 1200], expect: n,
  })),
  ...[['timp1', 'Timpani1_Hit_v3_rr3_Sum.wav'], ['timp2', 'Timpani2_Hit_v3_rr1_Sum.wav'],
    ['timp3', 'Timpani3_Hit_v3_rr1_Sum.wav'], ['timp4', 'Timpani4_Hit_v3_rr1_Sum.wav'],
    ['timp5', 'Timpani5_Hit_v3_rr1_Sum.wav']].map(([id, f]) => ({
    out: `perc/${id}.wav`, src: `${TIMP}/Hit/${f}`, maxSec: 2.5, fade: 0.5, pitch: [40, 400],
  })),
  { out: 'perc/timp-roll.wav', src: `${TIMP}/Roll/Timpani2_Roll_v5_rr1_Sum.wav`, maxSec: 3.0, fade: 0.3, pitch: [40, 400] },
  { out: 'perc/bd-soft.wav', src: `${BD}/BDrumNew_hit_v5_rr1_Sum.wav`, maxSec: 2.0, fade: 0.4 },
  { out: 'perc/bd-hard.wav', src: `${BD}/BDrumNew_hit_v7_rr1_Sum.wav`, maxSec: 2.0, fade: 0.4 },
  { out: 'perc/frame-low.wav', src: `${FRAME}/HDrumL_Hit_v3_rr1_Sum.wav`, maxSec: 1.2, fade: 0.3 },
  { out: 'perc/frame-low-muted.wav', src: `${FRAME}/HDrumL_HitMuted_v3_rr1_Sum.wav`, maxSec: 0.8, fade: 0.2 },
  { out: 'perc/frame-high.wav', src: `${FRAME}/HDrumS_Hit_v3_rr1_Sum.wav`, maxSec: 1.0, fade: 0.25 },
  { out: 'perc/frame-high-muted.wav', src: `${FRAME}/HDrumS_HitMuted_v3_rr1_Sum.wav`, maxSec: 0.6, fade: 0.15 },
  { out: 'perc/cymbal-swell.wav', src: `${CYM}/susCymb1_cresc_2s.wav`, maxSec: 4.0, fade: 1.0 },
  { out: 'perc/gong.wav', src: `${GONG}/gong_mf.wav`, maxSec: 6.0, fade: 1.5 },
];

// ───────────────────────────── WAV I/O ─────────────────────────────
function decodeWav(buf, name) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (o) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error(`${name}: not a RIFF/WAVE file`);
  let fmt, data;
  for (let o = 12; o + 8 <= buf.length; ) {
    const id = tag(o);
    const size = dv.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ') {
      let format = dv.getUint16(body, true);
      if (format === 0xfffe) format = dv.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE subformat
      fmt = {
        format,
        channels: dv.getUint16(body + 2, true),
        rate: dv.getUint32(body + 4, true),
        bits: dv.getUint16(body + 14, true),
      };
    } else if (id === 'data') {
      data = { offset: body, size: Math.min(size, buf.length - body) };
    }
    o = body + size + (size % 2);
  }
  if (!fmt || !data) throw new Error(`${name}: missing fmt or data chunk`);
  const { format, channels, rate, bits } = fmt;
  const ok = (format === 1 && [16, 24, 32].includes(bits)) || (format === 3 && bits === 32);
  if (!ok) throw new Error(`${name}: unsupported WAV format ${format}/${bits}-bit`);

  const bps = bits / 8;
  const frames = Math.floor(data.size / (bps * channels));
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const p = data.offset + (i * channels + c) * bps;
      let v;
      if (format === 3) v = dv.getFloat32(p, true);
      else if (bits === 16) v = dv.getInt16(p, true) / 32768;
      else if (bits === 24) v = ((buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16)) << 8 >> 8) / 8388608;
      else v = dv.getInt32(p, true) / 2147483648;
      sum += v;
    }
    mono[i] = sum / channels;
  }
  return { rate, samples: mono, srcChannels: channels, srcBits: bits };
}

function encodeWav16(samples, rate) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

// ───────────────────────────── Processing ─────────────────────────────
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const midiToName = (m) => `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
const nameToMidi = (n) => {
  const m = /^([A-G]#?)(-?\d)$/.exec(n);
  return NOTE_NAMES.indexOf(m[1]) + (Number(m[2]) + 1) * 12;
};

function peakOf(x) {
  let p = 0;
  for (const v of x) p = Math.max(p, Math.abs(v));
  return p;
}

/** Trim leading silence (−50 dB re peak, keep 2 ms pre-roll), cut at −60 dB decay or maxSec, fade, normalize. */
function shape(x, rate, { maxSec, fade }) {
  const peak = peakOf(x);
  if (peak === 0) throw new Error('silent sample');
  const on = x.findIndex((v) => Math.abs(v) > peak * 0.00316);
  const start = Math.max(0, on - Math.round(rate * 0.002));

  // last 10 ms window above −60 dB
  const win = Math.round(rate * 0.01);
  let last = start;
  for (let i = start; i < x.length; i += win) {
    let p = 0;
    for (let j = i; j < Math.min(i + win, x.length); j++) p = Math.max(p, Math.abs(x[j]));
    if (p > peak * 0.001) last = i + win;
  }
  const end = Math.min(x.length, last, start + Math.round(maxSec * rate));
  const out = x.slice(start, end);

  const fadeN = Math.min(out.length, Math.round(fade * rate));
  for (let i = 0; i < fadeN; i++) out[out.length - 1 - i] *= Math.sin(((i / fadeN) * Math.PI) / 2) ** 2;
  const g = 0.7 / peakOf(out); // −3 dBFS
  for (let i = 0; i < out.length; i++) out[i] *= g;
  return out;
}

/** YIN pitch estimate over a window starting `startSec` after onset. Returns Hz or null. */
function yin(x, rate, fmin, fmax, startSec = 0.15) {
  const tauMin = Math.floor(rate / fmax);
  const tauMax = Math.ceil(rate / fmin);
  const W = Math.min(4096, Math.floor((x.length - tauMax) / 2));
  const off = Math.min(Math.round(startSec * rate), x.length - W - tauMax - 1);
  if (W < 512 || off < 0) return null;
  const d = new Float64Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let s = 0;
    for (let j = 0; j < W; j++) {
      const diff = x[off + j] - x[off + j + tau];
      s += diff * diff;
    }
    d[tau] = s;
  }
  // cumulative mean normalized difference
  const c = new Float64Array(tauMax + 1);
  c[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    run += d[tau];
    c[tau] = run === 0 ? 1 : (d[tau] * tau) / run;
  }
  let best = -1;
  for (let tau = tauMin; tau < tauMax; tau++) {
    if (c[tau] < 0.15) {
      while (tau + 1 < tauMax && c[tau + 1] < c[tau]) tau++;
      best = tau;
      break;
    }
  }
  if (best < 0) {
    let m = Infinity;
    for (let tau = tauMin; tau < tauMax; tau++) if (c[tau] < m) [m, best] = [c[tau], tau];
  }
  // parabolic interpolation
  const a = c[best - 1] ?? c[best];
  const b = c[best];
  const cc = c[best + 1] ?? c[best];
  const shift = (a - cc) / (2 * (a - 2 * b + cc) || 1);
  return rate / (best + (Number.isFinite(shift) ? shift : 0));
}

// ───────────────────────────── Main ─────────────────────────────
async function main() {
  const manifest = {};
  let total = 0;
  for (const s of SOURCES) {
    const url = rawUrl(s.src);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const raw = new Uint8Array(await res.arrayBuffer());
    const { rate, samples, srcChannels, srcBits } = decodeWav(raw, s.src);
    const out = shape(samples, rate, s);

    const entry = { duration: +(out.length / rate).toFixed(3), peakAt: 0 };
    let pk = 0;
    for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > pk) [pk, entry.peakAt] = [Math.abs(out[i]), +(i / rate).toFixed(3)];

    if (s.pitch) {
      const hz = yin(out, rate, s.pitch[0], s.pitch[1]);
      if (hz) {
        const midiF = 69 + 12 * Math.log2(hz / 440);
        const midi = Math.round(midiF);
        entry.note = midiToName(midi);
        entry.cents = Math.round((midiF - midi) * 100);
      }
      if (s.expect) {
        const okPc = entry.note && (nameToMidi(entry.note) - nameToMidi(s.expect)) % 12 === 0;
        entry.check = okPc ? 'ok' : `MISMATCH (expected ${s.expect})`;
      }
    }

    const wav = encodeWav16(out, rate);
    const dest = join(OUT_DIR, s.out);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, wav);
    total += wav.length;
    manifest[s.out] = { ...entry, source: s.src };
    console.log(
      `${s.out.padEnd(26)} ${String(rate).padStart(5)}Hz ${srcChannels}ch/${srcBits}bit → ${(wav.length / 1024).toFixed(0).padStart(4)} KB` +
        `  ${entry.duration}s${entry.note ? `  pitch ${entry.note}${entry.cents >= 0 ? '+' : ''}${entry.cents}c` : ''}` +
        `${entry.check ? `  [${entry.check}]` : ''}`,
    );
  }

  const mismatches = Object.entries(manifest).filter(([, e]) => e.check && e.check !== 'ok');
  const ts =
    `// GENERATED by scripts/prepare-samples.mjs. Do not edit.\n` +
    `// Source: Versilian Community Sample Library (CC0 1.0), commit ${VCSL_COMMIT}\n` +
    `export const VCSL_COMMIT = '${VCSL_COMMIT}';\n` +
    `export interface SampleInfo { duration: number; peakAt: number; note?: string; cents?: number; check?: string; source: string }\n` +
    `export const SAMPLES: Record<string, SampleInfo> = ${JSON.stringify(manifest, null, 2)};\n`;
  await mkdir(dirname(MANIFEST), { recursive: true });
  await writeFile(MANIFEST, ts);
  console.log(`\n${SOURCES.length} files, ${(total / 1024 / 1024).toFixed(2)} MB → ${OUT_DIR}`);
  console.log(`manifest → ${MANIFEST}`);
  if (mismatches.length) {
    console.error(`\nPitch estimator disagreed with ${mismatches.length} known harp note(s); check before trusting timpani pitches.`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
