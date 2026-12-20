/**
 * 地毯：PlaneGeometry + ShaderMaterial + 状态 DataTexture。
 * 每帧调用 update(world) 把 dust/stain/susp/wet/foam/loosen/damage/fluff/mud 刷进纹理。
 *
 * 多块脚垫（issue #2）：一张 128×128 的逻辑网格上可以摆多块脚垫，
 * 每块脚垫是独立的 mesh，共用同一张状态纹理，用 UV 子区域对应各自的网格范围。
 */
import * as THREE from 'three';
import { GRID } from '../sim/levels.js';
import { matRegions, matWorldRect } from '../sim/mats.js';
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
    vec3 base = texture2D(uMap, vUv).rgb;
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

/**
 * 建一块（或多块）地毯。
 * 返回的 meshes 数组顺序与 level.mats 一致；单块关卡只有一个元素。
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
  const disposables = [];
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
    drawPattern(pattern.getContext('2d'), pattern.width, pattern.height, level.style);
    const map = new THREE.CanvasTexture(pattern);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    disposables.push(map);

    // 几何体分段数按脚垫大小给，密度与原来一致（每格 ~1 段）
    const segX = mat ? Math.max(4, mat.w) : 128;
    const segY = mat ? Math.max(4, mat.h) : 128;
    const geo = new THREE.PlaneGeometry(rect.w, rect.h, segX, segY);

    // 把 UV 映射到状态纹理的子区域（单块关卡就是整张 0..1）
    if (mat) {
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        uv.setXY(i, (mat.gx0 + u * (mat.gx1 - mat.gx0)) / N, (mat.gy0 + v * (mat.gy1 - mat.gy0)) / N);
      }
      uv.needsUpdate = true;
    }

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
    const mesh = new THREE.Mesh(geo, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(rect.x, 0.02, rect.z);
    mesh.userData.rect = rect;
    disposables.push(geo, material);
    meshes.push(mesh);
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

  /** 工具凹陷：只作用在指针所在的那块脚垫上 */
  function setBrush(worldX, worldZ, strength) {
    for (const mesh of meshes) {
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
    for (const mesh of meshes) {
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
