#!/usr/bin/env node
/**
 * Reproducibly builds the sample set for the signature-sound listening demo (?sound).
 * Temporary and self-contained (helpers copied from prepare-samples.mjs so that file stays
 * untouched; delete this script with the demo). No dependencies (Node >= 18 fetch).
 *
 * Sources, both CC0 1.0, each pinned to one commit:
 *   Piano  – Versilian Community Sample Library (VCSL), "Grand Piano, Kawai", Player perspective,
 *            two velocity layers (v2 soft, v4 strong).
 *   Guitar – Karoryfer Samples "Black And Green Guitars" (recorded by Brian Wood), the green
 *            Gretsch Anniversary, ordinary pluck ("twang"), mezzo-forte.
 *
 * For each file: download → decode WAV → mono → trim leading silence → cut at decay/max length with
 * fade → normalize → 16-bit WAV. Piano velocity layers of one note share one gain so the natural
 * soft/strong difference survives. Every file's pitch is checked against its name (YIN).
 *
 * Output: public/audio/signature/** and src/audio/signature/samples.gen.ts
 * Usage:  node scripts/prepare-signature-samples.mjs
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'public', 'audio', 'signature');
const MANIFEST = join(ROOT, 'src', 'audio', 'signature', 'samples.gen.ts');

const VCSL_COMMIT = 'c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e';
const BNG_COMMIT = 'b3b3249d37dc977a1a297bd2dc053e6d9b6b805c';
const enc = (path) => path.split('/').map(encodeURIComponent).join('/');
const vcslUrl = (p) => `https://raw.githubusercontent.com/sgossner/VCSL/${VCSL_COMMIT}/${enc(p)}`;
const bngUrl = (p) => `https://raw.githubusercontent.com/sfzinstruments/karoryfer.black-and-green-guitars/${BNG_COMMIT}/${enc(p)}`;

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const midiToName = (m) => `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
const nameToMidi = (n) => {
  const m = /^([A-G]#?)(-?\d)$/.exec(n);
  return NOTE_NAMES.indexOf(m[1]) + (Number(m[2]) + 1) * 12;
};
/** Karoryfer file names: lower case with flats (bb3, db4, gb5). */
const flatName = (midi) => ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'][midi % 12] + (Math.floor(midi / 12) - 1);

// Octave conventions differ between the libraries (checked by pitch detection on every file):
//   VCSL Kawai file names are one octave LOW  (file "C4" sounds C5; its range A#-1..C7 is a piano's A#0..C8).
//   Karoryfer guitar file names are one octave HIGH (file "e3" sounds E2, the guitar's open low E).
// Everything below is in real (scientific, C4 = middle C = MIDI 60) pitch.

// Piano: real C2 to C6, at most two semitones from a sample.
const PIANO_REAL = [36, 39, 42, 45, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84];
const PIANO_LAYERS = [['soft', 'v2'], ['strong', 'v4']];
const PIANO_DIR = 'Chordophones/Zithers/Grand Piano, Kawai/Sustains';
const pianoFile = (real) => midiToName(real - 12); // VCSL naming
const pianoMax = (midi) => (midi < 48 ? 5.0 : midi < 72 ? 4.5 : 3.5);

// Guitar: real E3 to C#6 on a minor-third grid.
const GUITAR_REAL = [52, 55, 58, 61, 64, 67, 70, 73, 76, 79, 82, 85];
const guitarFile = (real) => flatName(real + 12); // Karoryfer naming

const GROUPS = [
  ...PIANO_REAL.map((midi) => ({
    instrument: 'piano',
    midi,
    files: PIANO_LAYERS.map(([layer, v]) => ({
      layer,
      out: `piano/${midi}-${layer}.wav`,
      url: vcslUrl(`${PIANO_DIR}/GPiano_sus_${pianoFile(midi)}_${v}_rr1_Player.wav`),
      source: `VCSL ${PIANO_DIR}/GPiano_sus_${pianoFile(midi)}_${v}_rr1_Player.wav`,
    })),
    maxSec: pianoMax(midi),
    fade: 0.9,
  })),
  ...GUITAR_REAL.map((midi) => ({
    instrument: 'guitar',
    midi,
    files: [
      {
        layer: 'mf',
        out: `guitar/${midi}.wav`,
        url: bngUrl(`Samples/green/ord/twang_${guitarFile(midi)}_mf_rr1.wav`),
        source: `Black And Green Guitars Samples/green/ord/twang_${guitarFile(midi)}_mf_rr1.wav`,
      },
    ],
    maxSec: 3.2,
    fade: 0.7,
  })),
];

// ───────────────────────────── WAV I/O (copied from prepare-samples.mjs) ─────────────────────────────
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

