/**
 * 顶部 HUD 的四条仪表：洁净 / 损伤 / 湿度 / HP。
 *
 * - `hudMeters()` 是**纯函数**（不碰 DOM、不依赖 three，可直接单测）；
 * - `applyHud()` 负责把算好的数值写进 DOM。
 *
 * **issue #1 的缺陷修复**：HP 条在 `index.html` 里一直存在，
 * PRD §4.0「HUD 的 HP 条实时显示剩余 HP%」与 §8 验收标准「HUD 显示 HP」
 * 也都写了，但 `updateHud()` 从来没碰过 `#val-hp` / `#bar-hp`——
 * 也就是说玩家把 HP 磨到多低都看不见，只有结算页才看得到（那里有 HP 备注）。
 * 这次把四条仪表统一收进本模块，并补上 HP 的写入。
 *
 * 另外 HP 低于扣分阈值（`HP_PENALTY_START`，默认 70%）时给告警态，
 * 让「快开始扣满意度了」这件事在 HUD 上就能看出来，而不是结算时才知道。
 */
import { HP_PENALTY_START } from '../sim/scoring.js';

/** 0..1 → 0..100 的整数百分比（越界夹紧，非数字按 0 处理） */
function pct(v) {
  const n = Number.isFinite(v) ? v : 0;
  return Math.round(Math.max(0, Math.min(1, n)) * 100);
}

/**
 * 由 sim 层的统计量（`world.getStats()`）换算出 HUD 上要显示的数值。
 *
 * @param {{cleanRatio?:number, damageAvg?:number, wetAvg?:number, hpRatio?:number}} stats
 * @returns {{clean:number, damage:number, wet:number, hp:number, hpWarn:boolean}}
 */
export function hudMeters(stats) {
  const s = stats || {};
  // HP 缺失时按「完好」处理：不显示告警、不扣分（与计分层 `hpRatio = 1` 的默认一致）
  const hpRatio = Number.isFinite(s.hpRatio) ? s.hpRatio : 1;
  return {
    clean: pct(s.cleanRatio),
    damage: pct(s.damageAvg),
    wet: pct(s.wetAvg),
    hp: pct(hpRatio),
    hpWarn: hpRatio < HP_PENALTY_START,
  };
}

/**
 * 把仪表数值写进 DOM。`root` 缺省用 `document`（单测里可传假对象）。
 *
 * @param {{clean:number, damage:number, wet:number, hp:number, hpWarn:boolean}} meters
 * @param {{querySelector:(sel:string)=>any}} [root]
 */
export function applyHud(meters, root) {
  const doc = root || (typeof document !== 'undefined' ? document : null);
  if (!doc || !meters) return;
  const $ = (sel) => doc.querySelector(sel);

  const setText = (id, v) => {
    const el = $(`#${id}`);
    if (el) el.textContent = `${v}%`;
  };
  const setBar = (id, v) => {
    const el = $(`#${id}`);
    if (el) el.style.width = `${v}%`;
  };

  setText('val-clean', meters.clean);
  setText('val-damage', meters.damage);
  setText('val-wet', meters.wet);
  setText('val-hp', meters.hp);

  setBar('bar-clean', meters.clean);
  setBar('bar-damage', meters.damage);
  setBar('bar-wet', meters.wet);
  setBar('bar-hp', meters.hp);

  // HP 低于阈值 → 告警态（条变红 + 数字变红）
  const hpBar = $('#bar-hp');
  if (hpBar && hpBar.classList) hpBar.classList.toggle('warn', !!meters.hpWarn);
  const hpVal = $('#val-hp');
  if (hpVal && hpVal.classList) hpVal.classList.toggle('warn', !!meters.hpWarn);
}
