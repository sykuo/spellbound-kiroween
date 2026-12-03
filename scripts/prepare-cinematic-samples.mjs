#!/usr/bin/env node
/**
 * Reproducibly builds the sample set for the cinematic musical reference (?reference). No dependencies (Node >= 18).
 * WAV helpers are copied from prepare-signature-samples.mjs so that script stays untouched.
 *
 * Sources, both CC0 1.0, each pinned to one commit:
 *   Violins (section, sustain with vibrato, soft) and Celli (section, sustain with vibrato, soft):
 *     Versilian Studios, VSCO 2 Community Edition (sgossner/VSCO-2-CE).
 *   Bells (vibraphone, soft mallets): Versilian Community Sample Library (sgossner/VCSL).
 *
 * For each file: download → mono → trim leading silence → cut at maxSec with a fade → level → 16-bit WAV.
 * Strings are levelled to one sustained loudness (RMS of their body) so chords stay balanced; the vibraphone
 * is levelled by peak. Each file's pitch is measured (YIN) and the file is named by the pitch it really sounds,
 * since these libraries name some instruments an octave off. A pitch class that does not match the name fails.
 *
 * Output: public/audio/cinematic/** and src/audio/slice/cinematicSamples.gen.ts
 * Usage:  node scripts/prepare-cinematic-samples.mjs
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'public', 'audio', 'cinematic');
const MANIFEST = join(ROOT, 'src', 'audio', 'slice', 'cinematicSamples.gen.ts');

const VSCO_COMMIT = '440300901dfe9275fd84e0b7763af1f8443ae62e';
const VCSL_COMMIT = 'c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e';
const enc = (path) => path.split('/').map(encodeURIComponent).join('/');
const vscoUrl = (p) => `https://raw.githubusercontent.com/sgossner/VSCO-2-CE/${VSCO_COMMIT}/${enc(p)}`;
const vcslUrl = (p) => `https://raw.githubusercontent.com/sgossner/VCSL/${VCSL_COMMIT}/${enc(p)}`;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const midiToName = (m) => `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
const nameToMidi = (n) => {
  const m = /^([A-G]#?)(-?\d)$/.exec(n);
  return NOTE_NAMES.indexOf(m[1]) + (Number(m[2]) + 1) * 12;
};

// Violin B2 is left out: its pitch measured two octaves off its name, so it is not trusted.
const VIOLINS = ['G2', 'A2', 'D3', 'F#3', 'A3', 'C4', 'E4', 'G4', 'B4', 'D5'];
const CELLI = ['E1', 'G1', 'B1', 'D2', 'F2', 'A2', 'C3', 'E3'];
// Bells: vibraphone, soft mallets (warmer than the glockenspiel, and harmonic enough to verify its tuning; the
// glockenspiel files failed the pitch check).
const BELLS = ['B3', 'D4', 'F4', 'A4', 'C5', 'E5'];

const GROUPS = [
  ...VIOLINS.map((n) => ({
    instrument: 'violins',
    name: n,
    source: `VSCO-2-CE Strings/Violin Section/susVib/VlnEns_susVib_${n}_v1.wav`,
    url: vscoUrl(`Strings/Violin Section/susVib/VlnEns_susVib_${n}_v1.wav`),
    maxSec: 2.8,
    fade: 0.7,
    level: 'rms',
  })),
  ...CELLI.map((n) => ({
    instrument: 'celli',
    name: n,
    source: `VSCO-2-CE Strings/Cello Section/susvib/susvib_${n}_v1_1.wav`,
    url: vscoUrl(`Strings/Cello Section/susvib/susvib_${n}_v1_1.wav`),
    maxSec: 2.8,
    fade: 0.7,
    level: 'rms',
  })),
  ...BELLS.map((n) => ({
    instrument: 'bells',
    name: n,
    source: `VCSL Idiophones/Struck Idiophones/Vibraphone/Soft Mallets/Vibes_soft_${n}_v1_rr1_Main.wav`,
    url: vcslUrl(`Idiophones/Struck Idiophones/Vibraphone/Soft Mallets/Vibes_soft_${n}_v1_rr1_Main.wav`),
    maxSec: 2.6,
    fade: 1.2,
    level: 'peak',
  })),
];

// ───────────────────────────── WAV I/O (copied from prepare-signature-samples.mjs) ─────────────────────────────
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
      if (format === 0xfffe) format = dv.getUint16(body + 24, true);
      fmt = { format, channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
    } else if (id === 'data') data = { offset: body, size: Math.min(size, buf.length - body) };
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
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

const peakOf = (x) => {
  let p = 0;
  for (const v of x) p = Math.max(p, Math.abs(v));
  return p;
};

/** Trim leading silence (−50 dB, 2 ms pre-roll), cut at −60 dB decay or maxSec, fade out. */
function cut(x, rate, { maxSec, fade }) {
  const peak = peakOf(x);
  if (peak === 0) throw new Error('silent sample');
  const on = x.findIndex((v) => Math.abs(v) > peak * 0.00316);
  const start = Math.max(0, on - Math.round(rate * 0.002));
  const win = Math.round(rate * 0.01);
  let last = start;
  for (let i = start; i < x.length; i += win) {
    let p = 0;
    for (let j = i; j < Math.min(i + win, x.length); j++) p = Math.max(p, Math.abs(x[j]));
    if (p > peak * 0.001) last = i + win;
  }
  const out = x.slice(start, Math.min(x.length, last, start + Math.round(maxSec * rate)));
  const fadeN = Math.min(out.length, Math.round(fade * rate));
  for (let i = 0; i < fadeN; i++) out[out.length - 1 - i] *= Math.sin(((i / fadeN) * Math.PI) / 2) ** 2;
  return out;
}

