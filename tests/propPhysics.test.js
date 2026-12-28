import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createPropPhysics, makeSphere, spherePropContact, PROP_PHYSICS } from '../src/render/propPhysics.js';

/** 造一个「立在地板上的圆柱道具」 */
function makeProp({ x = 0, z = 0, radius = 0.2, height = 0.26, mass = 1 } = {}) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x8899aa, roughness: 0.6 });
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 12), mat);
  mesh.position.y = height / 2;
  group.add(mesh);
  group.position.set(x, 0, z);
  return { group, radius, height, mass };
}

describe('prop physics: 接触判定', () => {
  const prop = { x: 0, z: 0, radius: 0.2, height: 0.26 };

  it('够近才接触', () => {
    expect(spherePropContact(makeSphere({ x: 1.0, y: 0.05, z: 0, r: 0.1 }), prop)).toBeNull();
    const hit = spherePropContact(makeSphere({ x: 0.25, y: 0.05, z: 0, r: 0.1 }), prop);
    expect(hit).toBeTruthy();
    expect(hit.depth).toBeGreaterThan(0);
  });

  it('工具从道具上方掠过不算碰撞', () => {
    // 球底高于道具顶：工具飞过头顶不该把桶撞倒
    const over = spherePropContact(makeSphere({ x: 0.1, y: 0.6, z: 0, r: 0.1 }), prop);
    expect(over).toBeNull();
  });

  it('pushSpeed 的符号：工具压向道具时为正', () => {
    // 球在道具 +X 侧，工具朝 -X 移动 → 正在压向道具
    const press = spherePropContact(makeSphere({ x: 0.25, y: 0.05, z: 0, r: 0.1, vx: -1 }), prop);
    expect(press.pushSpeed).toBeGreaterThan(0);
    // 反向撤离 → 负值
    const away = spherePropContact(makeSphere({ x: 0.25, y: 0.05, z: 0, r: 0.1, vx: 1 }), prop);
    expect(away.pushSpeed).toBeLessThan(0);
  });
});

describe('prop physics: 慢推与快撞', () => {
  it('慢速接触：道具位置改变，但不会倒下、也不受损', () => {
    const def = makeProp({ x: 0, z: 0 });
    const phys = createPropPhysics([def]);
    const st = phys.states[0];
    // 工具在道具 -X 侧，缓慢向 +X 推
    for (let i = 0; i < 40; i++) {
      phys.update(1 / 60, [makeSphere({ x: -0.25 + i * 0.002, y: 0.05, z: 0, r: 0.1, vx: 0.25 })]);
    }
    expect(st.group.position.x).toBeGreaterThan(0.02); // 被推向远离工具的一侧
    expect(st.fallen).toBe(false);
    expect(st.phi).toBeLessThan(PROP_PHYSICS.fallAngle);
    expect(st.damage).toBe(0);
  });

  it('快速撞击：道具被撞倒并累积损伤', () => {
    const def = makeProp({ x: 0, z: 0, mass: 0.4 });
    const phys = createPropPhysics([def]);
    const st = phys.states[0];
    phys.update(1 / 60, [makeSphere({ x: -0.25, y: 0.05, z: 0, r: 0.1, vx: 5 })]);
    expect(st.damage).toBeGreaterThan(0);
    // 继续推进若干帧：应当躺平
    for (let i = 0; i < 60; i++) {
      phys.update(1 / 60, [makeSphere({ x: -0.25 + i * 0.01, y: 0.05, z: 0, r: 0.1, vx: 5 })]);
    }
    expect(st.fallen).toBe(true);
    expect(st.phi).toBeGreaterThan(1.0);
  });

  it('损伤不会超过上限，reset 能把道具恢复原状', () => {
    const def = makeProp({ x: 0, z: 0 });
    const phys = createPropPhysics([def]);
    const st = phys.states[0];
    for (let i = 0; i < 200; i++) {
      phys.update(1 / 60, [makeSphere({ x: -0.25 + (i % 10) * 0.02, y: 0.05, z: 0, r: 0.1, vx: 6 })]);
    }
    expect(st.damage).toBeLessThanOrEqual(PROP_PHYSICS.maxDamage);
    phys.reset();
    expect(st.damage).toBe(0);
    expect(st.fallen).toBe(false);
    expect(st.group.position.x).toBe(0);
    expect(st.group.quaternion.angleTo(st.baseQuat)).toBeCloseTo(0, 4);
  });

  it('道具不会被推出太远（滑动上限）', () => {
    const def = makeProp({ x: 0, z: 0 });
    const phys = createPropPhysics([def]);
    const st = phys.states[0];
    for (let i = 0; i < 300; i++) {
      phys.update(1 / 60, [makeSphere({ x: -0.25 + i * 0.01, y: 0.05, z: 0, r: 0.1, vx: 6 })]);
    }
    expect(Math.hypot(st.ox, st.oz)).toBeLessThanOrEqual(PROP_PHYSICS.maxSlide + 1e-6);
  });
});

describe('prop physics: 倒下后不能陷进地板', () => {
  it('躺平后道具的最低点仍在地板上', () => {
    const def = makeProp({ x: 0, z: 0, radius: 0.2, height: 0.26, mass: 0.4 });
    const phys = createPropPhysics([def]);
    const st = phys.states[0];
    // 快速撞倒
    for (let i = 0; i < 90; i++) {
      phys.update(1 / 60, [makeSphere({ x: -0.25 + i * 0.01, y: 0.05, z: 0, r: 0.1, vx: 5 })]);
    }
    expect(st.fallen).toBe(true);
    // 世界包围盒的最低点必须贴在 y = 0，不能陷到地板以下
    st.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(st.group);
    expect(box.min.y).toBeGreaterThan(-0.005);
    expect(box.min.y).toBeLessThan(0.02);
  });

  it('站着的时候高度就是道具本身的高度', () => {
    const def = makeProp({ x: 0, z: 0, radius: 0.2, height: 0.26 });
    const phys = createPropPhysics([def]);
    const st = phys.states[0];
    phys.update(1 / 60, []);
    expect(st.group.position.y).toBeCloseTo(0, 5);
    expect(st.height).toBeCloseTo(0.26, 3);
  });
});
