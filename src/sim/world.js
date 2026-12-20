/**
 * 污渍/水的网格模拟（纯逻辑，无 three 依赖，可单测）。
 *
 * 每个格子 0..1 的状态：
 *   dust   干灰尘（吸尘器在干燥时可吸；被刷子打湿后可搅成悬浮污渍）
 *   stain  顽固污渍（要先被清洁液泡软 loosen，再刷成悬浮污渍）
 *   susp   悬浮污渍（在泡沫/水里，抽洗机抽走；干了会重新落回毯面变成 stain）
 *   wet    湿度
 *   foam   泡沫
 *   sol    清洁液
 *   loosen 污渍软化度
 *   damage 纤维损伤
 *   fluff  绒毛蓬松度（纯视觉，不进分数）
 *   mud    固态泥沙（issue #2；只有高压水柱能冲散，冲散后变成 susp）
 */
import { GRID } from './levels.js';
import { buildDirt } from './dirt.js';
import { toolRadius } from './tools.js';
import { DETERGENTS, FOAM_DECAY_MUL, FOAM_EXTRACT_MUL } from './detergents.js';
import { getMaterial } from './materials.js';
import { stepsForLevel } from './steps.js';

const N = GRID;
const CELLS = N * N;

/** 可调参数（改完跑 `npm test` 与 scripts/balance.mjs 看难度） */
export const P = {
  vacuumRate: 3.4, // 吸尘速率（1/s）
  sprayWet: 2.4,
  spraySol: 1.8,
  brushLift: 3.0, // 顽固污渍 → 悬浮
  brushDust: 1.6, // 干灰 → 悬浮
  brushFoam: 0.55,
  sprayFoam: 1.3, // 喷雾产生泡沫的速率（再乘清洁剂 foamGain，issue #1/#10）
  brushDamageDry: 0.09, // 干刷损伤
  brushDamageOver: 0.05, // 干净了还刷
  brushFluff: 0.18,
  extractSusp: 3.0,
  extractStain: 0.45,
  extractFoam: 2.8,
  extractWet: 1.1,
  extractWetFloor: 0.3, // 抽洗后留下的"潮湿"下限，彻底干要靠吹梳机
  dryWet: 1.2,
  dryFluff: 0.7,
  evap: 0.0008, // 自然蒸发（很慢，否则一局没结束就干透回落了）
  foamDecay: 0.02,
  // 泡沫随清洁度递减（issue #10 追加）：清洁度 ≤ foamCleanKnee 时起泡不受影响，
  // 之后线性降到 100% 时为 0；既有泡沫的消退再乘 (1 + cleanRatio × foamCleanDecay)
  foamCleanKnee: 0.6,
  foamCleanDecay: 1.4,
  loosenRate: 0.6,
  // 步骤判定阈值
  step1VacuumFrac: 0.88,
  step2SolCoverage: 0.7,
  step2SolLevel: 0.35,
  step3StainRemain: 0.45,
  step4SuspFrac: 0.015,
  step4FoamAvg: 0.03,
  step4ExtractFrac: 0.25,
  step5WetAvg: 0.12,
  // HP / 清洁剂磨损（issue #1）
  wearSpray: 0.00026, // HP 磨损/格·秒（再乘清洁剂 wear × 材质敏感度）
  wearBrush: 0.00026,
  wearOver: 0.0036, // 已干净还继续猛刷（over-scrub）的额外 HP 磨损
  // 高压洗车机（issue #2，反馈改造：冲掉一部分泥沙 + 冲走悬浮泥水）
  washWet: 7.2, // 喷水量（喷雾的 3 倍）
  washMud: 2.4, // 泥沙冲散/冲走速率（1/s）
  washRunoff: 0.4, // 被冲动的泥沙中随泥水流下脚垫的比例（直接从剩余污渍扣除）
  washSusp: 3.5, // 已悬浮泥水被二次水柱冲下脚垫的速率（1/s）
  washWear: 0.00012, // 水对纤维几乎无损
  step1MudFrac: 0.35, // 第一次高压冲洗：泥沙剩余 ≤ 初始 35% 即算完成
  carFinalMudFrac: 0.02, // 二次冲洗：泥沙剩余 ≤ 初始泥沙的 2%
  carFinalSuspFrac: 0.02, // 二次冲洗：悬浮污渍 ≤ 初始总污渍的 2%
};