function yin(x, rate, fmin, fmax, startSec = 0.3) {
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
  const a = c[best - 1] ?? c[best];
  const b = c[best];
  const cc = c[best + 1] ?? c[best];
  const shift = (a - cc) / (2 * (a - 2 * b + cc) || 1);
  return rate / (best + (Number.isFinite(shift) ? shift : 0));
}

/** RMS of the sustained body (0.3 s to 1.3 s), where a bowed note has settled. */
const bodyRms = (x, rate) => {
  const a = Math.min(x.length, Math.round(0.3 * rate));
  const b = Math.min(x.length, Math.round(1.3 * rate));
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
};

async function fetchWav(url, name) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return decodeWav(new Uint8Array(await res.arrayBuffer()), name);
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

async function main() {
  await rm(OUT_DIR, { recursive: true, force: true }); // generated folder only
  const manifest = { violins: {}, celli: {}, bells: {} };
  const detail = [];
  let total = 0;
  let problems = 0;
  for (const g of GROUPS) {
    const { rate, samples, srcChannels, srcBits } = await fetchWav(g.url, g.source);
    let out = cut(samples, rate, g);
    // strings: one sustained loudness; bells: one peak. Never above 0.9 peak.
    const gain = Math.min(0.9 / peakOf(out), g.level === 'rms' ? 0.12 / bodyRms(out, rate) : 0.7 / peakOf(out));
    out = out.map((v) => v * gain);
    const hz = yin(out, rate, 50, 2600, g.instrument === 'bells' ? 0.08 : 0.3);
    const named = nameToMidi(g.name);
    const midiF = hz ? 69 + 12 * Math.log2(hz / 440) : NaN;
    const real = Math.round(midiF);
    const ok = Number.isFinite(midiF) && ((real - named) % 12 + 12) % 12 === 0 && Math.abs(real - named) <= 12;
    if (!ok) problems++;
    const file = `${g.instrument}/${ok ? real : `bad-${g.name}`}.wav`;
    const wav = encodeWav16(out, rate);
    const dest = join(OUT_DIR, file);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, wav);
    total += wav.length;
    if (ok) manifest[g.instrument][real] = file;
    const cents = Number.isFinite(midiF) ? Math.round((midiF - real) * 100) : NaN;
    detail.push({ file, source: g.source, duration: +(out.length / rate).toFixed(3), pitch: Number.isFinite(midiF) ? `${midiToName(real)} ${cents >= 0 ? '+' : ''}${cents}c` : 'none', octaveFromName: ok ? (real - named) / 12 : null });
    console.log(`${file.padEnd(20)} ${rate}Hz ${srcChannels}ch/${srcBits}bit -> ${(wav.length / 1024).toFixed(0).padStart(4)} KB ${(out.length / rate).toFixed(2)}s pitch ${detail.at(-1).pitch} [${ok ? 'ok' : 'MISMATCH'}]`);
  }
  const ts =
    `// GENERATED by scripts/prepare-cinematic-samples.mjs. Do not edit.\n` +
    `// Violins, celli: VSCO 2 Community Edition (CC0 1.0) commit ${VSCO_COMMIT}. Bells (vibraphone): VCSL (CC0 1.0) commit ${VCSL_COMMIT}.\n` +
    `/** Real MIDI pitch → file (under audio/cinematic/). */\n` +
    `export const CINEMATIC_SAMPLES: { violins: Record<number, string>; celli: Record<number, string>; bells: Record<number, string> } = ${JSON.stringify(manifest, null, 2)};\n` +
    `export const CINEMATIC_DETAIL = ${JSON.stringify(detail, null, 2)};\n`;
  await writeFile(MANIFEST, ts);
  console.log(`\n${GROUPS.length} files, ${(total / 1024 / 1024).toFixed(2)} MB -> ${OUT_DIR}`);
  if (problems) {
    console.error(`${problems} file(s) failed the pitch check. Do not use until checked.`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
