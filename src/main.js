/**
 * 应用入口：任务列表 / 游玩 / 结算 三屏状态机 + 指针、键盘、计时、HUD、存档。
 */
import './style.css';
import { LEVELS, GRID, getLevel, nextLevelId } from './sim/levels.js';
import { World, STEP_DEFS } from './sim/world.js';
import { TOOL_ORDER, TOOLS, toolsForLevel } from './sim/tools.js';
import { DETERGENTS, DETERGENT_ORDER } from './sim/detergents.js';
import { getMaterial } from './sim/materials.js';
import { computeScore, commentFor } from './sim/scoring.js';
import { loadState, saveState, recordResult, bestFor } from './sim/storage.js';
import { renderCarpetPreview } from './render/textures.js';
import { buildSharePoster, shareCaption, shareHint, GAME_URL } from './render/sharePoster.js';
import { createGameScene } from './render/scene.js';
import { hudMeters, applyHud } from './render/hud.js';
import { AudioEngine } from './audio/audio.js';

const N = GRID;
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const WARN_TEXT = {
  'wet-vacuum': '湿了吸不动！先把水抽走或吹干再吸',
  'dry-brush': '别干刷——会伤纤维！先喷清洁剂',
  'over-scrub': '这里已经很干净了，别再刷啦',
  'dust-wet': '灰尘遇水变泥了——后面要多刷多抽洗',
  'mud-done': '这块泥沙已经冲掉了，接着喷点清洁剂吧',
};

const HINTS = [
  '按住吸尘器，在干灰上拖动——先别急着喷水',
  '换喷雾，对着污渍喷一层清洁剂（要喷湿哦）',
  '换刷子，在湿润的污渍上来回刷，刷出泡沫',
  '换抽洗机，把泡沫和脏水抽走',
  '换吹梳机，把毯子吹干、绒毛梳顺',
  '干净了！点右下角「完成验收」看看分数',
];

/** 汽车脚垫关卡的专属提示（issue #2）：高压冲洗 → 清洁剂 → 刷洗 → 二次冲洗 → 吹干 */
const CAR_HINTS = [
  '换高压洗车机，对着固态泥沙冲——泥水会顺着脚垫边缘流下去',
  '换喷雾，用任意清洁剂薄喷一层（PET 建议用通用清洁剂）',
  '换刷子，把油污刷出泡沫',
  '再换高压洗车机，把剩下的泥沙和悬浮泥水冲出脚垫',
  '换吹梳机，把脚垫彻底吹干',
  '洗完了！点右下角「完成验收」看看分数',
];

const state = {
  screen: 'list',
  progress: loadState(),
  audio: new AudioEngine(),
  level: null,
  world: null,
  scene: null,
  toolId: 'vacuum',
  toolOrder: TOOL_ORDER.slice(),
  detergent: 'general',
  paused: false,
  finished: false,
  timeLeft: 0,
  timeUsed: 0,
  pointer: null,
  pointerDown: false,
  prevGrid: null,
  speedCells: 0,
  speedSmooth: 0,
  warnUntil: 0,
  warnText: '',
  hudAccum: 0,
  stepAccum: 0,
  raf: null,
  lastTs: 0,
  resultLevelId: null,
  reducedMotion: false,
};

/* ───────────── 通用 ───────────── */

