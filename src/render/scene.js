/**
 * Three.js 场景：相机、灯光、木地板、道具（水桶/绿植/清洁剂瓶）、
 * 5 件工具的 3D 模型、粒子发射、工具跟手与按压动画。
 */
import * as THREE from 'three';
import { GRID } from '../sim/levels.js';
import { toolRadius } from '../sim/tools.js';
import { matRegions, matWorldRect } from '../sim/mats.js';
import { createCarpet } from './carpet.js';
import { Particles } from './particles.js';
import { DETERGENTS } from '../sim/detergents.js';
import {
  BASE_ELEVATION,
  createCameraRig,
  cameraPose,
  orbitCameraRig,
  panCameraRig,
  zoomCameraRig,
  resetCameraRig,
} from './cameraRig.js';
import { TOOL_FORWARD_Z, cameraBasis, toolYaw } from './toolRig.js';
import { applySurfaceDetail, getSurfaceMaps, makeRoomEnvironment, makeScuffTexture } from './materials.js';
import { createPropPhysics, makeSphere } from './propPhysics.js';

const N = GRID;
const BASE_TARGET_Z = -0.02;
const ORBIT_SPEED = 0.0055; // rad / px
const ZOOM_WHEEL_SPEED = 0.0012;

function hexToRgb01(hex) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  if (!Number.isFinite(n)) return [0.78, 0.9, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function makeWoodCanvas() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#D9BB92';
  ctx.fillRect(0, 0, 512, 512);
  const rows = 8;
  const rh = 512 / rows;
  let s = 1234567;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    const base = 200 + rnd() * 28;
    ctx.fillStyle = `rgb(${base + 12 | 0},${base - 10 | 0},${base - 46 | 0})`;
    ctx.fillRect(0, y0, 512, rh);
    // 木纹
    for (let k = 0; k < 26; k++) {
      ctx.strokeStyle = `rgba(120,84,48,${0.05 + rnd() * 0.12})`;
      ctx.lineWidth = 1 + rnd() * 2;
      const yy = y0 + rnd() * rh;
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.bezierCurveTo(170, yy + (rnd() - 0.5) * 14, 340, yy + (rnd() - 0.5) * 14, 512, yy);
      ctx.stroke();
    }
    // 板缝
    ctx.fillStyle = 'rgba(86,58,32,0.5)';
    ctx.fillRect(0, y0, 512, 2.5);
    // 竖向接缝（错缝）
    const seam = ((r * 173) % 512 + 60) % 512;
    ctx.fillRect(seam, y0, 2.5, rh);
  }
  return c;
}

/**
 * 道具的统一材质工厂。
 *
 * 关键点：**不再给所有表面一套写死的 roughness / metalness 常数**——
 * 那样光线会在每个面上死板地摊回同样的一块白斑，看着就是塑料玩具。
 * 这里额外挂上程序生成的法线与粗糙度贴图（与高度场同源），
 * 让同一处起伏同时改变表面的颜色、起伏与反光。
 * 用 `detail: false` 可以给某个面关掉（水面、发光体等不需要细节）。
 */
/**
 * 工具的碰撞体（issue #21）。
 *
 * 每件工具 = 两个球：**工作端的大头**（真正干活的部位）+ **机身后端**。
 * dz 是沿「工作端方向」的偏移：0 = 指针处的工作端，负数 = 机身往相机一侧退。
 * dy 是相对工具模型原点的垂直偏移。
 */
const TOOL_COLLIDER = {
  vacuum: { head: { dz: 0.04, r: 0.19, dy: -0.02 }, body: { dz: -0.3, r: 0.09, dy: 0.1 } },
  spray: { head: { dz: 0.02, r: 0.06, dy: 0.0 }, body: { dz: -0.32, r: 0.075, dy: 0.12 } },
  brush: { head: { dz: 0.0, r: 0.1, dy: -0.04 }, body: { dz: -0.12, r: 0.07, dy: 0.06 } },
  extract: { head: { dz: 0.02, r: 0.13, dy: -0.02 }, body: { dz: -0.22, r: 0.08, dy: 0.08 } },
  dryer: { head: { dz: 0.02, r: 0.1, dy: 0.0 }, body: { dz: -0.14, r: 0.07, dy: 0.07 } },
  washer: { head: { dz: 0.04, r: 0.09, dy: 0.02 }, body: { dz: -0.24, r: 0.09, dy: 0.12 } },
};

function std(color, opts = {}) {
  const { detail = true, repeat = 5, normalScale = 0.4, ...rest } = opts;
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, ...rest });
  if (detail) {
    applySurfaceDetail(mat, { maps: getSurfaceMaps(), repeat, normalScale });
  }
  return mat;
}

/**
 * 喷射锥（issue #10）：顶点在喷口 (~y=height, z=+apexZ)，底面是毯面上的覆盖圆。
 * 用来替换原先「地毯上只看到一个圆圈」的反馈：锥形射流 + 落地圆环一起显示喷到哪。
 */
