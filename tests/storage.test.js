import { describe, it, expect } from 'vitest';
import { loadState, saveState, recordResult, bestFor, resetState } from '../src/sim/storage.js';

function memStorage() {
  return {
    data: {},
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null;
    },
    setItem(k, v) {
      this.data[k] = String(v);
    },
  };
}

describe('storage', () => {
  it('loads defaults from empty storage / null storage', () => {
    const s = loadState(memStorage());
    expect(s.totalPoints).toBe(0);
    expect(s.best).toEqual({});
    expect(s.muted).toBe(false);
    expect(loadState(null).totalPoints).toBe(0);
  });

  it('round-trips saved state', () => {
    const st = memStorage();
    const s = loadState(st);
    s.totalPoints = 900;
    s.muted = true;
    saveState(s, st);
    const s2 = loadState(st);
    expect(s2.totalPoints).toBe(900);
    expect(s2.muted).toBe(true);
  });

  it('survives corrupted json', () => {
    const st = memStorage();
    st.data['rugwash:v1'] = '{oops';
    expect(loadState(st).totalPoints).toBe(0);
  });

  it('recordResult accumulates task score and keeps the best', () => {
    const st = memStorage();
    let s = loadState(st);
    const r1 = recordResult(s, 'entrance', { finalScore: 700, stars: 1, taskScore: 800, satisfaction: 50 });
    expect(r1.newBest).toBe(true);
    s = r1.state;
    expect(s.totalPoints).toBe(800);
    expect(bestFor(s, 'entrance').finalScore).toBe(700);

    const r2 = recordResult(s, 'entrance', { finalScore: 600, stars: 0, taskScore: 700, satisfaction: 40 });
    expect(r2.newBest).toBe(false);
    s = r2.state;
    expect(s.totalPoints).toBe(1500);
    expect(bestFor(s, 'entrance').finalScore).toBe(700);

    const r3 = recordResult(s, 'entrance', { finalScore: 900, stars: 3, taskScore: 920, satisfaction: 88 });
    expect(r3.newBest).toBe(true);
    s = r3.state;
    expect(s.totalPoints).toBe(2420);
    expect(bestFor(s, 'entrance').finalScore).toBe(900);
    expect(bestFor(s, 'entrance').stars).toBe(3);
  });

  it('tracks best per level independently', () => {
    let s = loadState(memStorage());
    s = recordResult(s, 'entrance', { finalScore: 700, stars: 1, taskScore: 800, satisfaction: 50 }).state;
    s = recordResult(s, 'living', { finalScore: 850, stars: 2, taskScore: 900, satisfaction: 80 }).state;
    expect(bestFor(s, 'entrance').finalScore).toBe(700);
    expect(bestFor(s, 'living').finalScore).toBe(850);
    expect(bestFor(s, 'tea')).toBe(null);
  });

  it('resetState returns defaults', () => {
    expect(resetState().totalPoints).toBe(0);
    expect(resetState().best).toEqual({});
  });
});
