/**
 * 地毯：PlaneGeometry + ShaderMaterial + 状态 DataTexture。
 * 每帧调用 update(world) 把 dust/stain/susp/wet/foam/loosen/damage/fluff/mud 刷进纹理。
 *
 * 多块脚垫（issue #2）：一张 128×128 的逻辑网格上可以摆多块脚垫，
 * 每块脚垫是独立的 mesh，共用同一张状态纹理，用 UV 子区域对应各自的网格范围。
 */
import * as THREE from 'three';
import { GRID } from '../sim/levels.js';
import { matOutline, matRegions, matWorldRect, matLocalToGrid } from '../sim/mats.js';
import { drawPattern, makeNoiseCanvas, dirtPalette, makePawMaskCanvas } from './textures.js';

const VERT = /* glsl */ `
  uniform vec3 uBrush; // 本地坐标 x, y, 强度
  uniform float uTime;
  attribute vec2 aPrintUv; // 印花贴图的 UV（**垫子局部** 0..1，与状态纹理的网格 UV 不同）
  varying vec2 vUv;
  varying vec2 vPrintUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vPrintUv = aPrintUv;
    vec3 p = position;
    float d = distance(p.xy, uBrush.xy);
    // 凹陷上限 0.018：地毯 mesh 在 y=0.02，凹太深会穿到 y=0 的木地板下面，
    // 看起来像毯面上出现一块圆形木地板（issue #10 缺陷）——必须留在地板之上
    float dip = smoothstep(0.35, 0.0, d) * 0.018 * uBrush.z;
    float ripple = (sin(p.x * 9.0 + uTime * 1.1) + sin(p.y * 7.0 - uTime * 0.8)) * 0.003;
    p.z += ripple - dip;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform sampler2D uTexC;
  uniform sampler2D uNoise;
  uniform sampler2D uPaw; // 猫爪印遮罩（白 = 有泥爪印）
  uniform float uPawOn;   // 0 = 不是宠物关卡，完全不影响原有观感
  uniform float uTime;
  uniform vec3 uDust;
  uniform vec3 uStain0;
  uniform vec3 uStain1;
  uniform vec3 uSusp;
  uniform vec3 uMud;
  varying vec2 vUv;
  varying vec2 vPrintUv;
  varying vec3 vWorld;

  void main() {
    // 印花（uMap）是**每块脚垫单独一张**的画布，用垫子局部 UV 采样；
    // 状态纹理（uTexA/B/C）是整张 128×128 网格，用网格 UV 采样。
    // 两套 UV 必须分开：混用会让游戏里只显示印花的一小块（issue #2 反馈）。
    vec4 baseTex = texture2D(uMap, vPrintUv);
    // 脚垫外形：纹样画布上垫子之外的像素是透明的，这里按 alpha 抠掉，
    // 剪影与 sim 层（泥沙只长在垫子上）用的是同一份多边形
    if (baseTex.a < 0.5) discard;
    vec3 base = baseTex.rgb;
    vec4 A = texture2D(uTexA, vUv);
    vec4 B = texture2D(uTexB, vUv);
    vec4 C = texture2D(uTexC, vUv);
    float dust = A.r, stain = A.g, susp = A.b, wet = A.a;
    float foam = B.r, loosen = B.g, damage = B.b, fluff = B.a;
    float mud = C.r;
    float foamKind = C.g; // 泡沫形态：0 无 / 1 通用(0.33) / 2 大力橙(0.67) / 3 爆炸盐(1.0)

    float grain = texture2D(uNoise, vUv * 20.0).r;
    float grain2 = texture2D(uNoise, vUv * 52.0 + vec2(0.37, 0.11)).r;

    vec3 col = base * (0.93 + 0.14 * grain);
    col *= 0.95 + 0.07 * fluff;

    float dmg = clamp(damage * 1.15, 0.0, 1.0);
    col = mix(col, vec3(0.88, 0.86, 0.82), dmg * (0.42 + 0.38 * grain2));

    // 固态泥沙：厚重、颗粒感强（issue #2）；留一点底下的 PET 纹样透出来
    float mudGrit = smoothstep(0.22, 0.78, grain2);
    float mudMask = clamp(mud * 0.88, 0.0, 1.0) * (0.78 + 0.34 * mudGrit);
    col = mix(col, uMud * (0.86 + 0.26 * mudGrit), mudMask);

    col = mix(col, uDust, clamp(dust * 0.70, 0.0, 1.0));
    vec3 stainCol = mix(uStain0, uStain1, clamp(loosen, 0.0, 1.0));
    // 猫爪印（issue #24）：sim 层的污渍只是粗粒泥块，真正的爪形由遮罩纹理给出。
    // 遮罩里的噪声让印边不那么规整——泥印不会是个几何图形。
    float pawRaw = texture2D(uPaw, vUv).r;
    float paw = mix(1.0, pawRaw * (0.84 + 0.30 * texture2D(uNoise, vUv * 2.0).r), uPawOn);
    col = mix(col, stainCol, clamp(stain * 0.92 * paw, 0.0, 1.0));
    col = mix(col, uSusp, clamp(susp * 0.80, 0.0, 1.0));

    col *= 1.0 - wet * 0.42;
    col = mix(col, col * vec3(0.86, 0.9, 0.98), wet * 0.35);

    // 泡沫（issue #1 追加 / #10）：三种清洁剂形态明显不同
    //   通用   = 大颗肥皂泡、透明（只有大泡轮廓，毯面纹理透得出来）
    //   大力橙 = 白色厚泡沫、不透明、覆盖均匀
    //   爆炸盐 = 密集高密度小泡、不透明
    float fa = clamp(foam * 1.25, 0.0, 1.0);
    float kOx = step(0.835, foamKind);
    float kOr = step(0.5, foamKind) * (1.0 - kOx);
    float kGe = clamp(1.0 - kOr - kOx, 0.0, 1.0);
    // 通用：大颗透明皂泡（低/中频噪点勾出大泡与泡壁）
    float bigBody = smoothstep(0.36, 0.52, grain);
    float bigRim = smoothstep(0.40, 0.50, grain) * (1.0 - smoothstep(0.56, 0.70, grain));
    float genA = fa * (0.08 + 0.2 * bigBody + 0.7 * bigRim);
    // 大力橙：白色厚泡沫（高频泡沫颗粒 + 厚覆盖）
    float orBub = smoothstep(0.28, 0.70, grain2);
    float orA = fa * (0.80 + 0.18 * orBub);
    // 爆炸盐：密集小泡（更细的泡粒 + 双频叠加）
    float oxBub = smoothstep(0.22, 0.52, grain2) * (0.55 + 0.45 * smoothstep(0.30, 0.70, grain));
    float oxA = fa * (0.56 + 0.38 * oxBub);

    vec3 foamCol =
      vec3(0.84, 0.94, 1.00) * kGe +
      vec3(0.99, 0.985, 0.96) * kOr +
      vec3(0.95, 0.975, 1.00) * kOx;
    float foamA = genA * kGe + orA * kOr + oxA * kOx;
    col = mix(col, foamCol, clamp(foamA, 0.0, 1.0));

    // 绒毛法线：细纤维 + 顺着绒毛方向拉长的第二层噪声。
    // 绒毛是**倒伏**的，不该是各向同性的颗粒——没有方向就没有材质。
    float fib = texture2D(uNoise, vUv * 120.0 + vec2(0.21, 0.63)).r;
    float fib2 = texture2D(uNoise, vUv * vec2(9.0, 46.0) + vec2(0.71, 0.13)).r;
    vec3 N = normalize(vec3(
      (grain2 - 0.5) * 0.40 + (fib - 0.5) * 0.30,
      1.0,
      (grain - 0.5) * 0.40 + (fib2 - 0.5) * 0.26
    ));
    vec3 L = normalize(vec3(-0.45, 0.86, 0.38));
    float ndl = max(dot(N, L), 0.0);
    // 留住暗部：光影层次比"到处刷亮"更接近真实
    col *= 0.62 + 0.46 * ndl;
    col += vec3(0.07, 0.052, 0.024) * ndl;

    vec3 V = normalize(cameraPosition - vWorld);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 40.0) * (0.22 + wet * 0.9 + foam * 0.4);
    col += vec3(1.0, 0.97, 0.90) * spec * 0.35;

    // 假窗户反射：绒面把环境里的窗光带反出来，湿区尤其明显
    vec3 R = reflect(-V, N);
    float win = smoothstep(0.15, 0.85, R.x * 0.5 + 0.5) * smoothstep(-0.35, 0.5, R.y);
    col += vec3(0.62, 0.70, 0.82) * win * (0.05 + wet * 0.22);

    // 边缘逆光：毯面的绒毛被侧光勾出来一点边
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    col += vec3(0.35, 0.30, 0.24) * rim * (0.22 + wet * 0.28);

    gl_FragColor = vec4(col, 1.0);
  }
`;