function fmtTime(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function fmtMinutes(sec) {
  return Math.round(sec / 60);
}

function updatePointsPill() {
  const el = $('#total-points');
  if (el) el.innerHTML = `累计 <b>${(state.progress.totalPoints || 0).toLocaleString('en-US')}</b> 分`;
}

function updateSoundButtons() {
  const muted = !!state.progress.muted;
  const icon = muted ? '🔇' : '🔊';
  for (const id of ['#btn-sound-list', '#btn-sound-play']) {
    const b = $(id);
    if (b) b.textContent = icon;
  }
  state.audio.setMuted(muted);
}

function toggleSound() {
  state.progress.muted = !state.progress.muted;
  state.audio.ensure();
  updateSoundButtons();
  saveState(state.progress);
  if (!state.progress.muted) state.audio.click();
}

function showScreen(name) {
  state.screen = name;
  for (const id of ['list', 'play', 'result']) {
    $(`#screen-${id}`).classList.toggle('active', id === name);
  }
}

/* ───────────── 任务列表 ───────────── */

function renderTaskList() {
  const grid = $('#task-grid');
  grid.innerHTML = '';
  for (const l of LEVELS) {
    const best = bestFor(state.progress, l.id);
    const card = document.createElement('article');
    card.className = 'task-card';
    card.dataset.level = l.id;
    card.innerHTML = `
      <div class="task-thumb">
        <canvas width="640" height="400" aria-label="${l.name} 地毯纹样"></canvas>
        <span class="task-dirt">${'★'.repeat(l.stars)} ${l.dirtLabel}</span>
        <span class="task-mat"></span>
      </div>
      <div class="task-body">
        <h3></h3>
        <p class="task-tagline"></p>
        <div class="task-meta">
          <span>⏱ 约 ${fmtMinutes(l.timeLimit)} 分钟</span>
          <span class="task-best">${best ? `最佳 ${best.finalScore} 分 ${'★'.repeat(best.stars)}` : '最佳 —'}</span>
        </div>
        <button class="btn primary task-go" type="button">开始清洗</button>
      </div>`;
    card.querySelector('h3').textContent = l.name;
    card.querySelector('.task-tagline').textContent = l.tagline;
    card.querySelector('.task-mat').textContent = `${getMaterial(l.material).name} · HP ${l.hp}`;
    renderCarpetPreview(card.querySelector('canvas'), l, null);
    card.querySelector('.task-go').addEventListener('click', () => {
      state.audio.ensure();
      state.audio.click();
      startLevel(l.id);
    });
    grid.appendChild(card);
  }
  updatePointsPill();
}

/* ───────────── 游玩页 ───────────── */

function buildToolbar(level = null) {
  const wrap = $('#tools');
  wrap.innerHTML = '';
  const order = toolsForLevel(level);
  state.toolOrder = order;
  for (const id of order) {
    const t = TOOLS[id];
    if (!t) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tool-btn';
    b.dataset.tool = id;
    b.title = `${t.name}：${t.obj}（快捷键 ${t.key}）`;
    b.innerHTML = `<span class="tool-key">${t.key}</span><span class="tool-name">${t.short}</span><span class="tool-desc">${t.desc}</span>`;
    b.addEventListener('click', () => selectTool(id));
    wrap.appendChild(b);
  }
}

function renderSteps(world = null) {
  const el = $('#steps');
  el.innerHTML = '';
  const steps = world ? world.steps : STEP_DEFS;
  steps.forEach((st, i) => {
    const li = document.createElement('li');
    li.className = 'step';
    li.dataset.step = i;
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = String(i + 1);
    li.appendChild(num);
    li.appendChild(document.createTextNode(st.label));
    el.appendChild(li);
  });
}

function selectTool(id) {
  if (!TOOLS[id]) return;
  state.toolId = id;
  for (const b of $$('#tools .tool-btn')) b.classList.toggle('selected', b.dataset.tool === id);
  if (state.scene) state.scene.setTool(id);
}

function buildDetergents() {
  const wrap = $('#det-pick');
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const id of DETERGENT_ORDER) {
    const d = DETERGENTS[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'det-btn';
    b.dataset.det = id;
    b.title = `${d.name}：${d.desc}（清洁力 ${d.power} · 磨损 ×${d.wear}）· 快捷键 Q / E 轮换`;
    b.innerHTML = `<i class="dot" style="background:${d.color}"></i><span>${d.short}</span>`;
    b.addEventListener('click', () => {
      state.audio.ensure();
      selectDetergent(id, true);
    });
    wrap.appendChild(b);
  }
}

function selectDetergent(id, autoSpray = false) {
  if (!DETERGENTS[id]) return;
  state.detergent = id;
  if (state.world) state.world.setDetergent(id);
  for (const b of $$('#det-pick .det-btn')) b.classList.toggle('selected', b.dataset.det === id);
  if (autoSpray && state.screen === 'play' && !state.finished) {
    selectTool('spray');
    state.audio.click();
  }
}

function updateStepsUI(world) {
  const cur = world.currentStep();
  const items = $$('#steps .step');
  items.forEach((li, i) => {
    li.classList.toggle('done', i < 5 && !!world.stepDone[i]);
    li.classList.toggle('current', i === cur);
  });
}

function setHint(text, warn = false) {
  const el = $('#hint');
  if (el.textContent !== text) el.textContent = text;
  el.classList.toggle('warn', warn);
}

function updateHud() {
  if (!state.world) return;
  const world = state.world;
  const s = world._s || world.getStats();

  $('#hud-timer').textContent = fmtTime(state.timeLeft);
  $('#hud-timer').classList.toggle('warn', state.timeLeft <= 60);

  // 四条仪表（洁净 / 损伤 / 湿度 / HP）统一由 render/hud.js 写入。
  // HP 条（issue #1）：此前 index.html 里有 #bar-hp / #val-hp，却从没有代码写过它们，
  // 导致 HUD 上 HP 永远是初始的 100%，玩家看不到自己把地毯磨成了什么样。
  applyHud(hudMeters(s));

  updateStepsUI(world);

  const now = performance.now();
  if (now < state.warnUntil) {
    setHint(state.warnText, true);
  } else {
    const hints = state.level && state.level.mats ? CAR_HINTS : HINTS;
    setHint(hints[world.currentStep()] || hints[0], false);
  }
}

function disposeScene() {
  if (state.raf != null) {
    cancelAnimationFrame(state.raf);
    state.raf = null;
  }
  if (state.scene) {
    state.scene.dispose();
    state.scene = null;
  }
  state.audio.silence();
}

function setPaused(p) {
  if (state.finished || state.screen !== 'play') return;
  state.paused = p;
  $('#pause-overlay').classList.toggle('hidden', !p);
  if (p) state.audio.silence();
  state.lastTs = performance.now();
}

function startLevel(levelId) {
  const level = getLevel(levelId);
  if (!level) return;
  disposeScene();
  state.level = level;
  state.world = new World(level);
  state.world.setDetergent(state.detergent);
  state.finished = false;
  state.paused = false;
  state.timeLeft = level.timeLimit;
  state.timeUsed = 0;
  state.pointer = null;
  state.pointerDown = false;
  state.prevGrid = null;
  state.speedCells = 0;
  state.speedSmooth = 0;
  state.warnUntil = 0;
  state.hudAccum = 0;
  state.resultLevelId = null;

  $('#hud-level-name').textContent = level.name;
  $('#hud-level-sub').textContent = `${'★'.repeat(level.stars)} ${level.dirtLabel} · ${level.size.w.toFixed(1)}×${level.size.h.toFixed(1)} m · ${getMaterial(level.material).name} HP ${level.hp}`;
  $('#hud-timer').classList.remove('warn');
  $('#pause-overlay').classList.add('hidden');
resetViewHelp();
  // 工具栏与步骤条按关卡变化（汽车脚垫多一件高压洗车机、第一步换成冲洗泥沙）
  buildToolbar(level);
  renderSteps(state.world);
  selectTool(state.toolOrder.includes('vacuum') ? 'vacuum' : state.toolOrder[0]);
  selectDetergent(state.detergent, false);

  showScreen('play');
  state.audio.ensure();

  state.scene = createGameScene($('#stage-stack'), level);
  bindScenePointer(state.scene);
  state.scene.setTool(state.toolId);
  state.scene.state.reduced = state.reducedMotion;

  updateHud();
  updateStepsUI(state.world);
  state.lastTs = performance.now();
  state.raf = requestAnimationFrame(loop);
}

function bindScenePointer(scene) {
  const el = scene.renderer.domElement;
  const pointers = new Map(); // pointerId → { x, y, type }
  let mouseDrag = null; // { mode: 'orbit' | 'pan', x, y }
  let gesture = null; // { dist, mx, my } 双指/三指手势的上一次快照

  const toWorld = (e) => {
    const p = scene.screenToCarpet(e.clientX, e.clientY);
    if (!p) return null;
    // 场景已经用脚垫 mesh 的 uv 反算过网格坐标（多块脚垫时每块只对应自己的区域）
    if (Number.isFinite(p.gx) && Number.isFinite(p.gy)) {
      return { x: p.x, z: p.z, gx: p.gx, gy: p.gy };
    }
    const { w, h } = state.level.size;
    return {
      x: p.x,
      z: p.z,
      gx: ((p.x + w / 2) / w) * N,
      gy: ((h / 2 - p.z) / h) * N,
    };
  };

  const centroid = () => {
    let x = 0;
    let y = 0;
    for (const p of pointers.values()) {
      x += p.x;
      y += p.y;
    }
    const n = pointers.size || 1;
    return { x: x / n, y: y / n };
  };

  const spread = () => {
    const pts = [...pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };

  const syncGesture = () => {
    if (pointers.size >= 2) {
      const c = centroid();
      gesture = { dist: spread(), mx: c.x, my: c.y };
    } else {
      gesture = null;
    }
  };

  const stopPaint = () => {
    state.pointerDown = false;
    state.prevGrid = null;
  };

  el.addEventListener('pointermove', (e) => {
    const tracked = pointers.get(e.pointerId);
    if (tracked) {
      tracked.x = e.clientX;
      tracked.y = e.clientY;
    }

    // 鼠标拖拽视角（右键旋转 / 中键或 Shift+右键平移）
    if (mouseDrag) {
      const dx = e.clientX - mouseDrag.x;
      const dy = e.clientY - mouseDrag.y;
      mouseDrag.x = e.clientX;
      mouseDrag.y = e.clientY;
      if (mouseDrag.mode === 'pan') scene.panCamera(dx, dy);
      else scene.orbitCamera(dx, dy);
      markCameraHint();
      return;
    }

    // 触屏多指手势：双指旋转 + 捏合缩放，三指平移
    if (pointers.size >= 2 && gesture) {
      const c = centroid();
      const dist = spread();
      const dx = c.x - gesture.mx;
      const dy = c.y - gesture.my;
      if (pointers.size >= 3) {
        scene.panCamera(dx, dy);
      } else {
        if (dx || dy) scene.orbitCamera(dx, dy);
        if (gesture.dist > 8 && dist > 8) scene.zoomCamera(gesture.dist / dist);
      }
      gesture = { dist, mx: c.x, my: c.y };
      markCameraHint();
      return;
    }

    // 触屏单指未按下时不更新工具落点（鼠标悬停才跟手）
    if (e.pointerType !== 'mouse' && !state.pointerDown) return;

    const p = toWorld(e);
    if (p) state.pointer = p;
  });

  el.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (e.pointerType === 'mouse') {
      if (e.button === 2 || e.button === 1) {
        const pan = e.button === 1 || e.shiftKey;
        mouseDrag = { mode: pan ? 'pan' : 'orbit', x: e.clientX, y: e.clientY };
        stopPaint();
        e.preventDefault();
        return;
      }
      if (e.button !== 0) return;
      if (e.shiftKey) {
        mouseDrag = { mode: 'pan', x: e.clientX, y: e.clientY };
        stopPaint();
        e.preventDefault();
        return;
      }
    }

    if (state.paused || state.finished) return;

    // 第二根手指落下：取消清洁，改由多指手势接管（旋转 / 缩放 / 平移）
    if (pointers.size >= 2) {
      stopPaint();
      syncGesture();
      e.preventDefault();
      return;
    }

    state.audio.ensure();
    const p = toWorld(e);
    if (!p) return;
    state.pointer = p;
    state.prevGrid = { gx: p.gx, gy: p.gy };
    state.pointerDown = true;
    e.preventDefault();
  });

  const up = (e) => {
    pointers.delete(e.pointerId);
    try {
      el.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (e.pointerType === 'mouse') {
      mouseDrag = null;
      stopPaint();
    } else {
      if (pointers.size === 0) stopPaint();
      syncGesture();
    }
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', () => {
    if (!state.pointerDown && !mouseDrag) state.pointer = null;
  });
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  // 滚轮缩放（触屏板双指滚动也会走 wheel）
  el.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      scene.zoomCameraByWheel(e.deltaY);
      markCameraHint();
    },
    { passive: false }
  );
}

