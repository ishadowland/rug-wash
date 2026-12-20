import { describe, it, expect } from 'vitest';
import { buildDirt } from '../src/sim/dirt.js';
import { LEVELS, GRID } from '../src/sim/levels.js';

const CELLS = GRID * GRID;

function total(arr) {
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i];
  return s;
}

function maxOf(arr) {
  let m = 0;
  for (let i = 0; i < arr.length; i++) if (arr[i] > m) m = arr[i];
  return m;
}

describe('buildDirt', () => {
  it('returns two GRID*GRID Float32Arrays', () => {
    const { dust, stain } = buildDirt(LEVELS[0]);
    expect(dust).toBeInstanceOf(Float32Array);
    expect(stain).toBeInstanceOf(Float32Array);
    expect(dust.length).toBe(CELLS);
    expect(stain.length).toBe(CELLS);
  });

  it('is deterministic for the same level', () => {
    for (const level of LEVELS) {
      const a = buildDirt(level);
      const b = buildDirt(level);
      expect(Array.from(a.dust)).toEqual(Array.from(b.dust));
      expect(Array.from(a.stain)).toEqual(Array.from(b.stain));
    }
  });

  it('keeps every cell finite and within 0..1', () => {
    for (const level of LEVELS) {
      const { dust, stain } = buildDirt(level);
      for (let i = 0; i < CELLS; i++) {
        expect(Number.isFinite(dust[i])).toBe(true);
        expect(Number.isFinite(stain[i])).toBe(true);
        expect(dust[i]).toBeGreaterThanOrEqual(0);
        expect(dust[i]).toBeLessThanOrEqual(1);
        expect(stain[i]).toBeGreaterThanOrEqual(0);
        expect(stain[i]).toBeLessThanOrEqual(1);
      }
    }
  });

  it('gives every level both dust and stain', () => {
    for (const level of LEVELS) {
      const { dust, stain } = buildDirt(level);
      expect(total(dust)).toBeGreaterThan(0);
      expect(total(stain)).toBeGreaterThan(0);
      expect(maxOf(stain)).toBeGreaterThan(0.3);
    }
  });

  it('scales dirt volume with dirtLevel', () => {
    const load = (level) => {
      const { dust, stain } = buildDirt(level);
      return total(dust) + total(stain);
    };
    const entrance = load(LEVELS[0]);
    const whole = load(LEVELS[5]);
    expect(whole).toBeGreaterThan(entrance * 1.5);
  });

  it('produces distinct patterns for distinct levels', () => {
    const signatures = new Set(
      LEVELS.map((l) => {
        const { dust, stain } = buildDirt(l);
        let h = 0;
        for (let i = 0; i < CELLS; i += 37) h = (h * 31 + Math.round((dust[i] + stain[i]) * 1000)) >>> 0;
        return h;
      })
    );
    expect(signatures.size).toBe(LEVELS.length);
  });

  it('does not mutate the level definition', () => {
    const level = LEVELS[0];
    const snapshot = JSON.stringify(level);
    buildDirt(level);
    expect(JSON.stringify(level)).toBe(snapshot);
  });

  it('falls back to a generic carpet for an unknown level id', () => {
    const { dust, stain } = buildDirt({ id: 'not-a-real-level', dirtLevel: 5 });
    expect(total(dust)).toBeGreaterThan(0);
    expect(total(stain)).toBeGreaterThan(0);
  });
});
