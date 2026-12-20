/**
 * 地毯：PlaneGeometry + ShaderMaterial + 状态 DataTexture。
 * 每帧调用 update(world) 把 dust/stain/susp/wet/foam/loosen/damage/fluff/mud 刷进纹理。
 *
 * 多块脚垫（issue #2）：一张 128×128 的逻辑网格上可以摆多块脚垫，
 * 每块脚垫是独立的 mesh，共用同一张状态纹理，用 UV 子区域对应各自的网格范围。
 */
import * as THREE from 'three';
import { GRID } from '../sim/levels.js';
import { matOutline, matRegions, matWorldRect } from '../sim/mats.js';
import { drawPattern, makeNoiseCanvas, dirtPalette } from './textures.js';

const VERT = /* glsl */ `
  uniform vec3 uBrush; // 本地坐标 x, y, 强度
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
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
  uniform float uTime;
  uniform vec3 uDust;
  uniform vec3 uStain0;
  uniform vec3 uStain1;
  uniform vec3 uSusp;
  uniform vec3 uMud;
  varying vec2 vUv;
  varying vec3 vWorld;

  void main() {
    vec4 baseTex = texture2D(uMap, vUv);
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
    col = mix(col, stainCol, clamp(stain * 0.92, 0.0, 1.0));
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

    vec3 N = normalize(vec3((grain2 - 0.5) * 0.30, 1.0, (grain - 0.5) * 0.30));
    vec3 L = normalize(vec3(-0.45, 0.86, 0.38));
    float ndl = max(dot(N, L), 0.0);
    col *= 0.72 + 0.36 * ndl;
    col += vec3(0.06, 0.045, 0.02) * ndl;

    vec3 V = normalize(cameraPosition - vWorld);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 40.0) * (0.22 + wet * 0.9 + foam * 0.4);
    col += vec3(1.0, 0.97, 0.90) * spec * 0.35;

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
function matOutlineShape(rect, mat, inset = 0) {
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
    const y = (0.5 - pts[i].y) * rect.h; // y+ 远离相机 = 脚尖端
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return s;
}

/**
 * 把几何体顶点的 uv 映射到该脚垫对应的全局网格子区域（拾取与状态纹理共用）。
 *
 * 局部 y+ 远离相机（= 脚尖端 = gy1 一侧），所以 v 要随 ly 增大而增大，
 * 否则贴图会沿长度方向前后翻转（脚跟端的花纹会跑到脚尖端）。
 */
function mapMatUV(geo, rect, mat, N) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const u = Math.max(0, Math.min(1, (lx + rect.w / 2) / rect.w));
    const v = Math.max(0, Math.min(1, (ly + rect.h / 2) / rect.h));
    uv.setXY(i, (mat.gx0 + u * (mat.gx1 - mat.gx0)) / N, (mat.gy0 + v * (mat.gy1 - mat.gy0)) / N);
  }
  uv.needsUpdate = true;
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

  const pal = dirtPalette(level);
  const meshes = [];
  const brushMeshes = [];
  const disposables = [];
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x1c1f22, roughness: 0.9, metalness: 0.05 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.94, metalness: 0.02 });
  const padRidgeMat = new THREE.MeshStandardMaterial({ color: 0x30363b, roughness: 0.85, metalness: 0.05 });
  disposables.push(rimMat, padMat, padRidgeMat);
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
    drawPattern(pattern.getContext('2d'), pattern.width, pattern.height, level.style, { mat });
    const map = new THREE.CanvasTexture(pattern);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    disposables.push(map);

    const uniforms = {
      uMap: { value: map },
      uTexA: { value: texA },
      uTexB: { value: texB },
      uTexC: { value: texC },
      uNoise: { value: noiseTex },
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
      // 真实脚垫造型（issue #2 反馈）：轮廓绒面 + 高边包边 + 脚跟垫 + 后排中央通道凸起
      const topGeo = new THREE.ShapeGeometry(matOutlineShape(rect, mat, 0.006), 12);
      mapMatUV(topGeo, rect, mat, N);
      const mesh = new THREE.Mesh(topGeo, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(rect.x, 0.02, rect.z);
      mesh.userData.rect = rect;
      brushMeshes.push(mesh);
      disposables.push(topGeo);

      if (mat.id === 'rear') {
        // 后排连体垫的中央隆起通道
        const humpShape = roundedRectShape(rect.w * 0.26, rect.h * 0.62, rect.w * 0.11);
        const humpGeo = new THREE.ExtrudeGeometry(humpShape, {
          depth: 0.045,
          bevelEnabled: true,
          bevelThickness: 0.022,
          bevelSize: 0.028,
          bevelSegments: 3,
          curveSegments: 8,
        });
        humpGeo.translate(0, rect.h * 0.12, 0.001);
        mapMatUV(humpGeo, rect, mat, N);
        const hump = new THREE.Mesh(humpGeo, material);
        mesh.add(hump);
        disposables.push(humpGeo);
      } else {
        // 前排脚垫脚跟加厚垫（带防滑横棱）
        const padShape = roundedRectShape(rect.w * 0.38, rect.h * 0.24, rect.w * 0.07);
        const padGeo = new THREE.ExtrudeGeometry(padShape, {
          depth: 0.014,
          bevelEnabled: true,
          bevelThickness: 0.006,
          bevelSize: 0.008,
          bevelSegments: 2,
          curveSegments: 6,
        });
        padGeo.translate(0, -rect.h * 0.2, 0.001);
        const pad = new THREE.Mesh(padGeo, padMat);
        pad.castShadow = false;
        mesh.add(pad);
        disposables.push(padGeo);
        const ridgeGeo = new THREE.BoxGeometry(rect.w * 0.3, rect.h * 0.018, 0.008);
        disposables.push(ridgeGeo);
        for (let k = 0; k < 4; k++) {
          const ridge = new THREE.Mesh(ridgeGeo, padRidgeMat);
          ridge.position.set(0, -rect.h * (0.115 + k * 0.055), 0.025);
          mesh.add(ridge);
        }
      }

      // 高边包边：比绒面高出一圈的橡胶边框（可拾取，uv 同样映射到网格）
      const rimShape = matOutlineShape(rect, mat, 0.002);
      const rimW = Math.min(rect.w, rect.h) * 0.085;
      rimShape.holes.push(matOutlineShape(rect, mat, Math.max(0.012, rimW)));
      const rimGeo = new THREE.ExtrudeGeometry(rimShape, {
        depth: 0.04,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.008,
        bevelSegments: 2,
        curveSegments: 8,
      });
      mapMatUV(rimGeo, rect, mat, N);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.rotation.x = -Math.PI / 2;
      rim.position.set(rect.x, 0.02, rect.z);
      rim.userData.rect = rect;
      rim.castShadow = true;
      disposables.push(rimGeo);
      meshes.push(mesh, rim);
    } else {
      const geo = new THREE.PlaneGeometry(rect.w, rect.h, 128, 128);
      const mesh = new THREE.Mesh(geo, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(rect.x, 0.02, rect.z);
      mesh.userData.rect = rect;
      disposables.push(geo);
      brushMeshes.push(mesh);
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
  }

  return {
    meshes,
    mesh: meshes[0],
    update,
    setBrush,
    setTime,
    dispose,
  };
}