function buildJetConeGeo(radius, height, apexZ, segs = 28) {
  const pos = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    pos.push(
      0, height, apexZ,
      Math.cos(a0) * radius, 0, Math.sin(a0) * radius,
      Math.cos(a1) * radius, 0, Math.sin(a1) * radius
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildToolModels() {
  const models = {};
  const root = new THREE.Group();

  // ── 吸尘器 ──
  {
    const g = new THREE.Group();
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.055, 0.2), std(0x2e3a40, { metalness: 0.35, roughness: 0.45 }));
    head.position.y = 0.07;
    head.castShadow = true;
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.03, 0.035), std(0x1c2429, { metalness: 0.4 }));
    lip.position.set(0, 0.045, 0.1);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.012, 0.05), std(0xd9cfba, { roughness: 0.8 }));
    strip.position.set(0, 0.1, 0.045);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.07, 18), std(0x4a5d65, { metalness: 0.4 }));
    dome.position.set(0, 0.13, 0);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.13, -0.02),
      new THREE.Vector3(0.02, 0.38, -0.12),
      new THREE.Vector3(0.12, 0.64, -0.28),
      new THREE.Vector3(0.22, 0.86, -0.42),
      new THREE.Vector3(0.26, 1.02, -0.52),
    ]);
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 26, 0.024, 8), std(0x5b6b73, { metalness: 0.5, roughness: 0.4 }));
    pipe.castShadow = true;
    g.add(head, lip, strip, dome, pipe);
    models.vacuum = g;
  }

  // ── 清洁喷雾 ──
  {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.28, 20), std(0xe7e0ce, { roughness: 0.5 }));
    body.position.y = 0.18;
    body.castShadow = true;
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.077, 0.079, 0.09, 20), std(0xc96f4a, { roughness: 0.65 }));
    label.position.y = 0.17;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.06, 14), std(0x3b2f2a));
    collar.position.y = 0.35;
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.036, 0.14), std(0xd8d2c2));
    neck.position.set(0, 0.375, 0.055);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 0.11, 10), std(0x3f5b4a, { metalness: 0.3 }));
    nozzle.rotation.x = Math.PI / 2.25;
    nozzle.position.set(0, 0.352, 0.135);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.06, 0.028), std(0xe9e3d5));
    trigger.position.set(0, 0.315, 0.105);
    g.add(body, label, collar, neck, nozzle, trigger);
    g.userData.label = label;
    models.spray = g;
  }

  // ── 刷子 ──
  {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.065, 0.22), std(0xa9764a, { roughness: 0.75 }));
    base.position.y = 0.125;
    base.castShadow = true;
    const topTrim = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.02, 0.24), std(0x8a5e38, { roughness: 0.8 }));
    topTrim.position.y = 0.155;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 20, Math.PI), std(0xc79260, { roughness: 0.65 }));
    handle.position.set(0, 0.16, 0);
    handle.castShadow = true;
    g.add(base, topTrim, handle);
    // 刷毛
    const bristleGeo = new THREE.CylinderGeometry(0.011, 0.009, 0.095, 6);
    const bristleMat = std(0x7c5e3c, { roughness: 0.95 });
    const cols = 9;
    const rows = 4;
    const inst = new THREE.InstancedMesh(bristleGeo, bristleMat, cols * rows);
    const m4 = new THREE.Matrix4();
    let k = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        m4.makeTranslation(-0.18 + (c * 0.36) / (cols - 1), 0.045, -0.075 + (r * 0.15) / (rows - 1));
        inst.setMatrixAt(k++, m4);
      }
    }
    inst.castShadow = false;
    g.add(inst);
    models.brush = g;
  }

  // ── 抽洗机 ──
  {
    const g = new THREE.Group();
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.06, 0.16),
      std(0x34526b, { roughness: 0.35, metalness: 0.35, transparent: true, opacity: 0.92, detail: false })
    );
    head.position.y = 0.09;
    head.castShadow = true;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.035), std(0x9fd0e6, { roughness: 0.15, transparent: true, opacity: 0.85, detail: false }));
    glass.position.set(0, 0.105, 0.065);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.018, 0.04), std(0x22313d, { metalness: 0.5 }));
    blade.position.set(0, 0.055, -0.085);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.12, 0),
      new THREE.Vector3(0.04, 0.32, -0.13),
      new THREE.Vector3(0.22, 0.62, -0.3),
      new THREE.Vector3(0.46, 0.85, -0.46),
      new THREE.Vector3(0.62, 0.98, -0.56),
    ]);
    const hose = new THREE.Mesh(new THREE.TubeGeometry(curve, 30, 0.028, 8), std(0x2a3d4d, { metalness: 0.3, roughness: 0.5 }));
    hose.castShadow = true;
    g.add(head, glass, blade, hose);
    models.extract = g;
  }

  // ── 吹梳机 ──
  {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.34, 20), std(0xebe4d6, { roughness: 0.45 }));
    body.rotation.z = Math.PI / 2;
    body.position.y = 0.25;
    body.castShadow = true;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.084, 0.09, 20), std(0x3f5b4a, { roughness: 0.6 }));
    band.rotation.z = Math.PI / 2;
    band.position.y = 0.25;
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.09, 0.15, 18), std(0xb9b3a3, { roughness: 0.5, metalness: 0.25 }));
    nozzle.position.set(0, 0.135, 0);
    const comb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.16), std(0x3f5b4a, { roughness: 0.6 }));
    comb.position.set(0, 0.05, 0);
    const teethGeo = new THREE.BoxGeometry(0.018, 0.07, 0.018);
    const teethMat = std(0xd8d2c2, { roughness: 0.55 });
    const teeth = new THREE.InstancedMesh(teethGeo, teethMat, 10);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 10; i++) {
      m4.makeTranslation(-0.18 + i * 0.04, 0.02, 0);
      teeth.setMatrixAt(i, m4);
    }
    g.add(body, band, nozzle, comb, teeth);
    models.dryer = g;
  }

  // ── 高压洗车机（issue #2）──
  {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.3), std(0xd9762f, { roughness: 0.45, metalness: 0.2 }));
    body.position.set(0, 0.21, -0.17);
    body.castShadow = true;
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.24, 16), std(0x2f3d4a, { roughness: 0.5, metalness: 0.25 }));
    tank.rotation.x = Math.PI / 2;
    tank.position.set(0, 0.14, -0.4);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.2, 0.075), std(0x1f2933, { roughness: 0.85 }));
    grip.position.set(0, 0.12, 0.03);
    grip.rotation.x = -0.28;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.034, 0.26, 12), std(0x9aa3ad, { metalness: 0.55, roughness: 0.35 }));
    barrel.rotation.x = Math.PI / 2 - 0.5; // 略微朝下，喷嘴对着毯子
    barrel.position.set(0, 0.2, 0.11);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.026, 0.09, 12), std(0xe8b54d, { metalness: 0.4, roughness: 0.4 }));
    nozzle.rotation.x = Math.PI / 2 - 0.5;
    nozzle.position.set(0, 0.14, 0.24);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.12, -0.5),
      new THREE.Vector3(0.02, 0.2, -0.72),
      new THREE.Vector3(0.14, 0.44, -0.9),
      new THREE.Vector3(0.3, 0.78, -0.94),
    ]);
    const hose = new THREE.Mesh(new THREE.TubeGeometry(curve, 26, 0.026, 8), std(0x2a3d4d, { roughness: 0.55, metalness: 0.2 }));
    hose.castShadow = true;
    g.add(body, tank, grip, barrel, nozzle, hose);
    models.washer = g;
  }

  for (const key of Object.keys(models)) {
    models[key].visible = false;
    // YXZ：先绕 Y 做「朝向相机」的偏航，再在工具自身坐标系里做按压 / 移动倾斜（issue #15）
    models[key].rotation.order = 'YXZ';
    root.add(models[key]);
  }
  return { root, models };
}

