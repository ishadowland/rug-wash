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
 *
 * **外形**：区域是矩形，但实物脚垫的轮廓不是矩形（详见 docs/CARPET_ART.md）：
 *   - 前排两块：脚跟端（靠相机，gy0 一侧）宽、脚尖端（靠踏板，gy1 一侧）窄，
 *     两侧外扩，内侧靠踏板一端有一个让位缺口；左右两块互为镜像。
 *   - 后排一整块：四角大圆角的矩形。
 *
 * 外形用**归一化多边形**描述（局部 x∈[0,1] 对应 gx0..gx1，y∈[0,1] 对应 gy0..gy1）。
 * sim 层（泥沙长在哪、能不能刷）与 render 层（剪影）共用同一份多边形，
 * 所以「看起来在垫子上」和「脏东西长在垫子上」永远一致。
 */
import { GRID } from './levels.js';

const N = GRID;

/**
 * 外形定义。
 *
 * points 里的坐标是 (u, t)：u = 宽度方向 0..1，t = 长度方向 0..1。
 * 圆角半径 r 用「垫宽」为单位（和 u 同一个量纲），换算到实际尺寸时
 * 才会随每块垫子的真实长宽比变化——这样圆角在世界里始终是圆的。
 */
const SHAPES = {
  // 驾驶位（左）：u=0 是靠车门的外侧，u=1 是靠中控台的内侧。
  // 实物：脚跟端 37.3cm 宽、脚尖端 29.4cm 宽（顶宽 0.78），
  // 收窄主要发生在**外侧**，内侧基本是直的，靠踏板一端切一个让位缺口。
  'front-left': {
    points: () => [
      [0.0, 0.0], // 脚跟端外侧（宽端）
      [1.0, 0.0], // 脚跟端内侧
      [1.0, 0.66], // 内侧上行
      [0.88, 0.7], // 让位缺口：向内切
      [0.88, 0.82], // 缺口
      [1.0, 0.86], // 缺口出来
      [1.0, 1.0], // 脚尖端内侧
      [0.22, 1.0], // 窄端顶边（顶宽 0.78）
      [0.14, 0.86], // 外侧上收
      [0.06, 0.66],
      [0.02, 0.44],
      [0.0, 0.24], // 外侧下扩
    ],
    radii: [0.06, 0.06, 0.02, 0.012, 0.012, 0.012, 0.045, 0.045, 0.03, 0.025, 0.025, 0.04],
  },
  // 后排一整块：四角大圆角
  rear: {
    points: () => [
      [0.0, 0.0],
      [1.0, 0.0],
      [1.0, 1.0],
      [0.0, 1.0],
    ],
    radii: [0.05, 0.05, 0.05, 0.05],
  },
};

/**
 * 把关卡定义的脚垫区域换算成网格坐标。
 * level.mats 的每一项：{ id, gx0, gy0, gx1, gy1, shape? }（网格格，右开区间）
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
      shape: m.shape || null,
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

/**
 * 脚垫的外形多边形（归一化，局部坐标）。
 * 没有 shape 的脚垫返回 null，表示整块矩形。
 *
 * @param {{shape?: string|null, w: number, h: number}} mat
 * @param {number} insetU 内缩量（归一化垫宽；0 = 不内缩）
 * @returns {{x: number, y: number}[]|null}
 */
export function matOutline(mat, insetU = 0) {
  const cached = cachedOutline(mat, insetU);
  if (!cached) return null;
  // 对外仍返回**新数组**：调用方（render 层）可以随意改，不会污染缓存
  return cached.map((p) => ({ x: p.x, y: p.y }));
}

/**
 * 轮廓缓存：轮廓只由（外形 / 长宽比 / 内缩量）决定，与具体格子无关。
 *
 * 之前每次 cellInMat 都要重新跑一遍贝塞尔倒角重采样，
 * 而汽车脚垫关卡有 128×128 = 16384 格 × 3 块脚垫 → 上万次重采样，
 * 实测占 buildDirt 的全部耗时（KNOWN_ISSUES A2）。
 */
const outlineCache = new Map();

/** 轮廓的缓存键：外形名 + 长宽比 + 内缩量 */
function outlineKey(mat, insetU) {
  const ar = mat.h / Math.max(1, mat.w);
  return `${mat.shape}|${ar.toFixed(6)}|${insetU}`;
}

/**
 * 内部取轮廓（**共享数组，只读**）：给逐格判定的热路径用，避免每次都复制。
 */
function cachedOutline(mat, insetU = 0) {
  if (!mat || !mat.shape) return null;
  let def = SHAPES[mat.shape];
  if (!def && mat.shape === 'front-right') {
    // 副驾是驾驶位的镜像：左右翻过来，缺口跟着跑到内侧
    const base = SHAPES['front-left'];
    def = {
      points: () => base.points().map(([u, t]) => [1 - u, t]),
      radii: base.radii,
    };
  }
  if (!def) return null;

  const key = outlineKey(mat, insetU);
  const hit = outlineCache.get(key);
  if (hit) return hit;

  const ar = mat.h / Math.max(1, mat.w); // 长 / 宽
  const phys = def.points().map(([u, t]) => [u, t * ar]); // 物理空间：x 与 y 同量纲
  let poly = roundPoly(phys, def.radii);
  if (insetU > 0) poly = offsetPolygon(poly, insetU);
  const out = poly.map((p) => ({ x: p.x, y: p.y / ar }));
  outlineCache.set(key, out);
  return out;
}

