/** 5 件工具的定义（UI 元数据 + 作用半径，单位：网格格数） */
export const TOOL_ORDER = ['vacuum', 'spray', 'brush', 'extract', 'dryer'];

export const TOOLS = {
  vacuum: { id: 'vacuum', name: '吸尘器', short: '吸尘', desc: '干灰', obj: '先吸干灰尘', key: '1', radius: 8 },
  spray: { id: 'spray', name: '清洁喷雾', short: '喷雾', desc: '软化污渍', obj: '喷湿并软化污渍', key: '2', radius: 6 },
  brush: { id: 'brush', name: '刷子', short: '刷洗', desc: '起泡去渍', obj: '来回刷，把污渍刷起来', key: '3', radius: 7 },
  extract: { id: 'extract', name: '抽洗机', short: '抽洗', desc: '抽走污水', obj: '把泡沫和脏水抽走', key: '4', radius: 8 },
  dryer: { id: 'dryer', name: '吹梳机', short: '吹梳', desc: '吹干梳顺', obj: '吹干并梳理绒毛', key: '5', radius: 10 },
};

export function toolRadius(id) {
  return (TOOLS[id] || TOOLS.vacuum).radius;
}
