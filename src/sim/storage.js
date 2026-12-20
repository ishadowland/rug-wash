/** localStorage 存档（版本化、容错） */
const KEY = 'rugwash:v1';

function defaults() {
  return { version: 1, best: {}, totalPoints: 0, muted: false };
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
      best: d.best && typeof d.best === 'object' ? d.best : {},
      totalPoints: Number.isFinite(d.totalPoints) ? d.totalPoints : 0,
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
    best: { ...state.best },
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
