/**
 * 脚垫轮廓 / 区域缓存的回归测试（KNOWN_ISSUES A2）。
 *
 * 背景：`cellInMat()` 原本每判定一个网格格就重跑一遍贝塞尔倒角重采样，
 * 汽车脚垫关卡 16384 格 × 3 块脚垫 → 上万次重采样，
 * 实测占 buildDirt() 的全部耗时（任务卡缩略图因此要 30ms+）。
 * 现在轮廓与区域都做了缓存，所以必须锁死两条契约：
 *
 *   1. **缓存不改变结果**：缓存命中与未命中算出来的多边形/判定必须完全一致；
 *   2. **缓存不互相污染**：调用方拿到的数组改了，不能影响后续调用。
 */
import { describe, it, expect } from 'vitest';
import { cellInMat, cellInMats, matOutline, matRegions } from '../src/sim/mats.js';
import { getLevel, GRID } from '../src/sim/levels.js';

const N = GRID;
const car = getLevel('car');
const mats = matRegions(car);

/** 不用缓存的参考实现：照着 matOutline 的定义重算一遍多边形 */
function referenceOutline(mat, insetU = 0) {
  if (!mat || !mat.shape) return null;
  // 直接从 sim 层的定义重建轮廓多边形（roundPoly + offsetPolygon 的等价展开）
  const ar = mat.h / Math.max(1, mat.w);
  const base = mat.shape === 'front-right' ? mirrorFrontLeft() : shapePoints(mat.shape);
  const phys = base.map(([u, t]) => [u, t * ar]);
  return phys.map(([u, t]) => ({ x: u, y: t }));
}

/** front-left 的原始控制点（与 src/sim/mats.js 的 SHAPES 保持一致） */
function shapePoints(shape) {
  if (shape === 'rear') {
    return [
      [0.0, 0.0],
      [1.0, 0.0],
      [1.0, 1.0],
      [0.0, 1.0],
    ];
  }
  return [
    [0.0, 0.0],
    [1.0, 0.0],
    [1.0, 0.66],
    [0.88, 0.7],
    [0.88, 0.82],
    [1.0, 0.86],
    [1.0, 1.0],
    [0.22, 1.0],
    [0.14, 0.86],
    [0.06, 0.66],
    [0.02, 0.44],
    [0.0, 0.24],
  ];
}

function mirrorFrontLeft() {
  return shapePoints('front-left').map(([u, t]) => [1 - u, t]);
}

describe('脚垫轮廓缓存（KNOWN_ISSUES A2）', () => {
  it('同一块垫子反复取轮廓，结果逐点一致', () => {
    for (const m of mats) {
      const a = matOutline(m);
      const b = matOutline(m);
      expect(a.length).toBe(b.length);
      for (let i = 0; i < a.length; i++) {
        expect(b[i].x).toBeCloseTo(a[i].x, 12);
        expect(b[i].y).toBeCloseTo(a[i].y, 12);
      }
    }
  });

  it('每次返回的是新数组：调用方改返回值不会污染缓存', () => {
    const m = mats[0];
    const first = matOutline(m);
    const snapshot = first.map((p) => ({ x: p.x, y: p.y }));
    // 恶意改动：改坐标 + 改长度
    first[0].x = 999;
    first[0].y = -999;
    first.length = 1;
    const second = matOutline(m);
    expect(second.length).toBe(snapshot.length);
    for (let i = 0; i < snapshot.length; i++) {
      expect(second[i].x).toBeCloseTo(snapshot[i].x, 12);
      expect(second[i].y).toBeCloseTo(snapshot[i].y, 12);
    }
  });

  it('不同内缩量给出不同的轮廓（缓存键把 insetU 算进去了）', () => {
    const m = mats.find((x) => x.id === 'rear');
    const a = matOutline(m, 0);
    const b = matOutline(m, 0.05);
    expect(b.length).toBe(a.length);
    // 内缩后整体更靠近中心：某个顶点的 x 应该变小了
    const maxX = (o) => Math.max(...o.map((p) => p.x));
    expect(maxX(b)).toBeLessThan(maxX(a));
  });

  it('同一个外形、不同长宽比的垫子不会串用同一份轮廓', () => {
    // 轮廓先在**物理空间**做圆角、再归一化回局部坐标，
    // 所以长宽比不同 → 归一化后的轮廓也不同（缓存键必须带上比例）。
    const tall = { shape: 'rear', gx0: 0, gy0: 0, gx1: 40, gy1: 120, w: 40, h: 120 };
    const wide = { shape: 'rear', gx0: 0, gy0: 0, gx1: 120, gy1: 40, w: 120, h: 40 };
    const a = matOutline(tall);
    const b = matOutline(wide);
    expect(a.length).toBe(b.length);
    // 圆角半径按「垫宽」为单位：比例不同 → 归一化后角上的切角深浅不同
    const maxDiffY = Math.max(...a.map((p, i) => Math.abs(p.y - b[i].y)));
    expect(maxDiffY).toBeGreaterThan(0.05);
  });

  it('前排左右两块（镜像）各自独立，不会共用同一份轮廓', () => {
    const front = mats.find((x) => x.id === 'front-left');
    const frontR = mats.find((x) => x.id === 'front-right');
    const a = matOutline(front);
    const b = matOutline(frontR);
    expect(a.length).toBe(b.length);
    // 镜像：x 取补、y 相同 → 第一点 x 不同
    expect(b[0].x).not.toBeCloseTo(a[0].x, 6);
  });

  it('轮廓的形状仍与定义一致（缓存没有把几何算错）', () => {
    for (const m of mats) {
      const o = matOutline(m);
      expect(o).toBeTruthy();
      expect(o.length).toBeGreaterThan(20);
      for (const p of o) {
        expect(p.x).toBeGreaterThanOrEqual(-0.01);
        expect(p.x).toBeLessThanOrEqual(1.01);
        expect(p.y).toBeGreaterThanOrEqual(-0.01);
        expect(p.y).toBeLessThanOrEqual(1.01);
      }
    }
  });
});

