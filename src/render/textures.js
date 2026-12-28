/**
 * 程序化纹理（Canvas 2D）：7 种地毯纹样 + 状态叠加 + 缩略图 / 前后对比图。
 * 全部本地生成，不依赖任何外部图片（见 docs/ART.md）。
 */
import { GRID } from '../sim/levels.js';
import { buildDirt, PET_STAINS, STAIN_MASK_INNER, STAIN_MASK_OUTER } from '../sim/dirt.js';
import { matRegions, matOutline } from '../sim/mats.js';
import { pawTrailsForLevel, pawMaskGrid, pawPadOutline, PAW_TOES } from '../sim/pawTrail.js';

function rngFrom(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fillRectN(ctx, x, y, w, h) {
  ctx.fillRect(x, y, w, h);
}

function frame(ctx, { bw, fill }) {
  ctx.fillStyle = fill;
  fillRectN(ctx, 0, 0, 1, bw);
  fillRectN(ctx, 0, 1 - bw, 1, bw);
  fillRectN(ctx, 0, 0, bw, 1);
  fillRectN(ctx, 1 - bw, 0, bw, 1);
}

function speckle(ctx, rnd, n, alphaMax = 0.12) {
  for (let i = 0; i < n; i++) {
    const light = rnd() > 0.5;
    ctx.fillStyle = light ? `rgba(255,250,235,${rnd() * alphaMax})` : `rgba(40,30,20,${rnd() * alphaMax})`;
    const s = 0.002 + rnd() * 0.004;
    ctx.fillRect(rnd(), rnd(), s, s);
  }
}

function diamondPath(ctx, cx, cy, rx, ry) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + ry);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
}

/* ── 1. 平织剑麻 ───────────────────────────── */
function drawSisal(ctx, rnd) {
  ctx.fillStyle = '#CDB892';
  fillRectN(ctx, 0, 0, 1, 1);
  for (let i = 0; i < 130; i++) {
    ctx.fillStyle = `rgba(${170 + (rnd() * 45) | 0},${150 + (rnd() * 35) | 0},${112 + (rnd() * 30) | 0},0.16)`;
    ctx.beginPath();
    ctx.ellipse(rnd(), rnd(), 0.03 + rnd() * 0.08, 0.012 + rnd() * 0.03, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let y = 0; y < 1; y += 0.0075) {
    ctx.strokeStyle = `rgba(88,72,48,${0.16 + rnd() * 0.16})`;
    ctx.lineWidth = 0.0016 + rnd() * 0.002;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1, y);
    ctx.stroke();
  }
  for (let i = 0; i < 1100; i++) {
    const x = rnd();
    const y = rnd();
    ctx.strokeStyle = 'rgba(255,246,225,0.10)';
    ctx.lineWidth = 0.0018;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 0.004, y + 0.006 + rnd() * 0.008);
    ctx.stroke();
  }
  speckle(ctx, rnd, 2200, 0.1);
  // 墨绿包边
  frame(ctx, { bw: 0.062, fill: '#2F4A3A' });
  ctx.strokeStyle = 'rgba(242,232,206,0.78)';
  ctx.lineWidth = 0.0045;
  ctx.strokeRect(0.04, 0.04, 0.92, 0.92);
  ctx.strokeStyle = 'rgba(232,181,77,0.55)';
  ctx.lineWidth = 0.0025;
  ctx.strokeRect(0.022, 0.022, 0.956, 0.956);
  // 四角小方块
  ctx.fillStyle = 'rgba(242,232,206,0.75)';
  for (const [x, y] of [[0.031, 0.031], [0.957, 0.031], [0.031, 0.957], [0.957, 0.957]]) {
    ctx.fillRect(x, y, 0.012, 0.012);
  }
}

/* ── 2. 羊毛人字纹 ─────────────────────────── */
function drawHerringbone(ctx, rnd) {
  ctx.fillStyle = '#DAD3C5';
  fillRectN(ctx, 0, 0, 1, 1);
  const band = 0.062;
  const seg = 0.125;
  let row = 0;
  for (let y = -band * 0.2; y < 1; y += band, row++) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    let up = row % 2 === 0;
    for (let x = 0; x <= 1 + seg; x += seg) {
      ctx.lineTo(x + seg / 2, y + (up ? -band * 0.42 : band * 0.42));
      ctx.lineTo(x + seg, y);
      up = !up;
    }
    ctx.lineTo(1 + seg, y + band);
    ctx.lineTo(0, y + band);
    ctx.closePath();
    ctx.fillStyle = row % 2 ? '#CFC7B7' : '#E5DFD2';
    ctx.fill();
    ctx.strokeStyle = 'rgba(90,80,66,0.16)';
    ctx.lineWidth = 0.0025;
    ctx.stroke();
  }
  // 纤维纹
  for (let i = 0; i < 2400; i++) {
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(255,252,244,0.13)' : 'rgba(70,60,48,0.09)';
    ctx.lineWidth = 0.0012;
    const x = rnd();
    const y = rnd();
    const a = (rnd() > 0.5 ? 1 : -1) * (0.5 + rnd() * 0.7);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 0.012, y + Math.sin(a) * 0.012);
    ctx.stroke();
  }
  speckle(ctx, rnd, 1600, 0.08);
  // 细包边
  frame(ctx, { bw: 0.048, fill: '#B7AB98' });
  ctx.strokeStyle = 'rgba(255,252,244,0.55)';
  ctx.lineWidth = 0.003;
  ctx.strokeRect(0.036, 0.036, 0.928, 0.928);
  ctx.strokeStyle = 'rgba(59,47,42,0.25)';
  ctx.lineWidth = 0.002;
  ctx.strokeRect(0.012, 0.012, 0.976, 0.976);
}

