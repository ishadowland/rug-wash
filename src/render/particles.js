/**
 * 轻量 CPU 粒子系统（灰尘 / 水雾 / 泡沫 / 污水滴 / 气流 / 星光）。
 * 简单物理：重力、阻力、落地反弹、寿命淡出。
 */
import * as THREE from 'three';

const VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aMode; // 0 = 柔和圆点；1 = 肥皂泡（透明泡身 + 亮泡壁）
  attribute vec3 aColor;
  varying float vAlpha;
  varying float vMode;
  varying vec3 vColor;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vMode = aMode;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (340.0 / max(0.35, -mv.z));
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  precision mediump float;
  varying float vAlpha;
  varying float vMode;
  varying vec3 vColor;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    float disc = smoothstep(0.5, 0.44, d);
    float rim = smoothstep(0.30, 0.43, d); // 泡壁亮环
    float a;
    if (vMode > 0.5) {
      // 肥皂泡：内部透明可见底，边缘一圈亮泡壁（issue #10 通用清洁剂）
      a = disc * mix(0.26, 1.0, rim) * vAlpha;
    } else {
      a = smoothstep(0.5, 0.08, d) * vAlpha;
    }
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor, a);
  }
`;

export class Particles {
  constructor(max = 900) {
    this.max = max;
    this.items = [];
    this.geo = new THREE.BufferGeometry();
    this.posArr = new Float32Array(max * 3);
    this.colArr = new Float32Array(max * 3);
    this.sizeArr = new Float32Array(max);
    this.alphaArr = new Float32Array(max);
    this.modeArr = new Float32Array(max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.colArr, 3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeArr, 1));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaArr, 1));
    this.geo.setAttribute('aMode', new THREE.BufferAttribute(this.modeArr, 1));
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  spawn(p) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx || 0,
      vy: p.vy || 0,
      vz: p.vz || 0,
      life: p.life || 0.6,
      age: 0,
      size: p.size || 0.03,
      grow: p.grow || 0,
      alpha: p.alpha ?? 0.8,
      color: p.color || [1, 1, 1],
      gravity: p.gravity ?? -1.4,
      drag: p.drag ?? 1.8,
      floor: p.floor !== false,
      flicker: p.flicker || 0,
      mode: p.mode || 0,
    });
  }

  update(dt) {
    const items = this.items;
    let n = 0;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      it.age += dt;
      if (it.age >= it.life) {
        items.splice(i, 1);
        continue;
      }
      const drag = Math.exp(-it.drag * dt);
      it.vx *= drag;
      it.vz *= drag;
      it.vy = it.vy * drag + it.gravity * dt;
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.z += it.vz * dt;
      if (it.floor && it.y < 0.015) {
        it.y = 0.015;
        it.vy = -it.vy * 0.25;
        it.vx *= 0.55;
        it.vz *= 0.55;
      }
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const t = it.age / it.life;
      const fade = t < 0.75 ? 1 : Math.max(0, 1 - (t - 0.75) / 0.25);
      this.posArr[n * 3] = it.x;
      this.posArr[n * 3 + 1] = it.y;
      this.posArr[n * 3 + 2] = it.z;
      this.colArr[n * 3] = it.color[0];
      this.colArr[n * 3 + 1] = it.color[1];
      this.colArr[n * 3 + 2] = it.color[2];
      this.sizeArr[n] = it.size + it.grow * it.age;
      this.alphaArr[n] = it.alpha * fade * (it.flicker ? 0.75 + 0.25 * Math.sin(it.age * 30 + i) : 1);
      this.modeArr[n] = it.mode;
      n++;
    }
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.geo.attributes.aMode.needsUpdate = true;
  }

  clear() {
    this.items.length = 0;
    this.geo.setDrawRange(0, 0);
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