export const STEP_DEFS = [
  { id: 'vacuum', label: '干吸除尘', tool: 'vacuum' },
  { id: 'spray', label: '预处理', tool: 'spray' },
  { id: 'brush', label: '刷洗去渍', tool: 'brush' },
  { id: 'extract', label: '抽洗污水', tool: 'extract' },
  { id: 'dry', label: '吹干梳理', tool: 'dryer' },
  { id: 'done', label: '验收', tool: null },
];

export class World {
  constructor(level) {
    this.level = level;
    this.reset();
  }

  reset() {
    this.dust = new Float32Array(CELLS);
    this.stain = new Float32Array(CELLS);
    this.susp = new Float32Array(CELLS);
    this.wet = new Float32Array(CELLS);
    this.foam = new Float32Array(CELLS);
    this.foamKind = new Uint8Array(CELLS); // 泡沫形态（issue #1/#10）：0 无 / 1 通用 / 2 大力橙 / 3 爆炸盐
    this.sol = new Float32Array(CELLS);
    this.loosen = new Float32Array(CELLS);
    this.damage = new Float32Array(CELLS);
    this.fluff = new Float32Array(CELLS).fill(0.78);
    this.wear = new Float32Array(CELLS);
    this.mud = new Float32Array(CELLS);
    this.detergent = 'general';
    this.det = DETERGENTS.general;
    this._foamGenMul = 1; // 起泡速率随清洁度的系数（issue #10 追加）
    this._foamDecayClean = 1; // 既有泡沫消退随清洁度的加速系数
    this.material = getMaterial(this.level.material);
    this.hp0 = Number.isFinite(this.level.hp) ? this.level.hp : this.material.hp;
    this.steps = stepsForLevel(this.level);

    const { dust, stain, mud } = buildDirt(this.level);
    this.dust.set(dust);
    this.stain.set(stain);
    this.mud.set(mud);
    this.dust0 = dust.slice();
    this.stain0 = stain.slice();
    this.mud0 = mud.slice();

    this.dust0Total = sum(this.dust);
    this.stain0Total = sum(this.stain);
    this.mud0Total = sum(this.mud);
    this.D0 = this.dust0Total + this.stain0Total + this.mud0Total;

    this.vacuumed = 0; // 累计吸走的干灰
    this.waterAdded = 0; // 累计喷出的水（格）
    this.waterExtracted = 0; // 累计抽走的水（格）
    this.extractedDirt = 0;
    this.mudWashed = 0; // 累计被高压水柱冲动的泥沙
    this.runoff = 0; // 随泥水流下脚垫、直接离开毯面的污渍（已计入清洁度）
    this.brushAgitation = 1;
    this.time = 0;
    this.stepDone = [false, false, false, false, false];
    this.events = [];
    this._evtCooldown = {};
    this._stepAccum = 0;
    this._s = null;
    this.refreshStats();
  }

  /** 供外部查询的汇总统计（全量重算，16k 格，开销可忽略） */
  getStats() {
    let dust = 0;
    let stain = 0;
    let susp = 0;
    let wet = 0;
    let foam = 0;
    let damage = 0;
    let fluff = 0;
    let wear = 0;
    let mud = 0;
    for (let i = 0; i < CELLS; i++) {
      dust += this.dust[i];
      stain += this.stain[i];
      susp += this.susp[i];
      wet += this.wet[i];
      foam += this.foam[i];
      damage += this.damage[i];
      fluff += this.fluff[i];
      wear += this.wear[i];
      mud += this.mud[i];
    }
    const hp = Math.max(0, this.hp0 - wear);
    // 泥沙也算「还在毯子上的脏东西」（issue #2）
    const D = dust + stain + susp + mud;
    return {
      wearSum: wear,
      hp,
      hpRatio: this.hp0 > 0 ? clamp(hp / this.hp0, 0, 1) : 1,
      dust,
      stain,
      susp,
      mud,
      runoff: this.runoff,
      D,
      cleanRatio: this.D0 > 0 ? clamp(1 - D / this.D0, 0, 1) : 0,
      wetAvg: wet / CELLS,
      foamAvg: foam / CELLS,
      damageAvg: damage / CELLS,
      fluffAvg: fluff / CELLS,
    };
  }

  /** 切换清洁剂（general / orange / oxygen） */
  setDetergent(id) {
    if (DETERGENTS[id]) {
      this.detergent = id;
      this.det = DETERGENTS[id];
    }
  }

  /** 当前清洁剂在当前材质上的 HP 敏感度 */
  _sens() {
    const m = this.material;
    const v = m && m.sensitivity ? m.sensitivity[this.detergent] : 1;
    return Number.isFinite(v) ? v : 1;
  }