/* ── 3. 复古几何 ───────────────────────────── */
function drawRetroGeo(ctx, rnd) {
  ctx.fillStyle = '#D9A441';
  fillRectN(ctx, 0, 0, 1, 1);
  // 菱格
  const s = 0.128;
  let k = 0;
  for (let i = -1; i <= 1 / s + 1; i++) {
    for (let j = -1; j <= 1 / s + 1; j++) {
      const cx = i * s + (j % 2 ? s / 2 : 0);
      const cy = j * s * 0.82;
      const pal = ['#C4684B', '#EBDCB8', 'rgba(235,220,184,0.5)', '#A85A3B'];
      const col = pal[k++ % pal.length];
      ctx.fillStyle = col;
      diamondPath(ctx, cx, cy, s * 0.38, s * 0.31);
      ctx.fill();
      ctx.strokeStyle = 'rgba(59,47,42,0.18)';
      ctx.lineWidth = 0.003;
      ctx.stroke();
      ctx.fillStyle = 'rgba(217,164,65,0.9)';
      diamondPath(ctx, cx, cy, s * 0.12, s * 0.1);
      ctx.fill();
    }
  }
  // 中央大菱形
  ctx.fillStyle = '#F0E4C9';
  diamondPath(ctx, 0.5, 0.5, 0.16, 0.22);
  ctx.fill();
  ctx.strokeStyle = '#B5523B';
  ctx.lineWidth = 0.012;
  ctx.stroke();
  ctx.fillStyle = '#B5523B';
  diamondPath(ctx, 0.5, 0.5, 0.08, 0.12);
  ctx.fill();
  ctx.fillStyle = '#F0E4C9';
  diamondPath(ctx, 0.5, 0.5, 0.03, 0.045);
  ctx.fill();
  // 砖红包边 + 奶油阶梯
  frame(ctx, { bw: 0.052, fill: '#B5523B' });
  ctx.strokeStyle = 'rgba(240,228,201,0.85)';
  ctx.lineWidth = 0.005;
  ctx.strokeRect(0.032, 0.032, 0.936, 0.936);
  for (let x = 0.06; x < 0.96; x += 0.045) {
    ctx.fillStyle = 'rgba(240,228,201,0.7)';
    ctx.fillRect(x, 0.012, 0.018, 0.016);
    ctx.fillRect(x, 0.972, 0.018, 0.016);
    ctx.fillRect(0.012, x - 0.01, 0.016, 0.018);
    ctx.fillRect(0.972, x - 0.01, 0.016, 0.018);
  }
  speckle(ctx, rnd, 1500, 0.08);
}

/* ── 4. 长毛 Shag ──────────────────────────── */
function drawShag(ctx, rnd) {
  ctx.fillStyle = '#EFE5D2';
  fillRectN(ctx, 0, 0, 1, 1);
  // 大块绒面明暗
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(203,188,164,0.22)' : 'rgba(255,250,238,0.25)';
    ctx.beginPath();
    ctx.ellipse(rnd(), rnd(), 0.05 + rnd() * 0.12, 0.03 + rnd() * 0.06, rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // 毛簇：大量短线
  const cols = ['rgba(255,251,240,0.5)', 'rgba(226,212,188,0.55)', 'rgba(250,243,228,0.5)', 'rgba(206,190,165,0.4)'];
  ctx.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = rnd();
    const y = rnd();
    const len = 0.014 + rnd() * 0.026;
    const ang = -Math.PI / 2 + (rnd() - 0.5) * 0.9;
    ctx.strokeStyle = cols[i % cols.length];
    ctx.lineWidth = 0.0035 + rnd() * 0.0025;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len * 0.55);
    ctx.stroke();
  }
  // 浅色包边
  ctx.strokeStyle = 'rgba(196,172,138,0.5)';
  ctx.lineWidth = 0.012;
  ctx.strokeRect(0.012, 0.012, 0.976, 0.976);
}