function markCameraHint() {
  const help = $('#view-help');
  if (help) help.classList.add('fade');
}

let viewHelpTimer = null;

/** 每关开局重新展示视角操作提示，15 秒后自动淡出（首次操作视角也会立即淡出） */
function resetViewHelp() {
  const help = $('#view-help');
  if (!help) return;
  help.classList.remove('fade');
  if (viewHelpTimer) clearTimeout(viewHelpTimer);
  viewHelpTimer = setTimeout(() => {
    viewHelpTimer = null;
    markCameraHint();
  }, 15000);
}

function resetView() {
  if (!state.scene) return;
  state.scene.resetCamera();
  state.audio.click();
  markCameraHint();
}

function nudgeCamera(key, shift) {
  if (!state.scene) return;
  const k = 20; // px，按像素增量走同一套限位逻辑
  if (shift) {
    if (key === 'ArrowLeft') state.scene.panCamera(k, 0);
    else if (key === 'ArrowRight') state.scene.panCamera(-k, 0);
    else if (key === 'ArrowUp') state.scene.panCamera(0, k);
    else if (key === 'ArrowDown') state.scene.panCamera(0, -k);
  } else {
    if (key === 'ArrowLeft') state.scene.orbitCamera(k, 0);
    else if (key === 'ArrowRight') state.scene.orbitCamera(-k, 0);
    else if (key === 'ArrowUp') state.scene.orbitCamera(0, k);
    else if (key === 'ArrowDown') state.scene.orbitCamera(0, -k);
  }
  markCameraHint();
}


