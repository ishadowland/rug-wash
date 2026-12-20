/**
 * 三种清洁剂（issue #1）：
 * 清洁力越强 → 软化/剥离越快，但 HP 磨损越大。
 * power   : 清洁液浓度累积、刷洗剥离倍率
 * soften  : 污渍软化（loosen）倍率
 * wear    : HP 磨损倍率（再乘材质敏感度）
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
  },
};

export const DETERGENT_ORDER = ['general', 'orange', 'oxygen'];

export function getDetergent(id) {
  return DETERGENTS[id] || DETERGENTS.general;
}
