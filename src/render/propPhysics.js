/**
 * 道具与工具的碰撞交互（issue #21）。
 *
 * 需求：
 *   · 慢速接触 → 道具被推开（沿地板滑动，**位置改变**）
 *   · 快速撞击 → 道具被**撞倒**，并累积**损伤**
 *
 * 没有引入物理引擎，用两段刚体近似：
 *   · 滑动：位置有速度 + 摩擦阻尼，推一下就停在被推到的位置（像木地板上的桶）
 *   · 倾倒：角速度驱动，超过阈值就倒下，之后以底边为轴躺在地上
 *
 * 碰撞体：工具 = 两个球（工作端的大头 + 机身后端），道具 = 立在地板上的圆柱。
 * 「工具从道具上方掠过」不算碰撞（按高度判断）—— 否则工具飞过头顶也会把桶撞倒。
 *
 * 这里只放纯数学，方便单测；真正的贴图/材质表现留在 `scene.js`。
 */

import * as THREE from 'three';

/** 受损后表面发灰发暗的色调 */
const SCUFF_TINT = new THREE.Color(0x6b6156);

export const PROP_PHYSICS = {
  knockSpeed: 1.15, // 相对速度超过这个值算「撞」（m/s）
  pushGain: 0.6, // 慢速推动的速度增益
  slideFriction: 5.0, // 滑动摩擦（1/s）
  leanGain: 20, // 推动产生的倾斜加速度（每 m/s）
  knockGain: 1.7, // 撞击产生的角速度冲量（每超出 1 m/s）
  leanSpring: 26, // 没倒下时倾斜回正的弹簧系数
  leanDamping: 7, // 倾斜阻尼
  fallAngle: 0.5, // 倾角超过这个值就算倒下（rad）
  restAngle: 1.45, // 倒下后躺平的角度（≈83°）
  maxSlide: 0.4, // 最多能被推开多远（米）
  damagePerSpeed: 0.07, // 每超出 1 m/s 的撞击累积的损伤
  maxDamage: 1,
};

/**
 * 工具的碰撞球。
 * @param {{x:number,y:number,z:number,r:number,vx?:number,vz?:number}} s
 */
export function makeSphere(s) {
  return { x: s.x, y: s.y, z: s.z, r: s.r, vx: s.vx || 0, vz: s.vz || 0 };
}

/**
 * 球与「立在地板上的圆柱道具」是否接触。
 *
 * @param {{x,y,z,r,vx,vz}} sphere 工具上的碰撞球
 * @param {{x:number,z:number,radius:number,height:number}} prop 道具（x/z 为当前中心）
 * @returns {null | {nx:number, nz:number, pushSpeed:number, depth:number}}
 *   nx/nz 是把道具推开的单位方向（从道具中心指向工具），
 *   pushSpeed 是工具沿该方向压向道具的速度分量（>0 表示正在压）。
 */
export function spherePropContact(sphere, prop) {
  const dx = sphere.x - prop.x;
  const dz = sphere.z - prop.z;
  const dist = Math.hypot(dx, dz);
  const reach = prop.radius + sphere.r;
  if (dist >= reach) return null;
  // 工具从上方掠过：球底高于道具顶 → 不算碰撞
  if (sphere.y - sphere.r > prop.height) return null;
  const inv = dist > 1e-6 ? 1 / dist : 0;
  const nx = dx * inv;
  const nz = dz * inv;
  // 工具速度在「压向道具」方向上的分量
  const pushSpeed = -(sphere.vx * nx + sphere.vz * nz);
  return { nx, nz, pushSpeed, depth: reach - dist };
}

/**
 * 创建道具物理控制器。
 *
 * @param {Array} defs 道具定义：
 *   { group, radius, height, mass=1, swayGroup? }
 *   group 的原点应当在道具底部（这样绕原点倾斜 = 以底边为轴倒下）。
 * @param {object} [cfg] 覆盖 PROP_PHYSICS 的参数
 */
