import { describe, it, expect } from 'vitest';
import { DETERGENTS, DETERGENT_ORDER, FOAM_PHYS, FOAM_DECAY_MUL, FOAM_EXTRACT_MUL, foamPhysForKind } from '../src/sim/detergents.js';
import { LEVELS, GRID } from '../src/sim/levels.js';
import { World } from '../src/sim/world.js';

const N = GRID;
const DT = 1 / 60;

function run(world, tool, x, y, secs, speed = 100) {
  const steps = Math.round(secs * 60);
  for (let k = 0; k < steps; k++) {
    world.applyTool(tool, x, y, x, y, DT, { speed });
    world.update(DT);
  }
}

/** 在关卡 0 上喷一枪，返回各清洁剂对应的 World */
function sprayed(det, secs = 0.6) {
  const w = new World(LEVELS[0]);
  w.setDetergent(det);
  run(w, 'spray', 64, 64, secs);
  return w;
}

describe('detergent foam config (issue #1/#10)', () => {
  it('三种清洁剂各有一种泡沫形态，且各不相同', () => {
    const kinds = DETERGENT_ORDER.map((id) => DETERGENTS[id].foamKind);
    expect(kinds).toEqual([1, 2, 3]);
    expect(new Set(kinds).size).toBe(3);
    expect(FOAM_PHYS[1].id).toBe('general');
    expect(FOAM_PHYS[2].id).toBe('orange');
    expect(FOAM_PHYS[3].id).toBe('oxygen');
    expect(foamPhysForKind(99).id).toBe('general');
    // 热点循环用的查表数组必须与 detergent 配置保持一致
    for (const id of DETERGENT_ORDER) {
      const k = DETERGENTS[id].foamKind;
      expect(FOAM_DECAY_MUL[k]).toBe(DETERGENTS[id].foamDecay);
      expect(FOAM_EXTRACT_MUL[k]).toBe(DETERGENTS[id].foamExtract);
    }
  });

  it('每种清洁剂都声明了完整的泡沫参数与合法颜色', () => {
    for (const id of DETERGENT_ORDER) {
      const d = DETERGENTS[id];
      for (const key of ['foamGain', 'foamBrush', 'foamDecay', 'foamExtract']) {
        expect(d[key]).toBeGreaterThan(0);
      }
      expect(Array.isArray(d.foamColor)).toBe(true);
      expect(d.foamColor.length).toBe(3);
      for (const c of d.foamColor) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
      }
    }
  });

  it('物理差异方向正确：通用消退/易洗，爆炸盐最难洗，大力橙泡沫量最大', () => {
    const g = DETERGENTS.general;
    const o = DETERGENTS.orange;
    const x = DETERGENTS.oxygen;
    // 消退速度：通用 > 大力橙 > 爆炸盐
    expect(g.foamDecay).toBeGreaterThan(o.foamDecay);
    expect(o.foamDecay).toBeGreaterThan(x.foamDecay);
    // 抽洗去泡：通用最快，爆炸盐最慢
    expect(g.foamExtract).toBeGreaterThan(o.foamExtract);
    expect(o.foamExtract).toBeGreaterThan(x.foamExtract);
    // 喷雾起泡：大力橙量最多；通用大泡最稀疏
    expect(o.foamGain).toBeGreaterThan(x.foamGain);
    expect(x.foamGain).toBeGreaterThan(g.foamGain);
    // 刷洗起泡：大力橙最厚
    expect(o.foamBrush).toBeGreaterThan(g.foamBrush);
  });
});

