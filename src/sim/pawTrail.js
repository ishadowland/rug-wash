/**
 * 宠物乐园的猫爪印足迹（issue #24）。
 *
 * 参照真实家猫走过泥地的爪印照片重做，形态、朝向、分布三项都按实物来：
 *
 *   · **形态**：一个**主掌垫**（metacarpal pad）+ 四个**趾垫**（digital pads）。
 *     主掌垫在后，后缘三瓣、前缘两瓣；四个趾垫在前方呈弧形排开，
 *     两个外侧趾垫更靠外、更靠后，中间两个更靠前。
 *   · **没有爪痕**：猫科动物爪垫有伸缩爪，走路时爪是收着的。
 *   · **朝向**：印子的方向就是猫行进的方向；左右前爪交替落下，
 *     左右印分列足迹线两侧，同侧相邻两步约 27 cm，左右相邻两步约 13 cm。
 *   · **尺寸**：成年家猫一只前爪印连趾垫张开约 3.7 cm 宽 × 4.0 cm 长。
 *
 * 本模块是 sim（放污渍）与 render（画清晰形状）共用的唯一真相：
 * 「看到的爪印」和「要清洁的爪印」永远是同一批。
 *
 * 坐标系（足迹系）：x 向右，y 由近（相机）向远，z 不参与。
 * 与网格局部坐标一致：gx = x / w * GRID，gy = y / h * GRID（gy = 0 靠近相机）。
 */
import { GRID } from './levels.js';

// ── 爪印外形（局部坐标：+X = 行进方向，+Y = 猫的左侧，单位米） ─────────

/** 成年家猫前爪印的外形尺寸（米）：含趾垫张开后的总宽 / 总长 */
export const PAW_SIZE = { width: 0.037, length: 0.040 };

/** 主掌垫：中心偏移 / 半长（沿行进方向）/ 半宽（横向）/ 后缘三瓣 / 前缘两瓣 */
export const PAW_PAD = {
  x: -0.0130,
  rx: 0.0115,
  ry: 0.0125,
  rearLobe: 0.085, // 后缘三瓣的起伏
  frontLobe: -0.065, // 前缘两瓣（中间一个凹口）
};

/** 四个趾垫：外侧两个更靠外更靠后，中间两个更靠前 */
export const PAW_TOES = [
  { x: 0.0020, y: 0.0142, rx: 0.0052, ry: 0.0042 },
  { x: 0.0096, y: 0.0056, rx: 0.0056, ry: 0.0046 },
  { x: 0.0096, y: -0.0056, rx: 0.0056, ry: 0.0046 },
  { x: 0.0020, y: -0.0142, rx: 0.0052, ry: 0.0042 },
];

/** sim 层把爪印形状往外撑一点，避免网格采样在趾缝处漏空 */
const DILATE = 0.005;

/** 相邻两印沿足迹线的间距（米）—— 同侧前后两步约 27 cm */
export const PAW_STRIDE = 0.135;

/** 左右印分列足迹线两侧的距离（米） */
export const PAW_LATERAL = 0.042;

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 内部平滑阶跃：d ≥ 1 → 0，d = 0 → 1 */
function smoothIn(d) {
  if (d >= 1) return 0;
  const t = Math.min(1, (1 - d) / 0.16);
  return t * t * (3 - 2 * t);
}

/**
 * 主掌垫轮廓的极坐标半径（θ 从 +X 起算）。
 * 后缘三瓣、前缘两瓣都来自这里——画轮廓和算覆盖用同一份函数，
 * 所以「画出来的爪」和「要清洁的爪」不会走样。
 */
export function padRadius(theta) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const base = 1 / Math.hypot(c / PAW_PAD.rx, s / PAW_PAD.ry);
  const rear = PAW_PAD.rearLobe * Math.cos(3 * (theta - Math.PI));
  const front = PAW_PAD.frontLobe * Math.cos(2 * theta);
  return base * (1 + rear + front);
}

/** 主掌垫轮廓点（局部坐标，逆时针） */
export function pawPadOutline(n = 72) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2;
    const r = padRadius(th);
    pts.push({ x: PAW_PAD.x + Math.cos(th) * r, y: Math.sin(th) * r });
  }
  return pts;
}

/**
 * 爪印覆盖度（0..1）：主掌垫与四个趾垫的并集。
 * @param {number} lx 局部 x（沿行进方向）
 * @param {number} ly 局部 y（横向）
 * @param {number} dilate 往外撑的米数（sim 层用来补偿网格采样）
 */
export function pawCoverage(lx, ly, dilate = 0) {
  let best = 0;
  const dx = lx - PAW_PAD.x;
  const th = Math.atan2(ly, dx);
  const r = padRadius(th) + dilate;
  best = Math.max(best, smoothIn(Math.hypot(dx, ly) / r));
  for (const t of PAW_TOES) {
    const d = Math.hypot((lx - t.x) / (t.rx + dilate), (ly - t.y) / (t.ry + dilate));
    best = Math.max(best, smoothIn(d));
  }
  return best;
}

/**
 * 一条猫走过去的足迹线。
 *
 * @param {{w:number,h:number}} size 关卡尺寸（米）
 * @param {object} [opts]
 *   seed     随机种子（决定抖动）
 *   start    起点（占 w / h 的比例）
 *   ctrl     贝塞尔控制点（占 w / h 的比例）—— 猫走路是弧线不是直线
 *   end      终点（占 w / h 的比例）
 *   stride   相邻两印沿足迹线的间距（米）
 *   lateral  左右印分列两侧的距离（米）
 * @returns {Array<{x:number,y:number,gx:number,gy:number,angle:number,side:number,index:number}>}
 */
