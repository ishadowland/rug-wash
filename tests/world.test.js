import { describe, it, expect } from 'vitest';
import { World } from '../src/sim/world.js';
import { LEVELS, GRID } from '../src/sim/levels.js';

const N = GRID;
const level = LEVELS[0];

function findCell(world, pred) {
  for (let i = 0; i < N * N; i++) {
    if (pred(i)) return { i, x: (i % N) + 0.5, y: Math.floor(i / N) + 0.5 };
  }
  return null;
}

function runTool(world, tool, x, y, secs = 1, speed = 120) {
  const steps = Math.round(secs * 60);
  for (let k = 0; k < steps; k++) {
    world.applyTool(tool, x, y, x, y, 1 / 60, { speed });
    world.update(1 / 60);
  }
}

describe('World basics', () => {
  it('initializes with dirt and zero clean ratio', () => {
    const w = new World(level);
    const s = w.getStats();
    expect(w.D0).toBeGreaterThan(0);
    expect(s.D).toBeCloseTo(w.D0, 3);
    expect(s.cleanRatio).toBeCloseTo(0, 5);
    expect(s.damageAvg).toBe(0);
    expect(s.wetAvg).toBe(0);
    expect(w.currentStep()).toBe(0);
  });

  it('different levels have different D0', () => {
    const a = new World(LEVELS[0]);
    const b = new World(LEVELS[5]);
    expect(b.D0).toBeGreaterThan(a.D0);
  });
});

describe('vacuum', () => {
  it('removes dry dust', () => {
    const w = new World(level);
    const c = findCell(w, (i) => w.dust[i] > 0.18);
    expect(c).toBeTruthy();
    const before = w.dust[c.i];
    runTool(w, 'vacuum', c.x, c.y, 1);
    expect(w.dust[c.i]).toBeLessThan(before * 0.5);
    expect(w.vacuumed).toBeGreaterThan(0);
  });

  it('does nothing on wet carpet and warns', () => {
    const w = new World(level);
    const c = findCell(w, (i) => w.dust[i] > 0.18);
    w.wet[c.i] = 1;
    const before = w.dust[c.i];
    runTool(w, 'vacuum', c.x, c.y, 0.5);
    expect(w.dust[c.i]).toBeCloseTo(before, 6);
    expect(w.drainEvents()).toContain('wet-vacuum');
  });

  it('does not remove bound stains', () => {
    const w = new World(level);
    const c = findCell(w, (i) => w.stain[i] > 0.3);
    expect(c).toBeTruthy();
    const before = w.stain[c.i];
    runTool(w, 'vacuum', c.x, c.y, 1);
    expect(w.stain[c.i]).toBeCloseTo(before, 6);
  });
});

describe('spray', () => {
  it('adds wetness and solution', () => {
    const w = new World(level);
    const c = findCell(w, (i) => i === 0 || true);
    runTool(w, 'spray', c.x, c.y, 0.5);
    expect(w.wet[c.i]).toBeGreaterThan(0.2);
    expect(w.sol[c.i]).toBeGreaterThan(0.1);
    expect(w.waterAdded).toBeGreaterThan(0);
  });

  it('loosens stains over dwell time', () => {
    const w = new World(level);
    const c = findCell(w, (i) => w.stain[i] > 0.3);
    runTool(w, 'spray', c.x, c.y, 0.4);
    const l0 = w.loosen[c.i];
    for (let k = 0; k < 120; k++) w.update(1 / 60);
    expect(w.loosen[c.i]).toBeGreaterThan(l0 + 0.05);
  });

  it('warns when spraying over dry dust', () => {
    const w = new World(level);
    const c = findCell(w, (i) => w.dust[i] > 0.15 && w.wet[i] === 0);
    w.drainEvents();
    runTool(w, 'spray', c.x, c.y, 0.1);
    expect(w.drainEvents()).toContain('dust-wet');
  });
});

describe('brush', () => {
  it('dry brushing damages fibers and lifts nothing', () => {
    const w = new World(level);
    const c = findCell(w, (i) => w.stain[i] > 0.3);
    const before = w.stain[c.i];
    w.drainEvents();
    runTool(w, 'brush', c.x, c.y, 0.5);
    expect(w.stain[c.i]).toBeCloseTo(before, 6);
    expect(w.damage[c.i]).toBeGreaterThan(0);
    expect(w.drainEvents()).toContain('dry-brush');
  });

  it('wet brushing lifts stain into suspension and makes foam', () => {
    const w = new World(level);
    const c = findCell(w, (i) => w.stain[i] > 0.3);
    w.wet.fill(0.6);
    w.sol.fill(0.5);
    w.loosen.fill(0.6);
    const before = w.stain[c.i];
    runTool(w, 'brush', c.x, c.y, 0.6);
    expect(w.stain[c.i]).toBeLessThan(before * 0.9);
    expect(w.susp[c.i]).toBeGreaterThan(0);
    expect(w.foam[c.i]).toBeGreaterThan(0);
  });

  it('over-scrubbing a clean cell damages it', () => {
    const w = new World(level);
    w.dust.fill(0);
    w.stain.fill(0);
    w.susp.fill(0);
    w.wet.fill(0.5);
    const c = { i: 0, x: 0.5, y: 0.5 };
    runTool(w, 'brush', c.x, c.y, 0.4);
    expect(w.damage[c.i]).toBeGreaterThan(0);
    expect(w.drainEvents()).toContain('over-scrub');
  });
});

