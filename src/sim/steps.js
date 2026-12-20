/**
 * 步骤条定义（issue #2：支持按关卡覆盖）。
 *
 * 每个步骤用 `id` 决定判定逻辑（判定实现在 world.js 的 `_checkSteps` 里），
 * `label` / `tool` 决定 UI 展示。关卡可以用 `level.steps` 指定自己的步骤表。
 */
export const DEFAULT_STEPS = [
  { id: 'vacuum', label: '干吸除尘', tool: 'vacuum' },
  { id: 'spray', label: '预处理', tool: 'spray' },
  { id: 'brush', label: '刷洗去渍', tool: 'brush' },
  { id: 'extract', label: '抽洗污水', tool: 'extract' },
  { id: 'dry', label: '吹干梳理', tool: 'dryer' },
  { id: 'done', label: '验收', tool: null },
];

/** 汽车脚垫：高压冲洗 → 清洁剂 → 刷洗 → 二次高压冲洗 → 吹干 */
export const CAR_STEPS = [
  { id: 'rinse', label: '冲洗泥沙', tool: 'washer' },
  { id: 'spray', label: '清洁剂', tool: 'spray' },
  { id: 'brush', label: '刷洗', tool: 'brush' },
  { id: 'rinse2', label: '二次冲洗', tool: 'washer' },
  { id: 'dry', label: '吹干', tool: 'dryer' },
  { id: 'done', label: '验收', tool: null },
];

/** 取某关卡实际使用的步骤表 */
export function stepsForLevel(level) {
  if (level && Array.isArray(level.steps) && level.steps.length) {
    return level.steps.map((s) => ({ ...s }));
  }
  return DEFAULT_STEPS.map((s) => ({ ...s }));
}
