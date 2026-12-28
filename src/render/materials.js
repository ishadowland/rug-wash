/**
 * 程序化材质细节 —— 去掉 3D 画面「一眼假」的第一味药。
 *
 * 依据（视频《Vibecoding的3D作品为啥一股AI味？》引用的实验）：
 * 2001 年微软研究院与光线追踪之父 Whitted 团队做过一项实验，控制物体数量、
 * 形状复杂度、光源数量、表面光滑度、阴影柔和度五个变量，前三项统计上
 * **不显著**——拼命堆几何体并不会让人觉得更真实；真正决定真假的只有
 * **表面的微观质感**与**光影的柔和层次**。
 *
 * AI 默认的写法是：所有表面共用一套写死的 roughness / metalness 常数，
 * 平涂纯色，光线死板地摊回一块白斑，于是退回塑料玩具的质感。
 *
 * 这里程序化生成三样东西：
 *   · 高度场 → 法线贴图（表面有起伏）
 *   · 同一张高度场 → 粗糙度贴图（同一处磕碰**同时**改变起伏与反光）
 *   · 室内环境贴图（equirect → PMREM）→ 空间反射，让材质从「休眠」里醒过来
 *
 * 全部程序生成，不引用任何外部贴图资源。
 */
import * as THREE from 'three';

/** 确定性伪随机（同一 seed 每次结果一致，刷新页面画面不跳） */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 可平铺的值噪声高度场（多倍频叠加）。
 * @returns {Float32Array} 尺寸 size×size，取值 0..1
 */
