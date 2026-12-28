import { describe, it, expect } from 'vitest';
import {
  parseBalanceArgs,
  balanceUsage,
  DEFAULT_SPEED,
  DEFAULT_DETERGENT,
} from '../scripts/balanceArgs.mjs';
import { DETERGENT_ORDER } from '../src/sim/detergents.js';

describe('parseBalanceArgs', () => {
  it('无参数时用默认值', () => {
    expect(parseBalanceArgs([])).toEqual({
      speed: DEFAULT_SPEED,
      detergent: DEFAULT_DETERGENT,
      verbose: false,
    });
  });

  it('位置参数依次是速度与清洁剂', () => {
    expect(parseBalanceArgs(['120', 'oxygen'])).toEqual({
      speed: 120,
      detergent: 'oxygen',
      verbose: false,
    });
  });

  // KNOWN_ISSUES C1：旧写法取 argv[2]，开关在前时速度会被静默降级成默认 70
  it('开关在前时速度仍取到位置参数（不被静默降级）', () => {
    expect(parseBalanceArgs(['--verbose', '100'])).toEqual({
      speed: 100,
      detergent: DEFAULT_DETERGENT,
      verbose: true,
    });
  });

  it('开关在任意位置都能识别', () => {
    expect(parseBalanceArgs(['100', '--verbose', 'orange'])).toEqual({
      speed: 100,
      detergent: 'orange',
      verbose: true,
    });
  });

  it('速度为 0 或负数时报错，而不是回落默认值', () => {
    expect(() => parseBalanceArgs(['0'])).toThrow(/大于 0/);
    expect(() => parseBalanceArgs(['-5'])).toThrow(/大于 0/);
  });

  it('速度不是数字时报错', () => {
    expect(() => parseBalanceArgs(['abc'])).toThrow(/大于 0/);
    expect(() => parseBalanceArgs(['--verbose'])).not.toThrow();
  });

  it('清洁剂必须是已知 id，否则报错（旧的 setDetergent 会静默忽略）', () => {
    expect(() => parseBalanceArgs(['70', '100'])).toThrow(/清洁剂必须是/);
    for (const id of DETERGENT_ORDER) {
      expect(parseBalanceArgs(['70', id]).detergent).toBe(id);
    }
  });

  it('未知开关与多余位置参数都报错', () => {
    expect(() => parseBalanceArgs(['--turbo'])).toThrow(/未知参数/);
    expect(() => parseBalanceArgs(['70', 'general', 'extra'])).toThrow(/多余的位置参数/);
  });

  it('用法说明包含关键参数名', () => {
    const usage = balanceUsage();
    expect(usage).toContain('speed');
    expect(usage).toContain('detergent');
    expect(usage).toContain('--verbose');
  });
});
