/**
 * 结算分享海报：把一局的成绩画成一张可分享的长图（带游戏链接二维码）。
 *
 * 全部程序化绘制（Canvas 2D），不引用任何外部图片——
 * 毯子的前后对比图直接复用游戏里的缩略图渲染（`renderCarpetPreview`）。
 *
 * 尺寸 1080×1440（3:4），小红书 / 抖音 / TikTok / 微信朋友圈都吃这个比例。
 */
import { renderCarpetPreview } from './textures.js';
import { encodeQR, drawQR } from './qrcode.js';

/** 游戏的线上地址（二维码里扫的就是它） */
export const GAME_URL = 'https://sanfine.art/weegames/';

export const POSTER_SIZE = { w: 1080, h: 1440 };

const C = {
  bg: '#F6F1E8',
  card: '#FFFDF8',
  ink: '#3B2F2A',
  muted: '#7A6A5F',
  primary: '#C96F4A',
  primaryDark: '#B15A38',
  gold: '#E8B54D',
  green: '#3F5B4A',
  line: 'rgba(59,47,42,0.12)',
};

const FONT_SANS = '-apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", sans-serif';
const FONT_SERIF = '"Songti SC", "Noto Serif SC", Georgia, serif';

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function fillRoundRect(ctx, x, y, w, h, r, color) {
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

/** 把源画布等比裁剪进目标矩形（cover） */
function drawCover(ctx, src, x, y, w, h, radius = 0) {
  const sw = src.width;
  const sh = src.height;
  const scale = Math.max(w / sw, h / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.save();
  if (radius > 0) {
    roundRect(ctx, x, y, w, h, radius);
    ctx.clip();
  }
  ctx.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

function text(ctx, str, x, y, opts = {}) {
  ctx.save();
  ctx.font = opts.font || `600 32px ${FONT_SANS}`;
  ctx.fillStyle = opts.color || C.ink;
  ctx.textAlign = opts.align || 'left';
  ctx.textBaseline = opts.baseline || 'alphabetic';
  if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
  ctx.fillText(str, x, y);
  ctx.restore();
}

/** 画一排星星 */
function drawStars(ctx, stars, x, y, size, gap) {
  ctx.save();
  ctx.font = `${size}px ${FONT_SANS}`;
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < stars ? C.gold : 'rgba(59,47,42,0.16)';
    ctx.fillText('★', x + i * (size + gap), y);
  }
  ctx.restore();
}

/**
 * 生成分享海报。
 *
 * @param {object} o
 *   level  关卡定义
 *   world  清洁后的世界状态（可为 null → 只画「清洁前」）
 *   score  computeScore 的结果
 *   url    二维码指向的地址，默认 GAME_URL
 *   canvas 目标画布（不传就新建一个）
 * @returns {HTMLCanvasElement}
 */
export function buildSharePoster({ level, world, score, url = GAME_URL, canvas = null }) {
  const W = POSTER_SIZE.w;
  const H = POSTER_SIZE.h;
  const c = canvas || document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // ── 背景 ──────────────────────────────────────────────
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.24, 40, W * 0.5, H * 0.24, W * 0.9);
  glow.addColorStop(0, 'rgba(201,111,74,0.16)');
  glow.addColorStop(1, 'rgba(201,111,74,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  // 几个泡泡做点缀
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = C.primary;
  for (const [bx, by, br] of [
    [92, 520, 26],
    [1000, 430, 18],
    [962, 1180, 30],
    [120, 1210, 16],
    [70, 780, 12],
  ]) {
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // ── 顶部色带 ──────────────────────────────────────────
  const headH = 176;
  const head = ctx.createLinearGradient(0, 0, W, headH);
  head.addColorStop(0, C.primary);
  head.addColorStop(1, C.primaryDark);
  ctx.fillStyle = head;
  ctx.fillRect(0, 0, W, headH);
  text(ctx, '洗地毯 · Rug Wash', 64, 82, { font: `800 52px ${FONT_SANS}`, color: '#FFFFFF' });
  text(ctx, `${level.name} · 验收完成`, 64, 130, { font: `500 28px ${FONT_SANS}`, color: 'rgba(255,255,255,0.88)' });
  // 右上角总分徽章
  fillRoundRect(ctx, W - 250, 44, 186, 88, 26, 'rgba(255,255,255,0.18)');
  text(ctx, '得分', W - 207, 80, { font: `600 24px ${FONT_SANS}`, color: 'rgba(255,255,255,0.85)' });
  text(ctx, String(score.finalScore), W - 207, 120, { font: `800 46px ${FONT_SANS}`, color: '#FFFFFF' });

  // ── 主图：清洁后（带「清洁前」小图叠在左下角） ──────────
  const heroX = 72;
  const heroY = 216;
  const heroW = W - heroX * 2;
  const heroH = 620;
  const afterCanvas = document.createElement('canvas');
  afterCanvas.width = heroW;
  afterCanvas.height = heroH;
  renderCarpetPreview(afterCanvas, level, world);
  ctx.save();
  ctx.shadowColor = 'rgba(59,47,42,0.18)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  fillRoundRect(ctx, heroX, heroY, heroW, heroH, 28, C.card);
  ctx.restore();
  drawCover(ctx, afterCanvas, heroX, heroY, heroW, heroH, 28);

  // 清洁前的小图
  const beforeW = 300;
  const beforeH = Math.round((beforeW * heroH) / heroW);
  const beforeCanvas = document.createElement('canvas');
  beforeCanvas.width = beforeW;
  beforeCanvas.height = beforeH;
  renderCarpetPreview(beforeCanvas, level, null);
  const bx = heroX + 26;
  const by = heroY + heroH - beforeH - 26;
  ctx.save();
  ctx.shadowColor = 'rgba(59,47,42,0.26)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  fillRoundRect(ctx, bx - 6, by - 6, beforeW + 12, beforeH + 12, 18, C.card);
  ctx.restore();
  drawCover(ctx, beforeCanvas, bx, by, beforeW, beforeH, 14);
  fillRoundRect(ctx, bx + 10, by + beforeH - 46, 78, 32, 16, 'rgba(59,47,42,0.62)');
  text(ctx, '清洁前', bx + 49, by + beforeH - 24, {
    font: `600 20px ${FONT_SANS}`,
    color: '#FFFFFF',
    align: 'center',
    baseline: 'middle',
  });

  // ── 成绩块 ────────────────────────────────────────────
  let y = heroY + heroH + 58;
  drawStars(ctx, score.stars, heroX + 6, y, 46, 12);
  text(ctx, score.title, heroX + 190, y + 8, { font: `700 34px ${FONT_SERIF}`, color: C.primaryDark });
  y += 74;
  text(ctx, '最终得分', heroX + 6, y, { font: `600 24px ${FONT_SANS}`, color: C.muted });
  text(ctx, String(score.finalScore), heroX + 150, y + 6, { font: `800 52px ${FONT_SANS}`, color: C.ink });
  text(ctx, '/ 1000', heroX + 150 + String(score.finalScore).length * 30 + 16, y + 4, {
    font: `500 24px ${FONT_SANS}`,
    color: C.muted,
  });
  y += 56;

  // 三个数据格
  const cells = [
    ['任务分', String(score.taskScore)],
    ['满意度', String(score.satisfaction)],
    ['清洁率', `${Math.round(score.cleared * 100)}%`],
  ];
  const cellW = (heroW - 24) / 3;
  cells.forEach(([k, v], i) => {
    const cx = heroX + i * (cellW + 12);
    fillRoundRect(ctx, cx, y, cellW, 92, 18, C.card);
    text(ctx, k, cx + cellW / 2, y + 34, { font: `500 22px ${FONT_SANS}`, color: C.muted, align: 'center' });
    text(ctx, v, cx + cellW / 2, y + 72, { font: `800 34px ${FONT_SANS}`, color: C.ink, align: 'center' });
  });

  // ── 底部：二维码 + 引导 ────────────────────────────────
  const footY = H - 268;
  fillRoundRect(ctx, heroX, footY, heroW, 204, 24, C.card);
  const qrSize = 156;
  const qrX = heroX + 22;
  const qrY = footY + 24;
  const qr = encodeQR(url, { ecc: 'M' });
  // 静默区必须 ≥ 4 个模块，不然很多扫码器扫不出来
  drawQR(ctx, qr, qrX, qrY, qrSize, { dark: C.ink, light: '#FFFFFF', quiet: 4 });
  text(ctx, '扫码来玩《洗地毯》', qrX + qrSize + 34, qrY + 56, {
    font: `800 32px ${FONT_SANS}`,
    color: C.ink,
  });
  text(ctx, '一盆温水，一把刷子', qrX + qrSize + 34, qrY + 98, {
    font: `500 24px ${FONT_SANS}`,
    color: C.muted,
  });
  text(ctx, url, qrX + qrSize + 34, qrY + 140, { font: `500 22px ${FONT_SANS}`, color: C.primary });
  text(ctx, '把脏地毯洗干净的解压小游戏', heroX + heroW - 16, footY + 172, {
    font: `500 20px ${FONT_SANS}`,
    color: C.muted,
    align: 'right',
  });

  return c;
}

/**
 * 分享文案（带话题标签）。
 * @param {{levelName:string, finalScore:number, stars:number, title:string}} score
 */
export function shareCaption(score, url = GAME_URL) {
  const stars = '★'.repeat(score.stars) + '☆'.repeat(Math.max(0, 3 - score.stars));
  return [
    `《洗地毯 Rug Wash》——${score.levelName}，我拿了 ${score.finalScore} 分（${stars}）！${score.title}`,
    `🧽 按真实流程来：干吸 → 喷清洁剂 → 刷洗 → 抽洗 → 吹干梳理。`,
    `扫码或点链接来挑战：${url}`,
    `#解压游戏 #治愈系 #解压 #洗地毯 #dirtycleaning #satisfying`,
  ].join('\n');
}

/**
 * 各平台怎么发（客户端没法直接代发，只能给用户最短路径）。
 * @param {string} platform xhs / douyin / tiktok / wechat
 */
export function shareHint(platform) {
  switch (platform) {
    case 'xhs':
      return '小红书：点「+」→ 写笔记 → 从相册选刚保存的图 → 粘贴文案 → 带上话题。';
    case 'douyin':
      return '抖音：点底部「+」→ 相册 → 选这张图 → 粘贴文案 → 发布图文。';
    case 'tiktok':
      return 'TikTok：点 + → Upload → Photo → 选这张图 → 粘贴文案 → 发布。';
    case 'wechat':
      return '微信：长按上面的图片保存（或点「保存图片」）→ 打开微信选图发给朋友 / 朋友圈。';
    default:
      return '手机上会弹出系统分享面板，可以直接选小红书 / 抖音 / 微信；电脑请保存图片后手动发布。';
  }
}
