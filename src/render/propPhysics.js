/**
 * 道具与工具的碰撞交互（issue #21）。
 *
 * 需求：
 *   · 慢速接触 → 道具被推开（沿地板滑动，**位置改变**）
 *   · 快速撞击 → 道具被**撞倒**，并累积**损伤**
 *
 * 没有引入物理引擎，用两段刚体近似：
 *   · 滑动：位置有速度 + 摩擦阻尼，推一下就停在被推到的位置（像木地板上的桶）
 *   · 倾倒：绕**一根水平轴**翻倒（物体被撞翻就是这样倒的：
 *     绕一根轴倒，而不是同时往两个方向歪），落地后躺平
 *
 * 碰撞体：工具 = 两个球（工作端的大头 + 机身后端），道具 = 立在地板上的圆柱。
 * 「工具从道具上方掠过」不算碰撞（按高度判断）—— 否则工具飞过头顶也会把桶撞倒。
 *
 * 翻倒后道具要**贴地**：绕原点转会把桶身半径压到地板以下，
 * 所以每帧用旋转后的包围盒算最低点，再把道具抬到刚好贴地。
 *
 * 这里只放纯数学，方便单测；贴图/材质表现留在 `scene.js`。
 */
import * as THREE from 'three';

const ORIGIN = new THREE.Vector3(0, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** 受损后表面发灰发暗的色调 */
const SCUFF_TINT = new THREE.Color(0x6b6156);

export const PROP_PHYSICS = {
  knockSpeed: 1.15, // 相对速度超过这个值算「撞」（m/s）
  pushGain: 0.6, // 慢速推动的速度增益
  slideFriction: 5.0, // 滑动摩擦（1/s）
  leanGain: 20, // 推动产生的倾角加速度（每 m/s）
  knockGain: 1.7, // 撞击产生的角速度冲量（每超出 1 m/s）
  leanSpring: 26, // 没倒下时回正的弹簧系数
  leanDamping: 7, // 倾角阻尼
  fallAngle: 0.5, // 倾角超过这个值就算倒下（rad）
  restAngle: 1.5, // 倒下后躺平的角度（≈86°）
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
 *   nx/nz 是从道具中心指向工具的单位方向，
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
 *   group 的原点应当在道具底部（这样绕原点翻倒 = 以底边为轴倒下）。
 * @param {object} [cfg] 覆盖 PROP_PHYSICS 的参数
 */
export function createPropPhysics(defs, cfg = {}) {
  const c = { ...PROP_PHYSICS, ...cfg };
  const states = defs.map((def) => {
    const group = def.group;
    // 道具的**局部包围盒**（相对 group 原点）：
    // 翻倒后靠它算「最低点在哪儿」，再把道具抬到刚好贴地。
    const localBox = new THREE.Box3();
    group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const tmp = new THREE.Matrix4();
    group.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox.clone();
      b.applyMatrix4(tmp.multiplyMatrices(inv, o.matrixWorld));
      localBox.union(b);
    });
    if (localBox.isEmpty()) {
      localBox.set(new THREE.Vector3(-0.2, 0, -0.2), new THREE.Vector3(0.2, 0.3, 0.2));
    }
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
      // 翻倒：绕一根水平轴，phi 是倾角，omega 是角速度
      phi: 0,
      omega: 0,
      axis: new THREE.Vector3(1, 0, 0),
      baseQuat: group.quaternion.clone(),
      baseYaw: new THREE.Euler().setFromQuaternion(group.quaternion).y,
      fallen: false,
      damage: 0,
      sway: 0,
      swayVel: 0,
      materials: materials.map((m) => ({ m, color: m.color.clone(), rough: m.roughness })),
      baseScale: group.scale.clone(),
      localBox,
      rotBox: new THREE.Box3(),
      rotMat: new THREE.Matrix4(),
      quat: new THREE.Quaternion(),
      fallQuat: new THREE.Quaternion(),
      localAxis: new THREE.Vector3(),
      corner: new THREE.Vector3(),
      height: def.height, // 当前实际高度（倒下后会变矮）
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
      const prop = { x: px, z: pz, radius: st.def.radius, height: st.height };
      const mass = st.def.mass || 1;

      let best = null;
      for (const s of spheres) {
        const hit = spherePropContact(s, prop);
        if (hit && (!best || hit.depth > best.depth)) best = hit;
      }

      if (best) {
        // n 指向工具，所以道具被推向 **-n**（远离工具）
        const pushX = -best.nx;
        const pushZ = -best.nz;
        const pushSpeed = best.pushSpeed;

        // 位置修正：先把重叠的部分挤出去，避免工具和道具穿模
        const correct = best.depth * 0.45;
        st.ox += pushX * correct;
        st.oz += pushZ * correct;

        if (pushSpeed > 0.02) {
          // 翻倒轴：垂直于推动方向的一根水平轴。
          // 绕它转，物体才会像被撞翻那样「倒下去」，而不是同时歪两个方向。
          st.axis.set(pushZ, 0, -pushX).normalize();
          const leanA = pushSpeed * c.leanGain;
          if (pushSpeed > c.knockSpeed) {
            // ── 快速撞击：撞倒 + 损伤 ──────────────────────────
            const over = pushSpeed - c.knockSpeed;
            // 撞击给的是**角速度冲量**（不是加速度）：
            // 工具往往只接触一两个帧，加速度攒不出足够的倾角，桶就只会滑不会倒。
            st.omega += over * c.knockGain;
            st.vx += pushX * pushSpeed * 0.3 / mass;
            st.vz += pushZ * pushSpeed * 0.3 / mass;
            st.damage = Math.min(c.maxDamage, st.damage + over * c.damagePerSpeed);
            st.swayVel += (pushX * 0.9 + pushZ * 0.4) * over * 2.2;
          } else {
            // ── 慢速接触：跟着工具走，位置改变 ────────────────
            // 注意是「速度收敛到工具的速度」，不是每帧累加冲量——
            // 后者会让道具被慢慢推着一直加速滑走。
            const k = Math.min(1, dt * 14);
            const wantX = pushX * pushSpeed * c.pushGain * 1.6;
            const wantZ = pushZ * pushSpeed * c.pushGain * 1.6;
            st.vx += (wantX - st.vx) * k;
            st.vz += (wantZ - st.vz) * k;
            st.omega += leanA * dt;
            st.swayVel += (pushX * 0.6 + pushZ * 0.3) * pushSpeed * 1.6;
          }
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

      // 倾角积分
      if (!st.fallen) {
        st.omega += (-c.leanSpring * st.phi - c.leanDamping * st.omega) * dt;
        st.phi += st.omega * dt;
        if (st.phi > c.fallAngle) st.fallen = true;
      } else {
        const k = Math.min(1, dt * 5);
        st.phi += (c.restAngle - st.phi) * k;
        st.omega *= 0.5;
      }

      // 软质部分（叶片）的摆动
      st.swayVel += -14 * st.sway * dt - 4.5 * st.swayVel * dt;
      st.sway += st.swayVel * dt;

      // 写回变换：base 姿态 × 绕水平轴翻倒
      st.localAxis.copy(st.axis).applyAxisAngle(Y_AXIS, -st.baseYaw);
      st.fallQuat.setFromAxisAngle(st.localAxis, st.phi);
      st.group.quaternion.copy(st.baseQuat).multiply(st.fallQuat);
      // 翻倒后不能还按原来的高度摆：算出旋转后的**真实最低点**，
      // 把道具抬到刚好贴地（否则桶身会陷到地板以下）。
      // 用真实顶点而不是旋转后的 AABB：AABB 比几何保守，
      // 照它抬会让道具浮起来一两厘米，看起来像悬空。
      st.group.position.set(st.home.x + st.ox, 0, st.home.z + st.oz);
      st.group.updateMatrixWorld(true);
      let minY = Infinity;
      let maxY = -Infinity;
      st.group.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const bb = o.geometry.boundingBox;
        for (const xs of [bb.min.x, bb.max.x]) {
          for (const ys of [bb.min.y, bb.max.y]) {
            for (const zs of [bb.min.z, bb.max.z]) {
              st.corner.set(xs, ys, zs).applyMatrix4(o.matrixWorld);
              if (st.corner.y < minY) minY = st.corner.y;
              if (st.corner.y > maxY) maxY = st.corner.y;
            }
          }
        }
      });
      const lift = Number.isFinite(minY) ? Math.max(0, -minY) : 0;
      st.height = Number.isFinite(maxY) ? maxY - Math.min(0, minY) : st.def.height;
      st.group.position.set(st.home.x + st.ox, lift, st.home.z + st.oz);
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
      st.phi = 0;
      st.omega = 0;
      st.fallen = false;
      st.damage = 0;
      st.sway = 0;
      st.swayVel = 0;
      st.group.quaternion.copy(st.baseQuat);
      st.group.position.set(st.home.x, 0, st.home.z);
      st.group.scale.copy(st.baseScale);
      st.height = st.def.height;
      for (const rec of st.materials) {
        rec.m.color.copy(rec.color);
        rec.m.roughness = rec.rough;
      }
    }
  }

  return { states, update, reset };
}
