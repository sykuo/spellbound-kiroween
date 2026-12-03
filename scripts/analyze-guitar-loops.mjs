#!/usr/bin/env node
/**
 * Local evaluation helper for the guitar riff experiment: reads WAV loops from assets/imports/ (not committed) and
 * prints, per file, the tempo from the file name, the bar count, the level, and per bar: how many note onsets there
 * are and how loud the bar is. It also reports where the first onset sits against the bar grid and how much sound is
 * left over at the end (a tail past the last full bar). No dependencies.
 *
 * Usage: node scripts/analyze-guitar-loops.mjs <dir>
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

function decode(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (o) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  let fmt, data;
  for (let o = 12; o + 8 <= buf.length; ) {
    const id = tag(o);
    const size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { ch: dv.getUint16(o + 10, true), rate: dv.getUint32(o + 12, true), bits: dv.getUint16(o + 22, true) };
    else if (id === 'data') data = { off: o + 8, size: Math.min(size, buf.length - o - 8) };
    o += 8 + size + (size % 2);
  }
  if (!fmt || !data || fmt.bits !== 16) throw new Error('expects 16-bit PCM');
  const frames = Math.floor(data.size / (2 * fmt.ch));
  const x = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < fmt.ch; c++) s += dv.getInt16(data.off + (i * fmt.ch + c) * 2, true) / 32768;
    x[i] = s / fmt.ch;
  }
  return { rate: fmt.rate, x };
}

/** Onsets from a 10 ms energy envelope: a frame well above the recent average, at least 90 ms after the last. */
function onsets(x, rate) {
  const hop = Math.round(rate * 0.01);
  const env = [];
  for (let i = 0; i + hop <= x.length; i += hop) {
    let s = 0;
    for (let j = i; j < i + hop; j++) s += x[j] * x[j];
    env.push(Math.sqrt(s / hop));
  }
  const peak = Math.max(...env);
  const out = [];
  let last = -1e9;
  for (let k = 4; k < env.length; k++) {
    const prev = (env[k - 1] + env[k - 2] + env[k - 3] + env[k - 4]) / 4;
    if (env[k] > peak * 0.04 && env[k] > prev * 1.8 && k - last >= 9) {
      out.push((k * hop) / rate);
      last = k;
    }
  }
  return { out, env, hop, peak };
}

const db = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf');

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (/\.wav$/i.test(e.name)) out.push(p);
  }
  return out;
}

const dir = process.argv[2];
const lines = [];
for (const f of await walk(dir)) {
  const bpm = Number(/(\d+)\s*bpm/i.exec(f)?.[1] ?? 0);
  const { rate, x } = decode(await readFile(f));
  const dur = x.length / rate;
  const bar = (4 * 60) / bpm;
  const bars = Math.floor(dur / bar + 0.02);
  const { out: on, env, hop, peak } = onsets(x, rate);
  const perBar = Array.from({ length: Math.ceil(dur / bar) }, (_, b) => on.filter((t) => t >= b * bar && t < (b + 1) * bar).length);
  const lvl = Array.from({ length: Math.ceil(dur / bar) }, (_, b) => {
    const a = Math.floor((b * bar) / (hop / rate));
    const z = Math.min(env.length, Math.floor(((b + 1) * bar) / (hop / rate)));
    let s = 0;
    for (let k = a; k < z; k++) s += env[k] * env[k];
    return db(Math.sqrt(s / Math.max(1, z - a)));
  });
  const sixteenth = bar / 16;
  const offGrid = on.slice(0, 12).map((t) => Math.round(((t / sixteenth) % 1 + 1) % 1 * 100) / 100);
  lines.push(
    `${f.slice(dir.length + 1)}\n  ${rate} Hz, ${dur.toFixed(3)} s, ${bpm} bpm, bar ${bar.toFixed(4)} s, ${bars} full bars (+${(dur - bars * bar).toFixed(3)} s), peak ${db(peak)} dB\n  onsets/bar: ${perBar.join(' ')}\n  level/bar dB: ${lvl.join(' ')}\n  first onsets (s): ${on.slice(0, 8).map((t) => t.toFixed(3)).join(' ')}\n  first onsets, fraction of a 16th past the grid: ${offGrid.join(' ')}`,
  );
}
const report = lines.join('\n');
console.log(report);
if (process.argv[3]) await writeFile(process.argv[3], report);
