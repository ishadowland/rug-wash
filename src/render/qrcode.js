/**
 * QR 码编码器（纯逻辑，不依赖 DOM / three，可直接单测）。
 *
 * 只实现海报需要的那部分：**字节模式（UTF-8）+ 纠错等级 L/M + 版本 1~10 自动选版**。
 * 没有引入第三方库——仓库要求零外部依赖，图形也全部程序化生成。
 *
 * 用法：
 *   const qr = encodeQR('https://sanfine.art/weegames/');
 *   drawQR(ctx, qr, x, y, size);   // size = 整块二维码的边长（像素）
 *
 * 算法按 ISO/IEC 18004 的标准流程：编码 → 分块 + Reed-Solomon 纠错 →
 * 交织 → 布点（找图形 / 定时 / 对齐 / 格式信息）→ 8 种掩码选罚分最低的。
 */

/** 纠错等级：L 约 7%、M 约 15% 纠错能力 */
export const ECC_LEVELS = ['L', 'M'];

/**
 * 每个版本的规格：纠错码字数 + 数据分块（[块数, 每块数据码字数]）。
 * 数据码字总数 = Σ(块数 × 每块字数)，与标准表一致。
 */
const SPEC = {
  L: [
    { ec: 7, groups: [[1, 19]] },
    { ec: 10, groups: [[1, 34]] },
    { ec: 15, groups: [[1, 55]] },
    { ec: 20, groups: [[1, 80]] },
    { ec: 26, groups: [[1, 108]] },
    { ec: 18, groups: [[2, 68]] },
    { ec: 20, groups: [[2, 78]] },
    { ec: 24, groups: [[2, 97]] },
    { ec: 30, groups: [[2, 116]] },
    { ec: 18, groups: [[2, 68], [2, 69]] },
  ],
  M: [
    { ec: 10, groups: [[1, 16]] },
    { ec: 16, groups: [[1, 28]] },
    { ec: 26, groups: [[1, 44]] },
    { ec: 18, groups: [[2, 32]] },
    { ec: 24, groups: [[2, 43]] },
    { ec: 16, groups: [[4, 27]] },
    { ec: 18, groups: [[4, 31]] },
    { ec: 22, groups: [[2, 38], [2, 39]] },
    { ec: 22, groups: [[3, 36], [2, 37]] },
    { ec: 26, groups: [[4, 43], [1, 44]] },
  ],
};

/** 对齐图案的中心坐标（版本 1 没有对齐图案） */
const ALIGN = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

/** 格式信息里的纠错等级位（L=01, M=00, Q=11, H=10） */
const ECC_FORMAT_BITS = { L: 1, M: 0 };

const MAX_VERSION = 10;