export function pawTrailLayout(size, opts = {}) {
  const o = {
    seed: 7,
    start: [0.06, 0.28],
    ctrl: [0.44, 0.78],
    end: [0.93, 0.36],
    stride: PAW_STRIDE,
    lateral: PAW_LATERAL,
    ...opts,
  };
  const { w, h } = size;
  const rng = mulberry32(o.seed | 0);
  const p0 = { x: o.start[0] * w, y: o.start[1] * h };
  const ctrl = { x: o.ctrl[0] * w, y: o.ctrl[1] * h };
  const p2 = { x: o.end[0] * w, y: o.end[1] * h };

  const bez = (t) => {
    const u = 1 - t;
    return {
      x: u * u * p0.x + 2 * u * t * ctrl.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * ctrl.y + t * t * p2.y,
    };
  };
  const tangent = (t) => {
    const a = bez(Math.max(0, t - 0.01));
    const b = bez(Math.min(1, t + 0.01));
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  };

  // 弧长表：按弧长切步幅，而不是按参数切（参数切出来的步子会忽长忽短）
  const N = 240;
  const samples = [];
  let acc = 0;
  let prev = bez(0);
  samples.push({ s: 0 });
  for (let i = 1; i <= N; i++) {
    const p = bez(i / N);
    acc += Math.hypot(p.x - prev.x, p.y - prev.y);
    samples.push({ s: acc });
    prev = p;
  }
  const total = acc;
  const paramAt = (s) => {
    for (let i = 1; i < samples.length; i++) {
      if (samples[i].s >= s) {
        const span = samples[i].s - samples[i - 1].s || 1;
        return (i - 1 + (s - samples[i - 1].s) / span) / N;
      }
    }
    return 1;
  };

  const out = [];
  let side = 1; // 先落左爪
  let s = o.stride * 0.6;
  while (s < total - o.stride * 0.45) {
    const t = paramAt(s);
    const p = bez(t);
    const tg = tangent(t);
    // 足迹线的法线（指向猫的左侧）
    const nx = -tg.y;
    const ny = tg.x;
    const jx = (rng() - 0.5) * 0.006;
    const jy = (rng() - 0.5) * 0.006;
    const px = p.x + nx * o.lateral * side + jx;
    const py = p.y + ny * o.lateral * side + jy;
    // 朝向 = 行进方向；左右爪再各外八一点点（真实足迹里前爪略向外）
    const yaw = Math.atan2(tg.y, tg.x) + side * 0.085 + (rng() - 0.5) * 0.06;
    out.push({
      x: px,
      y: py,
      gx: (px / w) * GRID,
      gy: (py / h) * GRID,
      angle: yaw,
      side,
      index: out.length,
    });
    s += o.stride;
    side = -side;
  }
  return out;
}

/**
 * 这一关猫留下的几串足迹：一趟斜穿 + 一次折返（猫不会只走一条直线）。
 * 返回值可直接喂给 pawMaskGrid 与渲染层的遮罩生成。
 */
export function pawTrails(size, seed = 7) {  const a = pawTrailLayout(size, {
    seed,
    start: [0.05, 0.26],
    ctrl: [0.44, 0.8],
    end: [0.94, 0.34],
  });
  const b = pawTrailLayout(size, {
    seed: seed + 137,
    start: [0.9, 0.74],
    ctrl: [0.5, 0.94],
    end: [0.16, 0.64],
    stride: PAW_STRIDE * 1.08,
    lateral: PAW_LATERAL * 0.92,
  });
  return a.concat(b.map((p) => ({ ...p, index: p.index + a.length })));
}

/**
 * 按关卡取足迹（sim / 渲染 / 缩略图必须用同一份，否则「看到的」和
 * 「要清洁的」会对不上）。
 */
export function pawTrailsForLevel(level) {
  return pawTrails(level.size, (level.seed ?? 42) + 7);
}

/**
 * 爪印覆盖度网格（128×128）：sim 层放污渍、缩略图裁形状都用它。
 * 每个格子取 3×3 子采样的最大值——格子中心刚好落在印外时也能沾到泥。
 */
export function pawMaskGrid(size, layout = pawTrails(size)) {
  const grid = new Float32Array(GRID * GRID);
  const cellW = size.w / GRID;
  const cellH = size.h / GRID;
  for (const p of layout) {
    const R = 0.045; // 印的外接半径（含趾垫）
    const gx0 = Math.max(0, Math.floor((p.x - R) / cellW) - 1);
    const gx1 = Math.min(GRID - 1, Math.ceil((p.x + R) / cellW) + 1);
    const gy0 = Math.max(0, Math.floor((p.y - R) / cellH) - 1);
    const gy1 = Math.min(GRID - 1, Math.ceil((p.y + R) / cellH) + 1);
    const c = Math.cos(p.angle);
    const s = Math.sin(p.angle);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        let best = 0;
        for (let sy = 0; sy < 3; sy++) {
          for (let sx = 0; sx < 3; sx++) {
            const wx = (gx + (sx + 0.5) / 3) * cellW;
            const wy = (gy + (sy + 0.5) / 3) * cellH;
            const dx = wx - p.x;
            const dy = wy - p.y;
            const lx = dx * c + dy * s;
            const ly = -dx * s + dy * c;
            const v = pawCoverage(lx, ly, DILATE);
            if (v > best) best = v;
          }
        }
        const i = gy * GRID + gx;
        if (best > grid[i]) grid[i] = best;
      }
    }
  }
  return grid;
}