export function createPropPhysics(defs, cfg = {}) {
  const c = { ...PROP_PHYSICS, ...cfg };
  const states = defs.map((def) => {
    const group = def.group;
    const materials = [];
    group.traverse((o) => {
      if (o.isMesh && o.material && o.material.color && !materials.includes(o.material)) {
        materials.push(o.material);
      }
    });
    return {
      def,
      group,
      home: { x: group.position.x, z: group.position.z },
      ox: 0,
      oz: 0,
      vx: 0,
      vz: 0,
      tiltX: 0,
      tiltZ: 0,
      avx: 0,
      avz: 0,
      fallen: false,
      fallX: 0,
      fallZ: 0,
      damage: 0,
      sway: 0,
      swayVel: 0,
      materials: materials.map((m) => ({ m, color: m.color.clone(), rough: m.roughness })),
      baseScale: group.scale.clone(),
    };
  });

  /**
   * 推进一帧。
   * @param {number} dt 秒
   * @param {Array} spheres 工具的碰撞球数组（世界坐标）
   */
  function update(dt, spheres) {
    if (!spheres || !spheres.length) return;
    for (const st of states) {
      const px = st.home.x + st.ox;
      const pz = st.home.z + st.oz;
      const prop = { x: px, z: pz, radius: st.def.radius, height: st.def.height };
      const mass = st.def.mass || 1;

      let best = null;
      for (const s of spheres) {
        const hit = spherePropContact(s, prop);
        if (hit && (!best || hit.depth > best.depth)) best = hit;
      }

      if (best) {
        // n 指向工具，所以道具被推向 **-n**（远离工具）
        const px = -best.nx;
        const pz = -best.nz;
        const pushSpeed = best.pushSpeed;

        // 位置修正：先把重叠的部分挤出去，避免工具和道具穿模
        const correct = best.depth * 0.45;
        st.ox += px * correct;
        st.oz += pz * correct;

        // 倾斜是**加速度**（乘 dt），否则每帧累加，慢推也会把桶掀翻
        const leanA = pushSpeed * c.leanGain;
        if (pushSpeed > c.knockSpeed) {
          // ── 快速撞击：撞倒 + 损伤 ──────────────────────────
          const over = pushSpeed - c.knockSpeed;
          // 撞击给的是**角速度冲量**（不是加速度）：
          // 工具往往只接触一两个帧，加速度攒不出足够的倾角，桶就只会滑不会倒。
          st.avx += pz * over * c.knockGain;
          st.avz += -px * over * c.knockGain;
          st.vx += px * pushSpeed * 0.3 / mass;
          st.vz += pz * pushSpeed * 0.3 / mass;
          st.damage = Math.min(c.maxDamage, st.damage + over * c.damagePerSpeed);
          st.swayVel += (px * 0.9 + pz * 0.4) * over * 2.2;
        } else if (pushSpeed > 0.02) {
          // ── 慢速接触：跟着工具走，位置改变 ────────────────
          // 注意是「速度收敛到工具的速度」，不是每帧累加冲量——
          // 后者会让道具被慢慢推着一直加速滑走。
          const k = Math.min(1, dt * 14);
          const wantX = px * pushSpeed * c.pushGain * 1.6;
          const wantZ = pz * pushSpeed * c.pushGain * 1.6;
          st.vx += (wantX - st.vx) * k;
          st.vz += (wantZ - st.vz) * k;
          st.avx += pz * leanA * dt;
          st.avz += -px * leanA * dt;
          st.swayVel += (px * 0.6 + pz * 0.3) * pushSpeed * 1.6;
        }
      }

      // 滑动积分（摩擦阻尼）
      const damp = Math.exp(-c.slideFriction * dt);
      st.vx *= damp;
      st.vz *= damp;
      st.ox += st.vx * dt;
      st.oz += st.vz * dt;
      const slide = Math.hypot(st.ox, st.oz);
      if (slide > c.maxSlide) {
        const k = c.maxSlide / slide;
        st.ox *= k;
        st.oz *= k;
        st.vx *= 0.2;
        st.vz *= 0.2;
      }

      // 倾倒积分
      if (!st.fallen) {
        st.avx += (-c.leanSpring * st.tiltX - c.leanDamping * st.avx) * dt;
        st.avz += (-c.leanSpring * st.tiltZ - c.leanDamping * st.avz) * dt;
        st.tiltX += st.avx * dt;
        st.tiltZ += st.avz * dt;
        if (Math.hypot(st.tiltX, st.tiltZ) > c.fallAngle) {
          st.fallen = true;
          const len = Math.hypot(st.tiltX, st.tiltZ) || 1;
          st.fallX = st.tiltX / len;
          st.fallZ = st.tiltZ / len;
        }
      } else {
        const k = Math.min(1, dt * 5);
        st.tiltX += (st.fallX * c.restAngle - st.tiltX) * k;
        st.tiltZ += (st.fallZ * c.restAngle - st.tiltZ) * k;
        st.avx *= 0.5;
        st.avz *= 0.5;
      }

      // 软质部分（叶片）的摆动
      st.swayVel += -14 * st.sway * dt - 4.5 * st.swayVel * dt;
      st.sway += st.swayVel * dt;

      // 写回变换
      st.group.position.set(st.home.x + st.ox, 0, st.home.z + st.oz);
      st.group.rotation.x = st.tiltX;
      st.group.rotation.z = st.tiltZ;
      if (st.def.swayGroup) {
        st.def.swayGroup.rotation.z = st.sway * 0.5;
        st.def.swayGroup.rotation.x = st.sway * 0.35;
      }
      // 受损：颜色发暗发灰 + 粗糙度上去 + 轻微压扁
      const dmg = st.damage;
      for (const rec of st.materials) {
        rec.m.color.copy(rec.color).lerp(SCUFF_TINT, dmg * 0.65);
        rec.m.roughness = Math.min(1, rec.rough + dmg * 0.3);
      }
      const squash = 1 - dmg * 0.07;
      st.group.scale.set(st.baseScale.x * (1 + dmg * 0.03), st.baseScale.y * squash, st.baseScale.z * (1 + dmg * 0.03));
    }
  }

  /** 复位所有道具（重新开始关卡时用） */
  function reset() {
    for (const st of states) {
      st.ox = st.oz = 0;
      st.vx = st.vz = 0;
      st.tiltX = st.tiltZ = 0;
      st.avx = st.avz = 0;
      st.fallen = false;
      st.damage = 0;
      st.sway = 0;
      st.swayVel = 0;
      st.group.position.set(st.home.x, 0, st.home.z);
      st.group.rotation.x = 0;
      st.group.rotation.z = 0;
      st.group.scale.copy(st.baseScale);
      for (const rec of st.materials) {
        rec.m.color.copy(rec.color);
        rec.m.roughness = rec.rough;
      }
    }
  }

  return { states, update, reset };
}
