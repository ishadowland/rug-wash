/**
 * 初始污渍生成（纯函数，可单测，不依赖 three）。
 * 每个关卡返回 { dust, stain, mud } 三个 Float32Array(GRID*GRID)，值域 0..1。
 *
 * mud 是**固态泥沙**（issue #2）：吸尘、刷子都弄不动，只有高压水柱能把它冲散，
 * 冲散后变成悬浮泥水，再用抽洗机抽走。
 */
import { GRID } from './levels.js';
import { matRegions, cellInMats } from './mats.js';
import { pawTrailsForLevel, pawMaskGrid } from './pawTrail.js';

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 整面薄灰：低频波动 + 颗粒感 + 边缘更脏 */
function addDustBase(dust, base, rng, edge = 0.3) {
  const p = Array.from({ length: 8 }, () => rng() * Math.PI * 2);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const n =
        (Math.sin(x * 0.035 + p[0]) * Math.cos(y * 0.06 + p[1]) +
          Math.sin((x + y) * 0.11 + p[2]) * 0.6 +
          Math.cos((x - y) * 0.17 + p[3]) * 0.4) /
        2;
      const n01 = 0.5 + 0.5 * n;
      const speck = 0.72 + 0.56 * rng();
      const ex = Math.min(x, GRID - 1 - x) / (GRID * 0.5);
      const ey = Math.min(y, GRID - 1 - y) / (GRID * 0.5);
      const e = 1 + edge * Math.pow(1 - Math.min(1, Math.min(ex, ey) * 2), 2);
      dust[y * GRID + x] = Math.max(0, Math.min(1, base * (0.35 + 0.75 * n01) * speck * e));
    }
  }
}

/** 圆形/不规则污渍斑块；ring=true 时画成杯渍环 */
function addBlob(arr, cx, cy, r, amt, rng, opts = {}) {
  const irregular = opts.irregular ?? 0.22;
  const ring = opts.ring ?? false;
  const seedA = rng() * Math.PI * 2;
  const seedB = rng() * Math.PI * 2;
  const x0 = Math.max(0, Math.floor(cx - r * 1.5));
  const x1 = Math.min(GRID - 1, Math.ceil(cx + r * 1.5));
  const y0 = Math.max(0, Math.floor(cy - r * 1.5));
  const y1 = Math.min(GRID - 1, Math.ceil(cy + r * 1.5));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const ang = Math.atan2(dy, dx);
      const wob = 1 + irregular * (Math.sin(ang * 3 + seedA) * 0.6 + Math.sin(ang * 5 + seedB) * 0.4);
      const d = Math.hypot(dx, dy) / (r * wob);
      let v = 0;
      if (ring) {
        const t = Math.abs(d - 0.78) / 0.22;
        v = t < 1 ? amt * (1 - t * t) : 0;
      } else if (d < 1) {
        const f = 1 - d;
        v = amt * Math.pow(f, 1.4) * (0.75 + 0.5 * rng());
      }
      if (v > 0.001) {
        const i = y * GRID + x;
        arr[i] = Math.min(1, Math.max(arr[i], v));
      }
    }
  }
}

/** 椭圆扫描：世界坐标归一化（0..1）→ 网格 */
function addEllipse(arr, cx, cy, rx, ry, angle, amt) {
  const R = Math.max(rx, ry) * 1.4 + 2;
  const x0 = Math.max(0, Math.floor(cx - R));
  const x1 = Math.min(GRID - 1, Math.ceil(cx + R));
  const y0 = Math.max(0, Math.floor(cy - R));
  const y1 = Math.min(GRID - 1, Math.ceil(cy + R));
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const lx = dx * ca + dy * sa;
      const ly = -dx * sa + dy * ca;
      const d = Math.hypot(lx / rx, ly / ry);
      if (d < 1) {
        const v = amt * (1 - d * d);
        const i = y * GRID + x;
        arr[i] = Math.min(1, Math.max(arr[i], v));
      }
    }
  }
}

/** 鞋印：前掌椭圆 + 后跟椭圆 */
function addFootprint(arr, cx, cy, scale, angle, amt) {
  addEllipse(arr, cx, cy, scale * 0.42, scale * 0.85, angle, amt);
  addEllipse(arr, cx + Math.sin(angle) * scale * 1.05, cy + Math.cos(angle) * scale * 1.05, scale * 0.3, scale * 0.36, angle, amt * 0.9);
}

/** 随机小溅点 */
function addSplatter(arr, cx, cy, spread, count, rng, amt) {
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const d = spread * (0.35 + 0.9 * rng());
    addBlob(arr, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.2 + rng() * 2.2, amt * (0.5 + 0.5 * rng()), rng, { irregular: 0.1 });
  }
}

/**
 * 在一块脚垫上铺一层固态泥沙（issue #2）。
 * 边缘（贴近车内门槛的一侧）更脏，中间相对干净一些。
 */