function buildProps(level) {
  const { w, h } = level.size;
  const group = new THREE.Group();

  // 水桶
  const bucket = new THREE.Group();
  const bucketMat = std(0x5e7a84, { metalness: 0.35, roughness: 0.5, side: THREE.DoubleSide });
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.26, 24, 1, true), bucketMat);
  shell.position.y = 0.13;
  shell.castShadow = true;
  const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.015, 24), std(0x4a636c, { metalness: 0.3 }));
  bottom.position.y = 0.008;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 8, 28), std(0x7d9aa5, { metalness: 0.5, roughness: 0.35 }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.26;
  const waterMat = std(0x5c7f9a, { roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.9, detail: false });
  const water = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.145, 0.22, 20), waterMat);
  water.position.y = 0.01;
  water.scale.y = 0.02;
  bucket.add(shell, bottom, rim, water);
  bucket.position.set(-w / 2 - 0.17, 0, -h / 2 + 0.08);
  bucket.rotation.y = 0.4;
  group.add(bucket);

  // 绿植
  const plant = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.085, 0.2, 16), std(0xc96f4a, { roughness: 0.7 }));
  pot.position.y = 0.1;
  pot.castShadow = true;
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.015, 16), std(0x4a3728, { roughness: 0.95 }));
  soil.position.y = 0.195;
  plant.add(pot, soil);
  const leafMat = std(0x3f5b4a, { roughness: 0.75 });
  // 叶子单独成组：被工具扫到时可以整体摆一下（软质部分不该像盆一样硬邦邦）
  const leafGroup = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), leafMat);
    const a = (i / 6) * Math.PI * 2;
    leaf.scale.set(0.5, 1.55, 0.35);
    leaf.position.set(Math.cos(a) * 0.07, 0.3 + (i % 2) * 0.07, Math.sin(a) * 0.07);
    leaf.rotation.set(Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55);
    leaf.castShadow = true;
    leafGroup.add(leaf);
  }
  plant.add(leafGroup);
  plant.position.set(w / 2 + 0.14, 0, -h / 2 + 0.04);
  group.add(plant);

  // 清洁剂瓶（道具）
  const bottle = new THREE.Group();
  const bBody = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.19, 14), std(0xf2ecdd, { roughness: 0.4 }));
  bBody.position.y = 0.095;
  bBody.castShadow = true;
  const bCap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.05, 14), std(0x3f5b4a));
  bCap.position.y = 0.215;
  const bBand = new THREE.Mesh(new THREE.CylinderGeometry(0.057, 0.058, 0.055, 14), std(0xe8b54d, { roughness: 0.6 }));
  bBand.position.y = 0.09;
  bottle.add(bBody, bCap, bBand);
  bottle.position.set(w / 2 + 0.09, 0, h / 2 - 0.08);
  group.add(bottle);

  // 道具的碰撞体（issue #21）：立在地板上的圆柱
  //   radius/height 决定能不能被工具撞到；mass 决定被推动的难易程度
  const propDefs = [
    { group: bucket, radius: 0.2, height: 0.27, mass: 1.5 }, // 装着水的桶，最沉
    { group: plant, radius: 0.12, height: 0.38, mass: 0.8, swayGroup: leafGroup },
    { group: bottle, radius: 0.062, height: 0.21, mass: 0.4 }, // 空瓶最轻，一撞就倒
  ];

  return { group, water, propDefs };
}