  refreshStats() {
    const s = this.getStats();
    this._s = s;
    this._stepAccum = 0;
    // 清洁度越接近 100%：起泡越少、既有泡沫消退越快（issue #10 追加）
    const cr = s.cleanRatio;
    this._foamGenMul = clamp((1 - cr) / (1 - P.foamCleanKnee), 0, 1);
    this._foamDecayClean = 1 + P.foamCleanDecay * cr;
    this._checkSteps();
    return s;
  }

  _checkSteps() {
    const s = this._s || this.getStats();
    const done = this.stepDone;
    const steps = this.steps;
    const idAt = (k) => (steps[k] ? steps[k].id : null);

    // 步骤 1：默认「干吸除尘」，汽车脚垫是「冲洗泥沙」
    if (!done[0]) {
      if (idAt(0) === 'rinse') {
        if (this.mud0Total <= 0 || s.mud <= P.step1MudFrac * this.mud0Total) done[0] = true;
      } else if (this.dust0Total <= 0) {
        done[0] = true;
      } else if (
        // 吸干净了（吸尘器累计，或干灰已被刷洗/抽走）——避免先喷水/先刷导致永远卡在第 1 步
        this.vacuumed >= P.step1VacuumFrac * this.dust0Total ||
        s.dust <= (1 - P.step1VacuumFrac) * this.dust0Total
      ) {
        done[0] = true;
      }
    }

    // 步骤 2：预处理 / 清洁剂覆盖
    if (!done[1]) {
      const withMud = this.mud0Total > 0;
      let tot = 0;
      let cov = 0;
      for (let i = 0; i < CELLS; i++) {
        const target = this.stain0[i] > 0.08 || (withMud && this.mud0[i] > 0.08);
        if (target) {
          tot++;
          if (this.sol[i] >= P.step2SolLevel) cov++;
        }
      }
      if (tot === 0) done[1] = true;
      else if (cov / tot >= P.step2SolCoverage) done[1] = true;
    }

    // 步骤 3：刷洗去渍
    if (!done[2] && (this.stain0Total <= 0 || s.stain <= P.step3StainRemain * this.stain0Total)) {
      done[2] = true;
    }

    // 步骤 4：抽洗污水（默认）/ 二次高压冲洗（汽车脚垫）
    if (!done[3]) {
      if (idAt(3) === 'rinse2') {
        const mudOk = this.mud0Total <= 0 || s.mud <= P.carFinalMudFrac * this.mud0Total;
        const suspOk = s.susp <= P.carFinalSuspFrac * this.D0;
        const washed = this.waterAdded > 0 || this.runoff > 0 || this.mudWashed > 0;
        if (mudOk && suspOk && washed) done[3] = true;
      } else if (s.susp <= P.step4SuspFrac * this.D0 && s.foamAvg <= P.step4FoamAvg && this.waterExtracted > 0) {
        done[3] = true;
      }
    }

    // 步骤 5：吹干梳理
    if (!done[4] && done[3] && s.wetAvg <= P.step5WetAvg) {
      done[4] = true;
    }
  }

  /** 下一步建议的步骤索引（0..5，5 表示验收） */
  currentStep() {
    for (let i = 0; i < 5; i++) if (!this.stepDone[i]) return i;
    return 5;
  }