function addMudLayer(mud, m, base, rng) {
  const { gx0, gy0, gx1, gy1 } = m;
  const w = Math.max(1, gx1 - gx0);
  const h = Math.max(1, gy1 - gy0);
  const p = Array.from({ length: 6 }, () => rng() * Math.PI * 2);
  for (let gy = gy0; gy < gy1; gy++) {
    for (let gx = gx0; gx < gx1; gx++) {
      const nx = (gx - gx0) / w;
      const ny = (gy - gy0) / h;
      const n =
        (Math.sin(nx * 5.1 + p[0]) * Math.cos(ny * 4.3 + p[1]) + Math.sin((nx + ny) * 9.7 + p[2]) * 0.5) / 1.5;
      const n01 = 0.5 + 0.5 * n;
      const speck = 0.7 + 0.6 * rng();
      const edge = 1 + 0.45 * Math.pow(1 - Math.min(1, Math.min(nx, 1 - nx, ny, 1 - ny) * 3.2), 2);
      mud[gy * GRID + gx] = Math.max(0, Math.min(1, base * (0.4 + 0.75 * n01) * speck * edge));
    }
  }
}

/**
 * 宠物乐园散落的淡渍（网格坐标 + 半径（格）+ 浓度）。
 * sim 放污渍、渲染层画遮罩、缩略图裁形状，三处共用这一份定义。
 */
export const PET_STAINS = [
  { gx: 42, gy: 70, r: 18, amt: 0.6 },
  { gx: 88, gy: 48, r: 14, amt: 0.55 },
  { gx: 104, gy: 100, r: 10, amt: 0.5 },
  { gx: 22, gy: 108, r: 8, amt: 0.4 },
];

/**
 * 淡渍的形状遮罩（网格）：中心为 1，到 1.45r 处淡出为 0。
 * 渲染层的径向渐变用同样的两个半径，缩略图与 3D 才对得上。
 */
export const STAIN_MASK_INNER = 0.5;
export const STAIN_MASK_OUTER = 1.45;

function addStainMaskBlob(mask, s) {
  const x0 = Math.max(0, Math.floor(s.gx - s.r * STAIN_MASK_OUTER) - 1);
  const x1 = Math.min(GRID - 1, Math.ceil(s.gx + s.r * STAIN_MASK_OUTER) + 1);
  const y0 = Math.max(0, Math.floor(s.gy - s.r * STAIN_MASK_OUTER) - 1);
  const y1 = Math.min(GRID - 1, Math.ceil(s.gy + s.r * STAIN_MASK_OUTER) + 1);
  const rin = s.r * STAIN_MASK_INNER;
  const rout = s.r * STAIN_MASK_OUTER;
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      const d = Math.hypot(gx + 0.5 - s.gx, gy + 0.5 - s.gy);
      if (d >= rout) continue;
      const v = d <= rin ? 1 : 1 - (d - rin) / (rout - rin);
      const i = gy * GRID + gx;
      if (v > mask[i]) mask[i] = v;
    }
  }
}

/** 只保留脚垫上的污渍，脚垫之间的缝隙是干净的车厢地板 */
function maskToMats(arr, level) {
  const mats = matRegions(level);
  if (mats.length === 0) return;
  for (let gy = 0; gy < GRID; gy++) {
    for (let gx = 0; gx < GRID; gx++) {
      if (!cellInMats(level, gx, gy)) arr[gy * GRID + gx] = 0;
    }
  }
}

