/* REST API client with automatic offline GF(2) solver fallback */

import { generatePuzzleOffline, solveGF2Offline, state } from "./state.js";
import { addOfflineLeaderboardEntry, getOfflineLeaderboard } from "./storage.js";

const API_TIMEOUT_MS = 3500;

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timerId = window.setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    state.backendOnline = true;
    return await res.json();
  } finally {
    window.clearTimeout(timerId);
  }
}

export async function apiHealth() {
  try {
    return await fetchJson("/api/health");
  } catch {
    state.backendOnline = false;
    return { status: "offline", solver: "js-gf2-fallback", version: "1.0.0" };
  }
}

export async function apiNewPuzzle({ difficulty = "medium", presses = null, seed = null } = {}) {
  try {
    return await fetchJson("/api/new-puzzle", {
      method: "POST",
      body: JSON.stringify({ difficulty, presses, seed }),
    });
  } catch {
    state.backendOnline = false;
    return generatePuzzleOffline(difficulty, presses, seed);
  }
}

export async function apiHint(board) {
  try {
    return await fetchJson("/api/hint", {
      method: "POST",
      body: JSON.stringify({ board }),
    });
  } catch {
    state.backendOnline = false;
    const res = solveGF2Offline(board);
    return {
      solvable: res.solvable,
      hint_cell: res.optimal_moves[0] ?? null,
      optimal_count: res.optimal_count,
      time_ms: res.time_ms,
      source: "offline-gf2",
    };
  }
}

export async function apiSolve(board) {
  try {
    return await fetchJson("/api/solve", {
      method: "POST",
      body: JSON.stringify({ board }),
    });
  } catch {
    state.backendOnline = false;
    return solveGF2Offline(board);
  }
}

export async function apiDailyPuzzle() {
  try {
    return await fetchJson("/api/daily");
  } catch {
    state.backendOnline = false;
    const today = new Date().toISOString().slice(0, 10);
    let hash = 2166136261;
    for (let i = 0; i < today.length; i++) {
      hash ^= today.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const seed = hash >>> 0;
    const puzzle = generatePuzzleOffline("hard", 12, seed);
    return { date: today, seed, ...puzzle };
  }
}

export async function apiCompare(board) {
  try {
    return await fetchJson("/api/compare", {
      method: "POST",
      body: JSON.stringify({ board }),
    });
  } catch {
    state.backendOnline = false;
    const gf2 = solveGF2Offline(board);
    return {
      solvable: gf2.solvable,
      optimal_par: gf2.solvable ? gf2.optimal_count : null,
      solution_count: gf2.all_solutions.length,
      null_space_dim: gf2.null_space_dim,
      rank: gf2.rank,
      algorithms: [
        {
          name: "GF(2) Gaussian Elimination (Offline Fallback)",
          key: "gf2",
          solved: gf2.solvable,
          moves: gf2.optimal_moves,
          move_count: gf2.optimal_count,
          optimal: gf2.solvable,
          time_ms: gf2.time_ms,
          note: "Exact JS GF(2) fallback active while API is unreachable.",
        },
      ],
    };
  }
}

export async function apiGetLeaderboard(mode = "all") {
  try {
    const query = mode && mode !== "all" ? `?mode=${encodeURIComponent(mode)}` : "";
    return await fetchJson(`/api/leaderboard${query}`);
  } catch {
    state.backendOnline = false;
    const all = getOfflineLeaderboard();
    const filtered = mode && mode !== "all" ? all.filter((e) => e.mode === mode) : all;
    return { entries: filtered, offline: true };
  }
}

export async function apiSubmitLeaderboard(payload) {
  try {
    return await fetchJson("/api/leaderboard", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch {
    state.backendOnline = false;
    addOfflineLeaderboardEntry(payload);
    return { ...payload, offline: true };
  }
}
