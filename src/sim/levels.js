/**
 * 关卡定义。数值以本文件为准，改数值需同步 docs/PRD.md §3。
 * 坐标系：网格 GRID × GRID（128），x 向右，y 向下（对应地毯纹理的 uv）。
 */
export const GRID = 128;

export const LEVELS = [
  {
    id: 'entrance',
    name: '玄关除尘',
    tagline: '门垫上的土，都是回家的脚印带来的。',
    style: 'sisal',
    material: 'sisal',
    hp: 90,
    dirtLabel: '轻度',
    stars: 1,
    dirtLevel: 1,
    timeLimit: 300,
    grams: 8,
    size: { w: 1.6, h: 1.0 },
  },
  {
    id: 'living',
    name: '客厅日常',
    tagline: '茶、光和走来走去的日子，都落在这块毯子上。',
    style: 'herringbone',
    material: 'wool',
    hp: 110,
    dirtLabel: '轻度+',
    stars: 2,
    dirtLevel: 2,
    timeLimit: 360,
    grams: 12,
    size: { w: 1.8, h: 1.2 },
  },
  {
    id: 'tea',
    name: '下午茶渍',
    tagline: '打翻的那杯果汁，还留着那天下午的证据。',
    style: 'retrogeo',
    material: 'blend',
    hp: 100,
    dirtLabel: '中度',
    stars: 2,
    dirtLevel: 3,
    timeLimit: 420,
    grams: 16,
    size: { w: 2.0, h: 1.4 },
  },
  {
    id: 'pet',
    name: '宠物乐园',
    tagline: '毛孩子把泥爪印，都盖在了最显眼的地方。',
    style: 'shag',
    material: 'shag',
    hp: 120,
    dirtLabel: '重度',
    stars: 3,
    dirtLevel: 4,
    timeLimit: 480,
    grams: 20,
    size: { w: 2.0, h: 1.4 },
  },
  {
    id: 'persian',
    name: '波斯国宝',
    tagline: '传家的老毯，值得一次最仔细的清洗。',
    style: 'persian',
    material: 'oldwool',
    hp: 80,
    dirtLabel: '重度',
    stars: 3,
    dirtLevel: 4,
    timeLimit: 540,
    grams: 24,
    size: { w: 2.2, h: 1.5 },
  },
  {
    id: 'whole',
    name: '全屋大扫除',
    tagline: '搬家前的最后一战：整张毯子，一尘不染。',
    style: 'bigwool',
    material: 'heavywool',
    hp: 140,
    dirtLabel: '极重',
    stars: 4,
    dirtLevel: 5,
    timeLimit: 600,
    grams: 30,
    size: { w: 2.6, h: 1.8 },
  },
];

export function getLevel(id) {
  return LEVELS.find((l) => l.id === id) || null;
}

export function nextLevelId(id) {
  const i = LEVELS.findIndex((l) => l.id === id);
  if (i < 0) return LEVELS[0].id;
  return LEVELS[(i + 1) % LEVELS.length].id;
}
