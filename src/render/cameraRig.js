/**
 * 相机轨道垫（纯数学，不依赖 three）：缩放 / 旋转 / 平移的限位与位姿计算。
 * 单独抽出来是为了能在 vitest（node 环境）里直接单测（issue #4）。
 *
 * 约定：
 * - az    方位角偏移（rad），0 = 初始正面视角，绕 Y 轴，范围 (-π, π]
 * - elev  俯角（rad，从水平面算起），受 elevMin / elevMax 限制
 * - zoom  距离倍率（1 = 自适应铺满；<1 拉近，>1 拉远）
 * - panX / panZ  地面上的平移偏移（米），不超过地毯半宽 / 半高的 panMargin
 */

export const CAMERA_LIMITS = Object.freeze({
  zoomMin: 0.4,
  zoomMax: 2.0,
  elevMin: 0.2,
  elevMax: 1.45,
  panMargin: 0.6,
});

/** 初始视角方向 (0, 0.9, 0.52) 对应的俯角，约 60° */
export const BASE_ELEVATION = Math.atan2(0.9, 0.52);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function createCameraRig({ halfW = 1, halfH = 1, baseElev = BASE_ELEVATION } = {}) {
  return {
    baseElev: clamp(baseElev, CAMERA_LIMITS.elevMin, CAMERA_LIMITS.elevMax),
    az: 0,
    elev: clamp(baseElev, CAMERA_LIMITS.elevMin, CAMERA_LIMITS.elevMax),
    zoom: 1,
    panX: 0,
    panZ: 0,
    halfW: Math.max(0.01, halfW),
    halfH: Math.max(0.01, halfH),
  };
}

export function resetCameraRig(rig) {
  rig.az = 0;
  rig.elev = rig.baseElev;
  rig.zoom = 1;
  rig.panX = 0;
  rig.panZ = 0;
  return rig;
}

/** 旋转：dAz / dElev 单位为弧度（dElev > 0 = 镜头抬高） */
export function orbitCameraRig(rig, dAz, dElev) {
  if (Number.isFinite(dAz)) {
    // 归一化到 (-π, π]，避免连续旋转后数值无限增长
    rig.az = Math.atan2(Math.sin(rig.az + dAz), Math.cos(rig.az + dAz));
  }
  if (Number.isFinite(dElev)) {
    rig.elev = clamp(rig.elev + dElev, CAMERA_LIMITS.elevMin, CAMERA_LIMITS.elevMax);
  }
  return rig;
}

/** 缩放：factor 乘在距离倍率上（<1 拉近，>1 拉远），非法值忽略 */
export function zoomCameraRig(rig, factor) {
  if (!Number.isFinite(factor) || factor <= 0) return rig;
  rig.zoom = clamp(rig.zoom * factor, CAMERA_LIMITS.zoomMin, CAMERA_LIMITS.zoomMax);
  return rig;
}

/**
 * 平移：right / forward 是地面上的位移（米），按当前方位角换算到世界坐标，
 * 再夹到 ±(半宽/半高 × panMargin) 以内，保证地毯不会整个跑出画面。
 */
export function panCameraRig(rig, right, forward) {
  if (!Number.isFinite(right) || !Number.isFinite(forward)) return rig;
  const s = Math.sin(rig.az);
  const c = Math.cos(rig.az);
  // 相机右方向（地面） = (cos az, 0, -sin az)；前方向 = (-sin az, 0, -cos az)
  rig.panX += right * c - forward * s;
  rig.panZ += -right * s - forward * c;
  const maxX = rig.halfW * CAMERA_LIMITS.panMargin;
  const maxZ = rig.halfH * CAMERA_LIMITS.panMargin;
  rig.panX = clamp(rig.panX, -maxX, maxX);
  rig.panZ = clamp(rig.panZ, -maxZ, maxZ);
  return rig;
}

/** 根据轨道状态算出相机 world 位姿：位置、注视点与到注视点的距离 */
export function cameraPose(rig, baseDist, baseTargetZ = 0) {
  const ce = Math.cos(rig.elev);
  const dirX = Math.sin(rig.az) * ce;
  const dirY = Math.sin(rig.elev);
  const dirZ = Math.cos(rig.az) * ce;
  const dist = baseDist * rig.zoom;
  const tx = rig.panX;
  const tz = baseTargetZ + rig.panZ;
  return {
    position: [tx + dirX * dist, dirY * dist, tz + dirZ * dist],
    target: [tx, 0, tz],
    dist,
  };
}
