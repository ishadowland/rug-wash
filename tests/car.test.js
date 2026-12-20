import { describe, it, expect } from 'vitest';
import { World, P } from '../src/sim/world.js';
import { LEVELS, GRID } from '../src/sim/levels.js';
import { getLevel } from '../src/sim/levels.js';
import { getMaterial, materialSensitivity } from '../src/sim/materials.js';
import { cellInMat, cellInMats, matOutline, matRegions, matWorldRect, matLocalToGrid } from '../src/sim/mats.js';
import { matOutlineShape, applyMatUVs } from '../src/render/carpet.js';
import * as THREE from 'three';
import { DEFAULT_STEPS, CAR_STEPS, stepsForLevel } from '../src/sim/steps.js';
import { toolRadius } from '../src/sim/tools.js';
import { VOICES } from '../src/audio/audio.js';
import { buildDirt } from '../src/sim/dirt.js';

const N = GRID;
const car = getLevel('car');

function runTool(world, tool, x, y, secs = 1, speed = 120) {
  const steps = Math.round(secs * 60);
  for (let k = 0; k < steps; k++) {
    world.applyTool(tool, x, y, x, y, 1 / 60, { speed });
    world.update(1 / 60);
  }
}

function findCell(world, pred) {
  for (let i = 0; i < N * N; i++) {
    if (pred(i)) return { i, x: (i % N) + 0.5, y: Math.floor(i / N) + 0.5 };
  }
  return null;
}

describe('car level definition', () => {
  it('exists with three mats, six tools and its own step list', () => {
    expect(car).toBeTruthy();
    expect(car.mats.length).toBe(3);
    expect(car.tools.length).toBe(6);
    expect(car.tools[5]).toBe('washer');
    expect(car.steps.map((s) => s.id)).toEqual(['rinse', 'spray', 'brush', 'rinse2', 'dry', 'done']);
    expect(car.steps.map((s) => s.tool)).toEqual(['washer', 'spray', 'brush', 'washer', 'dryer', null]);
    expect(car.steps[0].tool).toBe('washer');
    expect(stepsForLevel(car)).toEqual(CAR_STEPS);
  });

  it('other levels keep the default steps', () => {
    for (const l of LEVELS) {
      if (l.id === 'car') continue;
      expect(stepsForLevel(l)).toEqual(DEFAULT_STEPS);
    }
  });

  it('mat regions do not overlap and stay inside the grid', () => {
    const mats = matRegions(car);
    for (const m of mats) {
      expect(m.gx0).toBeGreaterThanOrEqual(0);
      expect(m.gy0).toBeGreaterThanOrEqual(0);
      expect(m.gx1).toBeLessThanOrEqual(N);
      expect(m.gy1).toBeLessThanOrEqual(N);
      expect(m.w).toBeGreaterThan(0);
      expect(m.h).toBeGreaterThan(0);
    }
    for (let a = 0; a < mats.length; a++) {
      for (let b = a + 1; b < mats.length; b++) {
        const A = mats[a];
        const B = mats[b];
        const overlap = A.gx0 < B.gx1 && B.gx0 < A.gx1 && A.gy0 < B.gy1 && B.gy0 < A.gy1;
        expect(overlap).toBe(false);
      }
    }
  });

  it('the rear mat is one continuous piece, the front row is two', () => {
    const mats = matRegions(car);
    const rear = mats.find((m) => m.id === 'rear');
    const fronts = mats.filter((m) => m.id !== 'rear');
    expect(fronts.length).toBe(2);
    // 后排是一整块：宽度接近前排两块之和
    expect(rear.w).toBeGreaterThan(fronts[0].w * 1.6);
    // 前排两块左右对称（到网格中心的距离相同）
    const center = N / 2;
    const dLeft = center - (fronts[0].gx0 + fronts[0].gx1) / 2;
    const dRight = (fronts[1].gx0 + fronts[1].gx1) / 2 - center;
    expect(Math.abs(dLeft - dRight)).toBeLessThan(3);
  });
});

