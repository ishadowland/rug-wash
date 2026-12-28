import { describe, it, expect } from 'vitest';
import {
  PAW_SIZE,
  PAW_PAD,
  PAW_TOES,
  padRadius,
  pawCoverage,
  pawTrailLayout,
  pawTrailsForLevel,
  pawMaskGrid,
} from '../src/sim/pawTrail.js';
import { GRID, LEVELS } from '../src/sim/levels.js';
import { buildDirt } from '../src/sim/dirt.js';

const pet = LEVELS.find((l) => l.id === 'pet');

describe('猫爪印外形（issue #24）', () => {
  it('尺寸是真实家猫前爪印量级（约 4 cm）', () => {
    expect(PAW_SIZE.width).toBeGreaterThan(0.03);
    expect(PAW_SIZE.width).toBeLessThan(0.05);
    expect(PAW_SIZE.length).toBeGreaterThan(0.03);
    expect(PAW_SIZE.length).toBeLessThan(0.05);
  });

  it('主掌垫后缘三瓣、前缘两瓣（中间是凹口）', () => {
    const rear = padRadius(Math.PI); // 后缘正中
    const rearLobeA = padRadius(Math.PI - (2 * Math.PI) / 3);
    const rearLobeB = padRadius(Math.PI + (2 * Math.PI) / 3);
    const rearValley = padRadius(Math.PI - Math.PI / 3);
    const front = padRadius(0); // 前缘正中
    const frontSide = padRadius(Math.PI / 3);
    // 后缘三瓣：两处凸起比中间的凹谷大
    expect(rearLobeA).toBeGreaterThan(rearValley);
    expect(rearLobeB).toBeGreaterThan(rearValley);
    // 前缘两瓣：正中比两侧更靠后（凹口）
    expect(front).toBeLessThan(frontSide);
  });

  it('掌垫在后、趾垫在前', () => {
    expect(PAW_PAD.x).toBeLessThan(0);
    for (const t of PAW_TOES) expect(t.x).toBeGreaterThan(PAW_PAD.x);
  });

  it('覆盖度：掌垫中心是 1，印外是 0', () => {
    expect(pawCoverage(PAW_PAD.x, 0)).toBeGreaterThan(0.9);
    expect(pawCoverage(0.2, 0)).toBe(0);
    expect(pawCoverage(PAW_PAD.x, 0.2)).toBe(0);
  });

  it('左右对称（真实猫掌是对称的）', () => {
    for (const t of PAW_TOES) {
      expect(pawCoverage(t.x, t.y)).toBeGreaterThan(0.9);
      expect(pawCoverage(t.x, -t.y)).toBeCloseTo(pawCoverage(t.x, t.y), 6);
    }
  });
});

describe('足迹线：方向与步态（issue #24）', () => {
  const layout = pawTrailLayout(pet.size, { seed: 7 });

  it('印子都落在毯子范围内，且数量像走过一趟', () => {
    expect(layout.length).toBeGreaterThan(8);
    for (const p of layout) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(pet.size.w);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(pet.size.h);
    }
  });

  it('左右前爪交替落下', () => {
    for (let i = 1; i < layout.length; i++) {
      expect(layout[i].side).toBe(-layout[i - 1].side);
    }
  });

  it('相邻两印一左一右、间距在真实步态范围内', () => {
    for (let i = 1; i < layout.length; i++) {
      const dx = layout[i].x - layout[i - 1].x;
      const dy = layout[i].y - layout[i - 1].y;
      const d = Math.hypot(dx, dy);
      expect(d).toBeGreaterThan(0.08);
      expect(d).toBeLessThan(0.22);
    }
  });

  it('印子朝向 = 猫的行进方向（不是所有印都一个角度）', () => {
    // 隔一个印连线，得到足迹线本身的方向
    for (let i = 1; i < layout.length - 1; i++) {
      const dx = layout[i + 1].x - layout[i - 1].x;
      const dy = layout[i + 1].y - layout[i - 1].y;
      const pathAngle = Math.atan2(dy, dx);
      let diff = layout[i].angle - pathAngle;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      expect(Math.abs(diff)).toBeLessThan(0.5);
    }
    const angles = layout.map((p) => p.angle);
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(0.2);
  });

  it('左右印分列足迹线两侧', () => {
    for (let i = 0; i < layout.length - 1; i++) {
      const a = layout[i];
      const b = layout[i + 1];
      const nx = -Math.sin(a.angle);
      const ny = Math.cos(a.angle);
      const dot = (b.x - a.x) * nx + (b.y - a.y) * ny;
      // 相邻两印必然跨过足迹线 → 法线方向的位移符号与爪侧相反
      expect(Math.sign(dot)).toBe(-a.side);
    }
  });
});

describe('爪印网格遮罩（issue #24）', () => {
  const grid = pawMaskGrid(pet.size, pawTrailsForLevel(pet));

  it('有泥的格子占比很小但不为零（不能糊成一坨）', () => {
    let n = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] > 0.2) n++;
    const frac = n / grid.length;
    expect(frac).toBeGreaterThan(0.002);
    expect(frac).toBeLessThan(0.12);
  });

  it('远离足迹线的角落是干净的', () => {
    expect(grid[0]).toBe(0);
    expect(grid[GRID * GRID - 1]).toBe(0);
  });

  it('污渍只长在爪印与淡渍上（渲染遮罩能完整罩住）', () => {
    const dirt = buildDirt(pet);
    const shape = dirt.pawMask; // 爪印 ∪ 淡渍
    let mismatch = 0;
    for (let i = 0; i < shape.length; i++) {
      if (dirt.stain[i] > 0.05 && shape[i] <= 0.01) mismatch++;
    }
    expect(mismatch).toBe(0);
    let hits = 0;
    for (let i = 0; i < shape.length; i++) if (dirt.stain[i] > 0.3) hits++;
    expect(hits).toBeGreaterThan(30);
  });

  it('爪印落在遮罩里（不会被遮罩裁没）', () => {
    const dirt = buildDirt(pet);
    let inside = 0;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] > 0.2) {
        expect(dirt.pawMask[i]).toBeGreaterThan(0);
        inside++;
      }
    }
    expect(inside).toBeGreaterThan(30);
  });

  it('别的关卡不受影响（没有爪印遮罩）', () => {
    const living = LEVELS.find((l) => l.id === 'living');
    expect(buildDirt(living).pawMask).toBe(null);
  });
});
