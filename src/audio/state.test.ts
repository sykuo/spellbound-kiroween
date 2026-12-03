import { describe, expect, it } from 'vitest';
import type { LayerRole } from './layer';
import {
  autoName,
  classifyTransition,
  diffStates,
  intensity,
  nudge,
  pickClimax,
  type LayerSnapshot,
  type MusicalState,
} from './state';

const layer = (active: boolean, extra: Partial<LayerSnapshot> = {}): LayerSnapshot => ({
  active,
  variant: 'v',
  volume: 0.8,
  muted: false,
  veil: 0,
  echo: 0,
  ...extra,
});

function st(energy: number, on: LayerRole[], mood = 'haunted', extra: Partial<Record<LayerRole, Partial<LayerSnapshot>>> = {}): MusicalState {
  const roles: LayerRole[] = ['atmosphere', 'melody', 'bass', 'percussion'];
  return {
    params: { mood, energy: String(energy) },
    layers: Object.fromEntries(roles.map((r) => [r, layer(on.includes(r), extra[r])])) as MusicalState['layers'],
  };
}

const quiet = st(0, ['atmosphere', 'melody']);
const rising = st(1, ['atmosphere', 'melody', 'percussion']);
const full = st(2, ['atmosphere', 'melody', 'bass', 'percussion']);
const after = st(0, ['atmosphere']);

describe('intensity', () => {
  it('weights energy, audible layers, drums and bass', () => {
    expect(intensity(quiet)).toBe(2);
    expect(intensity(rising)).toBe(5.5);
    expect(intensity(full)).toBe(9);
  });
  it('ignores muted and silent layers', () => {
    expect(intensity(st(0, ['atmosphere', 'melody'], 'haunted', { melody: { muted: true } }))).toBe(1);
    expect(intensity(st(0, ['atmosphere', 'melody'], 'haunted', { melody: { volume: 0 } }))).toBe(1);
  });
});

describe('diffStates', () => {
  it('lists entering and leaving layers and changed params', () => {
    const d = diffStates(quiet, full);
    expect(d.entering).toEqual(['bass', 'percussion']);
    expect(d.leaving).toEqual([]);
    expect(d.changedParams).toEqual(['energy']);
    expect(d.identical).toBe(false);
    expect(diffStates(full, after).leaving).toEqual(['melody', 'bass', 'percussion']);
  });
  it('detects style and spell changes; identical states', () => {
    const veiled = st(0, ['atmosphere', 'melody'], 'haunted', { melody: { veil: 0.6, variant: 'w' } });
    const d = diffStates(quiet, veiled);
    expect(d.spellChanged).toEqual(['melody']);
    expect(d.styleChanged).toEqual(['melody']);
    expect(diffStates(quiet, st(0, ['atmosphere', 'melody'])).identical).toBe(true);
  });
});

describe('classifyTransition', () => {
  it('build, breakdown, shift by intensity threshold', () => {
    expect(classifyTransition(quiet, rising)).toBe('build');
    expect(classifyTransition(full, after)).toBe('breakdown');
    expect(classifyTransition(quiet, st(0, ['atmosphere', 'melody'], 'ritual'))).toBe('shift');
    // swapping bass for drums keeps the same intensity
    expect(classifyTransition(st(1, ['melody', 'bass']), st(1, ['melody', 'percussion']))).toBe('shift');
  });
});

describe('pickClimax and autoName', () => {
  it('climax is the most intense page; ties go to the later page', () => {
    expect(pickClimax([quiet, full, after])).toBe(1);
    expect(pickClimax([full, quiet, full])).toBe(2);
  });
  it('names follow the story shape', () => {
    const pages = [quiet, rising, full, after];
    expect(pages.map((_, i) => autoName(pages, i))).toEqual(['Awakening', 'Summoning', 'Ascension', 'Afterglow']);
    expect(autoName([quiet], 0)).toBe('Awakening');
    const flat = [quiet, st(0, ['atmosphere', 'melody'], 'ritual')];
    expect(autoName(flat, 1)).toBe('Page 2'); // a flat story has no real peak
  });
});

describe('nudge', () => {
  it('suggests when pages repeat, stay flat, or never rise', () => {
    expect(nudge([quiet, st(0, ['atmosphere', 'melody'])])).toMatch(/just like/);
    expect(nudge([full, after])).toMatch(/hasn't risen/);
    expect(nudge([quiet, rising, full])).toBeNull();
  });
});