/* ── 5. 波斯古典 ──────────────────────────── */
function drawPersian(ctx, rnd) {
  ctx.fillStyle = '#7A2C33';
  fillRectN(ctx, 0, 0, 1, 1);
  // 底纹小团花
  for (let gy = 0.12; gy < 0.9; gy += 0.115) {
    for (let gx = 0.11; gx < 0.9; gx += 0.115) {
      const off = Math.round(gy * 100) % 2 ? 0.05 : 0;
      ctx.fillStyle = 'rgba(30,43,74,0.55)';
      diamondPath(ctx, gx + off, gy, 0.03, 0.04);
      ctx.fill();
      ctx.fillStyle = 'rgba(217,176,106,0.6)';
      diamondPath(ctx, gx + off, gy, 0.012, 0.016);
      ctx.fill();
      ctx.fillStyle = 'rgba(217,176,106,0.28)';
      ctx.beginPath();
      ctx.arc(gx + off + 0.05, gy + 0.045, 0.01, 0, 7);
      ctx.fill();
    }
  }
  // 四角 spandrel
  for (const [sx, sy] of [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) {
    ctx.fillStyle = '#1E2B4A';
    ctx.beginPath();
    ctx.arc(sx, sy, 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(217,176,106,0.9)';
    ctx.lineWidth = 0.008;
    ctx.beginPath();
    ctx.arc(sx, sy, 0.14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(217,176,106,0.85)';
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 4) * k + 0.4;
      ctx.beginPath();
      ctx.arc(sx + Math.cos(a) * 0.07, sy + Math.sin(a) * 0.07, 0.014, 0, 7);
      ctx.fill();
    }
  }
  // 中央团花
  const cx = 0.5;
  const cy = 0.5;
  ctx.fillStyle = '#1E2B4A';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 0.17, 0.23, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#D9B06A';
  ctx.lineWidth = 0.012;
  ctx.stroke();
  ctx.fillStyle = '#7A2C33';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 0.115, 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(242,232,206,0.8)';
  ctx.lineWidth = 0.006;
  ctx.stroke();
  // 花瓣
  for (let k = 0; k < 12; k++) {
    const a = (Math.PI * 2 * k) / 12;
    ctx.fillStyle = k % 2 ? '#D9B06A' : '#F0E4C9';
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * 0.095, cy + Math.sin(a) * 0.135, 0.022, 0.05, a + Math.PI / 2, 0, 7);
    ctx.fill();
  }
  ctx.fillStyle = '#D9B06A';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 0.045, 0.06, 0, 0, 7);
  ctx.fill();
  ctx.fillStyle = '#7A2C33';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 0.02, 0.03, 0, 0, 7);
  ctx.fill();
  // 多层边框
  frame(ctx, { bw: 0.085, fill: '#1E2B4A' });
  ctx.strokeStyle = '#D9B06A';
  ctx.lineWidth = 0.006;
  ctx.strokeRect(0.085, 0.085, 0.83, 0.83);
  ctx.strokeStyle = '#F0E4C9';
  ctx.lineWidth = 0.004;
  ctx.strokeRect(0.065, 0.065, 0.87, 0.87);
  ctx.strokeRect(0.032, 0.032, 0.936, 0.936);
  // 边框团花
  for (let x = 0.13; x < 0.9; x += 0.1) {
    for (const y of [0.0425, 0.9575]) {
      ctx.fillStyle = '#D9B06A';
      diamondPath(ctx, x, y, 0.022, 0.02);
      ctx.fill();
      ctx.fillStyle = '#7A2C33';
      diamondPath(ctx, x, y, 0.009, 0.008);
      ctx.fill();
    }
  }
  for (let y = 0.13; y < 0.9; y += 0.1) {
    for (const x of [0.0425, 0.9575]) {
      ctx.fillStyle = '#D9B06A';
      diamondPath(ctx, x, y, 0.02, 0.022);
      ctx.fill();
      ctx.fillStyle = '#7A2C33';
      diamondPath(ctx, x, y, 0.008, 0.009);
      ctx.fill();
    }
  }
  speckle(ctx, rnd, 1400, 0.09);
}

/* ── 6. 深蓝大羊毛 ─────────────────────────── */
function drawBigWool(ctx, rnd) {
  ctx.fillStyle = '#2A3F5E';
  fillRectN(ctx, 0, 0, 1, 1);
  // 菱格网格线
  ctx.strokeStyle = 'rgba(239,230,210,0.25)';
  ctx.lineWidth = 0.004;
  const sp = 0.1;
  for (let k = -1; k < 21; k++) {
    ctx.beginPath();
    ctx.moveTo(-0.2 + k * sp * 1.4, -0.1);
    ctx.lineTo(1 + k * sp * 1.4, 1.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(1.2 - k * sp * 1.4, -0.1);
    ctx.lineTo(-0.2 - k * sp * 1.4, 1.9);
    ctx.stroke();
  }
  // 交叉点小花
  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 9; j++) {
      const cx = 0.08 + i * 0.105 + (j % 2 ? 0.0525 : 0);
      const cy = 0.085 + j * 0.105;
      if (cx > 0.87) continue;
      ctx.fillStyle = 'rgba(239,230,210,0.85)';
      diamondPath(ctx, cx, cy, 0.02, 0.024);
      ctx.fill();
      ctx.fillStyle = '#D9B06A';
      diamondPath(ctx, cx, cy, 0.009, 0.011);
      ctx.fill();
    }
  }
  // 中央大菱
  ctx.fillStyle = '#EFE6D2';
  diamondPath(ctx, 0.5, 0.5, 0.19, 0.25);
  ctx.fill();
  ctx.strokeStyle = '#D9B06A';
  ctx.lineWidth = 0.012;
  ctx.stroke();
  ctx.fillStyle = '#1E2B4A';
  diamondPath(ctx, 0.5, 0.5, 0.13, 0.17);
  ctx.fill();
  ctx.strokeStyle = '#EFE6D2';
  ctx.lineWidth = 0.006;
  ctx.stroke();
  ctx.fillStyle = '#D9B06A';
  diamondPath(ctx, 0.5, 0.5, 0.055, 0.075);
  ctx.fill();
  // 象牙边
  frame(ctx, { bw: 0.06, fill: '#EFE6D2' });
  ctx.strokeStyle = '#22344F';
  ctx.lineWidth = 0.006;
  ctx.strokeRect(0.03, 0.03, 0.94, 0.94);
  ctx.strokeStyle = '#D9B06A';
  ctx.lineWidth = 0.004;
  ctx.strokeRect(0.045, 0.045, 0.91, 0.91);
  for (let x = 0.09; x < 0.93; x += 0.07) {
    ctx.fillStyle = '#22344F';
    diamondPath(ctx, x, 0.03, 0.018, 0.018);
    ctx.fill();
    diamondPath(ctx, x, 0.97, 0.018, 0.018);
    ctx.fill();
  }
  for (let y = 0.09; y < 0.93; y += 0.07) {
    ctx.fillStyle = '#22344F';
    diamondPath(ctx, 0.03, y, 0.018, 0.018);
    ctx.fill();
    diamondPath(ctx, 0.97, y, 0.018, 0.018);
    ctx.fill();
  }
  speckle(ctx, rnd, 1600, 0.08);
}

