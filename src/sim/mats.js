/**
 * 脚垫区域（issue #2）。
 *
 * 一张 128×128 的逻辑网格上可以摆多块脚垫：前排两块 + 后排一整块连体。
 * 区域一律用**网格格坐标**表示（gx/gy），这样 sim 层（污渍、模拟）与
 * render 层（mesh 位置、UV 映射）用的是同一套坐标，不会错位。
 *
 * 坐标约定（与 world.js 的网格一致）：
 *   gx = 0 在毯子左边（世界 x = -w/2）
 *   gy = 0 在靠近相机的一侧（世界 z = +h/2）
 */
import { GRID } from './levels.js';

const N = GRID;

/**
 * 把关卡定义的脚垫区域换算成网格坐标。
 * level.mats 的每一项：{ id, gx0, gy0, gx1, gy1 }（网格格，右开区间）
 */
export function matRegions(level) {
  if (!level || !Array.isArray(level.mats) || level.mats.length === 0) return [];
  return level.mats.map((m) => {
    const gx0 = clampInt(m.gx0, 0, N);
    const gy0 = clampInt(m.gy0, 0, N);
    const gx1 = clampInt(m.gx1, 0, N);
    const gy1 = clampInt(m.gy1, 0, N);
    return {
      id: m.id || 'mat',
      gx0,
      gy0,
      gx1,
      gy1,
      w: gx1 - gx0,
      h: gy1 - gy0,
      cells: Math.max(0, gx1 - gx0) * Math.max(0, gy1 - gy0),
    };
  });
}

/** 某个网格格是否落在任意一块脚垫上（缝隙里的格子不算） */
export function cellInMats(level, gx, gy) {
  const mats = matRegions(level);
  if (mats.length === 0) return true; // 没有分块 = 整张毯子
  for (const m of mats) {
    if (gx >= m.gx0 && gx < m.gx1 && gy >= m.gy0 && gy < m.gy1) return true;
  }
  return false;
}

/** 网格坐标 → 世界坐标（脚垫 mesh 的中心） */
export function matWorldRect(level, mat) {
  const { w, h } = level.size;
  const left = -w / 2 + (mat.gx0 / N) * w;
  const right = -w / 2 + (mat.gx1 / N) * w;
  const near = h / 2 - (mat.gy0 / N) * h;
  const far = h / 2 - (mat.gy1 / N) * h;
  return {
    x: (left + right) / 2,
    z: (near + far) / 2,
    w: right - left,
    h: near - far,
  };
}

/** 世界坐标 → 网格坐标（与 main.js 的换算保持一致） */
export function worldToGrid(level, x, z) {
  const { w, h } = level.size;
  return {
    gx: ((x + w / 2) / w) * N,
    gy: ((h / 2 - z) / h) * N,
  };
}

function clampInt(v, lo, hi) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}
