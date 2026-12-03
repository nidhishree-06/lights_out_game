/* Main application controller: routing, timers, game loop, HUD updates, modes, and modals */

import { initAILab, refreshAILabOnOpen } from "./ailab.js";
import {
  apiDailyPuzzle,
  apiGetLeaderboard,
  apiHealth,
  apiHint,
  apiNewPuzzle,
  apiSolve,
  apiSubmitLeaderboard,
} from "./api.js";
import { playCellSound, playHintSound, playWinSound } from "./audio.js";
import {
  clearBoardAnimations,
  hideSolveCursor,
  initBoard,
  moveSolveCursorToCell,
  playBoardIntroWave,
  playWinPulseWave,
  renderBoard,
  resetPrevBoardSnapshot,
} from "./board.js";
import {
  CAMPAIGN_LEVELS,
  NUM_CELLS,
  applyPress,
  countLit,
  loadPuzzleIntoState,
  restartGameState,
  state,
} from "./state.js";
import {
  getProgress,
  getSettings,
  markDailyCompleted,
  recordLevelCompletion,
  setPlayerName,
  updateSettings,
} from "./storage.js";
import { applyAccessibilityFlags, initTheme, toggleTheme } from "./theme.js";
import { initTutorial } from "./tutorial.js";

let gameIntervalId = null;
let autoSolveTimerIds = [];
let winModalTimeoutId = null;
let lastTickMs = 0;

