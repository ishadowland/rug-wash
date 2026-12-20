/**
 * 地毯：PlaneGeometry + ShaderMaterial + 两张 128×128 状态 DataTexture。
 * 每帧调用 update(world) 把 dust/stain/susp/wet/foam/loosen/damage/fluff 刷进纹理。
 */
import * as THREE from 'three';
import { GRID } from '../sim/levels.js';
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
    float dip = smoothstep(0.35, 0.0, d) * 0.045 * uBrush.z;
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
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform vec3 uDust;
  uniform vec3 uStain0;
  uniform vec3 uStain1;
  uniform vec3 uSusp;
  varying vec2 vUv;
  varying vec3 vWorld;

  void main() {
    vec3 base = texture2D(uMap, vUv).rgb;
    vec4 A = texture2D(uTexA, vUv);
    vec4 B = texture2D(uTexB, vUv);
    float dust = A.r, stain = A.g, susp = A.b, wet = A.a;
    float foam = B.r, loosen = B.g, damage = B.b, fluff = B.a;

    float grain = texture2D(uNoise, vUv * 20.0).r;
    float grain2 = texture2D(uNoise, vUv * 52.0 + vec2(0.37, 0.11)).r;

    vec3 col = base * (0.93 + 0.14 * grain);
    col *= 0.95 + 0.07 * fluff;

    float dmg = clamp(damage * 1.15, 0.0, 1.0);
    col = mix(col, vec3(0.88, 0.86, 0.82), dmg * (0.42 + 0.38 * grain2));

    col = mix(col, uDust, clamp(dust * 0.70, 0.0, 1.0));
    vec3 stainCol = mix(uStain0, uStain1, clamp(loosen, 0.0, 1.0));
    col = mix(col, stainCol, clamp(stain * 0.92, 0.0, 1.0));
    col = mix(col, uSusp, clamp(susp * 0.80, 0.0, 1.0));

    col *= 1.0 - wet * 0.42;
    col = mix(col, col * vec3(0.86, 0.9, 0.98), wet * 0.35);

    float fa = clamp(foam * 1.25, 0.0, 1.0);
    float bubbles = smoothstep(0.30, 0.72, grain2);
    col = mix(col, vec3(0.97, 0.985, 0.99), fa * (0.52 + 0.46 * bubbles));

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

export function createCarpet(level) {
  const N = GRID;
  const { w, h } = level.size;

  const pattern = document.createElement('canvas');
  pattern.width = 1024;
  pattern.height = Math.max(256, Math.round((1024 * h) / w));
  drawPattern(pattern.getContext('2d'), pattern.width, pattern.height, level.style);
  const map = new THREE.CanvasTexture(pattern);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;

  const dataA = new Uint8Array(N * N * 4);
  const dataB = new Uint8Array(N * N * 4);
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

  const noiseTex = new THREE.CanvasTexture(makeNoiseCanvas(256));
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.minFilter = THREE.LinearFilter;
  noiseTex.magFilter = THREE.LinearFilter;

  const geo = new THREE.PlaneGeometry(w, h, 128, 128);
  const pal = dirtPalette(level);
  const uniforms = {
    uMap: { value: map },
    uTexA: { value: texA },
    uTexB: { value: texB },
    uNoise: { value: noiseTex },
    uTime: { value: 0 },
    uBrush: { value: new THREE.Vector3(99, 99, 0) },
    uDust: { value: new THREE.Vector3(...pal.dust) },
    uStain0: { value: new THREE.Vector3(...pal.stain0) },
    uStain1: { value: new THREE.Vector3(...pal.stain1) },
    uSusp: { value: new THREE.Vector3(...pal.susp) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.02;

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
    }
    texA.needsUpdate = true;
    texB.needsUpdate = true;
  }

  /** 把世界坐标转成工具的本地（plane local）坐标 */
  function worldToLocal(x, z) {
    return { x, y: -z };
  }

  function setBrush(localX, localY, strength) {
    uniforms.uBrush.value.set(localX, localY, strength);
  }

  function setTime(t) {
    uniforms.uTime.value = t;
  }

  function dispose() {
    geo.dispose();
    mat.dispose();
    map.dispose();
    texA.dispose();
    texB.dispose();
    noiseTex.dispose();
  }

  return { mesh, update, setBrush, setTime, worldToLocal, dispose };
}