  warn(kind) {
    const last = this._evtCooldown[kind] ?? -99;
    if (this.time - last < 2.5) return;
    this._evtCooldown[kind] = this.time;
    this.events.push(kind);
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  /**
   * 应用工具：从 (x0,y0) 划到 (x1,y1)（网格坐标，连续值）。
   * opts.speed 为指针速度（格/秒），用于刷洗力度。
   */
  applyTool(toolId, x0, y0, x1, y1, dt, opts = {}) {
    if (!(dt > 0)) return;
    const R = toolRadius(toolId);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.min(24, Math.ceil(dist / Math.max(1, R * 0.5))));
    const dtp = dt / steps;
    const speed = opts.speed ?? 0;
    const agi = toolId === 'brush' ? Math.max(0.3, Math.min(1.8, 0.3 + speed / 110)) : 1;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      this._stamp(toolId, x0 + dx * t, y0 + dy * t, dtp, agi, R);
    }
  }

  _stamp(toolId, cx, cy, dt, agi, R) {
    const x0 = Math.max(0, Math.floor(cx - R));
    const x1 = Math.min(N - 1, Math.ceil(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R));
    const y1 = Math.min(N - 1, Math.ceil(cy + R));
    const r2 = R * R;
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const t = Math.sqrt(d2) / R;
        const w = 1 - t * t * t;
        this._applyCell(toolId, y * N + x, w, dt, agi);
      }
    }
  }

  _applyCell(toolId, i, w, dt, agi) {
    switch (toolId) {
      case 'vacuum': {
        const wet = this.wet[i];
        if (wet < 0.15) {
          if (this.dust[i] > 0) {
            const take = Math.min(this.dust[i], P.vacuumRate * w * dt);
            this.dust[i] -= take;
            this.vacuumed += take;
          }
        } else if (this.dust[i] > 0.03) {
          this.warn('wet-vacuum');
        }
        break;
      }
      case 'spray': {
        const before = this.wet[i];
        const det = this.det || DETERGENTS.general;
        const add = Math.min(1 - before, P.sprayWet * det.wetGain * w * dt);
        if (add > 0) {
          this.wet[i] = before + add;
          this.waterAdded += add;
        }
        this.sol[i] = Math.min(1, this.sol[i] + P.spraySol * det.power * w * dt);
        // 喷雾直接起泡：落在毯面上的区域长出该清洁剂对应形态的泡沫（issue #1/#10）
        // 通用 = 大颗透明泡（少、淡）；大力橙 = 白色厚泡沫（多）；爆炸盐 = 密集小泡（中量）
        // 起泡速率再乘清洁度系数：越接近洗干净，泡沫越少（issue #10 追加）
        const foamAdd = Math.min(
          1 - this.foam[i],
          P.sprayFoam * det.foamGain * (0.4 + 0.6 * this.sol[i]) * this._foamGenMul * w * dt
        );
        if (foamAdd > 0) {
          this.foam[i] += foamAdd;
          this.foamKind[i] = det.foamKind;
        }
        this.wear[i] += P.wearSpray * det.wear * this._sens() * w * dt;
        if (before < 0.06 && this.dust[i] > 0.06 && add > 0) this.warn('dust-wet');
        break;
      }
      case 'brush': {
        const wet = this.wet[i];
        if (wet < 0.08) {
          if (this.dust[i] + this.stain[i] > 0.02) {
            this.damage[i] = Math.min(1, this.damage[i] + P.brushDamageDry * w * agi * dt);
            this.warn('dry-brush');
          }
          break;
        }
        const det = this.det || DETERGENTS.general;
        const sens = this._sens();
        const e = Math.min(1, wet * 1.6) * (0.3 + 0.7 * this.loosen[i]) * (0.6 + 0.4 * det.power);
        if (this.stain[i] > 0) {
          const lift = Math.min(this.stain[i], this.stain[i] * P.brushLift * e * agi * w * dt);
          this.stain[i] -= lift;
          this.susp[i] += lift;
        }
        if (this.dust[i] > 0) {
          const lift = Math.min(this.dust[i], this.dust[i] * P.brushDust * Math.min(1, wet * 1.4) * agi * w * dt);
          this.dust[i] -= lift;
          this.susp[i] += lift;
        }
        const foamBefore = this.foam[i];
        this.foam[i] = Math.min(
          1,
          this.foam[i] + wet * P.brushFoam * det.foamBrush * agi * this._foamGenMul * w * dt
        );
        if (this.foam[i] > foamBefore && this.foamKind[i] === 0) this.foamKind[i] = det.foamKind;
        this.wear[i] += P.wearBrush * det.wear * sens * w * agi * dt;
        // 泥沙算「脏」：泥沙没冲掉时刷子不算 over-scrub（issue #2）
        const dirt = this.dust[i] + this.stain[i] + this.susp[i] + this.mud[i];
        if (dirt < 0.02) {
          this.damage[i] = Math.min(1, this.damage[i] + P.brushDamageOver * w * agi * dt);
          this.wear[i] += P.wearOver * det.wear * sens * w * agi * dt;
          this.warn('over-scrub');
        }
        this.fluff[i] = Math.max(0, this.fluff[i] - P.brushFluff * w * dt);
        break;
      }
      case 'extract': {
        const wet = this.wet[i];
        if (wet > 0.02) {
          if (this.susp[i] > 0) {
            const take = this.susp[i] * Math.min(1, P.extractSusp * w * dt);
            this.susp[i] -= take;
            this.extractedDirt += take;
          }
          if (this.stain[i] > 0 && this.loosen[i] > 0.05) {
            const take = this.stain[i] * Math.min(1, P.extractStain * this.loosen[i] * w * dt);
            this.stain[i] -= take;
            this.extractedDirt += take;
          }
          this.foam[i] = Math.max(0, this.foam[i] - P.extractFoam * (FOAM_EXTRACT_MUL[this.foamKind[i]] || 1) * w * dt);
          if (this.foam[i] <= 0.0005) {
            this.foam[i] = 0;
            this.foamKind[i] = 0;
          }
          // 抽洗机能把水抽到"微潮"（0.3 左右），再干就得靠吹梳机
          const takeWet = Math.min(Math.max(0, this.wet[i] - P.extractWetFloor), P.extractWet * w * dt);
          this.wet[i] -= takeWet;
          this.waterExtracted += takeWet;
        }
        break;
      }
      case 'dryer': {
        const takeWet = Math.min(this.wet[i], P.dryWet * w * dt);
        this.wet[i] -= takeWet;
        this.fluff[i] = Math.min(1, this.fluff[i] + P.dryFluff * w * dt);
        break;
      }
      case 'washer': {
        // 高压洗车机：喷水量是喷雾的 3 倍。
        // 泥沙被水柱冲动后：一部分随泥水流下脚垫（直接从污渍量扣除 → 清洁度真实上升），
        // 其余转为悬浮泥水；同时冲走已经悬浮的泥水（二次冲洗能进一步提洁净度）。
        const before = this.wet[i];
        const add = Math.min(1 - before, P.washWet * w * dt);
        if (add > 0) {
          this.wet[i] = before + add;
          this.waterAdded += add;
        }
        if (this.mud[i] > 0) {
          const take = this.mud[i] * Math.min(1, P.washMud * w * dt);
          this.mud[i] -= take;
          const off = take * P.washRunoff;
          this.susp[i] += take - off;
          this.runoff += off;
          this.mudWashed += take;
        }
        if (this.susp[i] > 0) {
          const wash = this.susp[i] * Math.min(1, P.washSusp * w * dt);
          this.susp[i] -= wash;
          this.runoff += wash;
        }
        if (this.mud[i] <= 0 && this.stain[i] > 0.05) {
          // 泥沙冲干净了，水柱只能把污渍打湿
          this.warn('mud-done');
        }
        // 水对纤维几乎无损，且与选中的清洁剂无关（洗车机只喷水）
        this.wear[i] += P.washWear * w * dt;
        break;
      }
      default:
        break;
    }
  }

  /** 每帧推进（蒸发、软化、泡沫消退、悬浮物回落、步骤判定） */
  update(dt) {
    this.time += dt;
    const detSoft = (this.det || DETERGENTS.general).soften;
    // 既有泡沫消退：形态倍率 × 清洁度加速（越接近洗干净消退越快，issue #10 追加）
    const foamDecayStep = P.foamDecay * dt * this._foamDecayClean;
    const foamDecayMul = FOAM_DECAY_MUL;
    const foamKind = this.foamKind;
    for (let i = 0; i < CELLS; i++) {
      if (this.stain[i] > 0.002) {
        const w = this.wet[i];
        if (w > 0.03 && this.sol[i] > 0.02) {
          const rate = P.loosenRate * detSoft * (0.35 + 0.65 * this.sol[i]);
          this.loosen[i] = Math.min(1, this.loosen[i] + rate * dt * (0.35 + 0.65 * (1 - this.loosen[i])));
        } else if (w <= 0.01) {
          this.loosen[i] = Math.max(0, this.loosen[i] - 0.08 * dt);
        }
      }
      if (this.wet[i] > 0) this.wet[i] = Math.max(0, this.wet[i] - P.evap * dt);
      if (this.foam[i] > 0) {
        // 三种泡沫消退速度不同：通用最快、大力橙居中、爆炸盐最慢（issue #1/#10）
        this.foam[i] = Math.max(0, this.foam[i] - foamDecayStep * (foamDecayMul[foamKind[i]] || 1));
        if (this.foam[i] <= 0.0005) {
          this.foam[i] = 0;
          foamKind[i] = 0;
        }
      }
      if (this.susp[i] > 0.0001 && this.wet[i] < 0.02) {
        // 落回毯面：先回 stain，满了溢出到 dust（避免单格上限 1 吞掉污渍）
        const total = this.susp[i];
        const toStain = Math.min(total, 1 - this.stain[i]);
        this.stain[i] += toStain;
        const rest = total - toStain;
        const toDust = Math.min(rest, 1 - this.dust[i]);
        this.dust[i] += toDust;
        this.susp[i] = rest - toDust;
      }
    }
    this._stepAccum += dt;
    if (this._stepAccum >= 0.15) {
      this.refreshStats();
    }
  }
}

function sum(a) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    s += a[i];
  }
  return s;
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}
