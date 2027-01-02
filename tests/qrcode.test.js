import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { encodeQR, maxBytes, utf8Bytes } from '../src/render/qrcode.js';

/** 把矩阵拍平成字符串，便于比对与做回归基准 */
function flatten(qr) {
  return qr.modules.map((row) => row.map((v) => (v ? '1' : '0')).join('')).join('\n');
}

/** 独立实现一遍格式信息解码（测试不能只信实现自己） */
function decodeFormat(qr) {
  const size = qr.size;
  let bits = 0;
  const get = (row, col) => (qr.modules[row][col] ? 1 : 0);
  // 第一份格式信息：左上角
  const order = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7],
    [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  ];
  order.forEach(([row, col], i) => {
    bits |= get(row, col) << i;
  });
  const unmasked = bits ^ 0x5412;
  // BCH(15,5) 校验：15 位码字除以生成多项式 0x537，余数应为 0
  let v = unmasked;
  for (let i = 14; i >= 10; i--) {
    if ((v >>> i) & 1) v ^= 0x537 << (i - 10);
  }
  const bchOk = (v & 0x3ff) === 0;
  const data = (unmasked >>> 10) & 0x1f;
  return { eccBits: (data >>> 3) & 0x03, mask: data & 0x07, bchOk };
}

describe('QR 编码器', () => {
  it('版本与尺寸按标准算（尺寸 = 4×版本 + 17）', () => {
    for (const text of ['A', 'https://sanfine.art/weegames/', 'x'.repeat(80)]) {
      const qr = encodeQR(text);
      expect(qr.size).toBe(qr.version * 4 + 17);
      expect(qr.modules.length).toBe(qr.size);
      expect(qr.modules[0].length).toBe(qr.size);
    }
  });

  it('短链接选小版本，长内容自动升版本', () => {
    expect(encodeQR('A').version).toBe(1);
    expect(encodeQR('https://sanfine.art/weegames/').version).toBe(3);
    expect(encodeQR('x'.repeat(150)).version).toBeGreaterThan(5);
  });

  it('容量检查：超长内容要报错而不是悄悄截断', () => {
    expect(() => encodeQR('x'.repeat(2000))).toThrow(/太长|容量/);
    expect(maxBytes(1, 'M')).toBe(14);
    expect(maxBytes(3, 'M')).toBe(42);
  });

  it('找图形 / 定时图形 / 固定黑模块都在标准位置', () => {
    const qr = encodeQR('https://sanfine.art/weegames/');
    const m = qr.modules;
    const size = qr.size;
    // 三个定位图形的中心是 7×7 的「深-浅-深」结构
    for (const [r, c] of [[3, 3], [3, size - 4], [size - 4, 3]]) {
      // 7×7 定位图形：中心 3×3 深色 → 1 圈浅色 → 1 圈深色边框 → 浅色分隔符
      expect(m[r][c]).toBe(true); // 核心
      expect(m[r - 1][c - 1]).toBe(true); // 核心仍是深色（3×3）
      expect(m[r - 2][c - 2]).toBe(false); // 浅色环
      expect(m[r - 3][c - 3]).toBe(true); // 深色边框
    }
    // 分隔符（浅色）沿着定位图形的外圈
    expect(m[7][7]).toBe(false); // 左上
    expect(m[7][size - 8]).toBe(false); // 右上
    expect(m[size - 8][7]).toBe(false); // 左下
    // 定时图形：第 6 行 / 第 6 列黑白交替
    for (let i = 8; i < size - 8; i++) {
      expect(m[6][i]).toBe(i % 2 === 0);
      expect(m[i][6]).toBe(i % 2 === 0);
    }
    // 固定黑模块
    expect(m[size - 8][8]).toBe(true);
  });

  it('格式信息能解出纠错等级与掩码，且 BCH 校验通过', () => {
    for (const ecc of ['L', 'M']) {
      const qr = encodeQR('https://sanfine.art/weegames/', { ecc });
      const f = decodeFormat(qr);
      expect(f.bchOk).toBe(true);
      expect(f.mask).toBe(qr.mask);
      // 纠错等级位：L = 01，M = 00
      expect(f.eccBits).toBe(ecc === 'L' ? 0b01 : 0b00);
    }
  });

  it('同样输入得到同样的矩阵（确定性）', () => {
    const a = encodeQR('https://sanfine.art/weegames/');
    const b = encodeQR('https://sanfine.art/weegames/');
    expect(flatten(a)).toBe(flatten(b));
  });

  it('基准矩阵不变（与参考实现 qrcode 逐格一致）', () => {
    // 这份哈希对应的矩阵与 Python `qrcode` 库在 version 3 / ECC M / mask 7 下完全相同
    const qr = encodeQR('https://sanfine.art/weegames/', { ecc: 'M' });
    const hash = createHash('sha256').update(flatten(qr)).digest('hex');
    expect(qr.version).toBe(3);
    expect(qr.mask).toBe(7);
    expect(hash).toBe('b01afc78f5c23bf81c1a4941bca3492b5a2d51936134bf3e86fbb3c44f60c9aa');
  });

  it('中文按 UTF-8 字节编码', () => {
    expect(utf8Bytes('洗地毯')).toEqual([0xe6, 0xb4, 0x97, 0xe5, 0x9c, 0xb0, 0xe6, 0xaf, 0xaf]);
    const qr = encodeQR('洗地毯 Rug Wash');
    expect(qr.size).toBe(qr.version * 4 + 17);
  });

  it('显式指定版本与掩码时按指定值输出', () => {
    const qr = encodeQR('https://sanfine.art/weegames/', { ecc: 'M', version: 5, mask: 3 });
    expect(qr.version).toBe(5);
    expect(qr.mask).toBe(3);
    expect(qr.size).toBe(37);
  });
});