describe('car level: mud', () => {
  it('starts with solid mud on the mats and none in the gaps', () => {
    const w = new World(car);
    expect(w.mud0Total).toBeGreaterThan(1000);
    let inGap = 0;
    let onMat = 0;
    for (let gy = 0; gy < N; gy++) {
      for (let gx = 0; gx < N; gx++) {
        const i = gy * N + gx;
        if (w.mud[i] <= 0) continue;
        if (cellInMats(car, gx, gy)) onMat++;
        else inGap++;
      }
    }
    expect(onMat).toBeGreaterThan(0);
    expect(inGap).toBe(0);
  });

  it('mud counts towards the remaining dirt (so it lowers the clean ratio)', () => {
    const w = new World(car);
    const s = w.getStats();
    expect(s.mud).toBeCloseTo(w.mud0Total, 2);
    expect(s.D).toBeCloseTo(s.dust + s.stain + s.susp + s.mud, 2);
    expect(s.cleanRatio).toBeCloseTo(0, 5);
  });

  it('the vacuum cannot pick up solid mud', () => {
    const w = new World(car);
    const c = findCell(w, (i) => w.mud[i] > 0.4 && w.wet[i] === 0);
    expect(c).toBeTruthy();
    const before = w.mud[c.i];
    runTool(w, 'vacuum', c.x, c.y, 1);
    expect(w.mud[c.i]).toBeCloseTo(before, 6);
  });

  it('the brush cannot remove solid mud either', () => {
    const w = new World(car);
    const c = findCell(w, (i) => w.mud[i] > 0.4);
    w.wet.fill(0.6);
    w.sol.fill(0.5);
    w.loosen.fill(0.6);
    const before = w.mud[c.i];
    runTool(w, 'brush', c.x, c.y, 1);
    expect(w.mud[c.i]).toBeCloseTo(before, 6);
  });

  it('the pressure washer breaks mud up and pushes part of it off the mat as runoff', () => {
    const w = new World(car);
    const c = findCell(w, (i) => w.mud[i] > 0.4);
    const mud0 = w.mud[c.i];
    const D0 = w.getStats().D;
    runTool(w, 'washer', c.x, c.y, 1);
    expect(w.mud[c.i]).toBeLessThan(mud0 * 0.6);
    expect(w.susp[c.i]).toBeGreaterThan(0);
    expect(w.mudWashed).toBeGreaterThan(0);
    // 一部分泥水直接被冲下脚垫：污渍总量真实下降、清洁度上升
    expect(w.runoff).toBeGreaterThan(0);
    expect(w.getStats().D).toBeLessThan(D0);
    expect(w.getStats().cleanRatio).toBeGreaterThan(0);
  });

  it('the pressure washer flushes away suspended muddy water (second rinse)', () => {
    const w = new World(car);
    const c = findCell(w, (i) => w.mud[i] > 0.4);
    runTool(w, 'washer', c.x, c.y, 0.6);
    const susp0 = w.susp[c.i];
    expect(susp0).toBeGreaterThan(0);
    const runoff0 = w.runoff;
    runTool(w, 'washer', c.x, c.y, 0.8);
    expect(w.susp[c.i]).toBeLessThan(susp0 * 0.5);
    expect(w.runoff).toBeGreaterThan(runoff0);
  });

  it('the pressure washer sprays much more water than the spray bottle', () => {
    const a = new World(car);
    const b = new World(car);
    const c = { x: 64, y: 64 };
    runTool(a, 'spray', c.x, c.y, 1);
    runTool(b, 'washer', c.x, c.y, 1);
    expect(b.waterAdded).toBeGreaterThan(a.waterAdded * 2);
  });

  it('the pressure washer barely wears the carpet', () => {
    const w = new World(car);
    const c = findCell(w, (i) => w.mud[i] > 0.4);
    const before = w.wear[c.i];
    runTool(w, 'washer', c.x, c.y, 1);
    expect(w.wear[c.i] - before).toBeLessThan(P.wearSpray * 2);
  });

  it('the extracted mud water is removed by the extractor', () => {
    const w = new World(car);
    const c = findCell(w, (i) => w.mud[i] > 0.4);
    runTool(w, 'washer', c.x, c.y, 0.6);
    const susp0 = w.susp[c.i];
    expect(susp0).toBeGreaterThan(0);
    runTool(w, 'extract', c.x, c.y, 0.6);
    expect(w.susp[c.i]).toBeLessThan(susp0);
    expect(w.extractedDirt).toBeGreaterThan(0);
  });
});