export function buildDirt(level) {
  const rng = mulberry32((level.seed ?? 42) + 1000 * (level.dirtLevel ?? 1));
  const dust = new Float32Array(GRID * GRID);
  const stain = new Float32Array(GRID * GRID);
  const mud = new Float32Array(GRID * GRID);
  /** 爪印覆盖度（只有宠物乐园有）：缩略图裁形状用 */
  let pawMask = null;

  switch (level.id) {
    case 'entrance': {
      addDustBase(dust, 0.24, rng, 0.4);
      addBlob(stain, 30, 100, 12, 0.55, rng);
      addBlob(stain, 95, 28, 9, 0.5, rng);
      addBlob(stain, 104, 104, 7, 0.45, rng);
      addSplatter(stain, 30, 100, 14, 3, rng, 0.3);
      break;
    }
    case 'living': {
      addDustBase(dust, 0.3, rng, 0.32);
      addFootprint(stain, 38, 76, 10, -0.28, 0.58);
      addFootprint(stain, 54, 66, 10, -0.28, 0.6);
      addFootprint(stain, 82, 46, 10, 0.2, 0.52);
      addFootprint(stain, 96, 36, 10, 0.2, 0.55);
      addBlob(stain, 92, 88, 15, 0.5, rng, { ring: true });
      addBlob(stain, 24, 30, 11, 0.55, rng);
      addSplatter(stain, 24, 30, 12, 5, rng, 0.3);
      break;
    }
    case 'tea': {
      addDustBase(dust, 0.32, rng, 0.3);
      addBlob(stain, 60, 72, 22, 0.72, rng, { irregular: 0.32 });
      addSplatter(stain, 60, 72, 26, 12, rng, 0.4);
      addBlob(stain, 92, 38, 13, 0.55, rng, { ring: true });
      addBlob(stain, 34, 98, 14, 0.58, rng, { irregular: 0.35 });
      addBlob(stain, 102, 94, 9, 0.45, rng);
      break;
    }
    case 'pet': {
      addDustBase(dust, 0.36, rng, 0.3);
      // 散落的淡渍（老泥点）：sim 与渲染遮罩共用同一份定义，
      // 否则渲染层会把 stain 裁成爪形时把这几块一起裁掉。
      for (const s of PET_STAINS) addBlob(stain, s.gx, s.gy, s.r, s.amt, rng, { irregular: 0.35 });
      // 泥爪印：形态 / 朝向 / 步态按真实家猫足迹排布（issue #24）
      const layout = pawTrailsForLevel(level);
      const paws = pawMaskGrid(level.size, layout);
      for (let i = 0; i < paws.length; i++) {
        if (paws[i] > 0.01) stain[i] = Math.min(1, Math.max(stain[i], paws[i] * 0.82));
      }
      // 缩略图用的形状遮罩 = 爪印 ∪ 淡渍
      pawMask = new Float32Array(GRID * GRID);
      for (const s of PET_STAINS) addStainMaskBlob(pawMask, s);
      for (let i = 0; i < paws.length; i++) {
        if (paws[i] > pawMask[i]) pawMask[i] = paws[i];
      }
      break;
    }
    case 'persian': {
      addDustBase(dust, 0.46, rng, 0.45);
      // 红酒渍：主渍 + 飞溅
      addBlob(stain, 70, 60, 24, 0.8, rng, { irregular: 0.35 });
      addSplatter(stain, 70, 60, 30, 14, rng, 0.45);
      // 陈年积垢斑块
      addBlob(stain, 28, 30, 20, 0.5, rng, { irregular: 0.45 });
      addBlob(stain, 104, 96, 18, 0.5, rng, { irregular: 0.45 });
      addBlob(stain, 100, 28, 16, 0.45, rng, { irregular: 0.4 });
      addBlob(stain, 32, 104, 16, 0.45, rng, { irregular: 0.4 });
      break;
    }
    case 'whole':
    default: {
      addDustBase(dust, 0.52, rng, 0.5);
      addBlob(stain, 30, 40, 24, 0.7, rng, { irregular: 0.4 });
      addBlob(stain, 70, 28, 18, 0.65, rng, { irregular: 0.4 });
      addBlob(stain, 100, 52, 22, 0.68, rng, { irregular: 0.42 });
      addBlob(stain, 44, 86, 22, 0.68, rng, { irregular: 0.4 });
      addBlob(stain, 88, 96, 24, 0.72, rng, { irregular: 0.42 });
      addBlob(stain, 26, 112, 14, 0.55, rng, { irregular: 0.4 });
      addBlob(stain, 112, 112, 13, 0.55, rng, { irregular: 0.4 });
      addBlob(stain, 64, 60, 20, 0.5, rng, { irregular: 0.45 });
      // 泥脚印
      addFootprint(stain, 50, 104, 10, 0.3, 0.6);
      addFootprint(stain, 66, 112, 10, 0.3, 0.6);
      addFootprint(stain, 76, 66, 10, -0.35, 0.6);
      addFootprint(stain, 62, 58, 10, -0.35, 0.6);
      addSplatter(stain, 70, 28, 24, 10, rng, 0.4);
      break;
    }
    case 'car': {
      // 车厢地板只有脚垫上有东西：三块脚垫铺满固态泥沙（后排更脏）
      for (const m of matRegions(level)) {
        const heavy = m.id === 'rear' ? 0.7 : 0.54;
        addMudLayer(mud, m, heavy, rng);
        const cx = (m.gx0 + m.gx1) / 2;
        const cy = (m.gy0 + m.gy1) / 2;
        addSplatter(mud, cx, cy, Math.min(m.w, m.h) * 0.45, 10, rng, 0.5);
      }
      // 薄薄一层浮灰（脚垫是橡胶绒面，没多少灰）
      addDustBase(dust, 0.09, rng, 0.22);
      // 车内油污与烟渍
      addBlob(stain, 26, 40, 9, 0.6, rng);
      addBlob(stain, 100, 50, 8, 0.55, rng);
      addBlob(stain, 64, 100, 15, 0.68, rng, { irregular: 0.32 });
      addSplatter(stain, 64, 100, 16, 5, rng, 0.35);
      // 缝隙是车厢地板，不留污渍
      maskToMats(dust, level);
      maskToMats(stain, level);
      maskToMats(mud, level);
      break;
    }
  }
  return { dust, stain, mud, pawMask };
}