/* ── 汽车脚垫：红底波斯印花（issue #2，参考实物商品） ── */

/**
 * 商品实测配色（Kjdfhk 红底东方波斯纹 4 件套汽车脚垫，ASIN B0DL5YCQH8）。
 * 印花是「平涂 + 奶油色勾边」的插画风格，不是写实织造。
 */
const CARPET_COLORS = {
  ground: '#851017', // 深红地
  shade: '#4A070C', // 暗红（描边 / 阴影）
  cream: '#DCC79C', // 奶油色（勾边 / 角饰）
  tan: '#BE9B72', // 米金（边框带）
  gold: '#CFAE74', // 金（团花）
  ink: '#241309', // 墨褐（轮廓线 / 团花底）
  olive: '#4E5F42', // 橄榄绿（枝叶）
  rose: '#B85F63', // 玫瑰粉（花瓣）
  binding: '#121214', // 黑色针织包边
};

/**
 * 脚垫外形 → 物理坐标：x = 0..1（垫宽），y = 0..ar（同样以垫宽为单位）。
 * 画布 y 向下，而 gy0（靠相机 = 脚跟端）在画布底部，所以 y 取 1 - t。
 */
export function matPhysicalOutline(mat, ar) {
  const o = matOutline(mat);
  if (!o) return null;
  return o.map((p) => ({ x: p.x, y: (1 - p.y) * ar }));
}

function tracePath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

/** 一朵小花：波斯团花的基本单元（玫瑰粉瓣 + 奶油瓣 + 金心） */
function carpetFlower(ctx, cx, cy, r, c, n = 6) {
  for (let k = 0; k < n; k++) {
    const a = (Math.PI * 2 * k) / n + 0.2;
    ctx.fillStyle = c.rose;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * r * 0.68, cy + Math.sin(a) * r * 0.68, r * 0.52, r * 0.3, a, 0, Math.PI * 2);
    ctx.fill();
    const b = a + Math.PI / n;
    ctx.fillStyle = c.cream;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(b) * r * 0.54, cy + Math.sin(b) * r * 0.54, r * 0.36, r * 0.2, b, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = c.gold;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = c.ink;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.14, 0, Math.PI * 2);
  ctx.fill();
}