/** 圆角矩形 Shape（local XY，居中） */
function roundedRectShape(width, height, radius) {
  const x = -width / 2;
  const y = -height / 2;
  const r = Math.min(radius, width / 2, height / 2);
  const s = new THREE.Shape();
  s.moveTo(x + r, y);
  s.lineTo(x + width - r, y);
  s.quadraticCurveTo(x + width, y, x + width, y + r);
  s.lineTo(x + width, y + height - r);
  s.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  s.lineTo(x + r, y + height);
  s.quadraticCurveTo(x, y + height, x, y + height - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/**
 * 汽车脚垫的 3D 轮廓（issue #2）。
 *
 * 直接取 sim 层的同一份多边形（`src/sim/mats.js` → `matOutline`），
 * 所以「3D 剪影 / 贴图剪影 / 泥沙能长在哪」三者永远一致——
 * 不会出现「看着在垫子上、其实刷不到」的格子。
 *
 * 轮廓取自实物商品：前排两块是脚跟端宽 / 脚尖端窄的梯形（收窄主要在
 * 靠车门一侧），内侧靠踏板一端有让位缺口；后排是大圆角矩形。
 * 坐标与 PlaneGeometry 一致（中心为原点，y+ 远离相机 = 脚尖端一侧）。
 *
 * inset 是内缩量（米），用于做高边包边的内圈。
 */
export function matOutlineShape(rect, mat, inset = 0) {
  const s = new THREE.Shape();
  const pts = mat && mat.shape ? matOutline(mat, inset / rect.w) : null;
  if (!pts) {
    // 没有外形定义：退回整块矩形
    const hw = Math.max(0.02, rect.w / 2 - inset);
    const hh = Math.max(0.02, rect.h / 2 - inset);
    s.moveTo(-hw, -hh);
    s.lineTo(hw, -hh);
    s.lineTo(hw, hh);
    s.lineTo(-hw, hh);
    s.closePath();
    return s;
  }
  for (let i = 0; i < pts.length; i++) {
    // 多边形是网格局部坐标（x: 0..1 对应 gx0..gx1，y: 0..1 对应 gy0..gy1）
    const x = (pts[i].x - 0.5) * rect.w;
    // gy0 一侧靠相机（局部 y = -h/2），gy1 一侧远离相机（局部 y = +h/2）。
    // 与印花画布（matPhysicalOutline）、状态纹理、sim 层的多边形保持同一个方向，
    // 否则剪影和花纹会前后颠倒（脚跟端的让位缺口跑到脚尖端那头）。
    const y = (pts[i].y - 0.5) * rect.h;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

/**
 * 把几何体的 uv 映射成两套：
 *   · `uv`      —— 网格归一化（0..1 覆盖整张 128×128 网格），状态纹理用；
 *                  拾取也靠它反算网格坐标，所以必须是网格坐标。
 *   · `aPrintUv` —— 垫子局部（0..1 覆盖这块垫子），印花贴图用。
 *
 * 印花画布是**每块脚垫单独一张**的（`drawPattern` 的 mat 参数），
 * 所以必须用垫子局部 UV 采样；早先两套 UV 混用，导致游戏里只采到印花的一小块，
 * 边框带、角饰、团花全都不在画面上（issue #2 反馈：纹样和实物差太多）。
 *
 * 局部 y+ 远离相机（= 脚尖端 = gy1 一侧），所以 v 要随 ly 增大而增大，
 * 否则贴图会沿长度方向前后翻转（脚跟端的花纹会跑到脚尖端）。
 */
export function applyMatUVs(geo, rect, mat, N) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const print = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const u = Math.max(0, Math.min(1, (lx + rect.w / 2) / rect.w));
    const v = Math.max(0, Math.min(1, (ly + rect.h / 2) / rect.h));
    print[i * 2] = u;
    print[i * 2 + 1] = v;
    if (uv) {
      if (mat) {
        // 局部 t=0（靠相机 / gy0）→ 网格 gy0，与 sim 层同一份换算
        const g = matLocalToGrid(mat, u, v);
        uv.setXY(i, g.gx / N, g.gy / N);
      } else {
        uv.setXY(i, u, v);
      }
    }
  }
  if (uv) uv.needsUpdate = true;
  geo.setAttribute('aPrintUv', new THREE.BufferAttribute(print, 2));
}

/**
 * 去掉 ExtrudeGeometry 的顶盖 / 底盖（materialIndex 0 的分组），只留侧壁。
 *
 * 脚垫的顶盖会和印花面共面 → z-fighting（画面上一片黑斑压住花纹）；
 * 而且刷压凹陷时顶盖会从印花下面顶出来，变成一块黑斑。
 * 只保留侧壁（= 黑色针织包边）就没这些问题：侧壁比印花面高 1mm，
 * 低角度看是一圈包边，不会看穿、也看不到模型后边。
 */
function stripExtrudeCaps(geo) {
  const side = geo.groups.find((g) => g.materialIndex === 1);
  if (!side) return geo;
  const start = side.start;
  const count = side.count;
  const g = new THREE.BufferGeometry();
  const cut = (attr, itemSize) => {
    if (!attr) return null;
    return new THREE.BufferAttribute(attr.array.slice(start * itemSize, (start + count) * itemSize), itemSize);
  };
  g.setAttribute('position', cut(geo.attributes.position, 3));
  g.setAttribute('normal', cut(geo.attributes.normal, 3));
  g.setAttribute('uv', cut(geo.attributes.uv, 2));
  g.computeBoundingSphere();
  return g;
}

/**
 * 建一块（或多块）地毯。
 * 返回的 meshes 数组包含所有可拾取网格（脚垫主体 + 高边）；单块关卡只有一个元素。
 */
export function createCarpet(level) {
  const N = GRID;
  const { w, h } = level.size;
  const mats = matRegions(level);

  // 状态纹理（所有脚垫共用）
  const dataA = new Uint8Array(N * N * 4);
  const dataB = new Uint8Array(N * N * 4);
  const dataC = new Uint8Array(N * N * 4);
  const mkTex = (data) => {
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
    return t;
  };
  const texA = mkTex(dataA);
  const texB = mkTex(dataB);
  const texC = mkTex(dataC);

  const noiseTex = new THREE.CanvasTexture(makeNoiseCanvas(256));
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.minFilter = THREE.LinearFilter;
  noiseTex.magFilter = THREE.LinearFilter;

  // 猫爪印遮罩（issue #24）：只有宠物乐园用得上；别的关卡给一张 1×1 白图，
  // uPawOn = 0 时完全不参与计算，观感与改动前一致。
  const usePaw = level.id === 'pet';
  let pawTex;
  if (usePaw) {
    pawTex = new THREE.CanvasTexture(makePawMaskCanvas(level));
    pawTex.colorSpace = THREE.NoColorSpace;
    pawTex.minFilter = THREE.LinearMipmapLinearFilter;
    pawTex.magFilter = THREE.LinearFilter;
    pawTex.generateMipmaps = true;
    pawTex.anisotropy = 8;
  } else {
    pawTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    pawTex.minFilter = THREE.LinearFilter;
    pawTex.magFilter = THREE.LinearFilter;
    pawTex.generateMipmaps = false;
    pawTex.needsUpdate = true;
  }
  pawTex.wrapS = pawTex.wrapT = THREE.ClampToEdgeWrapping;

  const pal = dirtPalette(level);
  const meshes = [];
  const pickMeshes = []; // 只有毯面参与射线拾取（垫体侧壁的 uv 没有意义）
  const brushMeshes = [];
  const disposables = [];
  // 垫体侧壁（黑色针织包边）：双面渲染，低角度看过去不会看穿到模型背面
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1a1c20,
    roughness: 0.92,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });
  disposables.push(bodyMat);
  // 每块脚垫：网格区域 + 世界矩形
  const pieces = mats.length
    ? mats.map((m) => ({ mat: m, rect: matWorldRect(level, m) }))
    : [{ mat: null, rect: { x: 0, z: 0, w, h } }];

  for (const piece of pieces) {
    const { mat, rect } = piece;
    // 纹样画布：每块脚垫单独一张（PET 纹样自带包边，看起来才像三块垫子）
    const pattern = document.createElement('canvas');
    pattern.width = 1024;
    pattern.height = Math.max(256, Math.round((1024 * rect.h) / rect.w));
    drawPattern(pattern.getContext('2d'), pattern.width, pattern.height, level.style, { mat, worldW: rect.w });
    const map = new THREE.CanvasTexture(pattern);
    // 这个着色器整体在 **gamma 空间**运算（污渍 / 泡沫 / 磨损的配色都是按 sRGB 直调的），
    // 所以贴图必须**原样采样**（NoColorSpace），输出也不做色彩空间转换。
    // 若把贴图标成 SRGBColorSpace，GPU 会在采样时解码成线性值，
    // 画面就会比印花画布暗一大截（红地 #851017 渲成 #3B150B）。
    map.colorSpace = THREE.NoColorSpace;
    map.anisotropy = 8;
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    disposables.push(map);

    const uniforms = {
      uMap: { value: map },
      uTexA: { value: texA },
      uTexB: { value: texB },
      uTexC: { value: texC },
      uNoise: { value: noiseTex },
      uPaw: { value: pawTex },
      uPawOn: { value: usePaw ? 1 : 0 },
      uTime: { value: 0 },
      uBrush: { value: new THREE.Vector3(99, 99, 0) },
      uDust: { value: new THREE.Vector3(...pal.dust) },
      uStain0: { value: new THREE.Vector3(...pal.stain0) },
      uStain1: { value: new THREE.Vector3(...pal.stain1) },
      uSusp: { value: new THREE.Vector3(...pal.susp) },
      uMud: { value: new THREE.Vector3(...pal.mud) },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    disposables.push(material);

    if (mat) {
      // ── 汽车脚垫建模（issue #2） ────────────────────────────────
      // 参照实物：一块**实心薄板**——短绒印花面 + 黑色针织包边（侧壁）+ 橡胶底。
      //   · 毯面：整块轮廓的印花面（贴图按 alpha 抠出真实剪影，剪影 = 印花轮廓）
      //   · 垫体：沿同一轮廓挤出的实心板 —— 侧壁就是包边，底面就是橡胶底。
      //     整块是**闭合**的，低角度看不会穿帮、不会看到模型后边。
      //   · 前排脚跟 / 后排中央：带印花的**浅浮雕**（不是黑色方块，印花连续）
      const SLAB_H = 0.016; // 垫子总厚（短绒 + 橡胶底），米
      const TOP_Y = 0.002 + SLAB_H; // 毯面离地高度
      const shape = matOutlineShape(rect, mat, 0);

      // 垫体：沿轮廓挤出的**侧壁**（= 黑色针织包边），不要顶盖
      // 侧壁比毯面高 1mm：低角度看是一圈包边，实心、不看穿；
      // 去掉顶盖是为了不和印花面 z-fighting（issue #2 反馈里那片黑斑）。
      const bodyGeo = new THREE.ExtrudeGeometry(shape, {
        depth: TOP_Y + 0.001,
        bevelEnabled: false,
        curveSegments: 6,
      });
      const wallGeo = stripExtrudeCaps(bodyGeo);
      const body = new THREE.Mesh(wallGeo, bodyMat);
      body.rotation.x = -Math.PI / 2;
      body.position.set(rect.x, 0, rect.z);
      body.userData.rect = rect;
      body.receiveShadow = true;
      disposables.push(bodyGeo, wallGeo);

      // 毯面：按网格密度铺的平面（刷压凹陷 / 水波需要密顶点），
      // 真实轮廓由贴图 alpha 抠出，shader 里 discard 掉垫外的像素
      const segX = Math.max(8, mat.w);
      const segY = Math.max(8, mat.h);
      const topGeo = new THREE.PlaneGeometry(rect.w, rect.h, segX, segY);
      applyMatUVs(topGeo, rect, mat, N);
      const mesh = new THREE.Mesh(topGeo, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(rect.x, TOP_Y, rect.z);
      mesh.userData.rect = rect;
      brushMeshes.push(mesh);
      pickMeshes.push(mesh);
      disposables.push(topGeo);

      // 带印花的浅浮雕：脚跟加厚区（前排）/ 中央通道（后排）
      // 用同一份印花材质 + 按位置映射 uv，所以花纹在浮雕上连续
      const relief = (shape2d, depth, offsetY) => {
        const geo = new THREE.ExtrudeGeometry(shape2d, {
          depth,
          bevelEnabled: true,
          bevelThickness: depth * 0.5,
          bevelSize: depth * 0.8,
          bevelSegments: 2,
          curveSegments: 6,
        });
        geo.translate(0, offsetY, 0);
        applyMatUVs(geo, rect, mat, N);
        const m2 = new THREE.Mesh(geo, material);
        mesh.add(m2);
        disposables.push(geo);
        return m2;
      };
      if (mat.id === 'rear') {
        // 后排连体垫的中央通道：浅浅一道隆起（8mm），印花连续
        relief(roundedRectShape(rect.w * 0.22, rect.h * 0.58, rect.w * 0.1), 0.008, rect.h * 0.1);
      } else {
        // 前排脚跟加厚区：1.5mm 的软垫感，几乎看不出来但有层次
        relief(roundedRectShape(rect.w * 0.4, rect.h * 0.26, rect.w * 0.06), 0.0015, -rect.h * 0.22);
      }

      meshes.push(mesh, body);
    } else {
      const geo = new THREE.PlaneGeometry(rect.w, rect.h, 128, 128);
      applyMatUVs(geo, rect, null, N);
      const mesh = new THREE.Mesh(geo, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(rect.x, 0.02, rect.z);
      mesh.userData.rect = rect;
      disposables.push(geo);
      brushMeshes.push(mesh);
      pickMeshes.push(mesh);
      meshes.push(mesh);
    }
  }

  function update(world) {
    const nn = N * N;
    for (let i = 0; i < nn; i++) {
      const o = i * 4;
      dataA[o] = Math.min(255, Math.round(world.dust[i] * 255));
      dataA[o + 1] = Math.min(255, Math.round(world.stain[i] * 255));
      dataA[o + 2] = Math.min(255, Math.round(world.susp[i] * 255));
      dataA[o + 3] = Math.min(255, Math.round(world.wet[i] * 255));
      dataB[o] = Math.min(255, Math.round(world.foam[i] * 255));
      dataB[o + 1] = Math.min(255, Math.round(world.loosen[i] * 255));
      dataB[o + 2] = Math.min(255, Math.round(world.damage[i] * 255));
      dataB[o + 3] = Math.min(255, Math.round(world.fluff[i] * 255));
      dataC[o] = Math.min(255, Math.round((world.mud ? world.mud[i] : 0) * 255));
      dataC[o + 1] = Math.min(255, Math.round(((world.foamKind ? world.foamKind[i] : 0) / 3) * 255));
    }
    texA.needsUpdate = true;
    texB.needsUpdate = true;
    texC.needsUpdate = true;
  }

  /** 工具凹陷：只作用在指针所在的那块脚垫上（高边橡胶 mesh 不参与 shader） */
  function setBrush(worldX, worldZ, strength) {
    for (const mesh of brushMeshes) {
      const r = mesh.userData.rect;
      const localX = worldX - r.x;
      const localY = r.z - worldZ;
      const inside = Math.abs(localX) <= r.w / 2 && Math.abs(localY) <= r.h / 2;
      if (inside && strength > 0) {
        mesh.material.uniforms.uBrush.value.set(localX, localY, strength);
      } else {
        mesh.material.uniforms.uBrush.value.set(99, 99, 0);
      }
    }
  }

  function setTime(t) {
    for (const mesh of brushMeshes) {
      mesh.material.uniforms.uTime.value = t;
    }
  }

  function dispose() {
    for (const d of disposables) d.dispose();
    texA.dispose();
    texB.dispose();
    texC.dispose();
    noiseTex.dispose();
    pawTex.dispose();
  }

  return {
    meshes,
    pickMeshes,
    mesh: meshes[0],
    update,
    setBrush,
    setTime,
    dispose,
  };
}
