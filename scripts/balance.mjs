// 难度平衡工具：模拟一个"标准玩家"用固定速度走蛇形路线，看看每关各步骤要花多久。
// 用法：node scripts/balance.mjs [sweepSpeed=70] [--verbose]
import { LEVELS, GRID } from '../src/sim/levels.js';
import { World } from '../src/sim/world.js';
import { toolRadius } from '../src/sim/tools.js';

const N = GRID;
const DT = 1 / 60;
const SPEED = Number(process.argv[2]) || 70; // 网格格 / 秒（约等于鼠标 300px/s）
const DET = process.argv[3] || 'general';

function buildWaypoints(R) {
  const m = R * 0.9;
  const spacing = R * 1.1;
  const pts = [];
  let dir = 1;
  for (let y = m; y <= N - m; y += spacing) {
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

const verbose = process.argv.includes('--verbose');
console.log(`sweep speed = ${SPEED} cells/s · detergent = ${DET}\n`);
console.log('level      | phase1 vac | phase2 spray | phase3 brush | phase4 extract | phase5 dry | total  | limit | clean% | dmg% | wet% | HP%');
for (const level of LEVELS) {
  const w = new World(level);
  w.setDetergent(DET);
  const p1 = runPhase(w, 'vacuum', SPEED, (x) => x.stepDone[0]);
  const p2 = runPhase(w, 'spray', SPEED, (x) => x.stepDone[1]);
  const p3 = runPhase(w, 'brush', SPEED, (x) => x.stepDone[2]);
  const p4 = runPhase(w, 'extract', SPEED, (x) => x.stepDone[3]);
  const p5 = runPhase(w, 'dryer', SPEED, (x) => x.stepDone[4]);
  const s = w.getStats();
  const total = p1.t + p2.t + p3.t + p4.t + p5.t;
  const fmt = (v) => v.toFixed(1).padStart(5) + 's';
  console.log(
    `${level.id.padEnd(10)} | ${fmt(p1.t)}${p1.done ? ' ' : '!'} | ${fmt(p2.t)}${p2.done ? ' ' : '!'}     | ${fmt(p3.t)}${p3.done ? ' ' : '!'}    | ${fmt(p4.t)}${p4.done ? ' ' : '!'}      | ${fmt(p5.t)}${p5.done ? ' ' : '!'}  | ${total.toFixed(0).padStart(5)}s | ${level.timeLimit}s | ${(s.cleanRatio * 100).toFixed(1).padStart(5)}% | ${(s.damageAvg * 100).toFixed(1)}% | ${(s.wetAvg * 100).toFixed(1)}% | ${(s.hpRatio * 100).toFixed(1)}%`
  );
  if (verbose) console.log('   steps', w.stepDone, 'D0', w.D0.toFixed(1));
}
