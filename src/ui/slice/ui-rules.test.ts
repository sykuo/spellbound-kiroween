import { describe, expect, it } from 'vitest';
import { allUiStrings } from './strings';
import livingPage from './LivingPage.tsx?raw';
import sliceUi from '../Slice.tsx?raw';
import castSrc from '../../audio/slice/cast.ts?raw';
import engineSrc from '../../audio/slice/engine.ts?raw';
import guideSrc from '../../audio/slice/guide.ts?raw';
import guitarPartSrc from '../../audio/slice/guitarPart.ts?raw';
import musicSrc from '../../audio/slice/music.ts?raw';
import seedSrc from '../../audio/slice/seed.ts?raw';

/** Remove block and line comments so wording in comments is not mistaken for code. */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const audioFiles: Record<string, string> = {
  'cast.ts': castSrc,
  'engine.ts': engineSrc,
  'guide.ts': guideSrc,
  'guitarPart.ts': guitarPartSrc,
  'music.ts': musicSrc,
  'seed.ts': seedSrc,
};
const pureFiles = ['music.ts', 'seed.ts', 'guide.ts', 'guitarPart.ts', 'cast.ts'];

describe('UI wording (1.6, 8.2)', () => {
  const strings = allUiStrings();
  it('has strings to check', () => expect(strings.length).toBeGreaterThan(50));
  it('has no DAW vocabulary as a whole word', () => {
    const re = /(?<![\w-])(bar|bpm|quantize|low-pass|delay|track|loop)(?![\w-])/i;
    expect(strings.filter((s) => re.test(s))).toEqual([]);
  });
  it('has no project-process words', () => {
    const re = /\b(prototype|experiment|milestone|phase)\b/i;
    expect(strings.filter((s) => re.test(s))).toEqual([]);
  });
});

describe('audio source rules (7.1, 7.2)', () => {
  it('uses no setInterval or setTimeout', () => {
    for (const [name, src] of Object.entries(audioFiles)) {
      expect(/\b(setInterval|setTimeout)\b/.test(code(src)), name).toBe(false);
    }
  });
  it('keeps the pure modules free of tone and react', () => {
    for (const name of pureFiles) {
      const src = audioFiles[name];
      expect(/from\s+['"]tone['"]/.test(src), `${name} imports tone`).toBe(false);
      expect(/from\s+['"]react['"]/.test(src), `${name} imports react`).toBe(false);
    }
  });
});

describe('LivingPage rules (6.8)', () => {
  const src = code(livingPage);
  it('caps particles at 160 or fewer', () => {
    const m = /const\s+MAX_PARTICLES\s*=\s*(\d+)/.exec(src);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeLessThanOrEqual(160);
  });
  it('uses no blur, shadow or shader', () => {
    expect(/\bfilter\s*=/.test(src)).toBe(false);
    expect(/shadowBlur|shadowColor|ctx\.filter|webgl|shader/i.test(src)).toBe(false);
  });
});

describe('Slice.tsx input rules (5.4, 3.1)', () => {
  const src = code(sliceUi);
  it('has no R-key cast handler', () => {
    expect(/^\s*r\s*:/m.test(src)).toBe(false);
    expect(/case\s+['"]r['"]/.test(src)).toBe(false);
    expect(/k\s*===\s*['"]r['"]/.test(src)).toBe(false);
  });
  it('does not let the down arrow change the charge', () => {
    expect(/actions?[\s\S]{0,40}arrowdown\s*:/i.test(src)).toBe(false);
    // every line that mentions arrowdown must not also touch the charge
    const lines = src.split('\n').filter((l) => /arrowdown/i.test(l));
    for (const l of lines) expect(/setCharge|keyCast|charge/i.test(l)).toBe(false);
    // the shared up/down branch only lets the up arrow start a cast
    const m = /if\s*\(k === 'arrowup' \|\| k === 'arrowdown'\)\s*\{([\s\S]*?)return;/.exec(src);
    if (m) {
      const body = m[1];
      expect(/setCharge/.test(body)).toBe(false);
      for (const stmt of body.match(/keyCast\.current\.\w+\s*=/g) ?? []) expect(stmt).toBeTruthy();
      expect(/k === 'arrowup'/.test(body)).toBe(true);
    }
  });
  it('unlocks audio only from the entrance handler, and begins a piece only when a grimoire is chosen', () => {
    const block = (start: string) => {
      const i = src.indexOf(start);
      expect(i, start).toBeGreaterThanOrEqual(0);
      const end = src.indexOf('\n  };', i);
      return src.slice(i, end);
    };
    const open = block('const open = async');
    const choose = block('const choose = ');
    const again = block('const createAgain = ');
    expect(src.match(/Tone\.start\(/g)?.length).toBe(1);
    expect(open).toMatch(/Tone\.start\(/);
    expect(src.match(/new SliceEngine\(/g)?.length).toBe(1);
    expect(open).toMatch(/new SliceEngine\(/);
    // one place starts the piece: choosing a grimoire (Start over returns to the grimoires)
    expect(src.match(/\.begin\(/g)?.length).toBe(1);
    expect(choose).toMatch(/\.begin\(/);
    expect(open).not.toMatch(/\.begin\(/);
    expect(again).toMatch(/setPhase\('choose'\)/);
  });
});