function loop(ts) {
  if (state.screen !== 'play' || !state.scene || !state.world) return;
  state.raf = requestAnimationFrame(loop);

  let dt = (ts - state.lastTs) / 1000;
  state.lastTs = ts;
  if (!(dt > 0)) dt = 1 / 60;
  dt = Math.min(dt, 0.05);

  const world = state.world;
  const level = state.level;

  if (state.paused || state.finished) {
    state.audio.update(state.toolId, false, 0);
    state.scene.frame(0, world, {
      pointer: state.pointer ? { x: state.pointer.x, z: state.pointer.z } : null,
      down: false,
      speed: 0,
      time: world.time,
    });
    return;
  }

  // 计时
  state.timeLeft -= dt;
  state.timeUsed += dt;
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    finishLevel('timeout');
    return;
  }

  // 模拟
  const ptr = state.pointer;
  const down = state.pointerDown && !!ptr;
  if (down) {
    const prev = state.prevGrid || { gx: ptr.gx, gy: ptr.gy };
    const dist = Math.hypot(ptr.gx - prev.gx, ptr.gy - prev.gy);
    const speedCells = dist / dt;
    world.applyTool(state.toolId, prev.gx, prev.gy, ptr.gx, ptr.gy, dt, { speed: speedCells });
    state.speedCells = speedCells;
    state.speedSmooth += (speedCells - state.speedSmooth) * Math.min(1, dt * 12);
    state.prevGrid = { gx: ptr.gx, gy: ptr.gy };
  } else {
    state.speedCells = 0;
    state.speedSmooth *= Math.exp(-dt * 10);
    state.prevGrid = null;
  }

  world.update(dt);

  for (const ev of world.drainEvents()) {
    const text = WARN_TEXT[ev];
    if (text) {
      state.warnText = text;
      state.warnUntil = performance.now() + 2600;
    }
  }

  // 渲染
  const speedWorld = state.speedSmooth * (level.size.w / N);
  state.scene.frame(dt, world, {
    pointer: ptr ? { x: ptr.x, z: ptr.z } : null,
    down,
    speed: speedWorld,
    time: world.time,
  });

  // 声音
  const intensity = state.toolId === 'brush' ? Math.min(1, 0.2 + state.speedSmooth / 130) : 1;
  state.audio.update(state.toolId, down, intensity);

  // HUD（约 8Hz）
  state.hudAccum += dt;
  if (state.hudAccum >= 0.12) {
    state.hudAccum = 0;
    updateHud();
  }
}