// ── GF(256) 运算（QR 用的本原多项式 0x11D） ─────────────────────────

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(function initTables() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

/** 生成多项式 g(x) = ∏(x - α^i)，返回 [最高次 … 常数项] */
function rsDivisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

/** 数据块除以生成多项式得到的余数（就是纠错码字） */
function rsRemainder(data, divisor) {
  const result = divisor.map(() => 0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    divisor.forEach((coef, i) => {
      result[i] ^= gfMul(coef, factor);
    });
  }
  return result;
}

// ── 位流 ────────────────────────────────────────────────────────

class BitBuffer {
  constructor() {
    this.bits = [];
  }
  push(value, length) {
    for (let i = length - 1; i >= 0; i--) this.bits.push((value >>> i) & 1);
  }
  get length() {
    return this.bits.length;
  }
}

/** UTF-8 字节（TextEncoder 在 node 与浏览器都有） */
export function utf8Bytes(text) {
  return Array.from(new TextEncoder().encode(text));
}

// ── 编码 ────────────────────────────────────────────────────────

/** 版本 1~9 用 8 位长度，版本 10~26 用 16 位 */
function charCountBits(version) {
  return version < 10 ? 8 : 16;
}

/** 该版本 + 纠错等级能装下的最大字节数 */
export function maxBytes(version, ecc) {
  const spec = SPEC[ecc][version - 1];
  const dataCodewords = spec.groups.reduce((s, [n, d]) => s + n * d, 0);
  const headerBits = 4 + charCountBits(version);
  return Math.floor((dataCodewords * 8 - headerBits) / 8);
}

/** 选一个装得下的最小版本 */
function pickVersion(byteLength, ecc) {
  for (let v = 1; v <= MAX_VERSION; v++) {
    if (byteLength <= maxBytes(v, ecc)) return v;
  }
  throw new Error(`内容太长，${ecc} 级最多支持 ${maxBytes(MAX_VERSION, ecc)} 字节`);
}

/** 数据码字（含模式指示符、长度、填充） */
function encodeDataCodewords(bytes, version, ecc) {
  const spec = SPEC[ecc][version - 1];
  const dataCodewords = spec.groups.reduce((s, [n, d]) => s + n * d, 0);
  const buf = new BitBuffer();
  buf.push(0b0100, 4); // 字节模式
  buf.push(bytes.length, charCountBits(version));
  for (const b of bytes) buf.push(b, 8);
  // 结束符最多 4 位
  buf.push(0, Math.min(4, dataCodewords * 8 - buf.length));
  // 补齐到字节边界
  while (buf.length % 8 !== 0) buf.push(0, 1);
  // 交替填充码字 0xEC / 0x11
  const pad = [0xec, 0x11];
  let pi = 0;
  while (buf.length < dataCodewords * 8) {
    buf.push(pad[pi % 2], 8);
    pi++;
  }
  const out = new Uint8Array(dataCodewords);
  for (let i = 0; i < dataCodewords; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | buf.bits[i * 8 + b];
    out[i] = v;
  }
  return out;
}

/** 分块求纠错码并交织 */
function interleave(dataCodewords, version, ecc) {
  const spec = SPEC[ecc][version - 1];
  const divisor = rsDivisor(spec.ec);
  const blocks = [];
  let offset = 0;
  for (const [count, size] of spec.groups) {
    for (let i = 0; i < count; i++) {
      const dat = Array.from(dataCodewords.slice(offset, offset + size));
      offset += size;
      blocks.push({ dat, ecc: rsRemainder(dat, divisor) });
    }
  }
  const out = [];
  const maxDat = Math.max(...blocks.map((b) => b.dat.length));
  for (let i = 0; i < maxDat; i++) {
    for (const b of blocks) if (i < b.dat.length) out.push(b.dat[i]);
  }
  for (let i = 0; i < spec.ec; i++) {
    for (const b of blocks) out.push(b.ecc[i]);
  }
  return out;
}

// ── 矩阵 ────────────────────────────────────────────────────────

function makeGrid(size) {
  return Array.from({ length: size }, () => new Array(size).fill(false));
}

/** 画 7×7 定位图形（含 1 圈浅色分隔符） */
function drawFinder(m, fn, row, col) {
  for (let dr = -4; dr <= 4; dr++) {
    for (let dc = -4; dc <= 4; dc++) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= m.length || c < 0 || c >= m.length) continue;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      fn[r][c] = true;
      m[r][c] = dist === 3 || dist <= 1;
    }
  }
}

/** 画 5×5 对齐图案 */
function drawAlign(m, fn, row, col) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      m[row + dr][col + dc] = dist !== 1;
      fn[row + dr][col + dc] = true;
    }
  }
}