function formatTime(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function clearAllTimers() {
  if (gameIntervalId !== null) {
    window.clearInterval(gameIntervalId);
    gameIntervalId = null;
  }
  for (const id of autoSolveTimerIds) {
    window.clearTimeout(id);
  }
  autoSolveTimerIds = [];
  if (winModalTimeoutId !== null) {
    window.clearTimeout(winModalTimeoutId);
    winModalTimeoutId = null;
  }
  clearBoardAnimations();
}

function cancelAutoSolve() {
  for (const id of autoSolveTimerIds) {
    window.clearTimeout(id);
  }
  autoSolveTimerIds = [];
  state.autoSolving = false;
  hideSolveCursor();
}

function startTimerLoop() {
  if (gameIntervalId !== null) window.clearInterval(gameIntervalId);
  lastTickMs = performance.now();
  gameIntervalId = window.setInterval(() => {
    const now = performance.now();
    const delta = now - lastTickMs;
    lastTickMs = now;
    if (state.screen !== "game" || state.paused || state.won) return;

    if (state.mode === "time_attack") {
      state.timeAttackRemainingMs = Math.max(0, state.timeAttackRemainingMs - delta);
      updateHUD();
      if (state.timeAttackRemainingMs <= 0) {
        finishTimeAttack();
      }
    } else {
      state.elapsedMs += delta;
      updateHUD();
    }
  }, 250);
}

function setModalOpen(modalId, open) {
  const el = document.getElementById(modalId);
  if (!el) return;
  el.classList.toggle("open", open);
  if (open) {
    el.removeAttribute("inert");
  } else {
    el.setAttribute("inert", "");
  }
}

function showScreen(name) {
  cancelAutoSolve();
  if (name !== "game") {
    clearAllTimers();
    setModalOpen("win-modal", false);
    setModalOpen("pause-modal", false);
  }

  state.screen = name;
  document.querySelectorAll(".screen").forEach((sec) => {
    const isTarget = sec.id === `screen-${name}`;
    sec.classList.toggle("active", isTarget);
    if (isTarget) {
      sec.removeAttribute("inert");
    } else {
      sec.setAttribute("inert", "");
    }
  });

  if (name === "levels") renderLevelsGrid();
  if (name === "leaderboard") loadLeaderboard("all");
  if (name === "ailab") refreshAILabOnOpen();
  if (name === "settings") syncSettingsUI();
}

function updateHUD() {
  const modeLabel = document.getElementById("hud-mode-label");
  const levelVal = document.getElementById("hud-level");
  const movesVal = document.getElementById("hud-moves");
  const timeLabel = document.getElementById("hud-time-label");
  const timeVal = document.getElementById("hud-time");
  const bestVal = document.getElementById("hud-best");
  const litEl = document.getElementById("lights-remaining");
  const hintLabel = document.getElementById("hint-label");
  const btnHint = document.getElementById("btn-hint");
  const btnUndo = document.getElementById("btn-undo");
  const statusPill = document.getElementById("api-status-pill");

  if (modeLabel && levelVal) {
    if (state.mode === "levels") {
      modeLabel.textContent = "Level";
      levelVal.textContent = `${state.level}/30`;
    } else if (state.mode === "time_attack") {
      modeLabel.textContent = "Cleared";
      levelVal.textContent = String(state.timeAttackCleared);
    } else if (state.mode === "daily") {
      modeLabel.textContent = "Daily";
      levelVal.textContent = state.dailyDate ? state.dailyDate.slice(5) : "Today";
    } else {
      modeLabel.textContent = "Free Play";
      levelVal.textContent = state.difficulty[0].toUpperCase() + state.difficulty.slice(1);
    }
  }

  if (movesVal) movesVal.textContent = String(state.moves);
  if (timeLabel && timeVal) {
    timeLabel.textContent = state.mode === "time_attack" ? "Left" : "Time";
    timeVal.textContent =
      state.mode === "time_attack"
        ? formatTime(state.timeAttackRemainingMs)
        : formatTime(state.elapsedMs);
  }

  if (bestVal) {
    const prog = getProgress().levels[String(state.level)];
    const bestMoves = state.mode === "levels" && prog?.bestMoves != null ? `${prog.bestMoves}m` : "—";
    bestVal.textContent = `${bestMoves} / ${state.optimalPar || "?"}`;
  }

  if (litEl) {
    litEl.textContent = `Lights remaining: ${countLit(state.board)}/25`;
  }

  const remainingHints = Math.max(0, state.hintsLimit - state.hintsUsed);
  if (hintLabel) hintLabel.textContent = `Hint (${remainingHints})`;
  if (btnHint) btnHint.disabled = remainingHints <= 0 || state.autoSolving || state.won;
  if (btnUndo) btnUndo.disabled = state.undoStack.length === 0 || state.autoSolving || state.won;

  if (statusPill) {
    statusPill.textContent = state.backendOnline ? "AI Online" : "Offline Solver";
  }

  // Update AI Insight metadata
  const algoEl = document.getElementById("insight-algo");
  const optEl = document.getElementById("insight-optimal");
  const solEl = document.getElementById("insight-solutions");
  const msEl = document.getElementById("insight-time");
  if (algoEl) algoEl.textContent = state.algorithmName;
  if (optEl) optEl.textContent = `${state.optimalPar} moves`;
  if (solEl) solEl.textContent = `${state.solutionCount} (Null-space dim 2)`;
  if (msEl) msEl.textContent = `${Number(state.lastSolveMs || 0).toFixed(2)} ms`;
}

function setFeedback(text) {
  const el = document.getElementById("game-feedback");
  if (el) el.textContent = text;
}

function renderAll({ pressedIndex = null } = {}) {
  renderBoard({ pressedIndex });
  updateHUD();
}

function computeStars(moves, par) {
  if (moves <= par) return 3;
  if (moves <= par + 3) return 2;
  return 1;
}

async function handleWin() {
  if (state.won) return;
  state.won = true;
  cancelAutoSolve();
  playWinSound();
  setFeedback(`Clean sweep in ${state.moves} moves.`);

  if (state.mode === "time_attack") {
    state.timeAttackCleared += 1;
    playWinPulseWave();
    winModalTimeoutId = window.setTimeout(async () => {
      const nextP = await apiNewPuzzle({
        difficulty: state.timeAttackCleared >= 3 ? "medium" : "easy",
      });
      startPuzzleSession({
        mode: "time_attack",
        difficulty: nextP.difficulty,
        board: nextP.board,
        par: nextP.optimal_count,
        hintsLimit: 2,
      });
    }, 650);
    return;
  }

  // Stop timer for completed board
  if (gameIntervalId !== null) {
    window.clearInterval(gameIntervalId);
    gameIntervalId = null;
  }

  const stars = computeStars(state.moves, state.optimalPar || state.moves);
  const timeMs = Math.round(state.elapsedMs);
  if (state.mode === "levels") {
    recordLevelCompletion(state.level, stars, state.moves, timeMs);
  } else if (state.mode === "daily" && state.dailyDate) {
    markDailyCompleted(state.dailyDate);
  }

  // Submit to persistent SQLite leaderboard (and update offline fallback if unreachable)
  const playerName = getProgress().playerName || "Player";
  apiSubmitLeaderboard({
    name: playerName,
    mode: state.mode,
    level: state.mode === "levels" ? state.level : 0,
    moves: state.moves,
    time_ms: timeMs,
    stars,
  });

  // Calm win pulse across the board before rising the modal in
  playWinPulseWave();
  winModalTimeoutId = window.setTimeout(() => {
    const titleEl = document.getElementById("win-title");
    const subEl = document.getElementById("win-subtitle");
    const movesEl = document.getElementById("win-moves");
    const parEl = document.getElementById("win-par");
    const timeEl = document.getElementById("win-time");
    const nextBtn = document.getElementById("win-next-btn");
    const starIcons = document.querySelectorAll("#win-stars .star-icon");

    if (titleEl) titleEl.textContent = state.mode === "daily" ? "Daily cleared!" : "All lights out!";
    if (subEl) {
      subEl.textContent =
        stars === 3
          ? `Nice, ${state.moves} moves — matched optimal par.`
          : `Cleared in ${state.moves} moves (optimal par: ${state.optimalPar}).`;
    }
    if (movesEl) movesEl.textContent = String(state.moves);
    if (parEl) parEl.textContent = String(state.optimalPar);
    if (timeEl) timeEl.textContent = formatTime(timeMs);
    if (nextBtn) {
      nextBtn.textContent =
        state.mode === "levels" && state.level < 30
          ? "Next Level"
          : state.mode === "free_play"
            ? "New Board"
            : "Levels";
    }

    starIcons.forEach((icon, i) => {
      icon.classList.toggle("earned", i < stars);
    });
    setModalOpen("win-modal", true);
  }, 620);
}

function finishTimeAttack() {
  clearAllTimers();
  state.won = true;
  playWinSound();
  const titleEl = document.getElementById("win-title");
  const subEl = document.getElementById("win-subtitle");
  const movesEl = document.getElementById("win-moves");
  const parEl = document.getElementById("win-par");
  const timeEl = document.getElementById("win-time");
  const nextBtn = document.getElementById("win-next-btn");

  if (titleEl) titleEl.textContent = "Time's Up!";
  if (subEl) subEl.textContent = `You cleared ${state.timeAttackCleared} board(s) in 2 minutes.`;
  if (movesEl) movesEl.textContent = String(state.timeAttackCleared);
  if (parEl) parEl.textContent = "—";
  if (timeEl) timeEl.textContent = "02:00";
  if (nextBtn) nextBtn.textContent = "Play Again";

  apiSubmitLeaderboard({
    name: getProgress().playerName || "Player",
    mode: "time_attack",
    level: state.timeAttackCleared,
    moves: state.moves,
    time_ms: 120_000,
    stars: Math.min(3, Math.max(1, state.timeAttackCleared)),
  });

  setModalOpen("win-modal", true);
}

function handleCellPress(idx, { fromAutoSolve = false } = {}) {
  if (state.won || state.paused) return;
  if (!fromAutoSolve && state.autoSolving) return;

  const wasLit = state.board[idx] === 1;
  state.undoStack.push([...state.board]);
  state.board = applyPress(state.board, idx);
  state.moves += 1;
  state.hintCell = null;

  playCellSound(!wasLit);
  renderAll({ pressedIndex: idx });

  if (state.moves >= 12 && state.hintsUsed === 0 && countLit(state.board) > 0) {
    setFeedback("Stuck? Try a hint.");
  } else {
    setFeedback(`${countLit(state.board)} lights left.`);
  }

  if (countLit(state.board) === 0) {
    handleWin();
  }
}

async function startPuzzleSession(config) {
  clearAllTimers();
  setModalOpen("win-modal", false);
  setModalOpen("pause-modal", false);

  loadPuzzleIntoState(config);
  showScreen("game");
  resetPrevBoardSnapshot();
  renderAll();
  playBoardIntroWave();
  setFeedback("Turn every light off.");
  startTimerLoop();

  // Fetch solver insight asynchronously from Python backend (or offline fallback)
  const solved = await apiSolve(state.board);
  state.lastSolveMs = solved.time_ms || 0;
  state.solutionCount = solved.all_solutions?.length || 4;
  if (solved.solvable && solved.optimal_count) {
    state.optimalPar = solved.optimal_count;
  }
  state.algorithmName =
    solved.source === "offline-gf2" ? "GF(2) Offline Fallback" : "GF(2) Gaussian Elimination";
  updateHUD();
}

export function startLevel(levelNum) {
  const lvl = CAMPAIGN_LEVELS[Math.max(0, Math.min(29, levelNum - 1))];
  startPuzzleSession({
    mode: "levels",
    level: lvl.level,
    difficulty: lvl.difficulty,
    board: lvl.board,
    par: lvl.par,
    hintsLimit: lvl.hintsAllowed,
  });
}

async function startFreePlay(difficulty = "medium") {
  const puzzle = await apiNewPuzzle({ difficulty });
  startPuzzleSession({
    mode: "free_play",
    difficulty: puzzle.difficulty,
    board: puzzle.board,
    par: puzzle.optimal_count,
    hintsLimit: 3,
  });
}

async function startDailyPuzzle() {
  const daily = await apiDailyPuzzle();
  startPuzzleSession({
    mode: "daily",
    difficulty: daily.difficulty || "hard",
    board: daily.board,
    par: daily.optimal_count,
    hintsLimit: 2,
    dailyDate: daily.date,
  });
}

async function startTimeAttack() {
  state.timeAttackRemainingMs = 120_000;
  state.timeAttackCleared = 0;
  const puzzle = await apiNewPuzzle({ difficulty: "easy" });
  startPuzzleSession({
    mode: "time_attack",
    difficulty: puzzle.difficulty,
    board: puzzle.board,
    par: puzzle.optimal_count,
    hintsLimit: 2,
  });
}

function renderLevelsGrid() {
  const grid = document.getElementById("levels-grid");
  if (!grid) return;
  const prog = getProgress();
  grid.innerHTML = "";

  for (const lvl of CAMPAIGN_LEVELS) {
    const unlocked = lvl.level <= prog.unlockedLevel;
    const saved = prog.levels[String(lvl.level)];
    const stars = saved?.stars || 0;

    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = `level-tile glass-inset ${unlocked ? "" : "locked"}`;
    tile.dataset.level = String(lvl.level);
    tile.dataset.diff = lvl.difficulty;
    tile.disabled = !unlocked;
    tile.setAttribute("aria-label", `Level ${lvl.level}, ${lvl.difficulty}${unlocked ? "" : ", locked"}`);

    if (!unlocked) {
      tile.innerHTML = `
        <svg class="icon icon-sm" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        <span class="hud-label">Lv ${lvl.level}</span>
      `;
    } else {
      const starsSvg = [0, 1, 2]
        .map(
          (idx) =>
            `<svg class="star-icon ${idx < stars ? "earned" : ""}" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`
        )
        .join("");
      tile.innerHTML = `
        <strong>${lvl.level}</strong>
        <span class="hud-label">${lvl.difficulty}</span>
        <div class="star-row">${starsSvg}</div>
      `;
      tile.addEventListener("click", () => startLevel(lvl.level));
    }
    grid.appendChild(tile);
  }
}

async function loadLeaderboard(mode = "all") {
  const tbody = document.getElementById("leaderboard-tbody");
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="7">Loading leaderboard...</td></tr>`;

  document.querySelectorAll("[data-lb-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-lb-mode") === mode);
  });

  const data = await apiGetLeaderboard(mode);
  const entries = data.entries || [];
  if (entries.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7">No scores yet. Solve a board to claim #1!</td></tr>`;
    return;
  }

  tbody.innerHTML = "";
  entries.forEach((entry, idx) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${idx + 1}</td>
      <td><strong>${escapeHtml(entry.name)}</strong></td>
      <td>${escapeHtml(entry.mode)}</td>
      <td>${entry.level ? `Lv ${entry.level}` : "—"}</td>
      <td>${entry.moves}</td>
      <td>${formatTime(entry.time_ms)}</td>
      <td>${"★".repeat(entry.stars)}${"☆".repeat(Math.max(0, 3 - entry.stars))}</td>
    `;
    tbody.appendChild(tr);
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function syncSettingsUI() {
  const s = getSettings();
  const prog = getProgress();
  const nameInput = document.getElementById("setting-player-name");
  const themeBtn = document.getElementById("setting-theme-btn");
  const soundBtn = document.getElementById("setting-sound-btn");
  const vibBtn = document.getElementById("setting-vibration-btn");
  const motionBtn = document.getElementById("setting-motion-btn");
  const cbBtn = document.getElementById("setting-colorblind-btn");

  const currentTheme = document.documentElement.getAttribute("data-theme") || "dark";
  if (nameInput) nameInput.value = prog.playerName || "Player";
  if (themeBtn) {
    themeBtn.textContent = currentTheme === "dark" ? "Dark" : "Light";
    themeBtn.setAttribute("aria-checked", currentTheme === "dark" ? "true" : "false");
  }
  if (soundBtn) {
    soundBtn.textContent = s.sound ? "On" : "Off";
    soundBtn.setAttribute("aria-checked", String(Boolean(s.sound)));
  }
  if (vibBtn) {
    vibBtn.textContent = s.vibration ? "On" : "Off";
    vibBtn.setAttribute("aria-checked", String(Boolean(s.vibration)));
  }
  if (motionBtn) {
    motionBtn.textContent = s.reducedMotion ? "On" : "Off";
    motionBtn.setAttribute("aria-checked", String(Boolean(s.reducedMotion)));
  }
  if (cbBtn) {
    cbBtn.textContent = s.colorBlind ? "On" : "Off";
    cbBtn.setAttribute("aria-checked", String(Boolean(s.colorBlind)));
  }
}

function wireEvents() {
  // Navigation
  document.getElementById("brand-home-btn")?.addEventListener("click", () => showScreen("home"));
  document.getElementById("header-settings-btn")?.addEventListener("click", () => showScreen("settings"));
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-nav");
      if (target) showScreen(target);
    });
  });

  // Theme toggle in top bar and Settings
  const handleThemeToggle = () => {
    toggleTheme();
    syncSettingsUI();
  };
  document.getElementById("header-theme-btn")?.addEventListener("click", handleThemeToggle);
  document.getElementById("setting-theme-btn")?.addEventListener("click", handleThemeToggle);

  // Home & Mode launchers
  document.getElementById("home-play-btn")?.addEventListener("click", () => {
    const unlocked = getProgress().unlockedLevel || 1;
    startLevel(unlocked);
  });
  document.getElementById("home-daily-btn")?.addEventListener("click", startDailyPuzzle);
  document.getElementById("mode-daily")?.addEventListener("click", startDailyPuzzle);
  document.getElementById("mode-time-attack")?.addEventListener("click", startTimeAttack);
  document.getElementById("mode-free-easy")?.addEventListener("click", () => startFreePlay("easy"));
  document.getElementById("mode-free-expert")?.addEventListener("click", () => startFreePlay("hard"));

  // Game controls
  document.getElementById("btn-hint")?.addEventListener("click", async () => {
    if (state.autoSolving || state.won || state.paused) return;
    if (state.hintsUsed >= state.hintsLimit) return;
    const res = await apiHint(state.board);
    if (res.solvable && res.hint_cell !== null && res.hint_cell !== undefined) {
      state.hintsUsed += 1;
      state.hintCell = res.hint_cell;
      state.lastSolveMs = res.time_ms || state.lastSolveMs;
      playHintSound();
      renderAll();
      setFeedback("Highlighted optimal next tile.");
    } else {
      setFeedback("No hint needed — board solved or unsolvable.");
    }
  });

  document.getElementById("btn-undo")?.addEventListener("click", () => {
    if (state.autoSolving) {
      cancelAutoSolve();
      renderAll();
      return;
    }
    if (state.won || state.paused || state.undoStack.length === 0) return;
    state.board = state.undoStack.pop();
    state.moves = Math.max(0, state.moves - 1);
    state.hintCell = null;
    playCellSound(false);
    renderAll();
  });

  document.getElementById("btn-restart")?.addEventListener("click", () => {
    cancelAutoSolve();
    setModalOpen("win-modal", false);
    setModalOpen("pause-modal", false);
    restartGameState();
    resetPrevBoardSnapshot();
    renderAll();
    playBoardIntroWave();
    setFeedback("Restarted board.");
    startTimerLoop();
  });

  document.getElementById("btn-autosolve")?.addEventListener("click", async () => {
    if (state.autoSolving || state.won || state.paused) return;
    const solved = await apiSolve(state.board);
    if (!solved.solvable || !solved.optimal_moves || solved.optimal_moves.length === 0) {
      setFeedback("Already solved or unsolvable.");
      return;
    }
    state.autoSolving = true;
    state.lastSolveMs = solved.time_ms || state.lastSolveMs;
    renderAll();
    setFeedback(`Auto-solving in ${solved.optimal_moves.length} optimal moves...`);

    const queue = [...solved.optimal_moves];
    queue.forEach((cellIdx, stepIndex) => {
      const moveStart = stepIndex * 220;
      autoSolveTimerIds.push(
        window.setTimeout(() => {
          if (!state.autoSolving) return;
          moveSolveCursorToCell(cellIdx, false);
        }, moveStart)
      );
      autoSolveTimerIds.push(
        window.setTimeout(() => {
          if (!state.autoSolving) return;
          moveSolveCursorToCell(cellIdx, true);
          handleCellPress(cellIdx, { fromAutoSolve: true });
        }, moveStart + 110)
      );
    });
  });

  document.getElementById("btn-pause")?.addEventListener("click", () => {
    if (state.won) return;
    cancelAutoSolve();
    state.paused = true;
    renderAll();
    setModalOpen("pause-modal", true);
  });

  document.getElementById("pause-resume-btn")?.addEventListener("click", () => {
    state.paused = false;
    setModalOpen("pause-modal", false);
    lastTickMs = performance.now();
    renderAll();
  });

  document.getElementById("pause-restart-btn")?.addEventListener("click", () => {
    setModalOpen("pause-modal", false);
    restartGameState();
    resetPrevBoardSnapshot();
    renderAll();
    startTimerLoop();
  });

  document.getElementById("pause-levels-btn")?.addEventListener("click", () => {
    setModalOpen("pause-modal", false);
    showScreen("levels");
  });

  // Win modal buttons
  document.getElementById("win-replay-btn")?.addEventListener("click", () => {
    setModalOpen("win-modal", false);
    if (state.mode === "time_attack") {
      startTimeAttack();
    } else {
      restartGameState();
      resetPrevBoardSnapshot();
      renderAll();
      startTimerLoop();
    }
  });

  document.getElementById("win-next-btn")?.addEventListener("click", () => {
    setModalOpen("win-modal", false);
    if (state.mode === "levels" && state.level < 30) {
      startLevel(state.level + 1);
    } else if (state.mode === "free_play") {
      startFreePlay(state.difficulty);
    } else if (state.mode === "time_attack") {
      startTimeAttack();
    } else {
      showScreen("levels");
    }
  });

  // Collapsible AI Insight
  const insightToggle = document.getElementById("ai-insight-toggle");
  const insightBody = document.getElementById("ai-insight-body");
  insightToggle?.addEventListener("click", () => {
    const expanded = insightToggle.getAttribute("aria-expanded") === "true";
    insightToggle.setAttribute("aria-expanded", String(!expanded));
    if (insightBody) insightBody.hidden = expanded;
  });

  // Leaderboard mode filter tabs
  document.querySelectorAll("[data-lb-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = btn.getAttribute("data-lb-mode") || "all";
      loadLeaderboard(m);
    });
  });

  // Settings controls
  document.getElementById("setting-player-name")?.addEventListener("change", (e) => {
    setPlayerName(e.target.value);
  });

  const bindToggleSetting = (btnId, key) => {
    document.getElementById(btnId)?.addEventListener("click", () => {
      const curr = Boolean(getSettings()[key]);
      updateSettings({ [key]: !curr });
      applyAccessibilityFlags();
      syncSettingsUI();
    });
  };
  bindToggleSetting("setting-sound-btn", "sound");
  bindToggleSetting("setting-vibration-btn", "vibration");
  bindToggleSetting("setting-motion-btn", "reducedMotion");
  bindToggleSetting("setting-colorblind-btn", "colorBlind");
}

async function bootstrap() {
  initTheme();
  initBoard({
    gridEl: document.getElementById("board-grid"),
    lightsEl: document.getElementById("board-light-layer"),
    solveCursorEl: document.getElementById("solve-cursor"),
    onCellPress: (idx) => handleCellPress(idx),
  });
  initTutorial();
  initAILab();
  wireEvents();
  syncSettingsUI();

  // Preload Level 1 state so --lit has a balanced warm glow even on first load
  const lvl1 = CAMPAIGN_LEVELS[0];
  loadPuzzleIntoState({
    mode: "levels",
    level: lvl1.level,
    difficulty: lvl1.difficulty,
    board: lvl1.board,
    par: lvl1.par,
    hintsLimit: lvl1.hintsAllowed,
  });
  renderAll();

  const health = await apiHealth();
  state.backendOnline = health.status === "ok";
  updateHUD();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}

document.addEventListener("DOMContentLoaded", bootstrap);
