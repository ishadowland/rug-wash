import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hudMeters, applyHud } from '../src/render/hud.js';
import { HP_PENALTY_START } from '../src/sim/scoring.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const readRepo = (rel) => readFileSync(`${root}${rel}`, 'utf8');

/** 假的 DOM：只实现 applyHud 用到的 querySelector / textContent / style / classList */
function fakeDom(ids) {
  const els = {};
  for (const id of ids) {
    els[id] = {
      id,
      textContent: '',
      style: {},
      _classes: new Set(),
      classList: {
        toggle(name, on) {
          if (on) this.owner._classes.add(name);
          else this.owner._classes.delete(name);
        },
        contains(name) {
          return this.owner._classes.has(name);
        },
        owner: null,
      },
    };
    els[id].classList.owner = els[id];
  }
  return {
    els,
    querySelector(sel) {
      const id = sel.replace('#', '');
      return els[id] || null;
    },
  };
}

const ALL_IDS = [
  'val-clean', 'val-damage', 'val-wet', 'val-hp',
  'bar-clean', 'bar-damage', 'bar-wet', 'bar-hp',
];

describe('HUD 仪表（issue #1：HP 条此前从未被写入）', () => {
  it('HP 条会被真实写入（回归：index.html 有 #bar-hp / #val-hp，但此前无代码写它们）', () => {
    const dom = fakeDom(ALL_IDS);
    applyHud(hudMeters({ cleanRatio: 0.5, damageAvg: 0.1, wetAvg: 0.2, hpRatio: 0.42 }), dom);
    expect(dom.els['val-hp'].textContent).toBe('42%');
    expect(dom.els['bar-hp'].style.width).toBe('42%');
  });

  it('HP 满格时条满、文字 100%，不告警', () => {
    const dom = fakeDom(ALL_IDS);
    const m = hudMeters({ cleanRatio: 0, damageAvg: 0, wetAvg: 0, hpRatio: 1 });
    expect(m.hp).toBe(100);
    expect(m.hpWarn).toBe(false);
    applyHud(m, dom);
    expect(dom.els['val-hp'].textContent).toBe('100%');
    expect(dom.els['bar-hp'].style.width).toBe('100%');
    expect(dom.els['bar-hp'].classList.contains('warn')).toBe(false);
  });

  it('HP 低于阈值 → 告警态（条与数字都变红）', () => {
    const dom = fakeDom(ALL_IDS);
    const m = hudMeters({ hpRatio: HP_PENALTY_START - 0.01 });
    expect(m.hpWarn).toBe(true);
    applyHud(m, dom);
    expect(dom.els['bar-hp'].classList.contains('warn')).toBe(true);
    expect(dom.els['val-hp'].classList.contains('warn')).toBe(true);
  });

  it('HP 恰好等于阈值 → 不告警（扣分从「低于」开始）', () => {
    const m = hudMeters({ hpRatio: HP_PENALTY_START });
    expect(m.hpWarn).toBe(false);
  });

  it('HP 从高到低：告警态会被撤销（不会卡在红色）', () => {
    const dom = fakeDom(ALL_IDS);
    applyHud(hudMeters({ hpRatio: 0.5 }), dom);
    expect(dom.els['bar-hp'].classList.contains('warn')).toBe(true);
    applyHud(hudMeters({ hpRatio: 0.95 }), dom);
    expect(dom.els['bar-hp'].classList.contains('warn')).toBe(false);
    expect(dom.els['val-hp'].textContent).toBe('95%');
  });

  it('HP 缺失时按完好处理（100%、不告警）', () => {
    const m = hudMeters({ cleanRatio: 0.3 });
    expect(m.hp).toBe(100);
    expect(m.hpWarn).toBe(false);
  });

  it('HP 被夹在 0..100（不会显示负数或超过 100）', () => {
    expect(hudMeters({ hpRatio: -0.5 }).hp).toBe(0);
    expect(hudMeters({ hpRatio: 1.8 }).hp).toBe(100);
  });

  it('其余三条仪表的数值与之前一致（不回归）', () => {
    const dom = fakeDom(ALL_IDS);
    applyHud(hudMeters({ cleanRatio: 0.86, damageAvg: 0.012, wetAvg: 0.119, hpRatio: 1 }), dom);
    expect(dom.els['val-clean'].textContent).toBe('86%');
    expect(dom.els['val-damage'].textContent).toBe('1%');
    expect(dom.els['val-wet'].textContent).toBe('12%');
    expect(dom.els['bar-clean'].style.width).toBe('86%');
    expect(dom.els['bar-damage'].style.width).toBe('1%');
    expect(dom.els['bar-wet'].style.width).toBe('12%');
  });

  it('缺失某个 DOM 元素时不抛异常（容错）', () => {
    const dom = fakeDom(['val-hp']); // 只有一半的元素
    expect(() => applyHud(hudMeters({ hpRatio: 0.5 }), dom)).not.toThrow();
    expect(dom.els['val-hp'].textContent).toBe('50%');
  });

  it('没有 stats 时不抛异常', () => {
    expect(() => hudMeters(undefined)).not.toThrow();
    expect(() => hudMeters(null)).not.toThrow();
  });
});

/**
 * 契约测试：防止「HTML 里画了 HUD 元素，却没有任何代码写它」这类缺陷再次发生。
 *
 * 本轮修的正是这个 bug——`#bar-hp` / `#val-hp` 在 index.html 里存在了很久，
 * PRD §4.0 / §8 也都写着「HUD 显示 HP」，但 src/ 下没有任何一处引用过它们，
 * 于是 HP 条永远是初始的 100%。这里把 index.html 里所有 HUD 仪表元素
 * 与 src/ 下的引用做一次交叉核对。
 */
describe('HUD 契约：index.html 里的仪表元素都必须有代码写它们', () => {
  const html = readRepo('index.html');
  const sources = ['src/main.js', 'src/render/hud.js'].map(readRepo).join('\n');

  const METER_IDS = [
    'val-clean', 'val-damage', 'val-wet', 'val-hp',
    'bar-clean', 'bar-damage', 'bar-wet', 'bar-hp',
  ];

  it('index.html 里确实有这 8 个仪表元素', () => {
    for (const id of METER_IDS) {
      expect(html).toContain(`id="${id}"`);
    }
  });

  it('每个仪表元素在 src/ 下都有引用（不能是「画了但没人写」）', () => {
    // applyHud 里用模板串拼 id（`#${id}`），所以这里按「id 字面量是否出现」来核对，
    // 而不是按 `#id` 前缀——后者会漏掉模板串写法。
    const orphan = METER_IDS.filter((id) => !sources.includes(id));
    expect(orphan).toEqual([]);
  });

  it('updateHud 走 applyHud（不再散落各处直接写 DOM）', () => {
    expect(sources).toContain('applyHud(hudMeters(');
  });
});