/** 功能图形（找图形 / 定时 / 对齐 / 格式信息占位）——数据不能覆盖 */
function drawFunctionPatterns(m, fn, version) {
  const size = m.length;
  drawFinder(m, fn, 3, 3);
  drawFinder(m, fn, 3, size - 4);
  drawFinder(m, fn, size - 4, 3);
  // 定时图形（第 6 行 / 第 6 列）
  for (let i = 8; i < size - 8; i++) {
    m[6][i] = i % 2 === 0;
    fn[6][i] = true;
    m[i][6] = i % 2 === 0;
    fn[i][6] = true;
  }
  // 对齐图形
  const pos = ALIGN[version];
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      const corner =
        (i === 0 && j === 0) ||
        (i === 0 && j === pos.length - 1) ||
        (i === pos.length - 1 && j === 0);
      if (corner) continue;
      drawAlign(m, fn, pos[i], pos[j]);
    }
  }
  // 格式信息占位（真正的值等掩码确定后再写）
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      fn[8][i] = true;
      m[8][i] = false;
    }
    if (i !== 6) {
      fn[i][8] = true;
      m[i][8] = false;
    }
  }
  for (let i = 0; i < 8; i++) {
    fn[8][size - 1 - i] = true;
    m[8][size - 1 - i] = false;
    fn[size - 1 - i][8] = true;
    m[size - 1 - i][8] = false;
  }
  // 固定的黑色模块
  m[size - 8][8] = true;
  fn[size - 8][8] = true;
  // 版本信息（版本 ≥ 7）
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      m[b][a] = bit;
      fn[b][a] = true;
      m[a][b] = bit;
      fn[a][b] = true;
    }
  }
}

/** 把码字按之字形放进数据区 */
function drawCodewords(m, fn, codewords) {
  const size = m.length;
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vert : vert;
        if (!fn[row][col] && i < codewords.length * 8) {
          m[row][col] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }
}

/** 掩码是否翻转该格 */
function maskFlip(mask, row, col) {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

function applyMask(m, fn, mask) {
  const size = m.length;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!fn[row][col] && maskFlip(mask, row, col)) m[row][col] = !m[row][col];
    }
  }
}

/** 罚分：四条规则之和，取分最低的掩码 */
function penalty(m) {
  const size = m.length;
  let score = 0;
  // 规则 1：同色连续 5 格以上
  for (let i = 0; i < size; i++) {
    let runColor = m[i][0];
    let runLen = 1;
    for (let j = 1; j < size; j++) {
      if (m[i][j] === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = m[i][j];
        runLen = 1;
      }
    }
    runColor = m[0][i];
    runLen = 1;
    for (let j = 1; j < size; j++) {
      if (m[j][i] === runColor) {
        runLen++;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = m[j][i];
        runLen = 1;
      }
    }
  }
  // 规则 2：2×2 同色块
  for (let row = 0; row < size - 1; row++) {
    for (let col = 0; col < size - 1; col++) {
      const c = m[row][col];
      if (c === m[row][col + 1] && c === m[row + 1][col] && c === m[row + 1][col + 1]) score += 3;
    }
  }
  // 规则 3：1:1:3:1:1 图形（前后有 4 格浅色）
  const pat1 = [true, false, true, true, true, false, true];
  const hasPattern = (get, start) => {
    for (let k = 0; k < 7; k++) if (get(start + k) !== pat1[k]) return false;
    const before = [];
    for (let k = 1; k <= 4; k++) before.push(get(start - k));
    const after = [];
    for (let k = 0; k < 4; k++) after.push(get(start + 7 + k));
    const lightBefore = before.every((v) => v === false);
    const lightAfter = after.every((v) => v === false);
    return lightBefore || lightAfter;
  };
  for (let row = 0; row < size; row++) {
    for (let col = 0; col + 7 <= size; col++) {
      if (hasPattern((k) => (k < 0 || k >= size ? false : m[row][k]), col)) score += 40;
    }
  }
  for (let col = 0; col < size; col++) {
    for (let row = 0; row + 7 <= size; row++) {
      if (hasPattern((k) => (k < 0 || k >= size ? false : m[k][col]), row)) score += 40;
    }
  }
  // 规则 4：黑白比例偏离 50%
  let dark = 0;
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) if (m[row][col]) dark++;
  const total = size * size;
  const k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
  score += k * 10;
  return score;
}