function finishLevel(reason) {
  if (state.finished || !state.world) return;
  state.finished = true;
  state.pointerDown = false;
  if (state.raf != null) {
    cancelAnimationFrame(state.raf);
    state.raf = null;
  }
  state.audio.silence();

  const world = state.world;
  world.refreshStats();
  const s = world.getStats();
  const level = state.level;
  const score = computeScore({
    D0: world.D0,
    D: s.D,
    damageAvg: s.damageAvg,
    wetAvg: s.wetAvg,
    grams: level.grams,
    hpRatio: s.hpRatio,
  });

  const rec = recordResult(state.progress, level.id, score);
  state.progress = rec.state;
  saveState(state.progress);

  // 填充结算页
  $('#result-kicker').textContent = `${level.name} · ${reason === 'timeout' ? '时间到 · 自动验收' : '验收完成'}${rec.newBest ? ' · 新纪录' : ''}`;
  const starsEl = $('#result-stars');
  starsEl.innerHTML = '';
  for (let i = 0; i < 3; i++) {
    const sp = document.createElement('span');
    sp.className = `star ${i < score.stars ? 'on' : 'off'}`;
    sp.textContent = '★';
    if (i < score.stars) sp.style.animationDelay = `${0.15 + i * 0.16}s`;
    starsEl.appendChild(sp);
  }
  $('#result-final').textContent = String(score.finalScore);
  $('#result-title').textContent = `${score.title} · ${commentFor({
    finalScore: score.finalScore,
    damageAvg: s.damageAvg,
    wetAvg: s.wetAvg,
    remainingRatio: score.remainingRatio,
  })}`;

  const before = $('#before-canvas');
  const after = $('#after-canvas');
  renderCarpetPreview(before, level, null);
  renderCarpetPreview(after, level, world);

  $('#r-task').textContent = String(score.taskScore);
  $('#r-task-note').textContent = `清除污渍 ${score.clearedGrams.toFixed(1)} / ${score.totalGrams} g · 清洁率 ${(score.cleared * 100).toFixed(0)}%`;
  $('#r-sat').textContent = String(score.satisfaction);
  $('#r-sat-note').textContent = `满分100 · 剩余 ${(score.remainingRatio * 100).toFixed(1)}% · 损伤 ${(s.damageAvg * 100).toFixed(1)}% · 潮湿 ${(s.wetAvg * 100).toFixed(1)}% · HP ${Math.round((score.hpRatio ?? 1) * 100)}%${score.hpPenalty ? ` (−${score.hpPenalty})` : ''}`;
  $('#r-formula').textContent = `0.60×${score.taskScore} + 0.40×(${score.satisfaction}×10) = ${score.finalScore}`;

  $('#btn-again').textContent = `再洗一块 · ${getLevel(nextLevelId(level.id)).name}`;
  state.resultLevelId = level.id;
  state.lastScore = score;

  showScreen('result');
  state.audio.chime();
}

