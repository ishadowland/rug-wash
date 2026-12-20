import { describe, it, expect } from 'vitest';
import {
  computeScore,
  computeSatisfaction,
  starsFor,
  titleFor,
  commentFor,
  clamp01,
} from '../src/sim/scoring.js';

describe('scoring', () => {
  it('clamp01 handles junk', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(NaN)).toBe(0);
    expect(clamp01(0.5)).toBe(0.5);
  });

  it('untouched carpet scores 0', () => {
    const r = computeScore({ D0: 100, D: 100, damageAvg: 0, wetAvg: 0, grams: 12 });
    expect(r.taskScore).toBe(0);
    expect(r.satisfaction).toBe(0);
    expect(r.finalScore).toBe(0);
    expect(r.stars).toBe(0);
    expect(r.cleared).toBe(0);
    expect(r.clearedGrams).toBe(0);
  });

  it('perfect clean scores 1000 and 3 stars', () => {
    const r = computeScore({ D0: 100, D: 0, damageAvg: 0, wetAvg: 0, grams: 12 });
    expect(r.taskScore).toBe(1000);
    expect(r.satisfaction).toBe(100);
    expect(r.finalScore).toBe(1000);
    expect(r.stars).toBe(3);
    expect(r.title).toBe('洗毯宗师');
    expect(r.clearedGrams).toBe(12);
  });

  it('half-cleaned no damage: 500 / 50 / 500', () => {
    const r = computeScore({ D0: 100, D: 50, damageAvg: 0, wetAvg: 0 });
    expect(r.taskScore).toBe(500);
    expect(r.satisfaction).toBe(50);
    expect(r.finalScore).toBe(500);
  });

  it('wet penalty: fully clean but soaking wet', () => {
    const r = computeScore({ D0: 100, D: 0, damageAvg: 0, wetAvg: 1 });
    // K = 0.35 -> S = 65 -> final = 600 + 260 = 860
    expect(r.satisfaction).toBe(65);
    expect(r.finalScore).toBe(860);
    expect(r.stars).toBe(2);
  });

  it('fiber damage penalty: avg 0.30 => damage index 1', () => {
    const sat = computeSatisfaction({ remainingRatio: 0, damageAvg: 0.3, wetAvg: 0 });
    expect(sat.I).toBe(1);
    expect(sat.K).toBeCloseTo(0.65);
    expect(sat.satisfaction).toBe(35);
    const r = computeScore({ D0: 100, D: 0, damageAvg: 0.3, wetAvg: 0 });
    expect(r.finalScore).toBe(Math.round(0.6 * 1000 + 0.4 * 350));
  });

  it('satisfaction is multiplicative: dirty + damaged is worse than either alone', () => {
    const dirtyOnly = computeSatisfaction({ remainingRatio: 0.5, damageAvg: 0, wetAvg: 0 }).satisfaction;
    const damagedOnly = computeSatisfaction({ remainingRatio: 0, damageAvg: 0.3, wetAvg: 0 }).satisfaction;
    const both = computeSatisfaction({ remainingRatio: 0.5, damageAvg: 0.3, wetAvg: 0 }).satisfaction;
    expect(both).toBeLessThan(dirtyOnly);
    expect(both).toBeLessThan(damagedOnly);
  });

  it('stars thresholds', () => {
    expect(starsFor(1000)).toBe(3);
    expect(starsFor(900)).toBe(3);
    expect(starsFor(899)).toBe(2);
    expect(starsFor(780)).toBe(2);
    expect(starsFor(779)).toBe(1);
    expect(starsFor(600)).toBe(1);
    expect(starsFor(599)).toBe(0);
  });

  it('titles follow thresholds', () => {
    expect(titleFor(1000)).toBe('洗毯宗师');
    expect(titleFor(950)).toBe('洗毯宗师');
    expect(titleFor(949)).toBe('地毯护理师');
    expect(titleFor(850)).toBe('地毯护理师');
    expect(titleFor(700)).toBe('清洁达人');
    expect(titleFor(500)).toBe('海绵新手');
    expect(titleFor(10)).toBe('再练练手');
  });

  it('commentFor gives feedback without crashing on extremes', () => {
    expect(typeof commentFor(computeScore({ D0: 1, D: 0, damageAvg: 0, wetAvg: 0, finalScore: 1000 }))).toBe('string');
    expect(typeof commentFor({ finalScore: 0, damageAvg: 0, wetAvg: 0, remainingRatio: 1 })).toBe('string');
  });

  it('handles D0 = 0 gracefully', () => {
    const r = computeScore({ D0: 0, D: 0, damageAvg: 0, wetAvg: 0 });
    expect(Number.isFinite(r.finalScore)).toBe(true);
    expect(r.taskScore).toBe(0);
  });
});