describe('car level: steps', () => {
  it('starts on the rinse step and not on vacuum', () => {
    const w = new World(car);
    expect(w.steps[0].id).toBe('rinse');
    expect(w.currentStep()).toBe(0);
    expect(w.stepDone[0]).toBe(false);
  });

  it('the rinse step completes once the mud is washed away', () => {
    const w = new World(car);
    w.mud.fill(0);
    w.refreshStats();
    expect(w.stepDone[0]).toBe(true);
    expect(w.currentStep()).toBe(1);
  });

  it('step 4 (second rinse) needs mud cleared, susp low and washer used', () => {
    const w = new World(car);
    w.mud.fill(0.1);
    w.refreshStats();
    expect(w.stepDone[3]).toBe(false);
    w.mud.fill(0);
    w.susp.fill(0);
    w.waterAdded = 0;
    w.runoff = 0;
    w.mudWashed = 0;
    w.refreshStats();
    expect(w.stepDone[3]).toBe(false);
    w.waterAdded = 1;
    w.refreshStats();
    expect(w.stepDone[3]).toBe(true);
  });

  it('the rinse step stays open while mud remains', () => {
    const w = new World(car);
    w.mud.fill(0.9);
    w.refreshStats();
    expect(w.stepDone[0]).toBe(false);
  });

  it('levels without mud use the vacuum rule for the first step', () => {
    const w = new World(LEVELS[0]);
    expect(w.mud0Total).toBe(0);
    expect(w.steps[0].id).toBe('vacuum');
    w.refreshStats();
    // 没吸过 → 第 1 步还没完成
    expect(w.stepDone[0]).toBe(false);
    // 吸干净了 → 完成
    w.vacuumed = w.dust0Total;
    w.refreshStats();
    expect(w.stepDone[0]).toBe(true);
  });
});

describe('car level: material', () => {
  it('PET has a high HP and hates strong detergents', () => {
    const m = getMaterial('pet');
    expect(m.hp).toBeGreaterThan(150);
    expect(car.hp).toBe(m.hp);
    // 通用清洁剂几乎无损
    expect(materialSensitivity('pet', 'general')).toBeLessThan(0.6);
    // 强力清洁剂代价极高
    expect(materialSensitivity('pet', 'oxygen')).toBeGreaterThan(3);
    expect(materialSensitivity('pet', 'orange')).toBeGreaterThan(2);
  });

  it('the washer does not wear the carpet regardless of the detergent', () => {
    const w = new World(car);
    w.setDetergent('oxygen');
    const c = findCell(w, (i) => w.mud[i] > 0.4);
    const before = w.wear[c.i];
    runTool(w, 'washer', c.x, c.y, 1);
    expect(w.wear[c.i] - before).toBeLessThan(P.wearSpray * 2);
  });
});

describe('car level: full playthrough', () => {
  it('can be cleaned end-to-end within the time limit', () => {
    // 蛇形路径：与 scripts/balance.mjs 一致（含完整覆盖修正）
    const N2 = N;
    const DT = 1 / 60;
    const SPEED = 70;
    function buildWaypoints(R) {
      const m = R * 0.9;
      const spacing = R * 1.1;
      const span = N2 - 2 * m;
      const rows = Math.max(1, Math.round(span / spacing));
      const pts = [];
      let dir = 1;
      for (let i = 0; i < rows; i++) {
        const y = rows === 1 ? m : m + (i * span) / (rows - 1);
        pts.push(dir > 0 ? [m, y] : [N2 - m, y]);
        pts.push(dir > 0 ? [N2 - m, y] : [m, y]);
        dir *= -1;
      }
      return pts;
    }
    class Walker {
      constructor(R, speed) {
        this.speed = speed;
        this.waypoints = buildWaypoints(R);
        this.seg = 0;
        this.pos = [...this.waypoints[0]];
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
          this.pos = [...target];
          this.seg++;
        } else {
          this.pos = [this.pos[0] + (dx / dist) * move, this.pos[1] + (dy / dist) * move];
        }
        return this.pos;
      }
    }
    function runPhase(world, tool, until, maxT = 900) {
      const R = toolRadius(tool);
      const walker = new Walker(R, SPEED);
      let t = 0;
      while (t < maxT && !until(world)) {
        walker.step(DT);
        world.applyTool(tool, walker.prev[0], walker.prev[1], walker.pos[0], walker.pos[1], DT, { speed: SPEED });
        world.update(DT);
        t += DT;
      }
      return { t, done: until(world) };
    }

    const w = new World(car);
    const phases = w.steps.slice(0, 5).map((st, i) => ({
      tool: st.tool,
      ...runPhase(w, st.tool, (x) => x.stepDone[i]),
    }));
    expect(phases.map((p) => p.done)).toEqual([true, true, true, true, true]);
    const total = phases.reduce((acc, p) => acc + p.t, 0);
    expect(total).toBeLessThan(car.timeLimit);
  }, 20000); // 端到端模拟本身要跑 ~1–4s，默认 5s 超时在 CI 慢机上会偶发超时（PR #11 加）
});