export function createGameScene(container, level) {
  const canvasHost = container;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  canvasHost.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', '地毯清洁场景');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#DFD0B8');
  // 远景微微压暗，把空间拉开（也让画面不再是「一片亮」）
  scene.fog = new THREE.Fog('#DFD0B8', 5.5, 17);

  const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 60);

  // ── 光照 ─────────────────────────────────────────────
  // 好光影不是加灯，而是**先关掉到处补亮的假环境光，敢于留住阴影和暗部**。
  // 原来半球光强度 0.95，把每个角落无差别刷亮 → 画面泛白发灰、材质像塑料。
  // 现在只留一点点天光做底，主导权交给有方向的暖光 + 一盏冷补光做冷暖分离。
  const hemi = new THREE.HemisphereLight('#cfe0ff', '#6b5847', 0.28);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#ffe3b8', 2.35);
  sun.position.set(-2.4, 4.4, 2.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -3.2;
  sun.shadow.camera.right = 3.2;
  sun.shadow.camera.top = 3.2;
  sun.shadow.camera.bottom = -3.2;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 12;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.012;
  scene.add(sun);

  // 冷色补光：对侧、不投影，制造冷暖反差（暗部因此有颜色，不是死黑）
  const fill = new THREE.DirectionalLight('#9fc0ff', 0.42);
  fill.position.set(3.6, 2.2, -2.8);
  scene.add(fill);

  // 地面反弹光：从下往上的暖弱光，避免物体底部死黑
  const bounce = new THREE.DirectionalLight('#ffcb96', 0.2);
  bounce.position.set(0.6, -1.4, 1.8);
  scene.add(bounce);

  // ── 环境反射 ─────────────────────────────────────────
  // 平庸的照明下，再正确的材质也是休眠的；放进有明暗反差的环境里才醒得过来。
  // 程序化生成一张「室内」环境贴图（窗户冷光 + 地面暖反弹），给光滑面提供空间反射。
  const envMap = makeRoomEnvironment(renderer);
  scene.environment = envMap;
  scene.environmentIntensity = 0.5;

  // 木地板
  const woodTex = new THREE.CanvasTexture(makeWoodCanvas());
  woodTex.colorSpace = THREE.SRGBColorSpace;
  woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
  woodTex.repeat.set(2.4, 2.4);
  woodTex.anisotropy = 4;
  const floorMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.86, metalness: 0.0 });
  // 木地板也要有微观起伏：否则它是一张贴图，不是一个被踩过的地面
  applySurfaceDetail(floorMat, { maps: getSurfaceMaps(), repeat: 14, normalScale: 0.5 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // 地毯
  const carpet = createCarpet(level);
  for (const m of carpet.meshes) scene.add(m);

  // 道具
  const props = buildProps(level);
  scene.add(props.group);

  // ── 道具与工具的碰撞交互（issue #21） ────────────────────
  // 慢速接触：道具被推开（位置改变）；快速撞击：道具被撞倒并累积损伤。
  const propPhysics = createPropPhysics(props.propDefs);
  // 破损痕迹：道具脚下的碎屑贴片，随损伤淡入
  const scuffTex = makeScuffTexture();
  const scuffMat = new THREE.MeshBasicMaterial({
    map: scuffTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const scuffMeshes = [];
  for (const def of props.propDefs) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), scuffMat.clone());
    m.rotation.x = -Math.PI / 2;
    m.position.set(def.group.position.x, 0.004, def.group.position.z);
    m.renderOrder = 1;
    scene.add(m);
    scuffMeshes.push(m);
  }

  // 粒子
  const particles = new Particles(900);
  scene.add(particles.points);

  // 工具
  const tools = buildToolModels();
  // 汽车脚垫关卡的地台最小（1.4×1.3 m），工具按比例缩小一点才不会挡住操作区
  const toolScale = level.mats ? 0.82 : 1;
  if (toolScale !== 1) {
    for (const m of Object.values(tools.models)) m.scale.setScalar(toolScale);
  }
  scene.add(tools.root);

  // 喷射锥形指示（issue #10）：喷口 → 毯面覆盖圆的一束锥形射流 + 落地圆环
  // 只在选中「清洁喷雾」时显示，颜色随清洁剂变化，按下时更亮
  const sprayRadius = (toolRadius('spray') / GRID) * level.size.w; // 网格半径 → 世界坐标米
  const jetGroup = new THREE.Group();
  const jetConeMat = new THREE.MeshBasicMaterial({
    color: 0x8fd0ff,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const jetCone = new THREE.Mesh(buildJetConeGeo(sprayRadius * 0.9, 0.3, 0.11), jetConeMat);
  jetCone.position.y = 0.02;
  const jetRingMat = new THREE.MeshBasicMaterial({
    color: 0x8fd0ff,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const jetRing = new THREE.Mesh(new THREE.RingGeometry(sprayRadius * 0.86, sprayRadius, 44), jetRingMat);
  jetRing.rotation.x = -Math.PI / 2;
  jetRing.position.y = 0.035;
  jetGroup.add(jetCone, jetRing);
  jetGroup.visible = false;
  scene.add(jetGroup);

  // 高压冲洗时沿脚垫边缘流出的泥水（纯视觉：粒子 + 地板上渐渐晕开的泥水渍）
  const matInfos = matRegions(level).map((mat) => ({ mat, rect: matWorldRect(level, mat) }));
  const runoffGroup = new THREE.Group();
  const puddleCanvas = document.createElement('canvas');
  puddleCanvas.width = puddleCanvas.height = 128;
  {
    const pc = puddleCanvas.getContext('2d');
    const blobs = [
      [64, 64, 60],
      [42, 62, 34],
      [86, 58, 36],
      [66, 86, 32],
    ];
    for (const [cx, cy, rr] of blobs) {
      const g = pc.createRadialGradient(cx, cy, 2, cx, cy, rr);
      g.addColorStop(0, 'rgba(54,38,22,0.86)');
      g.addColorStop(0.55, 'rgba(58,42,24,0.62)');
      g.addColorStop(1, 'rgba(58,42,24,0)');
      pc.fillStyle = g;
      pc.beginPath();
      pc.arc(cx, cy, rr, 0, Math.PI * 2);
      pc.fill();
    }
  }
  const puddleTex = new THREE.CanvasTexture(puddleCanvas);
  puddleTex.colorSpace = THREE.SRGBColorSpace;
  // 水面要受光：不受光的色块一眼就假；改成光滑的标准材质后能反出环境
  const puddleMat = new THREE.MeshStandardMaterial({
    map: puddleTex,
    color: 0x6b5236,
    roughness: 0.12,
    metalness: 0.0,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const puddles = [];
  for (const info of matInfos) {
    const { rect } = info;
    const spots = [
      [rect.x - rect.w / 2 - 0.045, rect.z + rect.h * 0.16],
      [rect.x + rect.w / 2 + 0.045, rect.z - rect.h * 0.18],
      [rect.x - rect.w * 0.16, rect.z + rect.h / 2 + 0.04],
      [rect.x + rect.w * 0.2, rect.z - rect.h / 2 - 0.04],
    ];
    for (const [x, z] of spots) {
      const geo = new THREE.CircleGeometry(0.075, 20);
      const mesh = new THREE.Mesh(geo, puddleMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, 0.012, z);
      mesh.scale.setScalar(0.001);
      runoffGroup.add(mesh);
      puddles.push({ mesh, phase: Math.random() * Math.PI * 2 });
    }
  }
  runoffGroup.visible = matInfos.length > 0;
  scene.add(runoffGroup);

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const planeY = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.02);
  const hit = new THREE.Vector3();

  const state = {
    toolId: 'vacuum',
    toolX: 0,
    toolZ: 0,
    toolVX: 0, // 工具在世界里的速度（碰撞响应要用，issue #21）
    toolVZ: 0,
    inited: false,
    down: false,
    bob: 0,
    spawnAcc: { dust: 0, mist: 0, bubble: 0, drop: 0, air: 0, jet: 0, runoff: 0, mudSplash: 0 },
    reduced: false,
    mistColor: [0.78, 0.9, 1],
  };
  const { w, h } = level.size;
  // 相机轨道状态（缩放 / 旋转 / 平移，issue #4）；baseD 是「铺满地毯」的自适应距离
  const rig = createCameraRig({ halfW: w / 2, halfH: h / 2, baseElev: BASE_ELEVATION });
  let baseD = 4;
  const fitCorners = [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [-w / 2, h / 2],
    [w / 2, h / 2],
  ];
  const fitProbe = new THREE.Vector3();

  function setTool(id) {
    state.toolId = id;
    for (const key of Object.keys(tools.models)) {
      tools.models[key].visible = key === id;
    }
  }

  function resize() {
    const cw = container.clientWidth || 1;
    const ch = container.clientHeight || 1;
    renderer.setSize(cw, ch, false);
    camera.aspect = cw / ch;
    camera.updateProjectionMatrix();
    fitCamera();
  }

  function applyCamera() {
    const pose = cameraPose(rig, baseD, BASE_TARGET_Z);
    camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    camera.updateMatrixWorld();
  }

  // 用初始正面视角反推「刚好铺满画面」的距离 baseD，再套用当前轨道状态
  function fitCamera() {
    const poseRot = { ...rig, az: 0, elev: rig.baseElev, zoom: 1, panX: 0, panZ: 0 };
    let d = 4;
    for (let it = 0; it < 7; it++) {
      const pose = cameraPose(poseRot, d, BASE_TARGET_Z);
      camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
      camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
      camera.updateMatrixWorld();
      let m = 0;
      for (const [x, z] of fitCorners) {
        fitProbe.set(x, 0.02, z).project(camera);
        m = Math.max(m, Math.abs(fitProbe.x), Math.abs(fitProbe.y));
      }
      if (m < 0.001) break;
      d = (d * m) / 0.73;
    }
    baseD = d;
    applyCamera();
  }

  /* ── 相机控制（屏幕像素增量 → 轨道状态） ── */

  function orbitCamera(dxPx, dyPx) {
    orbitCameraRig(rig, -dxPx * ORBIT_SPEED, dyPx * ORBIT_SPEED);
    applyCamera();
  }

  function zoomCamera(factor) {
    zoomCameraRig(rig, factor);
    applyCamera();
  }

  function zoomCameraByWheel(deltaY) {
    zoomCamera(Math.exp(deltaY * ZOOM_WHEEL_SPEED));
  }

  // 每屏幕像素对应地毯平面上的米数（随缩放变化），用于平移跟手
  function worldPerPixel() {
    const hPx = container.clientHeight || 1;
    const dist = baseD * rig.zoom;
    return (2 * Math.tan((camera.fov * Math.PI) / 360) * dist) / hPx;
  }

  function panCamera(dxPx, dyPx) {
    const wpp = worldPerPixel();
    panCameraRig(rig, -dxPx * wpp, dyPx * wpp);
    applyCamera();
  }

  function resetCamera() {
    resetCameraRig(rig);
    applyCamera();
  }

  function cameraState() {
    return {
      az: rig.az,
      elev: rig.elev,
      zoom: rig.zoom,
      panX: rig.panX,
      panZ: rig.panZ,
      baseD,
      position: camera.position.toArray(),
    };
  }

  /**
   * 屏幕坐标 → 地毯上的点。
   * 优先对脚垫 mesh 做射线拾取：命中时用交点的 uv 反推网格坐标
   * （多块脚垫时 uv 已经被映射到各自的状态纹理子区域，见 carpet.js）。
   * 没命中就退回数学平面求交，工具仍能跟随指针（与旧行为一致）。
   */
  function screenToCarpet(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(carpet.pickMeshes, false);
    for (const inter of hits) {
      if (!inter.uv) continue;
      return {
        x: inter.point.x,
        z: inter.point.z,
        gx: inter.uv.x * N,
        gy: inter.uv.y * N,
      };
    }
    if (!raycaster.ray.intersectPlane(planeY, hit)) return null;
    return {
      x: hit.x,
      z: hit.z,
      gx: ((hit.x + w / 2) / w) * N,
      gy: ((h / 2 - hit.z) / h) * N,
    };
  }

  setTool(state.toolId);
  resize();

  /** 世界坐标 → 所在脚垫上的网格格（与 carpet.js 的 uv 映射一致） */
  function matCellAt(px, pz, world) {
    if (!world || !matInfos.length) return null;
    for (const info of matInfos) {
      const { mat, rect } = info;
      const lx = px - rect.x;
      const ly = rect.z - pz;
      if (Math.abs(lx) <= rect.w / 2 && Math.abs(ly) <= rect.h / 2) {
        const u = (lx + rect.w / 2) / rect.w;
        // ly 是脚垫局部坐标（+y 远离相机 = gy1 一侧），所以 v 要随 ly 增大而增大，
        // 与 carpet.js 的 uv 映射一致；写成 (h/2 - ly) 会把前后调换，
        // 读到的泥沙是垫子另一头的（issue #2：泥水飞溅强度会错位）。
        const v = (rect.h / 2 + ly) / rect.h;
        const gx = Math.min(N - 1, Math.max(0, Math.floor(mat.gx0 + u * (mat.gx1 - mat.gx0))));
        const gy = Math.min(N - 1, Math.max(0, Math.floor(mat.gy0 + v * (mat.gy1 - mat.gy0))));
        const i = gy * N + gx;
        return {
          info,
          mud: world.mud ? world.mud[i] || 0 : 0,
          susp: world.susp ? world.susp[i] || 0 : 0,
        };
      }
    }
    return null;
  }

  /** 指针所在脚垫的最近边缘点 + 向外法线 */
  function nearestMatEdge(info, px, pz) {
    const r = info.rect;
    const left = r.x - r.w / 2;
    const right = r.x + r.w / 2;
    const near = r.z + r.h / 2;
    const far = r.z - r.h / 2;
    const dl = Math.abs(px - left);
    const dr = Math.abs(px - right);
    const dn = Math.abs(pz - near);
    const df = Math.abs(pz - far);
    const m = Math.min(dl, dr, dn, df);
    if (m === dl) return { x: left, z: pz, nx: -1, nz: 0, tx: 0, tz: 1 };
    if (m === dr) return { x: right, z: pz, nx: 1, nz: 0, tx: 0, tz: 1 };
    if (m === dn) return { x: px, z: near, nx: 0, nz: 1, tx: 1, tz: 0 };
    return { x: px, z: far, nx: 0, nz: -1, tx: 1, tz: 0 };
  }

  const spawnAcc = state.spawnAcc;

  function emit(dt, px, py, pz, speed, world) {
    const tool = state.toolId;
    const down = state.down;
    if (!down) return;
    const reduceK = state.reduced ? 0.5 : 1;
    if (tool === 'vacuum') {
      spawnAcc.dust += dt * 64 * reduceK;
      while (spawnAcc.dust >= 1) {
        spawnAcc.dust--;
        const a = Math.random() * Math.PI * 2;
        const r = 0.06 + Math.random() * 0.22;
        const x = px + Math.cos(a) * r;
        const z = pz + Math.sin(a) * r * 0.6;
        particles.spawn({
          x,
          y: 0.02 + Math.random() * 0.04,
          z,
          vx: (px - x) * 3.2 + (Math.random() - 0.5) * 0.15,
          vy: 0.35 + Math.random() * 0.4,
          vz: (pz - z) * 3.2 + (Math.random() - 0.5) * 0.15,
          life: 0.36 + Math.random() * 0.2,
          size: 0.02 + Math.random() * 0.024,
          color: [0.62, 0.54, 0.4],
          alpha: 0.85,
          gravity: -0.3,
          drag: 2.4,
        });
      }
    } else if (tool === 'spray') {
      const det = DETERGENTS[state.detergent] || DETERGENTS.general;
      const R = (toolRadius('spray') / N) * w; // 喷雾覆盖半径（世界坐标）
      const basis = cameraBasis(rig.az);
      // (a) 雾滴：从喷口（相机一侧）出发、落在覆盖圆内，形成看得见的锥形射流（issue #10 / #15）
      spawnAcc.mist += dt * 120 * reduceK;
      while (spawnAcc.mist >= 1) {
        spawnAcc.mist--;
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * R;
        const tx = px + Math.cos(a) * rr;
        const tz = pz + Math.sin(a) * rr;
        const jx = (Math.random() - 0.5) * 0.04;
        const jz = (Math.random() - 0.5) * 0.04;
        const ox = px + basis.back.x * 0.11 + jx;
        const oz = pz + basis.back.z * 0.11 + jz;
        const oy = 0.24 + (Math.random() - 0.5) * 0.04;
        const T = 0.15 + Math.random() * 0.07;
        particles.spawn({
          x: ox,
          y: oy,
          z: oz,
          vx: (tx - ox) / T,
          vy: (0.03 - oy) / T,
          vz: (tz - oz) / T,
          life: T,
          size: 0.014 + Math.random() * 0.016,
          grow: 0.05,
          color: state.mistColor,
          alpha: 0.5,
          gravity: -0.25,
          drag: 0.6,
        });
      }
      // (b) 泡沫：按清洁剂形态落在毯面覆盖区域内（issue #1 追加 / #10）
      //     通用 = 大颗透明皂泡（少、大、慢）；大力橙 = 白色厚泡沫（量大）；
      //     爆炸盐 = 密集小泡（小而多、轻快、最难洗）
      const k = det.foamKind;
      const foamRate = k === 1 ? 18 : k === 2 ? 80 : 100;
      spawnAcc.bubble += dt * foamRate * reduceK;
      while (spawnAcc.bubble >= 1) {
        spawnAcc.bubble--;
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * R * 0.92;
        const fx = px + Math.cos(a) * rr;
        const fz = pz + Math.sin(a) * rr;
        if (k === 1) {
          particles.spawn({
            x: fx,
            y: 0.03,
            z: fz,
            vx: 0,
            vy: 0.04 + Math.random() * 0.05,
            vz: 0,
            life: 0.9 + Math.random() * 0.6,
            size: 0.1 + Math.random() * 0.11,
            grow: 0.03,
            color: det.foamColor,
            alpha: 0.9,
            gravity: 0.04,
            drag: 1.8,
            mode: 1, // 泡泡环：透明泡身 + 亮泡壁
          });
        } else if (k === 2) {
          particles.spawn({
            x: fx,
            y: 0.03,
            z: fz,
            vx: (Math.random() - 0.5) * 0.08,
            vy: 0.1 + Math.random() * 0.1,
            vz: (Math.random() - 0.5) * 0.08,
            life: 0.55 + Math.random() * 0.45,
            size: 0.05 + Math.random() * 0.055,
            grow: 0.03,
            color: det.foamColor,
            alpha: 0.92,
            gravity: 0.18,
            drag: 2.2,
          });
        } else {
          particles.spawn({
            x: fx,
            y: 0.03,
            z: fz,
            vx: (Math.random() - 0.5) * 0.12,
            vy: 0.14 + Math.random() * 0.14,
            vz: (Math.random() - 0.5) * 0.12,
            life: 0.32 + Math.random() * 0.28,
            size: 0.022 + Math.random() * 0.03,
            grow: 0.015,
            color: det.foamColor,
            alpha: 0.85,
            gravity: 0.12,
            drag: 2.4,
          });
        }
      }
    } else if (tool === 'brush') {
      const rate = 26 + Math.min(60, speed * 30);
      spawnAcc.bubble += dt * rate * reduceK;
      while (spawnAcc.bubble >= 1) {
        spawnAcc.bubble--;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.22;
        particles.spawn({
          x: px + Math.cos(a) * r,
          y: 0.02 + Math.random() * 0.03,
          z: pz + Math.sin(a) * r * 0.65,
          vx: Math.cos(a) * 0.22 + (Math.random() - 0.5) * 0.2,
          vy: 0.18 + Math.random() * 0.28,
          vz: Math.sin(a) * 0.22,
          life: 0.55 + Math.random() * 0.5,
          size: 0.022 + Math.random() * 0.026,
          grow: 0.02,
          color: [1, 1, 1],
          alpha: 0.8,
          gravity: 0.28,
          drag: 2.2,
        });
      }
    } else if (tool === 'extract') {
      spawnAcc.drop += dt * 60 * reduceK;
      while (spawnAcc.drop >= 1) {
        spawnAcc.drop--;
        const a = Math.random() * Math.PI * 2;
        const r = 0.05 + Math.random() * 0.2;
        const x = px + Math.cos(a) * r;
        const z = pz + Math.sin(a) * r * 0.6;
        particles.spawn({
          x,
          y: 0.02 + Math.random() * 0.03,
          z,
          vx: (px - x) * 4.2,
          vy: 0.3 + Math.random() * 0.3,
          vz: (pz - z) * 4.2,
          life: 0.32 + Math.random() * 0.15,
          size: 0.016 + Math.random() * 0.016,
          color: [0.27, 0.19, 0.11],
          alpha: 0.85,
          gravity: -0.25,
          drag: 2.8,
        });
      }
    } else if (tool === 'washer') {
      // 高压水柱：从喷嘴（视野正前方一侧）斜向下打，落地后溅开（issue #2 / #15 随相机朝向）
      const basis = cameraBasis(rig.az);
      spawnAcc.jet += dt * 170 * reduceK;
      while (spawnAcc.jet >= 1) {
        spawnAcc.jet--;
        const a = (Math.random() - 0.5) * 0.55;
        const r = 0.02 + Math.random() * 0.09;
        const ground = Math.random() < 0.4;
        const lat = Math.sin(a) * r;
        const fOff = 0.2 + Math.cos(a) * r * 0.6;
        const vf = Math.cos(a) * (ground ? 1.2 : 0.7) + 0.25;
        const vl = Math.sin(a) * (ground ? 1.4 : 0.9);
        particles.spawn({
          x: px + basis.fwd.x * fOff + basis.right.x * lat,
          y: ground ? 0.03 + Math.random() * 0.03 : 0.16 + Math.random() * 0.05,
          z: pz + basis.fwd.z * fOff + basis.right.z * lat,
          vx: basis.fwd.x * vf + basis.right.x * vl,
          vy: ground ? 0.5 + Math.random() * 0.5 : -1.9 - Math.random() * 1.2,
          vz: basis.fwd.z * vf + basis.right.z * vl,
          life: ground ? 0.22 + Math.random() * 0.14 : 0.14 + Math.random() * 0.07,
          size: 0.013 + Math.random() * 0.015,
          color: [0.8, 0.91, 1],
          alpha: ground ? 0.5 : 0.72,
          gravity: ground ? -1.6 : -3.4,
          drag: ground ? 2.4 : 0.5,
        });
      }
      // 泥水飞溅 + 从脚垫边缘流到车厢地板（反馈第 2 条）
      const cell = matCellAt(px, pz, world);
      const dirty = cell ? Math.min(1, cell.mud * 1.4 + cell.susp * 1.1) : 0;
      if (cell && dirty > 0.02) {
        spawnAcc.mudSplash += dt * 90 * dirty * reduceK;
        while (spawnAcc.mudSplash >= 1) {
          spawnAcc.mudSplash--;
          const a = Math.random() * Math.PI * 2;
          const r = 0.03 + Math.random() * 0.24;
          const x = px + Math.cos(a) * r;
          const z = pz + Math.sin(a) * r * 0.65;
          particles.spawn({
            x,
            y: 0.025 + Math.random() * 0.04,
            z,
            vx: Math.cos(a) * (0.45 + Math.random() * 0.9),
            vy: 0.3 + Math.random() * 0.45,
            vz: Math.sin(a) * (0.35 + Math.random() * 0.7),
            life: 0.45 + Math.random() * 0.35,
            size: 0.02 + Math.random() * 0.024,
            grow: 0.024,
            color: [0.34, 0.23, 0.12],
            alpha: 0.72,
            gravity: -1.5,
            drag: 2.0,
          });
        }
        spawnAcc.runoff += dt * 70 * dirty * reduceK;
        while (spawnAcc.runoff >= 1) {
          spawnAcc.runoff--;
          const e = nearestMatEdge(cell.info, px, pz);
          const along = (Math.random() - 0.5) * 0.2;
          const x = e.x + e.tx * along + e.nx * 0.012;
          const z = e.z + e.tz * along + e.nz * 0.012;
          particles.spawn({
            x,
            y: 0.022 + Math.random() * 0.02,
            z,
            vx: e.nx * (0.38 + Math.random() * 0.55) + e.tx * (Math.random() - 0.5) * 0.35,
            vy: 0.015 + Math.random() * 0.06,
            vz: e.nz * (0.38 + Math.random() * 0.55) + e.tz * (Math.random() - 0.5) * 0.35,
            life: 0.7 + Math.random() * 0.55,
            size: 0.022 + Math.random() * 0.026,
            grow: 0.035,
            color: [0.3, 0.21, 0.12],
            alpha: 0.72,
            gravity: -0.7,
            drag: 1.15,
          });
        }
      }
    } else if (tool === 'dryer') {
      spawnAcc.air += dt * 44 * reduceK;
      while (spawnAcc.air >= 1) {
        spawnAcc.air--;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.18;
        particles.spawn({
          x: px + Math.cos(a) * r,
          y: 0.03 + Math.random() * 0.02,
          z: pz + Math.sin(a) * r * 0.6,
          vx: Math.cos(a) * (0.6 + Math.random() * 0.5),
          vy: 0.25 + Math.random() * 0.15,
          vz: Math.sin(a) * 0.35,
          life: 0.4 + Math.random() * 0.25,
          size: 0.03 + Math.random() * 0.03,
          color: [0.86, 0.93, 1],
          alpha: 0.34,
          gravity: 0.35,
          drag: 1.6,
          flicker: true,
          floor: false,
        });
      }
    }
  }

  function frame(dt, world, st) {
    // st: { pointer: {x,z}|null, down, speed, time }
    if (!state.inited && st.pointer) {
      state.toolX = st.pointer.x;
      state.toolZ = st.pointer.z;
      state.inited = true;
    }
    const prevToolX = state.toolX;
    const prevToolZ = state.toolZ;
    if (st.pointer) {
      const k = 1 - Math.exp(-dt * 22);
      state.toolX += (st.pointer.x - state.toolX) * k;
      state.toolZ += (st.pointer.z - state.toolZ) * k;
    }
    // 工具速度：指针可能被瞬移，夹一下免得一下把道具打飞
    const invDt = dt > 1e-4 ? 1 / dt : 0;
    state.toolVX = Math.max(-6, Math.min(6, (state.toolX - prevToolX) * invDt));
    state.toolVZ = Math.max(-6, Math.min(6, (state.toolZ - prevToolZ) * invDt));
    state.down = !!st.down;
    state.bob += dt * 2.1;

    // 清洁剂颜色：喷雾粒子 + 瓶身标签 + 喷射锥随清洁剂变化
    const det = DETERGENTS[world.detergent] || DETERGENTS.general;
    state.mistColor = hexToRgb01(det.color);
    const sprayLabel = tools.models.spray.userData.label;
    if (sprayLabel) sprayLabel.material.color.set(det.color);

    const model = tools.models[state.toolId];
    if (model) {
      const az = rig.az;
      const basis = cameraBasis(az);
      const hover = state.down ? 0.0 : 0.13;
      // 喷壶（issue #10 / #15）：瓶身向相机一侧后撤一点，瓶口向前倾斜正好对着指针处喷
      const backOff = state.toolId === 'spray' ? 0.34 : 0;
      model.position.set(
        state.toolX + basis.back.x * backOff,
        hover + Math.sin(state.bob) * 0.008,
        state.toolZ + basis.back.z * backOff
      );
      // 朝向随相机：把手 / 机身靠近相机，工作端指向视野正前方（issue #15）
      const yaw = toolYaw(az, state.toolId);
      const sp = Math.min(1, (st.speed || 0) / 2.2);
      let targetTiltX = state.down ? 0.05 + sp * 0.05 : -0.04;
      let targetTiltZ = state.down ? -sp * 0.08 : 0.03;
      if (state.toolId === 'spray') {
        // 喷瓶不再竖着：瓶口朝视野前方倾斜（按下时倾得更低，对着指针处）
        targetTiltX = state.down ? 0.82 : 0.34;
        targetTiltZ = state.down ? -sp * 0.03 : 0.02;
      } else if (TOOL_FORWARD_Z[state.toolId] > 0) {
        // 模型工作端在 +Z 的工具已整体转 180°，倾斜符号同步翻转以保持原观感
        targetTiltX = -targetTiltX;
        targetTiltZ = -targetTiltZ;
      }
      const k = Math.min(1, dt * 10);
      model.rotation.y = yaw;
      model.rotation.x += (targetTiltX - model.rotation.x) * k;
      model.rotation.z += (targetTiltZ - model.rotation.z) * k;

      // ── 工具碰撞体 → 道具响应（issue #21） ─────────────────
      // 工作端始终指向视野正前方（basis.fwd），机身在相机一侧（basis.back）。
      const col = TOOL_COLLIDER[state.toolId] || TOOL_COLLIDER.brush;
      const modelY = model.position.y;
      const spheres = [];
      for (const part of [col.head, col.body]) {
        spheres.push(
          makeSphere({
            x: state.toolX + basis.fwd.x * part.dz,
            y: Math.max(0.02, modelY + part.dy),
            z: state.toolZ + basis.fwd.z * part.dz,
            r: part.r,
            vx: state.toolVX,
            vz: state.toolVZ,
          })
        );
      }
      propPhysics.update(dt, spheres);
    }

    // 喷射锥形指示：只在喷雾工具时显示，颜色跟清洁剂，按下时更亮
    const spraying = state.toolId === 'spray';
    jetGroup.visible = spraying;
    if (spraying) {
      jetGroup.position.set(state.toolX, 0, state.toolZ);
      jetGroup.rotation.y = rig.az;
      jetConeMat.color.set(det.color);
      jetRingMat.color.set(det.color);
      const k = Math.min(1, dt * 12);
      jetConeMat.opacity += ((state.down ? 0.22 : 0.1) - jetConeMat.opacity) * k;
      jetRingMat.opacity += ((state.down ? 0.8 : 0.38) - jetRingMat.opacity) * k;
    }

    if (state.down) emit(dt, state.toolX, 0.02, state.toolZ, st.speed || 0, world);
    particles.update(dt);

    // 地毯纹理 + 工具凹陷
    carpet.update(world);
    carpet.setTime(st.time || 0);
    carpet.setBrush(state.toolX, state.toolZ, state.down ? 1 : 0);

    // 破损痕迹：道具脚下按损伤淡入
    for (let i = 0; i < propPhysics.states.length; i++) {
      const st2 = propPhysics.states[i];
      const m = scuffMeshes[i];
      m.material.opacity = Math.min(0.8, st2.damage * 0.9);
      m.visible = st2.damage > 0.02;
      m.position.set(st2.group.position.x, 0.004, st2.group.position.z);
    }

    // 冲下的泥水在脚垫边缘 / 车厢地板上晕开（纯视觉，不计入判定）
    const runoffStrength = Math.min(1, (world.runoff || 0) / 45);
    if (matInfos.length) {
      runoffGroup.visible = runoffStrength > 0.005;
      if (runoffStrength > 0.005) {
        const t = st.time || 0;
        for (const p of puddles) {
          const k = runoffStrength * (0.86 + 0.14 * Math.sin(t * 0.9 + p.phase));
          p.mesh.scale.setScalar(Math.max(0.001, k));
        }
        puddleMat.opacity = Math.min(0.88, runoffStrength * 0.85);
      }
    }

    // 水桶水位（抽出来的脏水）
    const fill = Math.min(1, world.waterExtracted / (N * N * 0.28));
    props.water.scale.y = Math.max(0.02, fill);
    props.water.position.y = 0.02 + 0.105 * fill;
    props.water.material.color.setRGB(0.36 - 0.1 * fill, 0.5 - 0.21 * fill, 0.6 - 0.28 * fill);

    renderer.render(scene, camera);
  }

  function dispose() {
    renderer.domElement.remove();
    carpet.dispose();
    particles.dispose();
    floor.geometry.dispose();
    floor.material.dispose();
    woodTex.dispose();
    envMap.dispose();
    jetCone.geometry.dispose();
    jetRing.geometry.dispose();
    jetConeMat.dispose();
    jetRingMat.dispose();
    for (const p of puddles) p.mesh.geometry.dispose();
    puddleMat.dispose();
    puddleTex.dispose();
    for (const m of scuffMeshes) {
      m.geometry.dispose();
      m.material.dispose();
    }
    scuffMat.dispose();
    scuffTex.dispose();
    props.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
    renderer.dispose();
  }

  return {
    frame,
    resize,
    screenToCarpet,
    setTool,
    dispose,
    renderer,
    camera,
    scene,
    state,
    propPhysics, // 道具的碰撞状态（调试 / 自动化测试用）
    orbitCamera,
    panCamera,
    zoomCamera,
    zoomCameraByWheel,
    resetCamera,
    cameraState,
  };
}
