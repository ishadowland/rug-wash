/**
 * localStorage 存档。
 *
 * 版本化方式：存键名带版本（`rugwash:v1`），换存档格式即换键名，旧档自然失效。
 * 字段本身做容错：任何字段损坏都退回默认值，不让脏存档把界面搞坏。
 */
const KEY = 'rugwash:v1';

function defaults() {
  return { version: 1, best: {}, totalPoints: 0, muted: false };
}

/**
 * 逐条校验 best 记录。
 *
 * 背景：旧版或被手改过的存档里，best 的值可能不是对象（例如 `{"entrance": 812}`）。
 * 这种情况下 `prev.finalScore` 是 undefined，会导致：
 *   1) `newBest` 永远为 false —— 该关再也无法刷新纪录；
 *   2) 任务卡渲染成「最佳 undefined 分」。
 * 所以这里把不合法或缺字段的记录直接丢掉。
 */
function sanitizeBest(best) {
  const out = {};
  if (!best || typeof best !== 'object') return out;
  for (const [levelId, rec] of Object.entries(best)) {
    if (!rec || typeof rec !== 'object') continue;
    const finalScore = Number(rec.finalScore);
    if (!Number.isFinite(finalScore)) continue;
    const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    out[levelId] = {
      finalScore,
      stars: num(rec.stars),
      taskScore: num(rec.taskScore),
      satisfaction: num(rec.satisfaction),
      date: typeof rec.date === 'string' ? rec.date : '',
    };
  }
  return out;
}

function safeStorage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* ignore */
  }
  return null;
}

export function loadState(storage = safeStorage()) {
  if (!storage) return defaults();
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return defaults();
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return defaults();
    return {
      ...defaults(),
      ...d,
      best: sanitizeBest(d.best),
      totalPoints: Number.isFinite(Number(d.totalPoints)) ? Number(d.totalPoints) : 0,
      muted: !!d.muted,
    };
  } catch {
    return defaults();
  }
}

export function saveState(state, storage = safeStorage()) {
  if (!storage) return;
  try {
    storage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* 存储满了/被禁用时忽略 */
  }
}

/**
 * 记录一局结果：累计任务分（每次都加），刷新该关最佳（最终得分更高才替换）。
 * 返回 { state, newBest, prevBest }。
 */
export function recordResult(state, levelId, score) {
  const next = {
    ...state,
    best: sanitizeBest(state.best),
    totalPoints: (state.totalPoints || 0) + (score.taskScore || 0),
  };
  const prev = next.best[levelId] || null;
  const prevBest = prev ? prev.finalScore : 0;
  const newBest = !prev || score.finalScore > prevBest;
  if (newBest) {
    next.best[levelId] = {
      finalScore: score.finalScore,
      stars: score.stars,
      taskScore: score.taskScore,
      satisfaction: score.satisfaction,
      date: new Date().toISOString(),
    };
  }
  return { state: next, newBest, prevBest: prevBest || null };
}

export function bestFor(state, levelId) {
  return state.best?.[levelId] || null;
}

export function resetState() {
  return defaults();
}