describe('高压洗车机的音色（issue #2，衔接 issue #5 的 VOICES 多层拟真格式）', () => {
  it('washer 有一组独立的多层音色：水柱高频 + 泵机低频 + 喷嘴脉动', () => {
    const v = VOICES.washer;
    expect(v).toBeTruthy();
    expect(v.label).toBe('高压洗车机');
    // 与其它工具同一标准：多层叠加，不是单一白噪
    expect(v.noise.length).toBeGreaterThanOrEqual(2);
    expect(v.osc.length).toBeGreaterThanOrEqual(1);
    expect(v.noise.length + v.osc.length).toBeGreaterThanOrEqual(3);
    // 水柱是明亮的高频层
    const water = v.noise.find((l) => l.filter && l.filter.freq >= 2000);
    expect(water).toBeTruthy();
    // 泵机是低频
    expect(v.osc[0].freq).toBeLessThan(100);
    // 引擎侧「音轨层数 = 配方层数」的一致性由 tests/audio.test.js 的通用循环覆盖
  });
});

describe('car level: 脚垫外形（参考实物商品）', () => {
  const mats = matRegions(car);
  const frontL = mats.find((m) => m.id === 'front-left');
  const frontR = mats.find((m) => m.id === 'front-right');
  const rear = mats.find((m) => m.id === 'rear');

  /** 水平线 y=t 与多边形相交处的 x 范围（多边形顶点稀疏，要按边求交） */
  function spanAt(outline, t) {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i];
      const b = outline[(i + 1) % outline.length];
      if (a.y === b.y) continue;
      if (a.y > t === b.y > t) continue;
      const x = a.x + ((b.x - a.x) * (t - a.y)) / (b.y - a.y);
      min = Math.min(min, x);
      max = Math.max(max, x);
    }
    return { min, max, width: max > min ? max - min : 0 };
  }

  const widthAt = (outline, t) => spanAt(outline, t).width;

  it('三块垫子都有外形多边形', () => {
    for (const m of mats) {
      const o = matOutline(m);
      expect(o).toBeTruthy();
      expect(o.length).toBeGreaterThan(20);
      for (const p of o) {
        expect(p.x).toBeGreaterThanOrEqual(-0.01);
        expect(p.x).toBeLessThanOrEqual(1.01);
        expect(p.y).toBeGreaterThanOrEqual(-0.01);
        expect(p.y).toBeLessThanOrEqual(1.01);
      }
    }
  });

  it('前排：脚跟端宽、脚尖端窄（实物 37.3cm → 29.4cm，顶宽约 0.78）', () => {
    const o = matOutline(frontL);
    const heel = widthAt(o, 0.04);
    const toe = widthAt(o, 0.96);
    expect(heel).toBeGreaterThan(0.8);
    expect(toe / heel).toBeGreaterThan(0.6);
    expect(toe / heel).toBeLessThan(0.88);
  });

  it('前排左右两块互为镜像', () => {
    const a = matOutline(frontL);
    const b = matOutline(frontR);
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) {
      expect(b[i].x).toBeCloseTo(1 - a[i].x, 6);
      expect(b[i].y).toBeCloseTo(a[i].y, 6);
    }
  });

  it('前排内侧靠踏板一端有让位缺口', () => {
    // 驾驶位：内侧是 x 接近 1 的一侧；缺口处该侧的横向边界要明显内收
    const o = matOutline(frontL);
    const edgeAt = (t) => spanAt(o, t).max;
    expect(edgeAt(0.76)).toBeLessThan(edgeAt(0.5) - 0.05);
    expect(edgeAt(0.76)).toBeLessThan(edgeAt(0.98) - 0.05);
  });

  it('后排一整块：四角大圆角，接近矩形', () => {
    const o = matOutline(rear);
    const xs = o.map((p) => p.x);
    const ys = o.map((p) => p.y);
    expect(Math.min(...xs)).toBeCloseTo(0, 3);
    expect(Math.max(...xs)).toBeCloseTo(1, 3);
    expect(Math.min(...ys)).toBeCloseTo(0, 3);
    expect(Math.max(...ys)).toBeCloseTo(1, 3);
    // 圆角：角上不该有顶点（顶点被切掉了）
    const corner = o.filter((p) => p.x < 0.02 && p.y < 0.02);
    expect(corner.length).toBe(0);
  });

  it('外形之外的格子不算在垫子上（泥沙不会长到车厢地板上）', () => {
    // 前排垫子的「脚尖端外侧角」矩形区内、外侧那格应当不在垫子上
    const gx = frontL.gx0 + 1;
    const gy = frontL.gy1 - 2;
    expect(cellInMat(frontL, gx, gy)).toBe(false);
    expect(cellInMats(car, gx, gy)).toBe(false);
    // 脚跟端内侧那格应当在垫子上
    expect(cellInMat(frontL, frontL.gx1 - 2, frontL.gy0 + 2)).toBe(true);
  });

  it('泥沙只长在垫子外形之内', () => {
    const d = buildDirt(car);
    for (let gy = 0; gy < N; gy++) {
      for (let gx = 0; gx < N; gx++) {
        const v = d.mud[gy * N + gx];
        if (v <= 0) continue;
        expect(cellInMats(car, gx, gy)).toBe(true);
      }
    }
  });
});