describe('extract', () => {
  it('pulls out suspension, foam and water', () => {
    const w = new World(level);
    const c = findCell(w, (i) => w.stain[i] > 0.3);
    w.wet.fill(0.6);
    w.sol.fill(0.5);
    w.loosen.fill(0.6);
    runTool(w, 'brush', c.x, c.y, 0.5);
    const susp0 = w.susp[c.i];
    const wet0 = w.wet[c.i];
    const foam0 = w.foam[c.i];
    expect(susp0).toBeGreaterThan(0);
    runTool(w, 'extract', c.x, c.y, 0.8);
    expect(w.susp[c.i]).toBeLessThan(susp0 * 0.5);
    expect(w.wet[c.i]).toBeLessThan(wet0);
    expect(w.foam[c.i]).toBeLessThan(foam0);
    expect(w.waterExtracted).toBeGreaterThan(0);
  });

  it('does nothing on dry carpet', () => {
    const w = new World(level);
    const c = { i: 0, x: 0.5, y: 0.5 };
    w.wet[c.i] = 0;
    const before = w.extractedDirt;
    runTool(w, 'extract', c.x, c.y, 0.4);
    expect(w.extractedDirt).toBe(before);
  });
});

describe('dryer', () => {
  it('dries faster than natural evaporation and raises fluff', () => {
    const w = new World(level);
    const c = { i: 0, x: 0.5, y: 0.5 };
    w.wet.fill(1);
    const before = w.wet[c.i];
    w.fluff[c.i] = 0.2;
    runTool(w, 'dryer', c.x, c.y, 0.5);
    expect(w.wet[c.i]).toBeLessThan(before - 0.3);
    expect(w.fluff[c.i]).toBeGreaterThan(0.2);
  });
});

describe('update() coupling', () => {
  it('suspended dirt redeposits as stain when the carpet dries out', () => {
    const w = new World(level);
    const i = 5000;
    w.stain[i] = 0;
    w.dust[i] = 0;
    w.susp[i] = 0.5;
    w.wet[i] = 0;
    w.update(0.02);
    expect(w.susp[i]).toBe(0);
    expect(w.stain[i]).toBeCloseTo(0.5, 4);
  });

  it('steps complete from measured thresholds', () => {
    const w = new World(level);
    expect(w.stepDone[0]).toBe(false);
    w.vacuumed = w.dust0Total;
    w.refreshStats();
    expect(w.stepDone[0]).toBe(true);
    expect(w.currentStep()).toBe(1);
  });

  it('applyTool tolerates out-of-bounds coordinates', () => {
    const w = new World(level);
    expect(() => w.applyTool('vacuum', -50, -50, -40, -30, 1 / 60)).not.toThrow();
    expect(() => w.applyTool('dryer', 999, 999, 999, 999, 1 / 60)).not.toThrow();
  });

  it('ignores non-positive dt', () => {
    const w = new World(level);
    const before = w.vacuumed;
    w.applyTool('vacuum', 64, 64, 64, 64, 0);
    expect(w.vacuumed).toBe(before);
  });

  it('keep values bounded after long random play', () => {
    const w = new World(level);
    const tools = ['vacuum', 'spray', 'brush', 'extract', 'dryer'];
    let x = 40;
    let y = 40;
    for (let k = 0; k < 600; k++) {
      const nx = Math.max(0, Math.min(N - 1, x + Math.sin(k * 0.31) * 4));
      const ny = Math.max(0, Math.min(N - 1, y + Math.cos(k * 0.27) * 4));
      w.applyTool(tools[k % 5], x, y, nx, ny, 1 / 60, { speed: 60 });
      w.update(1 / 60);
      x = nx;
      y = ny;
    }
    for (let i = 0; i < N * N; i += 17) {
      for (const arr of [w.dust, w.stain, w.susp, w.wet, w.foam, w.sol, w.loosen, w.damage, w.fluff]) {
        expect(Number.isFinite(arr[i])).toBe(true);
        expect(arr[i]).toBeGreaterThanOrEqual(0);
        expect(arr[i]).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('regressions (opencode review)', () => {
  it('step 1 also completes if the dust is gone without vacuuming', () => {
    const w = new World(level);
    w.dust.fill(0);
    w.refreshStats();
    expect(w.stepDone[0]).toBe(true);
  });

  it('suspended dirt falling back never disappears at the cap', () => {
    const w = new World(level);
    const i = 4000;
    w.stain[i] = 0.8;
    w.dust[i] = 0.2;
    w.susp[i] = 0.5;
    w.wet[i] = 0;
    w.update(0.02);
    expect(w.stain[i]).toBeCloseTo(1, 5);
    expect(w.dust[i]).toBeCloseTo(0.5, 5);
    expect(w.susp[i]).toBeCloseTo(0, 6);
    expect(w.stain[i] + w.dust[i] + w.susp[i]).toBeCloseTo(1.5, 5);
  });

  it('no dead zone for suspended dirt around wet 0.02', () => {
    const w = new World(level);
    const c = { i: 0, x: 0.5, y: 0.5 };
    w.wet.fill(0.025);
    w.susp[c.i] = 0.5;
    runTool(w, 'extract', c.x, c.y, 0.3);
    expect(w.susp[c.i]).toBeLessThan(0.5);
  });

  it('step 4 does not require 25% of sprayed water to be extracted', () => {
    const w = new World(level);
    w.susp.fill(0);
    w.foam.fill(0);
    w.waterAdded = 100000;
    w.waterExtracted = 1;
    w.refreshStats();
    expect(w.stepDone[3]).toBe(true);
  });
});
