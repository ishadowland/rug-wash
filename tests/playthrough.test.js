import { describe, it, expect } from 'vitest';
import { World } from '../src/sim/world.js';
import { LEVELS, GRID } from '../src/sim/levels.js';
import { toolRadius } from '../src/sim/tools.js';
import { computeScore } from '../src/sim/scoring.js';

const N = GRID;
const DT = 1 / 60;
const SPEED = 70; // 网格格/秒，与 scripts/balance.mjs 默认一致

/** 蛇形路径：与 scripts/balance.mjs 相同的走法，保证能覆盖整张毯子 */
function buildWaypoints(R) {
  const m = R * 0.9;
  const spacing = R * 1.1;
  const span = N - 2 * m;
  // 行数取整后**均匀铺开**，保证最后一行正好落在 N - m。
  // （旧写法用 y += spacing 累加，最后一行会停在 106.7，网格底部约 10 行扫不到）
  const rows = Math.max(1, Math.round(span / spacing));
  const pts = [];
  let dir = 1;
  for (let i = 0; i < rows; i++) {
    const y = rows === 1 ? m : m + (i * span) / (rows - 1);
    pts.push(dir > 0 ? [m, y] : [N - m, y]);
    pts.push(dir > 0 ? [N - m, y] : [m, y]);
    dir *= -1;
  }
  return pts;
}

class Walker {
  constructor(R, speed) {
    this.speed = speed;
    this.waypoints = buildWaypoints(R);
    this.seg = 0;
    this.pos = [...this.waypoints[0]];
    this.prev = [...this.pos];
  }
  step(dt) {
    this.prev = [...this.pos];
    const target = this.waypoints[this.seg % this.waypoints.length];
    const dx = target[0] - this.pos[0];
    const dy = target[1] - this.pos[1];
    const dist = Math.hypot(dx, dy);
    const move = this.speed * dt;
    if (dist <= move) {
      this.pos = [...target];
      this.seg++;
    } else {
      this.pos = [this.pos[0] + (dx / dist) * move, this.pos[1] + (dy / dist) * move];
    }
    return this.pos;
  }
}

/** 用一件工具走完整张毯子，直到条件满足或超时 */
function runPhase(world, tool, until, maxT = 900) {
  const R = toolRadius(tool);
  const walker = new Walker(R, SPEED);
  let t = 0;
  while (t < maxT && !until(world)) {
    walker.step(DT);
    world.applyTool(tool, walker.prev[0], walker.prev[1], walker.pos[0], walker.pos[1], DT, { speed: SPEED });
    world.update(DT);
    t += DT;
  }
  return { t, done: until(world) };
}

describe('full playthrough', () => {
  for (const level of LEVELS) {
    it(`${level.id} can be cleaned end-to-end within the time limit`, () => {
      const w = new World(level);
      const t1 = runPhase(w, 'vacuum', (x) => x.stepDone[0]);
      const t2 = runPhase(w, 'spray', (x) => x.stepDone[1]);
      const t3 = runPhase(w, 'brush', (x) => x.stepDone[2]);
      const t4 = runPhase(w, 'extract', (x) => x.stepDone[3]);
      const t5 = runPhase(w, 'dryer', (x) => x.stepDone[4]);

      expect([t1.done, t2.done, t3.done, t4.done, t5.done]).toEqual([true, true, true, true, true]);

      const total = t1.t + t2.t + t3.t + t4.t + t5.t;
      expect(total).toBeLessThan(level.timeLimit);
    });

    it(`${level.id} produces a finite, in-range score`, () => {
      const w = new World(level);
      runPhase(w, 'vacuum', (x) => x.stepDone[0]);
      runPhase(w, 'spray', (x) => x.stepDone[1]);
      runPhase(w, 'brush', (x) => x.stepDone[2]);
      runPhase(w, 'extract', (x) => x.stepDone[3]);
      runPhase(w, 'dryer', (x) => x.stepDone[4]);
      w.refreshStats();
      const s = w.getStats();

      expect(Number.isFinite(s.cleanRatio)).toBe(true);
      expect(Number.isFinite(s.damageAvg)).toBe(true);
      expect(Number.isFinite(s.wetAvg)).toBe(true);
      expect(s.cleanRatio).toBeGreaterThan(0.5);
      expect(s.cleanRatio).toBeLessThanOrEqual(1);
      expect(s.damageAvg).toBeGreaterThanOrEqual(0);
      expect(s.wetAvg).toBeGreaterThanOrEqual(0);

      const score = computeScore({
        D0: w.D0,
        D: s.D,
        damageAvg: s.damageAvg,
        wetAvg: s.wetAvg,
        grams: level.grams,
      });
      expect(Number.isFinite(score.finalScore)).toBe(true);
      expect(score.taskScore).toBeGreaterThanOrEqual(0);
      expect(score.taskScore).toBeLessThanOrEqual(1000);
      expect(score.satisfaction).toBeGreaterThanOrEqual(0);
      expect(score.satisfaction).toBeLessThanOrEqual(100);
      expect(score.finalScore).toBeGreaterThanOrEqual(0);
      expect(score.finalScore).toBeLessThanOrEqual(1000);
      expect(score.clearedGrams).toBeLessThanOrEqual(score.totalGrams);
    });
  }
});
