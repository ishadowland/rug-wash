/**
 * balance.mjs 的命令行参数解析（纯函数，可单测）。
 *
 * 用法：node scripts/balance.mjs [speed] [detergent] [--verbose]
 *   speed      扫描速度，网格格 / 秒，默认 70（必须是 > 0 的有限数）
 *   detergent  清洁剂 id，默认 general（general / orange / oxygen）
 *   --verbose  额外打印每关用的工具与步骤明细
 *
 * 开关与位置参数**分开**解析。
 * 旧写法直接取 argv[2]/argv[3]：`node scripts/balance.mjs --verbose 100`
 * 会把 '--verbose' 当速度（Number → NaN → 回落 70）、把 '100' 当清洁剂 id，
 * 于是「按 100 格/秒跑」被静默降级成 70，且清洁剂名不合法时被 setDetergent 悄悄忽略。
 */
import { DETERGENT_ORDER } from '../src/sim/detergents.js';

export const DEFAULT_SPEED = 70;
export const DEFAULT_DETERGENT = 'general';
export const KNOWN_FLAGS = ['verbose'];

/**
 * 解析命令行参数；参数非法时抛 Error（由调用方打印用法并以非 0 退出）。
 * @param {string[]} argv 通常是 process.argv.slice(2)
 * @returns {{speed: number, detergent: string, verbose: boolean}}
 */
export function parseBalanceArgs(argv = []) {
  const flags = [];
  const positionals = [];
  for (const arg of argv) {
    if (typeof arg !== 'string') throw new Error(`参数不是字符串：${String(arg)}`);
    if (arg.startsWith('--')) flags.push(arg.slice(2));
    else positionals.push(arg);
  }

  const unknown = flags.filter((f) => !KNOWN_FLAGS.includes(f));
  if (unknown.length > 0) {
    throw new Error(`未知参数：${unknown.map((f) => `--${f}`).join('、')}`);
  }
  if (positionals.length > 2) {
    throw new Error(`多余的位置参数：${positionals.slice(2).join('、')}`);
  }

  let speed = DEFAULT_SPEED;
  if (positionals.length > 0) {
    const raw = positionals[0];
    speed = Number(raw);
    if (!Number.isFinite(speed) || speed <= 0) {
      throw new Error(`速度必须是大于 0 的数字，收到：${raw}`);
    }
  }

  let detergent = DEFAULT_DETERGENT;
  if (positionals.length > 1) {
    const raw = positionals[1];
    if (!DETERGENT_ORDER.includes(raw)) {
      throw new Error(`清洁剂必须是 ${DETERGENT_ORDER.join(' / ')} 之一，收到：${raw}`);
    }
    detergent = raw;
  }

  return { speed, detergent, verbose: flags.includes('verbose') };
}

/** 用法说明（打印到 stderr） */
export function balanceUsage() {
  return [
    '用法：node scripts/balance.mjs [speed] [detergent] [--verbose]',
    '  speed      扫描速度，网格格 / 秒（默认 70，须 > 0）',
    `  detergent  清洁剂：${DETERGENT_ORDER.join(' / ')}（默认 ${DEFAULT_DETERGENT}）`,
    '  --verbose  额外打印每关用的工具与步骤明细',
  ].join('\n');
}
