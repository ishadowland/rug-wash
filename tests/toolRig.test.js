import { describe, it, expect } from 'vitest';
import { TOOL_FORWARD_Z, toolYaw, cameraBasis, cameraLocalToWorld, rotateY } from '../src/render/toolRig.js';
import { TOOLS, TOOL_ORDER, CAR_TOOL_ORDER } from '../src/sim/tools.js';
import { cameraPose, createCameraRig, orbitCameraRig } from '../src/render/cameraRig.js';

const near = (a, b, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('toolRig（issue #15：工具朝向跟随相机）', () => {
  it('每件工具都登记了工作端朝向', () => {
    for (const id of Object.keys(TOOLS)) {
      expect([1, -1]).toContain(TOOL_FORWARD_Z[id]);
    }
    for (const id of [...TOOL_ORDER, ...CAR_TOOL_ORDER]) {
      expect(TOOL_FORWARD_Z[id]).toBeDefined();
    }
  });

  it('相机基向量：正交、单位长、fwd 与 back 相反', () => {
    for (const az of [0, Math.PI / 2, Math.PI, -Math.PI / 3, 2.4]) {
      const { fwd, back, right } = cameraBasis(az);
      near(fwd.x * fwd.x + fwd.z * fwd.z, 1);
      near(right.x * right.x + right.z * right.z, 1);
      near(fwd.x * right.x + fwd.z * right.z, 0);
      near(fwd.x + back.x, 0);
      near(fwd.z + back.z, 0);
    }
  });

  it('az=0 时：前方 = -Z、右方 = +X、朝向相机 = +Z', () => {
    const { fwd, back, right } = cameraBasis(0);
    near(fwd.x, 0);
    near(fwd.z, -1);
    near(back.x, 0);
    near(back.z, 1);
    near(right.x, 1);
    near(right.z, 0);
  });

  it('相机方位角与 cameraPose 关系一致：fwd 指向相机在毯面上的投影反方向', () => {
    const rig = createCameraRig({ halfW: 1, halfH: 1 });
    for (const az of [0, 0.7, -1.9, Math.PI]) {
      rig.az = 0;
      orbitCameraRig(rig, az, 0);
      const pose = cameraPose(rig, 4, 0);
      const camX = pose.position[0] - pose.target[0];
      const camZ = pose.position[2] - pose.target[2];
      const len = Math.hypot(camX, camZ);
      const { fwd, back } = cameraBasis(rig.az);
      // 朝向相机 = 相机在毯面上的水平方向
      near(back.x, camX / len, 1e-5);
      near(back.z, camZ / len, 1e-5);
      near(fwd.x, -camX / len, 1e-5);
      near(fwd.z, -camZ / len, 1e-5);
    }
  });

  it('任意方位角下，每件工具的工作端经 toolYaw 旋转后都朝向视野正前方（把手反向朝相机）', () => {
    for (const az of [0, 0.9, Math.PI / 2, Math.PI, -2.1]) {
      const { fwd, back } = cameraBasis(az);
      for (const id of Object.keys(TOOLS)) {
        const yaw = toolYaw(az, id);
        const fz = TOOL_FORWARD_Z[id];
        // 工作端在局部 (0, 0, fz)，把手在 (0, 0, -fz)
        const work = rotateY(0, fz, yaw);
        const handle = rotateY(0, -fz, yaw);
        near(work.x, fwd.x, 1e-6);
        near(work.z, fwd.z, 1e-6);
        near(handle.x, back.x, 1e-6);
        near(handle.z, back.z, 1e-6);
      }
    }
  });

  it('相机局部坐标换算：右 / 前 两个方向分别对应 right / fwd', () => {
    for (const az of [0, 0.6, -1.2, Math.PI]) {
      const { fwd, right } = cameraBasis(az);
      const f = cameraLocalToWorld(0, 1, az);
      near(f.x, fwd.x);
      near(f.z, fwd.z);
      const r = cameraLocalToWorld(1, 0, az);
      near(r.x, right.x);
      near(r.z, right.z);
      const back = cameraLocalToWorld(0, -0.3, az);
      near(back.x, -fwd.x * 0.3);
      near(back.z, -fwd.z * 0.3);
    }
  });
});
