/**
 * 计分公式（与 docs/PRD.md §5 一致，改这里必须同步改文档）。
 *
 * 任务分 T = round(1000 × 清除率)
 * 满意度 S = round(100 × (1 − 剩余率) × (1 − 损坏率))
 * 损坏率 K = 0.65 × 纤维损伤度 + 0.35 × 潮湿残留度
 * 纤维损伤度 I = min(1, 平均纤维损伤 / 0.30)
 * 最终得分 = round(0.60 × T + 0.40 × (S × 10))
 */
export function clamp01(v) {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

export const FIBER_DAMAGE_SCALE = 0.30;
export const STAR_THRESHOLDS = [900, 780, 600];
export const TITLES = [
  { min: 950, title: '洗毯宗师' },
  { min: 850, title: '地毯护理师' },
  { min: 700, title: '清洁达人' },
  { min: 500, title: '海绵新手' },
  { min: -1, title: '再练练手' },
];

/** HP 剩余率阈值：低于 70% 开始扣满意度分，扣到 0 时封顶 40 分（issue #1） */
export const HP_PENALTY_START = 0.7;
export const HP_PENALTY_MAX = 40;

export function hpPenalty(hpRatio) {
  const ratio = hpRatio == null ? 1 : clamp01(hpRatio);
  return Math.round(HP_PENALTY_MAX * clamp01((HP_PENALTY_START - ratio) / HP_PENALTY_START));
}

export function computeSatisfaction({ remainingRatio, damageAvg, wetAvg, hpRatio = 1 }) {
  const R = clamp01(remainingRatio);
  const I = Math.min(1, Math.max(0, damageAvg || 0) / FIBER_DAMAGE_SCALE);
  const M = clamp01(wetAvg);
  const K = 0.65 * I + 0.35 * M;
  const base = Math.round(100 * (1 - R) * (1 - K));
  const penalty = hpPenalty(hpRatio);
  const S = Math.max(0, Math.min(100, base - penalty));
  return {
    R,
    I,
    M,
    K,
    hpRatio: hpRatio == null ? 1 : clamp01(hpRatio),
    hpPenalty: penalty,
    satisfaction: S,
  };
}

export function titleFor(finalScore) {
  for (const t of TITLES) if (finalScore >= t.min) return t.title;
  return TITLES[TITLES.length - 1].title;
}

export function starsFor(finalScore) {
  if (finalScore >= STAR_THRESHOLDS[0]) return 3;
  if (finalScore >= STAR_THRESHOLDS[1]) return 2;
  if (finalScore >= STAR_THRESHOLDS[2]) return 1;
  return 0;
}

export function computeScore({ D0, D, damageAvg, wetAvg, grams = 0, hpRatio = 1 }) {
  const remainingRatio = D0 > 0 ? clamp01(D / D0) : 0;
  const cleared = D0 > 0 ? clamp01(1 - D / D0) : 0;
  const taskScore = Math.round(1000 * cleared);
  const sat = computeSatisfaction({ remainingRatio, damageAvg, wetAvg, hpRatio });
  const finalScore = Math.round(0.6 * taskScore + 0.4 * (sat.satisfaction * 10));
  const stars = starsFor(finalScore);
  const title = titleFor(finalScore);
  const totalGrams = grams;
  const clearedGrams = grams * cleared;
  return {
    remainingRatio,
    cleared,
    taskScore,
    satisfaction: sat.satisfaction,
    hpPenalty: sat.hpPenalty,
    hpRatio: sat.hpRatio,
    breakdown: sat,
    finalScore,
    stars,
    title,
    totalGrams,
    clearedGrams,
  };
}

/** 结算评语（按最终分与损伤）*/
export function commentFor({ finalScore, damageAvg, wetAvg, remainingRatio }) {
  if (finalScore >= 950) return '像新买的一样，连绒毛都服服帖帖。';
  if (finalScore >= 850) return damageAvg > 0.12 ? '洗得很干净，就是刷得有点狠。' : '干净、蓬松，手艺没得说。';
  if (finalScore >= 700) return wetAvg > 0.25 ? '挺干净——就是还有点潮，记得吹干。' : '已经很不错了，再细心一点就是满分。';
  if (finalScore >= 500) return remainingRatio > 0.4 ? '还有几块脏的地方没刷到哦。' : '完成得不错，下次试试按步骤来。';
  return '别灰心，先干吸、再喷剂、刷完记得抽洗。';
}