describe('World foam by detergent (issue #10)', () => {
  it('喷雾会在覆盖区域产生泡沫，并记录对应形态', () => {
    for (const id of DETERGENT_ORDER) {
      const w = sprayed(id);
      const kind = DETERGENTS[id].foamKind;
      const c = 64 * N + 64;
      expect(w.foam[c]).toBeGreaterThan(0.05);
      expect(w.foamKind[c]).toBe(kind);
      expect(w.getStats().foamAvg).toBeGreaterThan(0);
    }
  });

  it('喷雾覆盖圆之外的格子不会起泡', () => {
    const w = sprayed('orange', 0.3);
    expect(w.foam[2 * N + 2]).toBe(0);
    expect(w.foamKind[2 * N + 2]).toBe(0);
  });

  it('自然消退速度：同样起始泡沫，通用最快、爆炸盐最慢', () => {
    const after = (id) => {
      const w = new World(LEVELS[0]);
      w.setDetergent(id);
      w.foam.fill(0.8);
      w.foamKind.fill(DETERGENTS[id].foamKind);
      for (let k = 0; k < 180; k++) w.update(DT); // 3 秒
      return w.getStats().foamAvg;
    };
    const gen = after('general');
    const org = after('orange');
    const oxy = after('oxygen');
    expect(gen).toBeLessThan(org);
    expect(org).toBeLessThan(oxy);
    expect(oxy).toBeGreaterThan(0);
  });

  it('抽洗机去泡速度：通用最快、爆炸盐最慢', () => {
    const after = (id) => {
      const w = sprayed(id, 1.0);
      run(w, 'extract', 64, 64, 0.25);
      return w.getStats().foamAvg;
    };
    const gen = after('general');
    const org = after('orange');
    const oxy = after('oxygen');
    expect(gen).toBeLessThan(org);
    expect(org).toBeLessThan(oxy);
  });

  it('刷洗起泡也按清洁剂形态走：大力橙起泡比通用多', () => {
    const mk = (det) => {
      const w = new World(LEVELS[0]);
      w.setDetergent(det);
      w.wet.fill(0.6);
      w.sol.fill(0.5);
      w.loosen.fill(0.5);
      run(w, 'brush', 64, 64, 0.3);
      return w.getStats().foamAvg;
    };
    expect(mk('orange')).toBeGreaterThan(mk('general'));
  });

  it('泡沫消退完会把形态清回 0（不会留下脏形态）', () => {
    const w = new World(LEVELS[0]);
    w.setDetergent('general');
    w.foam.fill(0.004);
    w.foamKind.fill(1);
    for (let k = 0; k < 300; k++) w.update(DT);
    expect(w.getStats().foamAvg).toBe(0);
    expect(w.foamKind.every((v) => v === 0)).toBe(true);
  });

  it('reset 会清空泡沫形态网格', () => {
    const w = sprayed('oxygen');
    w.reset();
    expect(w.foamKind.length).toBe(N * N);
    expect(w.foamKind.every((v) => v === 0)).toBe(true);
  });
});

describe('泡沫随清洁度递减 + 湿度加成 (issue #10 追加)', () => {
  /** 把剩余污渍调成 D0 × (1 − ratio)，直接得到目标清洁度 */
  function cleanTo(w, ratio) {
    const left = (w.D0 * (1 - ratio)) / (N * N);
    w.dust.fill(left);
    w.stain.fill(0);
    w.susp.fill(0);
    w.mud.fill(0);
    w.refreshStats();
    return w.getStats().cleanRatio;
  }

  it('越干净的毯面喷雾起泡越少，清洁度 100% 时为 0', () => {
    const foamAt = (ratio) => {
      const w = new World(LEVELS[0]);
      w.setDetergent('orange');
      expect(cleanTo(w, ratio)).toBeCloseTo(ratio, 2);
      run(w, 'spray', 64, 64, 0.6);
      return w.getStats().foamAvg;
    };
    const f0 = foamAt(0.2);
    const f60 = foamAt(0.6);
    const f85 = foamAt(0.85);
    const f100 = foamAt(1);
    // 清洁度 ≤ P.foamCleanKnee(0.6) 时起泡基本不受影响（仅有极小的消退加速差异）
    expect(f60).toBeGreaterThan(f0 * 0.9);
    expect(f85).toBeLessThan(f60 * 0.6);
    expect(f100).toBeLessThan(f85);
    expect(f100).toBe(0);
  });

  it('刷洗起泡同样随清洁度递减', () => {
    const mk = (ratio) => {
      const w = new World(LEVELS[0]);
      w.setDetergent('orange');
      cleanTo(w, ratio);
      w.wet.fill(0.6);
      w.sol.fill(0.5);
      w.loosen.fill(0.5);
      run(w, 'brush', 64, 64, 0.3);
      return w.getStats().foamAvg;
    };
    expect(mk(0.9)).toBeLessThan(mk(0.3));
  });

  it('越接近洗干净，既有泡沫消退越快', () => {
    const after = (id, ratio) => {
      const w = new World(LEVELS[0]);
      w.setDetergent(id);
      w.foam.fill(0.8);
      w.foamKind.fill(DETERGENTS[id].foamKind);
      if (ratio > 0) cleanTo(w, ratio);
      for (let k = 0; k < 60; k++) w.update(DT); // 1 秒
      return w.getStats().foamAvg;
    };
    expect(after('general', 0.95)).toBeLessThan(after('general', 0));
    expect(after('orange', 0.95)).toBeLessThan(after('orange', 0));
    expect(after('oxygen', 0.95)).toBeLessThan(after('oxygen', 0));
  });

  it('同样喷洒时长下湿度：通用 > 爆炸盐 > 大力橙', () => {
    const wet = (id) => {
      const w = new World(LEVELS[0]);
      w.setDetergent(id);
      run(w, 'spray', 64, 64, 0.12);
      return w.getStats().wetAvg;
    };
    const gen = wet('general');
    const oxy = wet('oxygen');
    const org = wet('orange');
    expect(gen).toBeGreaterThan(oxy);
    expect(oxy).toBeGreaterThan(org);
  });
});