/**
 * 脚垫局部坐标 → 全局网格坐标（连续值）。
 *
 * 局部坐标：u = 宽度方向 0..1（0 是靠车门/外侧），t = 长度方向 0..1，
 * **t = 0 是靠相机的一侧（gy0，脚跟端）**，t = 1 是远离相机的一侧（gy1，脚尖端）。
 *
 * sim 层（泥沙能长在哪）、render 层（uv 映射、3D 轮廓）共用这一份换算，
 * 保证「看到的」「刷得到的」「长泥沙的」是同一个位置。
 */
export function matLocalToGrid(mat, u, t) {
  return {
    gx: mat.gx0 + u * (mat.gx1 - mat.gx0),
    gy: mat.gy0 + t * (mat.gy1 - mat.gy0),
  };
}

/**
 * 某个网格格是否落在某一块脚垫上（缝隙里的格子不算）。
 * 有外形时按多边形判定，所以垫子形状之外的格子永远算「不在垫子上」。
 */
export function cellInMat(mat, gx, gy) {
  if (!mat) return true;
  if (gx < mat.gx0 || gx >= mat.gx1 || gy < mat.gy0 || gy >= mat.gy1) return false;
  const outline = cachedOutline(mat);
  if (!outline) return true;
  const u = (gx + 0.5 - mat.gx0) / Math.max(1, mat.w);
  const t = (gy + 0.5 - mat.gy0) / Math.max(1, mat.h);
  return pointInPolygon(outline, u, t);
}

/**
 * 脚垫区域缓存：level.mats 是静态配置，按 level 对象身份缓存换算结果，
 * 免得逐格判定时反复重新分配数组与对象（KNOWN_ISSUES A2）。
 *
 * 返回的是**内部只读**数组；对外的 matRegions() 仍然每次返回新数组。
 */
const regionsCache = new WeakMap();

/** 内部取区域（共享数组，只读） */
function cachedRegions(level) {
  if (!level || typeof level !== 'object') return [];
  const hit = regionsCache.get(level);
  if (hit) return hit;
  const regions = matRegions(level);
  regionsCache.set(level, regions);
  return regions;
}

/** 某个网格格是否落在任意一块脚垫上（缝隙里的格子不算） */
export function cellInMats(level, gx, gy) {
  const mats = cachedRegions(level);
  if (mats.length === 0) return true; // 没有分块 = 整张毯子
  for (const m of mats) {
    if (cellInMat(m, gx, gy)) return true;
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

/* ── 几何小工具 ── */

/**
 * 多边形倒角：每个顶点切掉半径 r（物理单位），用二次贝塞尔采样成折线。
 * 采样结果直接当多边形用，sim 与渲染共用同一批顶点。
 */
function roundPoly(pts, radii, seg = 6) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    const r = Array.isArray(radii) ? radii[i] : radii;
    const d1 = Math.hypot(prev[0] - p[0], prev[1] - p[1]) || 1e-6;
    const d2 = Math.hypot(next[0] - p[0], next[1] - p[1]) || 1e-6;
    const rr = Math.min(r, d1 * 0.48, d2 * 0.48);
    if (!(rr > 1e-6)) {
      out.push({ x: p[0], y: p[1] });
      continue;
    }
    const a = { x: p[0] + ((prev[0] - p[0]) / d1) * rr, y: p[1] + ((prev[1] - p[1]) / d1) * rr };
    const b = { x: p[0] + ((next[0] - p[0]) / d2) * rr, y: p[1] + ((next[1] - p[1]) / d2) * rr };
    for (let s = 0; s <= seg; s++) {
      const t = s / seg;
      const mt = 1 - t;
      out.push({
        x: mt * mt * a.x + 2 * mt * t * p[0] + t * t * b.x,
        y: mt * mt * a.y + 2 * mt * t * p[1] + t * t * b.y,
      });
    }
  }
  return out;
}

/**
 * 多边形向内缩进（斜接 miter 拼接）。
 * dist 用「垫宽」为单位；物理空间各向同性，所以缩进宽度处处相等。
 */
function offsetPolygon(poly, dist) {
  const n = poly.length;
  if (n < 3) return poly;
  // 绕向：面积正 = 逆时针
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  const sign = area >= 0 ? 1 : -1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = poly[i];
    const prev = poly[(i - 1 + n) % n];
    const next = poly[(i + 1) % n];
    const e1 = unit(p.x - prev.x, p.y - prev.y);
    const e2 = unit(next.x - p.x, next.y - p.y);
    // 内向法线
    const n1x = -e1.y * sign;
    const n1y = e1.x * sign;
    const n2x = -e2.y * sign;
    const n2y = e2.x * sign;
    let bx = n1x + n2x;
    let by = n1y + n2y;
    const bl = Math.hypot(bx, by) || 1;
    bx /= bl;
    by /= bl;
    // 斜接补偿：转角越尖，往里走得越多
    const cos = Math.max(0.4, bx * n1x + by * n1y);
    out.push({ x: p.x + (bx * dist) / cos, y: p.y + (by * dist) / cos });
  }
  return out;
}

function unit(x, y) {
  const l = Math.hypot(x, y) || 1e-6;
  return { x: x / l, y: y / l };
}

/** 射线法：点是否在多边形内 */function pointInPolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const hit = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function clampInt(v, lo, hi) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}