/** Trim leading silence (−50 dB, 2 ms pre-roll), cut at −60 dB decay or maxSec, fade out. Not normalized. */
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

/** Read `x` at `speed` (< 1 lowers the pitch), linear interpolation. Speeds here are within 1%. */
function resample(x, speed) {
  const n = Math.floor((x.length - 1) / speed);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * speed;
    const j = Math.floor(p);
    const t = p - j;
    y[i] = x[j] * (1 - t) + x[Math.min(j + 1, x.length - 1)] * t;
  }
  return y;
}

const rmsOf = (x, rate, sec = 0.4) => {
  const n = Math.min(x.length, Math.round(sec * rate));
  let s = 0;
  for (let i = 0; i < n; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, n));
};

// ───────────────────────────── Main ─────────────────────────────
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
  await rm(OUT_DIR, { recursive: true, force: true }); // generated folder only: no stale files from earlier runs
  const manifest = { piano: {}, guitar: {} };
  let total = 0;
  let problems = 0;
  for (const g of GROUPS) {
    const decoded = [];
    for (const f of g.files) decoded.push({ f, ...(await fetchWav(f.url, f.source)) });
    const cuts = decoded.map((d) => cut(d.samples, d.rate, g));
    // one gain per note (from its loudest layer): soft stays softer than strong
    const gain = 0.7 / Math.max(...cuts.map(peakOf));
    for (let k = 0; k < decoded.length; k++) {
      const { f, rate, srcChannels, srcBits } = decoded[k];
      let out = cuts[k].map((v) => v * gain);
      let hz = yin(out, rate, 50, 2600);
      let retuned = 0;
      // The guitar recordings sit ~10 cents sharp: retune by the measured amount so it sits with the piano.
      // (Piano left as recorded: a few cents either way is how a piano is tuned.)
      if (g.instrument === 'guitar' && hz) {
        const cents = 1200 * Math.log2(hz / (440 * 2 ** ((g.midi - 69) / 12)));
        if (Math.abs(cents) > 3) {
          out = resample(out, 2 ** (-cents / 1200)); // sharp → read slower → lower
          retuned = Math.round(-cents);
          hz = yin(out, rate, 50, 2600);
        }
      }
      const midiF = hz ? 69 + 12 * Math.log2(hz / 440) : NaN;
      // the exact note, octave included (a wrong octave is a naming error, the failure seen in the first run)
      const ok = Number.isFinite(midiF) && Math.round(midiF) === g.midi;
      if (!ok) problems++;
      const wav = encodeWav16(out, rate);
      const dest = join(OUT_DIR, f.out);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, wav);
      total += wav.length;
      const entry = {
        file: f.out,
        layer: f.layer,
        duration: +(out.length / rate).toFixed(3),
        rate,
        rms: +rmsOf(out, rate).toFixed(4),
        pitch: Number.isFinite(midiF) ? `${midiToName(Math.round(midiF))}${midiF >= Math.round(midiF) ? '+' : ''}${Math.round((midiF - Math.round(midiF)) * 100)}c` : 'none',
        check: ok ? 'ok' : `MISMATCH (expected ${midiToName(g.midi)})`,
        retunedCents: retuned,
        source: f.source,
      };
      (manifest[g.instrument][g.midi] ??= []).push(entry);
      console.log(
        `${f.out.padEnd(24)} ${rate}Hz ${srcChannels}ch/${srcBits}bit -> ${(wav.length / 1024).toFixed(0).padStart(4)} KB ${entry.duration}s pitch ${entry.pitch}` +
          `${retuned ? ` (retuned ${retuned > 0 ? '+' : ''}${retuned}c)` : ''} [${entry.check}]`,
      );
    }
  }
  const ts =
    `// GENERATED by scripts/prepare-signature-samples.mjs. Do not edit.\n` +
    `// Piano: VCSL (CC0 1.0) commit ${VCSL_COMMIT}. Guitar: Karoryfer Black And Green Guitars (CC0 1.0) commit ${BNG_COMMIT}.\n` +
    `export interface SampleFile { file: string; layer: string; duration: number; rate: number; rms: number; pitch: string; check: string; retunedCents: number; source: string }\n` +
    `export const SIGNATURE_SAMPLES: { piano: Record<string, SampleFile[]>; guitar: Record<string, SampleFile[]> } = ${JSON.stringify(manifest, null, 2)};\n`;
  await mkdir(dirname(MANIFEST), { recursive: true });
  await writeFile(MANIFEST, ts);
  console.log(`\n${GROUPS.reduce((n, g) => n + g.files.length, 0)} files, ${(total / 1024 / 1024).toFixed(2)} MB -> ${OUT_DIR}`);
  if (problems) {
    console.error(`${problems} file(s) failed the pitch check. Do not use until checked.`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
