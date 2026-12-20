import { describe, it, expect } from 'vitest';
import {
  CAMERA_LIMITS,
  BASE_ELEVATION,
  createCameraRig,
  resetCameraRig,
  orbitCameraRig,
  zoomCameraRig,
  panCameraRig,
  cameraPose,
} from '../src/render/cameraRig.js';

const near = (a, b, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('cameraRig（issue #4：缩放 / 旋转 / 平移视角）', () => {
  it('初始状态：正面、基础俯角、zoom 1、无平移', () => {
    const rig = createCameraRig({ halfW: 1, halfH: 0.7 });
    expect(rig.az).toBe(0);
    near(rig.elev, BASE_ELEVATION);
    expect(rig.zoom).toBe(1);
    expect(rig.panX).toBe(0);
    expect(rig.panZ).toBe(0);
  });

  it('缩放被夹在 [zoomMin, zoomMax] 内', () => {
    const rig = createCameraRig();
    zoomCameraRig(rig, 0.5);
    expect(rig.zoom).toBe(0.5);
    zoomCameraRig(rig, 0.01);
    expect(rig.zoom).toBe(CAMERA_LIMITS.zoomMin);
    zoomCameraRig(rig, 100);
    expect(rig.zoom).toBe(CAMERA_LIMITS.zoomMax);
  });

  it('非法缩放系数被忽略', () => {
    const rig = createCameraRig();
    zoomCameraRig(rig, 0);
    zoomCameraRig(rig, -2);
    zoomCameraRig(rig, NaN);
    zoomCameraRig(rig, Infinity);
    expect(rig.zoom).toBe(1);
  });

  it('旋转：俯角被夹在上下限，方位角归一化到 (-π, π]', () => {
    const rig = createCameraRig();
    orbitCameraRig(rig, 0, 10);
    expect(rig.elev).toBe(CAMERA_LIMITS.elevMax);
    orbitCameraRig(rig, 0, -10);
    expect(rig.elev).toBe(CAMERA_LIMITS.elevMin);

    orbitCameraRig(rig, Math.PI * 2.5, 0);
    expect(rig.az).toBeGreaterThan(-Math.PI);
    expect(rig.az).toBeLessThanOrEqual(Math.PI);
    near(rig.az, Math.PI * 0.5);
  });

  it('连续小幅旋转累计到整圈后仍等价（不无限增长）', () => {
    const rig = createCameraRig();
    for (let i = 0; i < 1000; i++) orbitCameraRig(rig, 0.1, 0);
    expect(Math.abs(rig.az)).toBeLessThanOrEqual(Math.PI);
    near(rig.az, Math.atan2(Math.sin(100), Math.cos(100)));
  });

  it('平移按方位角换算方向：正面时向右拖 → panX 为负（画面内容跟着右移）', () => {
    const rig = createCameraRig({ halfW: 5, halfH: 5 });
    panCameraRig(rig, -1, 0); // 视线右方向上的 -1 米 = 目标左移
    near(rig.panX, -1);
    near(rig.panZ, 0);
  });

  it('旋转 90° 后，平移方向随之旋转', () => {
    const rig = createCameraRig({ halfW: 5, halfH: 5 });
    orbitCameraRig(rig, Math.PI / 2, 0);
    panCameraRig(rig, 1, 0); // 相机右方向 = (0, 0, -1)
    near(rig.panX, 0);
    near(rig.panZ, -1);
  });

  it('平移被夹在地毯尺寸范围内', () => {
    const rig = createCameraRig({ halfW: 2, halfH: 1 });
    for (let i = 0; i < 50; i++) panCameraRig(rig, 1, 0);
    near(rig.panX, 2 * CAMERA_LIMITS.panMargin);
    for (let i = 0; i < 50; i++) panCameraRig(rig, -1, 0);
    near(rig.panX, -2 * CAMERA_LIMITS.panMargin);
    for (let i = 0; i < 50; i++) panCameraRig(rig, 0, 1);
    near(rig.panZ, -1 * CAMERA_LIMITS.panMargin);
    for (let i = 0; i < 50; i++) panCameraRig(rig, 0, -1);
    near(rig.panZ, 1 * CAMERA_LIMITS.panMargin);
  });

  it('cameraPose：距离 = baseDist × zoom，注视点带平移', () => {
    const rig = createCameraRig({ halfW: 3, halfH: 3 });
    zoomCameraRig(rig, 0.5);
    panCameraRig(rig, 0.4, 0.3);
    const pose = cameraPose(rig, 8, -0.02);
    near(pose.dist, 4);
    near(pose.target[0], rig.panX);
    near(pose.target[1], 0);
    near(pose.target[2], -0.02 + rig.panZ);
    const dx = pose.position[0] - pose.target[0];
    const dy = pose.position[1] - pose.target[1];
    const dz = pose.position[2] - pose.target[2];
    near(Math.hypot(dx, dy, dz), 4);
  });

  it('相机高度随俯角变化，水平投影半径随俯角减小', () => {
    const rig = createCameraRig();
    const low = cameraPose(rig, 5);
    orbitCameraRig(rig, 0, CAMERA_LIMITS.elevMax - rig.elev);
    const high = cameraPose(rig, 5);
    expect(high.position[1]).toBeGreaterThan(low.position[1]);
    expect(Math.hypot(high.position[0], high.position[2])).toBeLessThan(
      Math.hypot(low.position[0], low.position[2])
    );
  });

  it('reset 恢复初始视角', () => {
    const rig = createCameraRig({ halfW: 2, halfH: 2 });
    orbitCameraRig(rig, 1.2, -0.3);
    zoomCameraRig(rig, 0.6);
    panCameraRig(rig, 0.5, 0.5);
    resetCameraRig(rig);
    expect(rig.az).toBe(0);
    near(rig.elev, BASE_ELEVATION);
    expect(rig.zoom).toBe(1);
    expect(rig.panX).toBe(0);
    expect(rig.panZ).toBe(0);
  });
});
