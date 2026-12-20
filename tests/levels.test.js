import { describe, it, expect } from 'vitest';
import { LEVELS, GRID, getLevel, nextLevelId } from '../src/sim/levels.js';
import { buildDirt } from '../src/sim/dirt.js';
import { TOOLS, TOOL_ORDER, CAR_TOOL_ORDER, toolsForLevel } from '../src/sim/tools.js';

describe('levels', () => {
  it('has 7 levels with unique ids', () => {
    expect(LEVELS.length).toBe(7);
    expect(new Set(LEVELS.map((l) => l.id)).size).toBe(7);
  });

  it('all levels have valid required fields', () => {
    for (const l of LEVELS) {
      expect(typeof l.name).toBe('string');
      expect(l.name.length).toBeGreaterThan(0);
      expect(typeof l.tagline).toBe('string');
      expect(typeof l.style).toBe('string');
      expect(typeof l.dirtLabel).toBe('string');
      expect(l.stars).toBeGreaterThanOrEqual(1);
      expect(l.stars).toBeLessThanOrEqual(4);
      // 每局 5~10 分钟
      expect(l.timeLimit).toBeGreaterThanOrEqual(300);
      expect(l.timeLimit).toBeLessThanOrEqual(600);
      expect(l.grams).toBeGreaterThan(0);
      expect(l.size.w).toBeGreaterThan(0);
      expect(l.size.h).toBeGreaterThan(0);
    }
  });

  it('covers at least 3 distinct dirt levels and styles', () => {
    expect(new Set(LEVELS.map((l) => l.dirtLevel)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(LEVELS.map((l) => l.style)).size).toBe(LEVELS.length);
  });

  it('time limits span 5 to 10 minutes', () => {
    const times = LEVELS.map((l) => l.timeLimit);
    expect(Math.min(...times)).toBe(300);
    expect(Math.max(...times)).toBe(600);
  });

  it('getLevel / nextLevelId work', () => {
    expect(getLevel('entrance').name).toBe('玄关除尘');
    expect(getLevel('nope')).toBe(null);
    expect(nextLevelId('entrance')).toBe('living');
    expect(nextLevelId('car')).toBe('entrance');
    expect(nextLevelId('whole')).toBe('car');
    expect(nextLevelId('nope')).toBe('entrance');
  });
});

describe('dirt generation', () => {
  it('deterministic for the same level', () => {
    const a = buildDirt(LEVELS[0]);
    const b = buildDirt(LEVELS[0]);
    expect(a).toEqual(b);
  });

  it('produces arrays of the right size, in range, mostly empty', () => {
    for (const l of LEVELS) {
      const { dust, stain, mud } = buildDirt(l);
      expect(dust.length).toBe(GRID * GRID);
      expect(stain.length).toBe(GRID * GRID);
      expect(mud.length).toBe(GRID * GRID);
      let dustSum = 0;
      let stainSum = 0;
      for (let i = 0; i < dust.length; i++) {
        expect(dust[i]).toBeGreaterThanOrEqual(0);
        expect(dust[i]).toBeLessThanOrEqual(1);
        expect(stain[i]).toBeGreaterThanOrEqual(0);
        expect(stain[i]).toBeLessThanOrEqual(1);
        expect(mud[i]).toBeGreaterThanOrEqual(0);
        expect(mud[i]).toBeLessThanOrEqual(1);
        dustSum += dust[i];
        stainSum += stain[i];
      }
      // 汽车脚垫是橡胶绒面，浮灰很少（脏主要在泥沙上），单独放宽
      const dustFloor = l.id === 'car' ? 0.02 : 0.05;
      expect(dustSum).toBeGreaterThan(dustFloor * GRID * GRID);
      expect(stainSum).toBeGreaterThan(0);
    }
  });

  it('only the car level carries solid mud', () => {
    const mudTotal = (l) => {
      const { mud } = buildDirt(l);
      let s = 0;
      for (let i = 0; i < mud.length; i++) s += mud[i];
      return s;
    };
    for (const l of LEVELS) {
      if (l.id === 'car') {
        expect(mudTotal(l)).toBeGreaterThan(1000);
      } else {
        expect(mudTotal(l)).toBe(0);
      }
    }
  });

  it('harder levels carry more dirt overall', () => {
    const total = (l) => {
      const { dust, stain } = buildDirt(l);
      let s = 0;
      for (let i = 0; i < dust.length; i++) s += dust[i] + stain[i];
      return s;
    };
    const t1 = total(LEVELS[0]);
    const t6 = total(LEVELS[5]);
    expect(t6).toBeGreaterThan(t1 * 1.5);
  });
});

describe('tools', () => {
  it('has 5 default tools in order with unique keys & radii', () => {
    expect(TOOL_ORDER.length).toBe(5);
    expect(new Set(TOOL_ORDER).size).toBe(5);
    for (const id of TOOL_ORDER) {
      const t = TOOLS[id];
      expect(t).toBeTruthy();
      expect(t.id).toBe(id);
      expect(t.radius).toBeGreaterThan(0);
      expect(t.key).toMatch(/^[1-5]$/);
    }
    expect(new Set(TOOL_ORDER.map((id) => TOOLS[id].key)).size).toBe(5);
  });

  it('car levels get the pressure washer as a 6th tool', () => {
    expect(CAR_TOOL_ORDER.length).toBe(6);
    expect(CAR_TOOL_ORDER[5]).toBe('washer');
    expect(TOOLS.washer.key).toBe('6');
    expect(TOOLS.washer.radius).toBeGreaterThan(TOOLS.spray.radius);

    const car = LEVELS.find((l) => l.id === 'car');
    expect(toolsForLevel(car)).toEqual(CAR_TOOL_ORDER);
    // 其他关卡仍是 5 件工具
    for (const l of LEVELS) {
      if (l.id === 'car') continue;
      expect(toolsForLevel(l)).toEqual(TOOL_ORDER);
    }
  });
});