/** 橄榄绿小枝 */
function carpetSprig(ctx, x, y, len, ang, c) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.strokeStyle = c.olive;
  ctx.lineWidth = len * 0.05;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.5, -len * 0.18, len, 0);
  ctx.stroke();
  ctx.fillStyle = c.olive;
  for (let k = 1; k <= 3; k++) {
    const t = k / 4;
    const px = len * t;
    const py = -len * 0.14 * Math.sin(Math.PI * t);
    ctx.beginPath();
    ctx.ellipse(px, py, len * 0.12, len * 0.05, -0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(px, py, len * 0.12, len * 0.05, 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 小碎花：满地纹样的基本单元（奶油色菱形 + 墨色勾边） */
function carpetSpeck(ctx, x, y, r, c) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fillStyle = c.cream;
  ctx.fill();
  ctx.strokeStyle = c.ink;
  ctx.lineWidth = r * 0.4;
  ctx.stroke();
}

/**
 * 中央团花：波斯菱形团花——四个尖角，边是**内凹**的（经典「花萼形」）。
 * 四条边各用一段二次曲线，控制在中心方向内收。
 */
function carpetMedallionPath(ctx, cx, cy, rx, ry) {
  const pts = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const ax = cx + a[0] * rx;
    const ay = cy + a[1] * ry;
    const bx = cx + b[0] * rx;
    const by = cy + b[1] * ry;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    // 控制点往中心内收 → 边内凹
    const k = 0.13;
    const ctrlX = mx + (cx - mx) * k;
    const ctrlY = my + (cy - my) * k;
    if (i === 0) ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(ctrlX, ctrlY, bx, by);
  }
  ctx.closePath();
}

/**
 * 汽车脚垫纹样。
 *
 * 商品是「涤纶短绒 + 橡胶底」的印花脚垫：波斯纹样印在绒面上，
 * 四周一圈黑色针织包边，毯面压着一层防滑钉。
 *
 * 纹样按波斯地毯的经典构成拆（由外向内）：
 *   黑色包边 → 窄边框带（米金底 + 重复小纹）→ 深红地
 *   → 四角奶油色角饰（spandrel）→ 中央菱形团花 → 轴线小团花 → 满地散花
 *
 * opts:
 *   w, h   画布尺寸（像素）
 *   ar     画布高 / 宽
 *   mat    脚垫区域定义（有外形时按外形裁剪，剪影与 sim 层一致）
 */
function drawCarpetPrint(ctx, rnd, opts = {}) {
  const w = opts.w || 512;
  const ar = opts.ar || 1;
  const c = CARPET_COLORS;
  const outline =
    opts.mat && matPhysicalOutline(opts.mat, ar)
      ? matPhysicalOutline(opts.mat, ar)
      : [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: ar },
          { x: 0, y: ar },
        ];

  ctx.save();
  // 1 单位 = 1 个垫宽，各向同性：这样画出来的圆在世界里也是圆的
  ctx.setTransform(w, 0, 0, w, 0, 0);

  // 边框带 / 包边 / 防滑钉都用**绝对尺寸**（米），
  // 否则后排连体垫（1.29m 宽）会得到 6cm 宽的边框带，跟实物完全不像。
  // 物理空间里 1 单位 = 1 个垫宽，所以米 → 物理单位要除以垫宽。
  const ww = opts.worldW || 0; // 垫子的实际宽度（米）
  const m = (x) => (ww > 0 ? x / ww : x); // 米 → 物理单位
  const bw = ww > 0 ? Math.min(0.09, Math.max(0.012, m(0.020))) : 0.07; // 边框带 2.0cm
  const bind = ww > 0 ? Math.min(0.06, Math.max(0.008, m(0.011))) : 0.05; // 黑色包边 1.1cm

  ctx.save();
  tracePath(ctx, outline);
  ctx.clip();

  // ── 底色：深红地
  ctx.fillStyle = c.ground;
  ctx.fillRect(0, 0, 1, ar);

  const fx0 = bw + 0.02;
  const fx1 = Math.max(fx0 + 0.05, 1 - bw - 0.02);
  const fy0 = bw + 0.02;
  const fy1 = Math.max(fy0 + 0.05, ar - bw - 0.02);
  const fcx = (fx0 + fx1) / 2;
  const fcy = (fy0 + fy1) / 2;

  // ── 满地碎花：实物是很密的一层「碎花 + 藤蔓」，分三层铺
  // 1) 最密的小菱花（底噪）
  const step = 0.038;
  let row = 0;
  for (let y = fy0 + step * 0.6; y < fy1; y += step * 0.85, row++) {
    for (let x = fx0 + (row % 2 ? step * 0.5 : 0); x < fx1; x += step) {
      carpetSpeck(ctx, x + (rnd() - 0.5) * step * 0.5, y + (rnd() - 0.5) * step * 0.5, 0.0068 + rnd() * 0.0028, c);
    }
  }
  // 2) 错行的小藤蔓（把底噪连成花藤的感觉）
  const vine = 0.088;
  row = 0;
  for (let y = fy0 + vine * 0.55; y < fy1; y += vine * 0.92, row++) {
    for (let x = fx0 + (row % 2 ? vine * 0.5 : 0); x < fx1; x += vine) {
      ctx.strokeStyle = 'rgba(36,19,9,0.62)';
      ctx.lineWidth = 0.0032;
      ctx.beginPath();
      ctx.moveTo(x - vine * 0.16, y);
      ctx.quadraticCurveTo(x, y - vine * 0.16, x + vine * 0.16, y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(220,199,156,0.62)';
      ctx.lineWidth = 0.0022;
      ctx.stroke();
    }
  }
  // 3) 错行的大朵花
  const big = 0.095;
  row = 0;
  for (let y = fy0 + big * 0.7; y < fy1; y += big, row++) {
    for (let x = fx0 + (row % 2 ? big * 0.5 : 0); x < fx1; x += big) {
      carpetFlower(ctx, x, y, 0.0115 + rnd() * 0.0035, c, 6);
    }
  }

  // ── 四角奶油色角饰（spandrel）：角块 + 花束
  const spR = Math.min((fx1 - fx0) * 0.4, (fy1 - fy0) * 0.4);
  const corners = [
    [fx0, fy0, 1, 1],
    [fx1, fy0, -1, 1],
    [fx0, fy1, 1, -1],
    [fx1, fy1, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + sx * spR, cy);
    ctx.quadraticCurveTo(cx, cy, cx, cy + sy * spR);
    ctx.closePath();
    ctx.fillStyle = c.cream;
    ctx.fill();
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 0.005;
    ctx.stroke();
    // 角里的花束
    carpetFlower(ctx, cx + sx * spR * 0.42, cy + sy * spR * 0.42, spR * 0.16, c, 6);
    carpetFlower(ctx, cx + sx * spR * 0.62, cy + sy * spR * 0.26, spR * 0.11, c, 5);
    carpetFlower(ctx, cx + sx * spR * 0.24, cy + sy * spR * 0.6, spR * 0.1, c, 5);
    ctx.restore();
  }

  // ── 中央团花：菱形 + 波状边（波斯团花的经典形）
  const mrx = (fx1 - fx0) * 0.27;
  const mry = (fy1 - fy0) * 0.24;
  carpetMedallionPath(ctx, fcx, fcy, mrx, mry);
  ctx.fillStyle = c.ink;
  ctx.fill();
  ctx.strokeStyle = c.cream;
  ctx.lineWidth = 0.007;
  ctx.stroke();
  // 团花内层
  carpetMedallionPath(ctx, fcx, fcy, mrx * 0.72, mry * 0.72);
  ctx.fillStyle = c.ground;
  ctx.fill();
  ctx.strokeStyle = c.gold;
  ctx.lineWidth = 0.0045;
  ctx.stroke();
  carpetFlower(ctx, fcx, fcy, mrx * 0.26, c, 8);

  // ── 轴线上的小团花（中央团花上下各一个）
  const axStep = mry * 1.08;
  for (const s of [-1, 1]) {
    const ry = fcy + s * axStep;
    if (ry < fy0 + 0.03 || ry > fy1 - 0.03) continue;
    ctx.strokeStyle = c.gold;
    ctx.lineWidth = 0.0035;
    ctx.beginPath();
    ctx.moveTo(fcx, fcy + s * mry * 0.6);
    ctx.quadraticCurveTo(fcx + 0.025 * s, ry, fcx, ry);
    ctx.stroke();
    carpetFlower(ctx, fcx, ry, 0.024, c, 6);
  }

  // ── 边框带：米金底 + 一串深色小菱纹 + 两侧细墨线
  ctx.save();
  tracePath(ctx, outline);
  ctx.lineWidth = bw * 2;
  ctx.strokeStyle = c.tan;
  ctx.stroke();
  ctx.lineWidth = 0.009;
  ctx.strokeStyle = 'rgba(36,19,9,0.75)';
  ctx.setLineDash([0.009, 0.013]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 0.0022;
  ctx.strokeStyle = 'rgba(36,19,9,0.9)';
  ctx.stroke();
  ctx.restore();

  // ── 防滑钉：规则点阵，压在印花上面
  const studGap = ww > 0 ? m(0.026) : 0.06; // 钉距 2.6cm
  const studR = ww > 0 ? m(0.0075) : 0.006; // 钉半径 7.5mm
  const scol = Math.max(6, Math.round(1 / studGap));
  const srow = Math.max(6, Math.round(ar / studGap));
  for (let r = 0; r < srow; r++) {
    for (let q = 0; q < scol; q++) {
      const cx = (q + 0.5) / scol;
      const cy = (r + 0.5) / srow;
      ctx.beginPath();
      ctx.arc(cx, cy, studR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(18,8,8,0.30)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx - studR * 0.33, cy - studR * 0.33, studR * 0.62, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,214,160,0.16)';
      ctx.fill();
    }
  }

  // ── 短绒质感：横向织纹 + 颗粒
  ctx.strokeStyle = 'rgba(0,0,0,0.04)';
  ctx.lineWidth = 0.0025;
  for (let y = 0; y < ar; y += 0.006) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(1, y);
    ctx.stroke();
  }
  ctx.restore(); // 结束 clip

  // ── 黑色针织包边（沿轮廓压一圈，最后画，压住印花）
  ctx.save();
  tracePath(ctx, outline);
  ctx.lineWidth = bind * 2;
  ctx.strokeStyle = c.binding;
  ctx.stroke();
  ctx.lineWidth = bind * 2 - 0.01;
  ctx.strokeStyle = 'rgba(90,90,96,0.55)';
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

const STYLES = {
  sisal: drawSisal,
  herringbone: drawHerringbone,
  retrogeo: drawRetroGeo,
  shag: drawShag,
  persian: drawPersian,
  bigwool: drawBigWool,
  carmat: drawCarpetPrint,
};

export const STYLE_IDS = Object.keys(STYLES);

/**
 * 把纹样画到 ctx（w×h CSS 像素）。
 * opts.mat 传入脚垫区域时，纹样会按该垫的外形裁剪（剪影与 sim 层一致）。
 */
export function drawPattern(ctx, w, h, style, opts = {}) {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w, h);
  const fn = STYLES[style] || drawSisal;
  fn(ctx, rngFrom(1777), { ...opts, w, h, ar: h / Math.max(1, w) });
  ctx.restore();
}

/**
 * 猫爪印遮罩（issue #24）。
 *
 * 画布的**像素长宽比必须等于关卡比例**（2.0×1.4 m 的毯子不能画成正方形，
 * 否则爪印会被拉扁）；采样用的是网格 UV（v = 0 是靠近相机的一边），
 * 所以画布下方 = 近处。
 *
 * 形状完全程序化：主掌垫（后缘三瓣、前缘两瓣）+ 四个弧形趾垫，无爪痕。
 */
export function makePawMaskCanvas(level, pxPerM = 512) {
  const size = level.size;
  const layout = pawTrailsForLevel(level);
  const W = Math.max(16, Math.round(size.w * pxPerM));
  const H = Math.max(16, Math.round(size.h * pxPerM));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  // 淡渍：径向渐变（中心实、边缘化开），和 sim 里的 blob 同一个形状规则
  const cellW = size.w / GRID;
  const cellH = size.h / GRID;
  for (const s of PET_STAINS) {
    const cx = s.gx * cellW;
    const cy = s.gy * cellH;
    const rin = s.r * STAIN_MASK_INNER;
    const rout = s.r * STAIN_MASK_OUTER;
    ctx.save();
    ctx.translate(cx * pxPerM, (size.h - cy) * pxPerM);
    ctx.scale(rin * cellW * pxPerM, rin * cellH * pxPerM);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rout / rin);
    g.addColorStop(0, '#fff');
    g.addColorStop(1, '#000');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rout / rin, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 猫爪印：主掌垫（后缘三瓣、前缘两瓣）+ 四个弧形趾垫，无爪痕
  ctx.fillStyle = '#fff';
  const pad = pawPadOutline(72);
  for (const p of layout) {
    ctx.save();
    // 画布 y 向下 = 足迹系的 y 反向；角度同样取反
    ctx.translate(p.x * pxPerM, (size.h - p.y) * pxPerM);
    ctx.rotate(-p.angle);
    ctx.beginPath();
    ctx.moveTo(pad[0].x * pxPerM, pad[0].y * pxPerM);
    for (let i = 1; i < pad.length; i++) ctx.lineTo(pad[i].x * pxPerM, pad[i].y * pxPerM);
    ctx.closePath();
    ctx.fill();
    for (const t of PAW_TOES) {
      ctx.beginPath();
      ctx.ellipse(t.x * pxPerM, t.y * pxPerM, t.rx * pxPerM, t.ry * pxPerM, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  return c;
}

/** 256×256 灰度噪声（shader 里做纤维颗粒/泡泡） */export function makeNoiseCanvas(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rnd = rngFrom(991);
  for (let i = 0; i < size * size; i++) {
    const v = (rnd() * 255) | 0;
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** 深色地毯上污渍用浅尘色，否则在深底上根本看不见 */
export const LIGHT_PALETTE = {
  dust: [0.54, 0.49, 0.4],
  stain0: [0.27, 0.16, 0.1],
  stain1: [0.63, 0.48, 0.31],
  susp: [0.34, 0.25, 0.14],
  mud: [0.36, 0.28, 0.18],
};
export const DARK_PALETTE = {
  dust: [0.86, 0.82, 0.72],
  stain0: [0.8, 0.66, 0.46],
  stain1: [0.96, 0.92, 0.82],
  susp: [0.66, 0.56, 0.4],
  mud: [0.6, 0.52, 0.38],
};
export function dirtPalette(level) {
  return level && (level.style === 'persian' || level.style === 'bigwool' || level.style === 'carmat')
    ? DARK_PALETTE
    : LIGHT_PALETTE;
}

/**
 * 把模拟状态叠加到已画好的纹样上（缩略图 / 前后对比用）。
 * region 给出时只叠加该网格区域（多块脚垫时逐块画）。
 */
export function drawStateOverlay(ctx, w, h, a, palette = LIGHT_PALETTE, region = null) {
  const S = GRID;
  const r = region || { gx0: 0, gy0: 0, gx1: GRID, gy1: GRID };
  const rw = Math.max(1, r.gx1 - r.gx0);
  const rh = Math.max(1, r.gy1 - r.gy0);
  const small = document.createElement('canvas');
  small.width = rw;
  small.height = rh;
  const sc = small.getContext('2d');
  const img = sc.createImageData(rw, rh);
  const data = img.data;
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const i = (r.gy0 + y) * GRID + (r.gx0 + x);
      const dust = a.dust ? a.dust[i] : 0;
      const stain = a.stain ? a.stain[i] : 0;
      const susp = a.susp ? a.susp[i] : 0;
      const wet = a.wet ? a.wet[i] : 0;
      const loosen = a.loosen ? a.loosen[i] : 0;
      const damage = a.damage ? a.damage[i] : 0;
      const foam = a.foam ? a.foam[i] : 0;
      const foamKind = a.foamKind ? a.foamKind[i] : 1;
      const mud = a.mud ? a.mud[i] : 0;
      // 猫爪印：stain 通道只放爪印，按遮罩裁出爪形（issue #24）
      const pm = a.pawMask ? a.pawMask[i] : 1;
      let rr = 0;
      let gg = 0;
      let bb = 0;
      let aa = 0;
      const over = (cr, cg, cb, ca) => {
        if (ca <= 0) return;
        const outA = ca + aa * (1 - ca);
        if (outA > 0) {
          rr = (cr * ca + rr * aa * (1 - ca)) / outA;
          gg = (cg * ca + gg * aa * (1 - ca)) / outA;
          bb = (cb * ca + bb * aa * (1 - ca)) / outA;
        }
        aa = outA;
      };
      const st0 = palette.stain0;
      const st1 = palette.stain1;
      over(palette.dust[0] * 255, palette.dust[1] * 255, palette.dust[2] * 255, clamp01(dust * 0.72));
      over(
        (st0[0] + (st1[0] - st0[0]) * loosen) * 255,
        (st0[1] + (st1[1] - st0[1]) * loosen) * 255,
        (st0[2] + (st1[2] - st0[2]) * loosen) * 255,
        clamp01(stain * 0.86 * pm)
      );
      over(palette.susp[0] * 255, palette.susp[1] * 255, palette.susp[2] * 255, clamp01(susp * 0.7));
      over(palette.mud[0] * 255, palette.mud[1] * 255, palette.mud[2] * 255, clamp01(mud * 0.92));
      over(30, 62, 100, clamp01(wet * 0.16));
      over(235, 232, 224, clamp01(damage * 0.55));
      // 泡沫按清洁剂形态上色（issue #10）：通用偏淡蓝透明 / 大力橙纯白厚泡沫 / 爆炸盐冷白密泡
      if (foamKind === 2) over(253, 251, 245, clamp01(foam * 0.92));
      else if (foamKind === 3) over(242, 248, 253, clamp01(foam * 0.82));
      else over(230, 244, 252, clamp01(foam * 0.55));
      const o = (y * rw + x) * 4;
      data[o] = rr | 0;
      data[o + 1] = gg | 0;
      data[o + 2] = bb | 0;
      data[o + 3] = (aa * 255) | 0;
    }
  }
  sc.putImageData(img, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small, 0, 0, w, h);
  ctx.restore();
}

/**
 * 任务卡缩略图 / 结算前后对比图。
 * world 传 null 时画「初始状态」；传 World 时画当前状态。
 * 多块脚垫的关卡逐块绘制，块与块之间是车厢地板。
 */
export function renderCarpetPreview(canvas, level, world = null) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  let arrays;
  if (world) {
    arrays = {
      dust: world.dust,
      stain: world.stain,
      susp: world.susp,
      wet: world.wet,
      foam: world.foam,
      foamKind: world.foamKind,
      loosen: world.loosen,
      damage: world.damage,
      mud: world.mud,
    };
  } else {
    const d = buildDirt(level);
    arrays = { dust: d.dust, stain: d.stain, mud: d.mud, pawMask: d.pawMask };
  }
  // 清洁途中也要保持爪形（issue #24）：脏多了遮罩裁不准，就自己再算一份
  if (!arrays.pawMask && level.id === 'pet') {
    arrays.pawMask = pawMaskGrid(level.size, pawTrailsForLevel(level));
  }

  const mats = matRegions(level);
  if (mats.length > 0) {
    // 车厢地板
    ctx.fillStyle = '#4A4640';
    ctx.fillRect(0, 0, w, h);
    const pal = dirtPalette(level);
    // 缩略图画布比例未必等于关卡比例，按关卡的世界尺寸等比摆放（居中留边），
    // 免得脚垫外形被拉扁——脚垫的外形是这关的重要信息。
    // 注意关卡的 128×128 网格在世界坐标里不是正方形（1.4m × 1.3m），
    // 所以要按世界尺寸换算，不能直接按网格比例拉。
    const lw = level.size.w || 1;
    const lh = level.size.h || 1;
    const scale = Math.min(w / lw, h / lh);
    const worldW = lw * scale;
    const worldH = lh * scale;
    const ox = (w - worldW) / 2;
    const oy = (h - worldH) / 2;
    for (const m of mats) {
      const mw = Math.max(8, Math.round(((m.gx1 - m.gx0) / GRID) * worldW));
      const mh = Math.max(8, Math.round(((m.gy1 - m.gy0) / GRID) * worldH));
      const off = document.createElement('canvas');
      off.width = mw;
      off.height = mh;
      const octx = off.getContext('2d');
      drawPattern(octx, mw, mh, level.style, { mat: m, worldW: ((m.gx1 - m.gx0) / GRID) * lw });
      // 状态叠加也要限制在垫子外形内，否则会画到缝隙里的车厢地板上
      octx.save();
      const outline = matPhysicalOutline(m, mh / mw);
      if (outline) {
        octx.beginPath();
        octx.moveTo(outline[0].x * mw, outline[0].y * mh);
        for (let i = 1; i < outline.length; i++) {
          octx.lineTo(outline[i].x * mw, outline[i].y * mh);
        }
        octx.closePath();
        octx.clip();
      }
      drawStateOverlay(octx, mw, mh, arrays, pal, m);
      octx.restore();
      ctx.drawImage(
        off,
        Math.round(ox + (m.gx0 / GRID) * worldW),
        Math.round(oy + (m.gy0 / GRID) * worldH)
      );
    }
    return canvas;
  }

  drawPattern(ctx, w, h, level.style);
  drawStateOverlay(ctx, w, h, arrays, dirtPalette(level));
  return canvas;
}