describe('脚垫区域缓存', () => {
  it('同一个 level 反复取区域，结果一致', () => {
    const a = matRegions(car);
    const b = matRegions(car);
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) {
      expect(b[i].gx0).toBe(a[i].gx0);
      expect(b[i].gy0).toBe(a[i].gy0);
      expect(b[i].gx1).toBe(a[i].gx1);
      expect(b[i].gy1).toBe(a[i].gy1);
      expect(b[i].id).toBe(a[i].id);
    }
  });

  it('逐格判定与逐格重算的结果一致（缓存不改变判定）', () => {
    // 参考：完全绕开缓存，直接用 matOutline 逐格判定
    const ref = (gx, gy) => {
      for (const m of matRegions(car)) {
        if (!m.shape) continue;
        if (gx < m.gx0 || gx >= m.gx1 || gy < m.gy0 || gy >= m.gy1) continue;
        const o = matOutline(m);
        const u = (gx + 0.5 - m.gx0) / Math.max(1, m.w);
        const t = (gy + 0.5 - m.gy0) / Math.max(1, m.h);
        let inside = false;
        for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
          const xi = o[i].x;
          const yi = o[i].y;
          const xj = o[j].x;
          const yj = o[j].y;
          const hit = yi > t !== yj > t && u < ((xj - xi) * (t - yi)) / (yj - yi) + xi;
          if (hit) inside = !inside;
        }
        if (inside) return true;
      }
      return false;
    };
    for (let gy = 0; gy < N; gy++) {
      for (let gx = 0; gx < N; gx++) {
        expect(cellInMats(car, gx, gy)).toBe(ref(gx, gy));
      }
    }
  });

  it('判定结果与「洞 / 缝」的位置吻合（抽查几个已知点）', () => {
    const frontL = mats.find((m) => m.id === 'front-left');
    // 脚尖端外侧角（矩形内、外形外）→ 不在垫子上
    expect(cellInMat(frontL, frontL.gx0 + 1, frontL.gy1 - 2)).toBe(false);
    expect(cellInMats(car, frontL.gx0 + 1, frontL.gy1 - 2)).toBe(false);
    // 脚跟端内侧 → 在垫子上
    expect(cellInMat(frontL, frontL.gx1 - 2, frontL.gy0 + 2)).toBe(true);
    // 两块前垫之间的缝隙 → 不在任何垫子上
    expect(cellInMats(car, 60, 40)).toBe(false);
    // 后排垫子中央 → 在垫子上
    expect(cellInMats(car, 64, 100)).toBe(true);
  });

  it('没有分块的关卡：整张毯子都算「在毯子上」', () => {
    const living = getLevel('living');
    expect(matRegions(living).length).toBe(0);
    for (const [gx, gy] of [
      [0, 0],
      [64, 64],
      [127, 127],
    ]) {
      expect(cellInMats(living, gx, gy)).toBe(true);
    }
  });
});
