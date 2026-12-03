/**
 * A WAV file from recorded audio (pure, no Tone.js): 16-bit PCM, stereo, at the recording's own sample rate.
 * WAV opens on almost any computer or phone with no extra software.
 */

/** Join recorded blocks into one channel. */
export function joinBlocks(blocks: Float32Array[]): Float32Array {
  const out = new Float32Array(blocks.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of blocks) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}

/** 16-bit stereo PCM WAV bytes from a left and right channel (the shorter one sets the length). */
export function encodeWav(left: Float32Array, right: Float32Array, sampleRate: number): ArrayBuffer {
  const frames = Math.min(left.length, right.length);
  const dataBytes = frames * 4;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 2, true); // channels
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 4, true); // bytes per second
  v.setUint16(32, 4, true); // bytes per frame
  v.setUint16(34, 16, true); // bits per sample
  text(36, 'data');
  v.setUint32(40, dataBytes, true);
  const pcm = (x: number) => {
    const c = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
    return c < 0 ? Math.round(c * 0x8000) : Math.round(c * 0x7fff);
  };
  for (let i = 0, at = 44; i < frames; i++, at += 4) {
    v.setInt16(at, pcm(left[i]), true);
    v.setInt16(at + 2, pcm(right[i]), true);
  }
  return buf;
}

/** Fade the last `frames` samples of both channels to silence (in place), so the file never ends on a click. */
export function fadeOut(left: Float32Array, right: Float32Array, frames: number) {
  const n = Math.min(left.length, right.length);
  const k = Math.min(n, Math.max(0, Math.round(frames)));
  for (let i = 0; i < k; i++) {
    const g = i / k;
    left[n - 1 - i] *= g;
    right[n - 1 - i] *= g;
  }
}

/** Trim near-silence from the start (the moment before the first sound), keeping a short lead-in. */
export function firstSound(left: Float32Array, right: Float32Array, sampleRate: number, threshold = 1e-4): number {
  for (let i = 0; i < left.length; i++) if (Math.abs(left[i]) > threshold || Math.abs(right[i]) > threshold) return Math.max(0, i - Math.round(sampleRate * 0.05));
  return 0;
}

/** Lower case, letters and digits joined by dashes. */
const slug = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
/** A file name from the spell's name, or the grimoire's when the spell was left unnamed. */
export const songFileName = (book: string, spell = '') => `spellbound-${slug(spell) || slug(book) || 'song'}.wav`;
