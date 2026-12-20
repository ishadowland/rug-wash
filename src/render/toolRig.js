/**
 * 工具朝向（issue #15）：工具相对相机视角固定 —— 把手 / 机身靠近相机，
 * 工作端（吸尘头 / 喷口 / 刷头 / 抽洗头 / 风梳 / 高压喷枪）指向视野正前方。
 *
 * 这里只放纯数学（不依赖 three），供 `scene.js` 与单测共用。
 *
 * 约定与 `cameraRig.js` 一致：
 * - `az` 是相机方位角（0 = 初始正面视角）；相机位于 +Z 看向 -Z，
 *   所以视野正前方（地面投影）= (-sin az, 0, -cos az)，朝向相机 = (sin az, 0, cos az)；
 * - 绕 Y 轴旋转 θ：x' = x·cosθ + z·sinθ，z' = -x·sinθ + z·cosθ。
 */

/**
 * 每件工具模型自身的「工作端」在局部坐标里的 Z 方向：
 * `+1` 表示模型建模时工作端在 +Z（吸尘头前唇 / 喷口 / 吸头 / 喷枪），
 * `-1` 表示工作端在 -Z（刷子、吹梳机前后对称，取 -Z 为前）。
 *
 * 模型工作端在 +Z 时，需要再转 180° 才能指向视野正前方，同时把手（-Z）正好朝向相机。
 */
export const TOOL_FORWARD_Z = Object.freeze({
  vacuum: 1, // 吸尘头前唇 +Z，软管 / 把手朝 -Z
  spray: 1, // 喷口在 +Z，瓶身在 -Z 侧
  brush: -1, // 刷头前后对称，取 -Z 为前
  extract: 1, // 吸头前沿（玻璃窗侧）+Z，软管 / 刮条朝 -Z
  dryer: -1, // 风梳前后对称
  washer: 1, // 高压喷枪喷嘴 +Z，水箱 / 软管朝 -Z
});

/**
 * 工具模型所需的绕 Y 偏航：让工作端对准视野正前方。
 * @param {number} az 相机方位角（rig.az，弧度）
 * @param {string} toolId 工具 id
 */
export function toolYaw(az, toolId) {
  const fz = TOOL_FORWARD_Z[toolId] ?? -1;
  return az + (fz > 0 ? Math.PI : 0);
}

/**
 * 相机水平基向量（地面投影，单位向量）：
 * - fwd  视野正前方（远离相机）
 * - back 朝向相机
 * - right 屏幕右方
 */
export function cameraBasis(az) {
  const s = Math.sin(az);
  const c = Math.cos(az);
  return {
    fwd: { x: -s, z: -c },
    back: { x: s, z: c },
    right: { x: c, z: -s },
  };
}

/**
 * 相机局部坐标（x = 屏幕右方，z = 视野前方）→ 世界 x / z 偏移。
 */
export function cameraLocalToWorld(right, forward, az) {
  const b = cameraBasis(az);
  return {
    x: b.right.x * right + b.fwd.x * forward,
    z: b.right.z * right + b.fwd.z * forward,
  };
}

/**
 * 绕 Y 轴的旋转（与 three.js `rotation.y = yaw` 同向），用于把工具局部偏移换算到世界偏移。
 */
export function rotateY(x, z, yaw) {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return {
    x: x * c + z * s,
    z: -x * s + z * c,
  };
}
