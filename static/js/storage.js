/* Persistent localStorage state for level stars, best moves, settings, and offline leaderboard */

const STORAGE_KEY = "lightsout_v1";

const DEFAULT_SETTINGS = {
  theme: null, // null = follow prefers-color-scheme until explicitly toggled
  sound: true,
  vibration: false,
  reducedMotion: false,
  colorBlind: false,
};

function loadAll() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveAll(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function ensureStore() {
  const existing = loadAll();
  if (existing && typeof existing === "object") {
    return {
      settings: { ...DEFAULT_SETTINGS, ...(existing.settings || {}) },
      levels: existing.levels || {},
      unlockedLevel: Math.max(1, Number(existing.unlockedLevel) || 1),
      playerName: typeof existing.playerName === "string" ? existing.playerName : "Player",
      dailyCompletedDate: existing.dailyCompletedDate || null,
      offlineLeaderboard: Array.isArray(existing.offlineLeaderboard) ? existing.offlineLeaderboard : [],
    };
  }
  return {
    settings: { ...DEFAULT_SETTINGS },
    levels: {},
    unlockedLevel: 1,
    playerName: "Player",
    dailyCompletedDate: null,
    offlineLeaderboard: [],
  };
}

export function getSettings() {
  return ensureStore().settings;
}

export function updateSettings(partial) {
  const store = ensureStore();
  store.settings = { ...store.settings, ...partial };
  saveAll(store);
  return store.settings;
}

export function getProgress() {
  const store = ensureStore();
  return {
    levels: store.levels,
    unlockedLevel: store.unlockedLevel,
    dailyCompletedDate: store.dailyCompletedDate,
    playerName: store.playerName,
  };
}

export function setPlayerName(name) {
  const store = ensureStore();
  store.playerName = String(name || "Player").trim().slice(0, 32) || "Player";
  saveAll(store);
  return store.playerName;
}

export function recordLevelCompletion(levelNum, stars, moves, timeMs) {
  const store = ensureStore();
  const key = String(levelNum);
  const prev = store.levels[key] || { stars: 0, bestMoves: null, bestTimeMs: null };
  store.levels[key] = {
    stars: Math.max(prev.stars || 0, stars),
    bestMoves: prev.bestMoves === null ? moves : Math.min(prev.bestMoves, moves),
    bestTimeMs: prev.bestTimeMs === null ? timeMs : Math.min(prev.bestTimeMs, timeMs),
  };
  if (levelNum >= store.unlockedLevel && levelNum < 30) {
    store.unlockedLevel = levelNum + 1;
  }
  saveAll(store);
  return store;
}

export function markDailyCompleted(dateStr) {
  const store = ensureStore();
  store.dailyCompletedDate = dateStr;
  saveAll(store);
}

export function getOfflineLeaderboard() {
  return ensureStore().offlineLeaderboard;
}

export function addOfflineLeaderboardEntry(entry) {
  const store = ensureStore();
  store.offlineLeaderboard.unshift({
    ...entry,
    id: Date.now(),
    created_at: new Date().toISOString(),
  });
  store.offlineLeaderboard = store.offlineLeaderboard.slice(0, 50);
  saveAll(store);
  return store.offlineLeaderboard;
}
