// 难度平衡工具：模拟一个"标准玩家"用固定速度走蛇形路线，看看每关各步骤要花多久。
// 用法：node scripts/balance.mjs [speed] [detergent] [--verbose]
//   （参数解析见 scripts/balanceArgs.mjs，单独抽出以便单测）
import { LEVELS, GRID } from '../src/sim/levels.js';
import { World } from '../src/sim/world.js';
import { toolRadius } from '../src/sim/tools.js';
import { parseBalanceArgs, balanceUsage } from './balanceArgs.mjs';

const N = GRID;
const DT = 1 / 60;

let opts;
try {
  opts = parseBalanceArgs(process.argv.slice(2));
} catch (err) {
  console.error(`❌ ${err.message}\n\n${balanceUsage()}`);
  process.exit(2);
}
const { speed: SPEED, detergent: DET, verbose } = opts;

function buildWaypoints(R) {
  const m = R * 0.9;
  const spacing = R * 1.1;
  const span = N - 2 * m;
  // 行数取整后**均匀铺开**，保证最后一行正好落在 N - m。
  // （旧写法用 y += spacing 累加，最后一行会停在 106.7，
  //   导致网格底部约 10 行扫不到——汽车脚垫的后排正好在那儿）
  const rows = Math.max(1, Math.round(span / spacing));
  const pts = [];
  let dir = 1;
  for (let i = 0; i < rows; i++) {
    const y = rows === 1 ? m : m + (i * span) / (rows - 1);
    pts.push(dir > 0 ? [m, y] : [N - m, y]);
    pts.push(dir > 0 ? [N - m, y] : [m, y]);
    dir *= -1;
  }
  return pts;
}

class Walker {
  constructor(R, speed) {
    this.speed = speed;
    this.waypoints = buildWaypoints(R);
    this.seg = 0;
    this.pos = [this.waypoints[0][0], this.waypoints[0][1]];
    this.prev = [...this.pos];
  }
  step(dt) {
    this.prev = [...this.pos];
    const target = this.waypoints[this.seg % this.waypoints.length];
    const dx = target[0] - this.pos[0];
    const dy = target[1] - this.pos[1];
    const dist = Math.hypot(dx, dy);
    const move = this.speed * dt;
    if (dist <= move) {
      this.pos = [target[0], target[1]];
      this.seg++;
    } else {
      this.pos = [this.pos[0] + (dx / dist) * move, this.pos[1] + (dy / dist) * move];
    }
    return this.pos;
  }
}

function runPhase(world, tool, speed, until, maxT = 900) {
  const R = toolRadius(tool);
  const walker = new Walker(R, speed);
  let t = 0;
  let frames = 0;
  while (t < maxT && !until(world)) {
    walker.step(DT);
    world.applyTool(tool, walker.prev[0], walker.prev[1], walker.pos[0], walker.pos[1], DT, { speed });
    world.update(DT);
    t += DT;
    frames++;
  }
  return { t, done: until(world), frames };
}

console.log(`sweep speed = ${SPEED} cells/s · detergent = ${DET}\n`);
console.log('level      | phase1 | phase2 | phase3 | phase4 | phase5 | total  | limit | clean% | dmg% | wet% | HP%');
for (const level of LEVELS) {
  const w = new World(level);
  w.setDetergent(DET);
  // 每个关卡的步骤表决定用哪件工具（汽车脚垫第一步是高压洗车机）
  const phases = w.steps.slice(0, 5).map((st, i) => ({
    label: st.tool,
    ...runPhase(w, st.tool, SPEED, (x) => x.stepDone[i]),
  }));
  const s = w.getStats();
  const total = phases.reduce((acc, p) => acc + p.t, 0);
  const fmt = (v) => v.toFixed(1).padStart(5) + 's';
  const cells = phases
    .map((p) => `${fmt(p.t)}${p.done ? ' ' : '!'}`)
    .join(' | ')
    .padEnd(phases.length * 11);
  console.log(
    `${level.id.padEnd(10)} | ${cells} | ${total.toFixed(0).padStart(5)}s | ${level.timeLimit}s | ${(s.cleanRatio * 100).toFixed(1).padStart(5)}% | ${(s.damageAvg * 100).toFixed(1)}% | ${(s.wetAvg * 100).toFixed(1)}% | ${(s.hpRatio * 100).toFixed(1)}%`
  );
  if (verbose) {
    console.log('   tools ', phases.map((p) => p.label).join(' → '));
    console.log('   steps ', w.stepDone, 'D0', w.D0.toFixed(1), 'mud', s.mud.toFixed(1));
  }
}