function backToList() {
  disposeScene();
  state.finished = false;
  state.paused = false;
  state.world = null;
  state.level = null;
  renderTaskList();
  showScreen('list');
}

/* ───────────── 分享结算图 ───────────── */

const share = { poster: null, file: null, caption: '' };

function shareNote(msg) {
  const el = $('#share-note');
  if (el) el.textContent = msg || '';
}

function posterFileName() {
  const id = state.level ? state.level.id : 'result';
  const sc = state.lastScore ? state.lastScore.finalScore : 0;
  return `rug-wash-${id}-${sc}.png`;
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

/** 打开分享面板：生成海报 + 备好分享用的文件 */
async function openShare() {
  if (!state.level || !state.lastScore) return;
  const level = state.level;
  const score = state.lastScore;
  const poster = buildSharePoster({ level, world: state.world, score });
  share.poster = poster;
  share.file = null;
  share.caption = shareCaption({
    levelName: level.name,
    finalScore: score.finalScore,
    stars: score.stars,
    title: score.title,
  });

  const box = $('#share-preview');
  box.innerHTML = '';
  // 用 <img> 而不是直接放 canvas：手机上「长按保存」才认图片
  const img = document.createElement('img');
  img.alt = '结算分享图';
  img.src = poster.toDataURL('image/png');
  box.appendChild(img);

  $('#share-tip').textContent = '带二维码的结算长图，存下来就能发。';
  shareNote('');
  $('#share-overlay').classList.remove('hidden');

  // 提前备好 File：navigator.share 必须在用户点击的同一个任务里调用，
  // 现场 await 拿 blob 会让 Safari 丢掉用户手势。
  const blob = await canvasToBlob(poster);
  if (blob) share.file = new File([blob], posterFileName(), { type: 'image/png' });
}

/** 调起系统分享面板（手机上会列出小红书 / 抖音 / 微信等） */
function shareViaSystem() {
  const file = share.file;
  if (file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator
      .share({ files: [file], title: '洗地毯 · Rug Wash', text: share.caption })
      .then(() => shareNote('已调起系统分享，选个小红书 / 抖音 / 微信发吧。'))
      .catch((err) => {
        if (!err || err.name !== 'AbortError') shareNote('分享没成功，先保存图片再手动发也行。');
      });
    return true;
  }
  return false;
}

/** 保存图片到本地（桌面端 / 不支持系统分享时用） */
function downloadPoster() {
  if (!share.poster) return;
  share.poster.toBlob((blob) => {
    if (!blob) {
      shareNote('导出失败，换个浏览器再试试。');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = posterFileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, 'image/png');
}

/** 复制文案（发布时直接粘贴） */
async function copyCaption() {
  try {
    await navigator.clipboard.writeText(share.caption);
    return true;
  } catch (err) {
    return false;
  }
}

function closeShare() {
  $('#share-overlay').classList.add('hidden');
}

/**
 * 点了某个平台：给最短路径的提示，并顺手把图片和文案准备好。
 *
 * 客户端没法直接代发到小红书 / 抖音（那要它们开放平台的 app id + 服务端令牌），
 * 所以这里的做法是：手机上能调起系统分享面板就直接调（面板里能选这些 App），
 * 其余情况把图片存下来 + 文案复制好，用户按提示发布。
 */
function onPlatform(platform) {
  $('#share-tip').textContent = shareHint(platform);
  copyCaption();
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  if (mobile && shareViaSystem()) return;
  downloadPoster();
  shareNote(
    platform === 'wechat'
      ? '文案已复制。长按上面的图片保存（或点「保存图片」），再发到微信。'
      : '图片已保存、文案已复制，按上面的步骤发布即可。'
  );
}

/* ───────────── 事件绑定 ───────────── */

function bindUi() {
  $('#btn-sound-list').addEventListener('click', toggleSound);
  $('#btn-sound-play').addEventListener('click', toggleSound);

  $('#btn-back').addEventListener('click', () => {
    if (state.finished) return;
    backToList();
  });
  $('#btn-pause').addEventListener('click', () => setPaused(!state.paused));
  const viewResetBtn = $('#btn-view-reset');
  if (viewResetBtn) viewResetBtn.addEventListener('click', resetView);
  $('#btn-resume').addEventListener('click', () => setPaused(false));
  $('#btn-quit').addEventListener('click', () => {
    setPaused(false);
    backToList();
  });

  $('#btn-finish').addEventListener('click', () => {
    if (state.finished || !state.world) return;
    const s = state.world.getStats();
    if (s.cleanRatio < 0.5) {
      const ok = window.confirm('还脏着呢（清洁率不足 50%），确定这样收工？');
      if (!ok) return;
    }
    finishLevel('manual');
  });

  $('#btn-again').addEventListener('click', () => {
    if (!state.resultLevelId) return;
    startLevel(nextLevelId(state.resultLevelId));
  });
  $('#btn-result-list').addEventListener('click', backToList);

  // 分享结算图
  $('#btn-share').addEventListener('click', openShare);
  $('#btn-share-close').addEventListener('click', closeShare);
  $('#btn-share-system').addEventListener('click', () => {
    if (shareViaSystem()) return;
    downloadPoster();
    shareNote('这台设备不支持直接分享，图片已经下载下来了。');
  });
  $('#btn-share-save').addEventListener('click', () => {
    downloadPoster();
    shareNote('图片已保存，去小红书 / 抖音 / TikTok / 微信发布吧。');
  });
  $('#btn-share-copy').addEventListener('click', async () => {
    shareNote((await copyCaption()) ? '文案已复制，发布时直接粘贴。' : '复制失败，请手动选中文案复制。');
  });
  $$('#share-overlay [data-share]').forEach((btn) => {
    btn.addEventListener('click', () => onPlatform(btn.dataset.share));
  });
  $('#share-overlay').addEventListener('click', (e) => {
    if (e.target === $('#share-overlay')) closeShare();
  });

  window.addEventListener('keydown', (e) => {
    // 分享面板打开时，键盘只交给面板自己
    if (!$('#share-overlay').classList.contains('hidden')) {
      if (e.key === 'Escape') {
        closeShare();
        e.preventDefault();
      }
      return;
    }
    if (state.screen === 'play') {
      if (e.key >= '1' && e.key <= '9') {
        // 工具栏按关卡变化（汽车脚垫多一件高压洗车机 = 键 6）
        const id = state.toolOrder[Number(e.key) - 1];
        if (id) selectTool(id);
        e.preventDefault();
      } else if (e.key === 'q' || e.key === 'Q' || e.key === 'e' || e.key === 'E') {
        const i = DETERGENT_ORDER.indexOf(state.detergent);
        const dir = e.key.toLowerCase() === 'e' ? 1 : -1;
        selectDetergent(DETERGENT_ORDER[(i + dir + DETERGENT_ORDER.length) % DETERGENT_ORDER.length], false);
        state.audio.click();
        e.preventDefault();
      } else if (e.key === ' ') {
        setPaused(!state.paused);
        e.preventDefault();
      } else if (e.key.startsWith('Arrow')) {
        nudgeCamera(e.key, e.shiftKey);
        e.preventDefault();
      } else if (e.key === 'r' || e.key === 'R') {
        resetView();
      } else if (e.key === '+' || e.key === '=') {
        if (state.scene) state.scene.zoomCamera(0.9);
        markCameraHint();
        e.preventDefault();
      } else if (e.key === '-' || e.key === '_') {
        if (state.scene) state.scene.zoomCamera(1.1);
        markCameraHint();
        e.preventDefault();
      } else if (e.key === 'Escape') {
        setPaused(!state.paused);
      }
    } else if (state.screen === 'result' && (e.key === 'Enter' || e.key === ' ')) {
      $('#btn-again').click();
      e.preventDefault();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.screen === 'play' && !state.paused && !state.finished) setPaused(true);
  });

  const onResize = () => {
    if (state.scene && state.screen === 'play') state.scene.resize();
  };
  window.addEventListener('resize', onResize);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(onResize);
    ro.observe($('#stage'));
  }
}

function init() {
  state.reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  buildToolbar();
  buildDetergents();
  bindUi();
  selectDetergent(state.detergent, false);
  updateSoundButtons();
  renderTaskList();
  state.audio.setMuted(!!state.progress.muted);

  // 调试 / 自动化测试钩子（无害）
  window.__rugwash = {
    state,
    startLevel,
    finish: () => finishLevel('manual'),
    setTimeLeft: (sec) => {
      state.timeLeft = sec;
    },
    setTool: selectTool,
    getScore: () => state.lastScore || null,
    cameraState: () => (state.scene ? state.scene.cameraState() : null),
  };
}

init();