/** 格式信息 15 位（含 BCH 校验与掩码 0x5412） */
function formatBits(ecc, mask) {
  const data = (ECC_FORMAT_BITS[ecc] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

function drawFormatBits(m, fn, ecc, mask) {
  const size = m.length;
  const bits = formatBits(ecc, mask);
  const get = (i) => ((bits >>> i) & 1) === 1;
  const set = (row, col, dark) => {
    m[row][col] = dark;
    fn[row][col] = true;
  };
  for (let i = 0; i <= 5; i++) set(i, 8, get(i));
  set(7, 8, get(6));
  set(8, 8, get(7));
  set(8, 7, get(8));
  for (let i = 9; i < 15; i++) set(8, 14 - i, get(i));
  for (let i = 0; i < 8; i++) set(8, size - 1 - i, get(i));
  for (let i = 8; i < 15; i++) set(size - 15 + i, 8, get(i));
  set(size - 8, 8, true);
}

/**
 * 把文本编码成 QR 码矩阵。
 *
 * @param {string} text 内容（按 UTF-8 字节编码）
 * @param {{ecc?: 'L'|'M', version?: number, mask?: number}} [opts]
 *   ecc 纠错等级，默认 M；version 指定版本（默认自动选最小可用版本）；
 *   mask 指定掩码（默认按罚分自动选）
 * @returns {{size:number, modules:boolean[][], version:number, ecc:string, mask:number}}
 */
export function encodeQR(text, opts = {}) {
  const ecc = opts.ecc || 'M';
  if (!SPEC[ecc]) throw new Error(`不支持的纠错等级：${ecc}`);
  const bytes = utf8Bytes(String(text));
  const version = opts.version || pickVersion(bytes.length, ecc);
  if (version < 1 || version > MAX_VERSION) throw new Error(`版本必须在 1~${MAX_VERSION}`);
  if (bytes.length > maxBytes(version, ecc)) {
    throw new Error(`内容超出该版本容量（${bytes.length} > ${maxBytes(version, ecc)} 字节）`);
  }
  const dataCodewords = encodeDataCodewords(bytes, version, ecc);
  const allCodewords = interleave(dataCodewords, version, ecc);

  const size = version * 4 + 17;
  const base = makeGrid(size);
  const baseFn = makeGrid(size);
  drawFunctionPatterns(base, baseFn, version);
  drawCodewords(base, baseFn, allCodewords);

  // 8 种掩码试一遍，取罚分最低的
  let best = null;
  const masks = opts.mask != null ? [opts.mask] : [0, 1, 2, 3, 4, 5, 6, 7];
  for (const mask of masks) {
    const m = base.map((row) => row.slice());
    const fn = baseFn.map((row) => row.slice());
    applyMask(m, fn, mask);
    drawFormatBits(m, fn, ecc, mask);
    const score = penalty(m);
    if (!best || score < best.score) best = { score, mask, m };
  }
  return { size, modules: best.m, version, ecc, mask: best.mask };
}

/**
 * 把 QR 画到 canvas 上。
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {{size:number, modules:boolean[][]}} qr
 * @param {number} x 左上角 x
 * @param {number} y 左上角 y
 * @param {number} size 整块二维码边长（像素）
 * @param {{dark?:string, light?:string, quiet?:number}} [opts]
 *   quiet 静默区宽度（以模块为单位，默认 4，标准要求 ≥4）
 */
export function drawQR(ctx, qr, x, y, size, opts = {}) {
  const dark = opts.dark || '#1B1614';
  const light = opts.light || '#FFFFFF';
  const quiet = opts.quiet != null ? opts.quiet : 4;
  const total = qr.size + quiet * 2;
  const cell = size / total;
  ctx.save();
  ctx.fillStyle = light;
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = dark;
  for (let row = 0; row < qr.size; row++) {
    for (let col = 0; col < qr.size; col++) {
      if (qr.modules[row][col]) {
        ctx.fillRect(x + (col + quiet) * cell, y + (row + quiet) * cell, cell + 0.5, cell + 0.5);
      }
    }
  }
  ctx.restore();
}
