import { describe, it, expect } from 'vitest';
import { DETERGENTS, DETERGENT_ORDER, getDetergent } from '../src/sim/detergents.js';
import { MATERIALS, getMaterial, materialSensitivity } from '../src/sim/materials.js';
import { LEVELS } from '../src/sim/levels.js';
import { World } from '../src/sim/world.js';
import { computeScore, computeSatisfaction, hpPenalty } from '../src/sim/scoring.js';

const DT = 1 / 60;

function run(world, tool, x, y, secs, speed = 100) {
  const steps = Math.round(secs * 60);
  for (let k = 0; k < steps; k++) {
    world.applyTool(tool, x, y, x, y, DT, { speed });
    world.update(DT);
  }
}

describe('detergents', () => {
  it('has 3 detergents with ascending power and wear', () => {
    expect(DETERGENT_ORDER.length).toBe(3);
    const list = DETERGENT_ORDER.map((id) => DETERGENTS[id]);
    for (const d of list) {
      expect(d.name).toBeTruthy();
      expect(d.short).toBeTruthy();
      expect(d.power).toBeGreaterThan(0);
      expect(d.wear).toBeGreaterThan(0);
      expect(d.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
    expect(list[0].power).toBeLessThan(list[1].power);
    expect(list[1].power).toBeLessThan(list[2].power);
    expect(list[0].wear).toBeLessThan(list[1].wear);
    expect(list[1].wear).toBeLessThan(list[2].wear);
  });

  it('getDetergent falls back to general', () => {
    expect(getDetergent('nope').id).toBe('general');
    expect(getDetergent('oxygen').id).toBe('oxygen');
  });

  it('每种清洁剂都有湿度加成 wetGain，且 通用 > 爆炸盐 > 大力橙 (issue #10)', () => {
    for (const id of DETERGENT_ORDER) {
      expect(DETERGENTS[id].wetGain).toBeGreaterThan(0);
    }
    expect(DETERGENTS.general.wetGain).toBeGreaterThan(DETERGENTS.oxygen.wetGain);
    expect(DETERGENTS.oxygen.wetGain).toBeGreaterThan(DETERGENTS.orange.wetGain);
  });
});

describe('materials & HP data', () => {
  it('every level declares a known material and matching hp', () => {
    for (const l of LEVELS) {
      expect(MATERIALS[l.material]).toBeTruthy();
      expect(l.hp).toBe(MATERIALS[l.material].hp);
    }
  });

  it('every material has a positive sensitivity for all detergents', () => {
    for (const m of Object.values(MATERIALS)) {
      for (const id of DETERGENT_ORDER) {
        expect(m.sensitivity[id]).toBeGreaterThan(0);
        expect(materialSensitivity(m.id, id)).toBe(m.sensitivity[id]);
      }
    }
    expect(getMaterial('nope').id).toBe('wool');
  });
});

describe('World HP wear', () => {
  it('initialises HP from the level material', () => {
    const w = new World(LEVELS[0]);
    const s = w.getStats();
    expect(w.hp0).toBe(LEVELS[0].hp);
    expect(s.hp).toBe(w.hp0);
    expect(s.hpRatio).toBe(1);
    expect(s.wearSum).toBe(0);
  });

  it('spraying wears HP and lowers hpRatio', () => {
    const w = new World(LEVELS[0]);
    run(w, 'spray', 64, 64, 0.5);
    const s = w.getStats();
    expect(s.wearSum).toBeGreaterThan(0);
    expect(s.hp).toBeLessThan(w.hp0);
    expect(s.hpRatio).toBeLessThan(1);
    expect(s.hpRatio).toBeGreaterThan(0);
  });

  it('stronger detergent wears HP faster for the same spray', () => {
    const a = new World(LEVELS[0]);
    a.setDetergent('general');
    run(a, 'spray', 64, 64, 0.5);
    const b = new World(LEVELS[0]);
    b.setDetergent('oxygen');
    run(b, 'spray', 64, 64, 0.5);
    expect(b.getStats().wearSum).toBeGreaterThan(a.getStats().wearSum * 2);
  });

  it('stronger detergent also wears more while brushing', () => {
    const mk = (det) => {
      const w = new World(LEVELS[0]);
      w.setDetergent(det);
      w.wet.fill(0.6);
      w.sol.fill(0.5);
      w.loosen.fill(0.5);
      run(w, 'brush', 64, 64, 0.4);
      return w.getStats().wearSum;
    };
    expect(mk('oxygen')).toBeGreaterThan(mk('general'));
  });

  it('over-scrubbing an already clean area adds extra HP wear', () => {
    const clean = new World(LEVELS[0]);
    clean.dust.fill(0);
    clean.stain.fill(0);
    clean.susp.fill(0);
    clean.wet.fill(0.5);
    run(clean, 'brush', 64, 64, 0.4);

    const dirty = new World(LEVELS[0]);
    dirty.dust.fill(0.3);
    dirty.wet.fill(0.5);
    run(dirty, 'brush', 64, 64, 0.4);

    expect(clean.getStats().wearSum).toBeGreaterThan(dirty.getStats().wearSum);
  });

  it('setDetergent ignores unknown ids', () => {
    const w = new World(LEVELS[0]);
    w.setDetergent('orange');
    w.setDetergent('does-not-exist');
    expect(w.detergent).toBe('orange');
  });
});

describe('HP penalty in satisfaction', () => {
  it('hpPenalty starts below 70% and caps at 40', () => {
    expect(hpPenalty(1)).toBe(0);
    expect(hpPenalty(0.7)).toBe(0);
    expect(hpPenalty(0.35)).toBe(20);
    expect(hpPenalty(0)).toBe(40);
    expect(hpPenalty(null)).toBe(0);
    expect(hpPenalty(undefined)).toBe(0);
  });

  it('satisfaction subtracts the HP penalty', () => {
    const full = computeSatisfaction({ remainingRatio: 0, damageAvg: 0, wetAvg: 0 });
    expect(full.satisfaction).toBe(100);
    expect(full.hpPenalty).toBe(0);
    const hurt = computeSatisfaction({ remainingRatio: 0, damageAvg: 0, wetAvg: 0, hpRatio: 0.3 });
    expect(hurt.hpPenalty).toBe(23);
    expect(hurt.satisfaction).toBe(77);
    const wrecked = computeSatisfaction({ remainingRatio: 0, damageAvg: 0, wetAvg: 0, hpRatio: 0 });
    expect(wrecked.satisfaction).toBe(60);
    // 已经 0 分时不出现负数
    const dirty = computeSatisfaction({ remainingRatio: 1, damageAvg: 0, wetAvg: 0, hpRatio: 0 });
    expect(dirty.satisfaction).toBe(0);
  });

  it('computeScore passes hpRatio through and stays compatible without it', () => {
    const none = computeScore({ D0: 100, D: 0, damageAvg: 0, wetAvg: 0 });
    expect(none.finalScore).toBe(1000);
    expect(none.hpPenalty).toBe(0);
    const hurt = computeScore({ D0: 100, D: 0, damageAvg: 0, wetAvg: 0, hpRatio: 0.3 });
    expect(hurt.satisfaction).toBe(77);
    expect(hurt.finalScore).toBe(Math.round(0.6 * 1000 + 0.4 * 770));
  });
});