describe('car level: 3D 建模与贴图 UV 的方向契约（issue #2 反馈回归）', () => {
  const mats = matRegions(car);
  const frontL = mats.find((m) => m.id === 'front-left');

  it('3D 轮廓：脚跟端（t=0）在靠相机的一侧，与泥沙判定 / 印花同向', () => {
    const rect = matWorldRect(car, frontL);
    const outline = matOutline(frontL);
    const shape = matOutlineShape(rect, frontL, 0);
    const pts = shape.getPoints(1);
    // 每个多边形顶点都要在 3D 轮廓里找到同一个位置的点：
    // 局部 y+ 是远离相机的一侧 → t=0（脚跟端）必须落在 -h/2（近相机），
    // t=1（脚尖端）落在 +h/2。反了的话让位缺口会跑到脚跟那头。
    for (const p of outline) {
      const ex = (p.x - 0.5) * rect.w;
      const ey = (p.y - 0.5) * rect.h;
      const hit = pts.some((q) => Math.abs(q.x - ex) < 1e-6 && Math.abs(q.y - ey) < 1e-6);
      expect(hit).toBe(true);
    }
    expect(Math.min(...pts.map((p) => p.y))).toBeCloseTo(-rect.h / 2, 3);
    expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(rect.h / 2, 3);
  });

  it('印花 UV 是垫子局部坐标，状态 UV 是网格坐标（两套不能混用）', () => {
    const rect = matWorldRect(car, frontL);
    const geo = new THREE.PlaneGeometry(rect.w, rect.h, 2, 2);
    applyMatUVs(geo, rect, frontL, N);
    const pos = geo.attributes.position;
    const print = geo.attributes.aPrintUv;
    const grid = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const u = (pos.getX(i) + rect.w / 2) / rect.w;
      const v = (pos.getY(i) + rect.h / 2) / rect.h;
      // 印花：垫子局部 0..1（贴图画布就是这块垫子）
      expect(print.getX(i)).toBeCloseTo(u, 5);
      expect(print.getY(i)).toBeCloseTo(v, 5);
      // 状态纹理：这块垫子在 128×128 网格里的子区域
      expect(grid.getX(i)).toBeCloseTo((frontL.gx0 + u * frontL.w) / N, 5);
      expect(grid.getY(i)).toBeCloseTo((frontL.gy0 + v * frontL.h) / N, 5);
    }
  });

  it('脚垫局部坐标 → 网格坐标：t=0 对应 gy0（靠相机的一侧）', () => {
    const a = matLocalToGrid(frontL, 0.5, 0);
    const b = matLocalToGrid(frontL, 0.5, 1);
    expect(a.gy).toBeCloseTo(frontL.gy0, 6);
    expect(b.gy).toBeCloseTo(frontL.gy1, 6);
    expect(a.gx).toBeCloseTo(frontL.gx0 + 0.5 * frontL.w, 6);
  });
});
