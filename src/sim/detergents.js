/**
 * 三种清洁剂（issue #1）：
 * 清洁力越强 → 软化/剥离越快，但 HP 磨损越大。
 * power   : 清洁液浓度累积、刷洗剥离倍率
 * soften  : 污渍软化（loosen）倍率
 * wear    : HP 磨损倍率（再乘材质敏感度）
 *
 * 泡沫形态（issue #1 追加 / #10）：三种清洁剂喷出来的泡沫不一样
 *   foamKind 1 = 通用：大颗肥皂泡、透明、稀疏、消退快、最易冲净
 *   foamKind 2 = 大力橙：白色泡沫、量大、不透明、消退慢
 *   foamKind 3 = 爆炸盐：密集高密度小泡、不透明、消退最慢、最难洗
 * foamGain      : 喷雾产生泡沫的速率倍率（配合 world.js 的 P.sprayFoam）
 * foamBrush     : 刷洗起泡倍率（配合 P.brushFoam）
 * foamDecay     : 自然消退倍率（配合 P.foamDecay）
 * foamExtract   : 抽洗去泡倍率（配合 P.extractFoam）
 * foamColor     : 泡沫粒子颜色（0..1 RGB）
 *
 * 湿度加成（issue #10 追加）：
 * wetGain : 喷雾加湿倍率（配合 world.js 的 P.sprayWet），从多到少 通用 > 爆炸盐 > 大力橙
 */
export const DETERGENTS = {
  general: {
    id: 'general',
    name: '通用清洁剂',
    short: '通用',
    power: 1.0,
    soften: 1.0,
    wear: 0.5,
    color: '#5E8C9A',
    desc: '温和百搭，不伤毯',
    foamKind: 1,
    foamGain: 0.55,
    foamBrush: 0.8,
    foamDecay: 1.7,
    foamExtract: 1.6,
    foamColor: [0.86, 0.95, 1.0],
    wetGain: 1.3,
  },
  orange: {
    id: 'orange',
    name: '大力橙',
    short: '大力橙',
    power: 1.6,
    soften: 1.5,
    wear: 1.6,
    color: '#E08A2E',
    desc: '柑橘去油渍，磨损偏大',
    foamKind: 2,
    foamGain: 1.15,
    foamBrush: 1.35,
    foamDecay: 0.75,
    foamExtract: 0.85,
    foamColor: [1.0, 0.985, 0.94],
    wetGain: 1.0,
  },
  oxygen: {
    id: 'oxygen',
    name: '爆炸盐',
    short: '爆炸盐',
    power: 2.4,
    soften: 2.2,
    wear: 3.4,
    color: '#9CC6E6',
    desc: '强力去渍，老伤纤维',
    foamKind: 3,
    foamGain: 0.8,
    foamBrush: 1.0,
    foamDecay: 0.4,
    foamExtract: 0.55,
    foamColor: [0.94, 0.97, 1.0],
    wetGain: 1.15,
  },
};

export const DETERGENT_ORDER = ['general', 'orange', 'oxygen'];

/** 泡沫形态参数，按 foamKind 下标索引（0 = 无泡沫，回退到通用） */
export const FOAM_PHYS = [null, DETERGENTS.general, DETERGENTS.orange, DETERGENTS.oxygen];

// 热点循环（world.update / 抽洗）里按 foamKind 直接查表，避免每格函数调用
export const FOAM_DECAY_MUL = [1, DETERGENTS.general.foamDecay, DETERGENTS.orange.foamDecay, DETERGENTS.oxygen.foamDecay];
export const FOAM_EXTRACT_MUL = [1, DETERGENTS.general.foamExtract, DETERGENTS.orange.foamExtract, DETERGENTS.oxygen.foamExtract];

export function getDetergent(id) {
  return DETERGENTS[id] || DETERGENTS.general;
}

/** 按 foamKind 取泡沫物理参数；未知 kind 回退到通用 */
export function foamPhysForKind(kind) {
  return FOAM_PHYS[kind] || DETERGENTS.general;
}
