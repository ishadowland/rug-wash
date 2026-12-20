/**
 * 程序化纹理（Canvas 2D）：7 种地毯纹样 + 状态叠加 + 缩略图 / 前后对比图。
 * 全部本地生成，不依赖任何外部图片（见 docs/ART.md）。
 */
import { GRID } from '../sim/levels.js';
import { buildDirt } from '../sim/dirt.js';
import { matRegions } from '../sim/mats.js';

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

/* ── 7. PET 汽车脚垫 ────────────────────────── */
function drawPet(ctx, rnd) {
  ctx.fillStyle = '#2C2C30';
  fillRectN(ctx, 0, 0, 1, 1);
  // 绒面纤维底
  for (let i = 0; i < 2800; i++) {
    const x = rnd();
    const y = rnd();
    const a = -Math.PI / 2 + (rnd() - 0.5) * 1.1;
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(126,128,136,0.15)' : 'rgba(10,10,12,0.30)';
    ctx.lineWidth = 0.0026 + rnd() * 0.0022;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 0.010, y + Math.sin(a) * 0.008);
    ctx.stroke();
  }
  // 防滑钉纹：规则圆点阵列
  const cols = 13;
  const rows = 9;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = (c + 0.5) / cols;
      const cy = (r + 0.5) / rows;
      ctx.beginPath();
      ctx.arc(cx, cy, 0.0155, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx - 0.004, cy - 0.004, 0.0115, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(176,179,188,0.13)';
      ctx.fill();
    }
  }
  // 中央压印标识块
  ctx.save();
  ctx.translate(0.5, 0.5);
  ctx.rotate(-0.06);
  ctx.fillStyle = 'rgba(214,182,120,0.30)';
  ctx.fillRect(-0.19, -0.035, 0.38, 0.07);
  ctx.strokeStyle = 'rgba(214,182,120,0.16)';
  ctx.lineWidth = 0.004;
  ctx.strokeRect(-0.21, -0.055, 0.42, 0.11);
  ctx.restore();
  // 边缘包边 + 缝线
  frame(ctx, { bw: 0.055, fill: '#1A1A1D' });
  ctx.strokeStyle = 'rgba(190,192,200,0.22)';
  ctx.lineWidth = 0.0035;
  ctx.strokeRect(0.042, 0.042, 0.916, 0.916);
  ctx.setLineDash([0.012, 0.012]);
  ctx.strokeStyle = 'rgba(214,182,120,0.34)';
  ctx.lineWidth = 0.0035;
  ctx.strokeRect(0.026, 0.026, 0.948, 0.948);
  ctx.setLineDash([]);
  speckle(ctx, rnd, 900, 0.07);
}

const STYLES = {
  sisal: drawSisal,
  herringbone: drawHerringbone,
  retrogeo: drawRetroGeo,
  shag: drawShag,
  persian: drawPersian,
  bigwool: drawBigWool,
  pet: drawPet,
};

export const STYLE_IDS = Object.keys(STYLES);

/** 把纹样画到 ctx（w×h CSS 像素） */
export function drawPattern(ctx, w, h, style) {
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(w, h);
  const fn = STYLES[style] || drawSisal;
  fn(ctx, rngFrom(1777));
  ctx.restore();
}

/** 256×256 灰度噪声（shader 里做纤维颗粒/泡泡） */
export function makeNoiseCanvas(size = 256) {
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
  return level && (level.style === 'persian' || level.style === 'bigwool' || level.style === 'pet')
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
        clamp01(stain * 0.86)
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
    arrays = { dust: d.dust, stain: d.stain, mud: d.mud };
  }

  const mats = matRegions(level);
  if (mats.length > 0) {
    // 车厢地板
    ctx.fillStyle = '#4A4640';
    ctx.fillRect(0, 0, w, h);
    const pal = dirtPalette(level);
    for (const m of mats) {
      const mw = Math.max(8, Math.round((m.gx1 - m.gx0) / GRID * w));
      const mh = Math.max(8, Math.round((m.gy1 - m.gy0) / GRID * h));
      const off = document.createElement('canvas');
      off.width = mw;
      off.height = mh;
      const octx = off.getContext('2d');
      drawPattern(octx, mw, mh, level.style);
      drawStateOverlay(octx, mw, mh, arrays, pal, m);
      ctx.drawImage(off, Math.round((m.gx0 / GRID) * w), Math.round((m.gy0 / GRID) * h));
    }
    return canvas;
  }

  drawPattern(ctx, w, h, level.style);
  drawStateOverlay(ctx, w, h, arrays, dirtPalette(level));
  return canvas;
}
