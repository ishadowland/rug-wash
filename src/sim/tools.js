/** 工具的定义（UI 元数据 + 作用半径，单位：网格格数） */
export const TOOL_ORDER = ['vacuum', 'spray', 'brush', 'extract', 'dryer'];

/**
 * 高压洗车机是第 6 件工具（issue #2），只在需要冲泥沙的关卡里出现
 * （见 levels.js 的 `tools` 字段），所以不放进默认 TOOL_ORDER。
 */
export const CAR_TOOL_ORDER = ['vacuum', 'spray', 'brush', 'extract', 'dryer', 'washer'];

export const TOOLS = {
  vacuum: { id: 'vacuum', name: '吸尘器', short: '吸尘', desc: '干灰', obj: '先吸干灰尘', key: '1', radius: 8 },
  spray: { id: 'spray', name: '清洁喷雾', short: '喷雾', desc: '软化污渍', obj: '喷湿并软化污渍', key: '2', radius: 6 },
  brush: { id: 'brush', name: '刷子', short: '刷洗', desc: '起泡去渍', obj: '来回刷，把污渍刷起来', key: '3', radius: 7 },
  extract: { id: 'extract', name: '抽洗机', short: '抽洗', desc: '抽走污水', obj: '把泡沫和脏水抽走', key: '4', radius: 8 },
  dryer: { id: 'dryer', name: '吹梳机', short: '吹梳', desc: '吹干梳顺', obj: '吹干并梳理绒毛', key: '5', radius: 10 },
  washer: {
    id: 'washer',
    name: '高压洗车机',
    short: '洗车',
    desc: '冲泥沙',
    obj: '高压水柱把泥沙冲散，再用抽洗机抽走',
    key: '6',
    radius: 11,
  },
};

export function toolRadius(id) {
  return (TOOLS[id] || TOOLS.vacuum).radius;
}

/** 取某关卡可用的工具顺序（关卡可用 `tools` 覆盖） */
export function toolsForLevel(level) {
  if (level && Array.isArray(level.tools) && level.tools.length) return level.tools.slice();
  return TOOL_ORDER.slice();
}