function heightField(size, octaves, seed) {
  const rnd = mulberry32(seed);
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    // 每个倍频用不同密度的随机格点 + 平滑插值
    const cells = Math.max(2, Math.round((4 << o) * 0.75));
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    const smooth = (t) => t * t * (3 - 2 * t);
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells;
      const y0 = Math.floor(fy) % cells;
      const y1 = (y0 + 1) % cells;
      const ty = smooth(fy - Math.floor(fy));
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells;
        const x0 = Math.floor(fx) % cells;
        const x1 = (x0 + 1) % cells;
        const tx = smooth(fx - Math.floor(fx));
        const a = grid[y0 * cells + x0] * (1 - tx) + grid[y0 * cells + x1] * tx;
        const b = grid[y1 * cells + x0] * (1 - tx) + grid[y1 * cells + x1] * tx;
        out[y * size + x] += (a * (1 - ty) + b * ty) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/**
 * 程序化表面细节贴图（法线 + 粗糙度）。
 *
 * 粗糙度图与法线图**同源**：高处更光滑（被磨亮），低处更粗糙（积灰），
 * 于是「同一处磕碰」会同时改变表面的起伏与反光——而不是各看各的。
 *
 * @param {object} opts
 * @param {number} [opts.size=512] 贴图边长
 * @param {number} [opts.octaves=4] 噪声倍频
 * @param {number} [opts.seed=7] 随机种子
 * @param {number} [opts.strength=2.2] 法线强度
 * @param {number} [opts.roughMin=0.55] 粗糙度下限
 * @param {number} [opts.roughMax=0.95] 粗糙度上限
 */
export function makeSurfaceMaps({
  size = 512,
  octaves = 4,
  seed = 7,
  strength = 2.2,
  roughMin = 0.7,
  roughMax = 1.0,
} = {}) {
  const h = heightField(size, octaves, seed);

  const nCanvas = document.createElement('canvas');
  nCanvas.width = nCanvas.height = size;
  const nCtx = nCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel 梯度 → 法线
      const dx =
        at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1) -
        (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1));
      const dy =
        at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1) -
        (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1));
      let nx = dx * strength;
      let ny = dy * strength;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      nImg.data[i] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      nImg.data[i + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      nImg.data[i + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      nImg.data[i + 3] = 255;

      // 粗糙度：洼处更粗糙（积灰），高处更光滑（被磨亮）
      const v = h[y * size + x];
      const rough = (roughMin + (roughMax - roughMin) * (1 - v)) * 255;
      rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = Math.round(rough);
      rImg.data[i + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(nCanvas);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  for (const t of [normalMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.NoColorSpace; // 法线/粗糙度是数据，不是颜色
    t.anisotropy = 4;
  }
  return { normalMap, roughnessMap };
}


/**
 * 破损痕迹贴图：地面上的一小片碎屑/刮痕（道具被撞坏时显示）。
 */
export function makeScuffTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rnd = mulberry32(31);
  // 一片不规则的碎屑
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.pow(rnd(), 0.7) * size * 0.42;
    const x = size / 2 + Math.cos(a) * r;
    const y = size / 2 + Math.sin(a) * r;
    const rr = 2 + rnd() * 7;
    ctx.fillStyle = `rgba(60, 46, 34, ${0.1 + rnd() * 0.22})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rr, rr * (0.5 + rnd() * 0.7), rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // 几道刮痕
  ctx.strokeStyle = 'rgba(40, 30, 22, 0.3)';
  for (let i = 0; i < 5; i++) {
    const a = rnd() * Math.PI;
    ctx.lineWidth = 1 + rnd() * 2;
    const r0 = size * (0.1 + rnd() * 0.2);
    ctx.beginPath();
    ctx.moveTo(size / 2 + Math.cos(a) * r0, size / 2 + Math.sin(a) * r0);
    ctx.lineTo(size / 2 - Math.cos(a) * r0 * 0.6, size / 2 - Math.sin(a) * r0 * 0.6);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 共享的程序化表面细节贴图（生成一次，全场景复用）。
 * 贴图本身可平铺，各材质用 clone 调整自己的 repeat。
 */
let _surfaceMaps = null;
export function getSurfaceMaps() {
  if (!_surfaceMaps) _surfaceMaps = makeSurfaceMaps({ size: 512, octaves: 4, seed: 7 });
  return _surfaceMaps;
}

/**
 * 给一个 MeshStandardMaterial 挂上程序化表面细节。
 *
 * @param {THREE.MeshStandardMaterial} material
 * @param {{maps: {normalMap: THREE.Texture, roughnessMap: THREE.Texture}, repeat?: number, normalScale?: number, roughness?: number}} opts
 */
export function applySurfaceDetail(material, { maps, repeat = 6, normalScale = 0.45, roughness = 1 }) {
  if (!maps) return material;
  // clone 共享同一张贴图，但各自有自己的 repeat / offset
  const n = maps.normalMap.clone();
  const r = maps.roughnessMap.clone();
  n.needsUpdate = true;
  r.needsUpdate = true;
  n.repeat.set(repeat, repeat);
  r.repeat.set(repeat, repeat);
  material.normalMap = n;
  material.roughnessMap = r;
  material.normalScale = new THREE.Vector2(normalScale, normalScale);
  // 粗糙度贴图是**乘在**材质自身的 roughness 上的（材质身份 × 表面细节）。
  // 贴图取值 0.7~1.0，均值约 0.85，所以这里除回来，让平均粗糙度仍等于材质本来的设定。
  material.roughness = (material.roughness * roughness) / 0.85;
  material.needsUpdate = true;
  return material;
}

/**
 * 程序化「室内」环境贴图：一边窗户、一边暖色地面反弹、顶上偏暗。
 *
 * 视频里的关键一条：平庸的照明下，再好的材质也是休眠的；
 * 把表面放进**有明暗反差的真实环境光**里，质感才会被唤醒。
 * 这张图给光滑面提供方向明确的环境反射（窗户亮带 / 地面暖反射）。
 *
 * @param {THREE.WebGLRenderer} renderer
 */
export function makeRoomEnvironment(renderer) {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // 竖向渐变：顶部偏冷偏暗 → 中间亮 → 地面暖色反弹
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#6d7a8c');
  grad.addColorStop(0.42, '#cdd4d8');
  grad.addColorStop(0.58, '#e8ddc9');
  grad.addColorStop(1.0, '#8a6c4c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // 一扇窗：冷白高光带（给金属/光滑面一个明确的高光源）
  const win = ctx.createRadialGradient(w * 0.28, h * 0.34, 4, w * 0.28, h * 0.34, w * 0.2);
  win.addColorStop(0, 'rgba(255,255,255,0.95)');
  win.addColorStop(0.45, 'rgba(226,238,255,0.45)');
  win.addColorStop(1, 'rgba(226,238,255,0)');
  ctx.fillStyle = win;
  ctx.fillRect(0, 0, w, h);

  // 对面一盏暖灯（弱），制造明暗反差
  const lamp = ctx.createRadialGradient(w * 0.72, h * 0.42, 2, w * 0.72, h * 0.42, w * 0.14);
  lamp.addColorStop(0, 'rgba(255,214,160,0.55)');
  lamp.addColorStop(1, 'rgba(255,214,160,0)');
  ctx.fillStyle = lamp;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromEquirectangular(tex);
  pmrem.dispose();
  tex.dispose();
  return rt.texture;
}
