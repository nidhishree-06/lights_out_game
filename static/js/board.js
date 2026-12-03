/* 3-Layer Board DOM builder (once), delegated listener, render(), ripples, and auto-solve cursor */

import { NUM_CELLS, countLit, state } from "./state.js";

let cellButtons = [];
let lightBlobs = [];
let boardGridEl = null;
let lightLayerEl = null;
let cursorEl = null;
let prevBoard = new Array(NUM_CELLS).fill(0);
const pendingTimers = new Set();

export function registerBoardTimeout(fn, delayMs) {
  const id = window.setTimeout(() => {
    pendingTimers.delete(id);
    fn();
  }, delayMs);
  pendingTimers.add(id);
  return id;
}

export function clearBoardAnimations() {
  for (const id of pendingTimers) {
    window.clearTimeout(id);
  }
  pendingTimers.clear();
  if (cursorEl) {
    cursorEl.classList.remove("visible", "pressing");
  }
}

/**
 * Build the 25 cells and 25 light blobs ONCE, attaching ONE delegated click listener.
 */
export function initBoard({ gridEl, lightsEl, solveCursorEl, onCellPress }) {
  boardGridEl = gridEl;
  lightLayerEl = lightsEl;
  cursorEl = solveCursorEl;

  gridEl.innerHTML = "";
  // Preserve torch-beam inside lightsEl, clear only dynamic blobs
  lightsEl.querySelectorAll(".light-blob, .frame-ripple").forEach((n) => n.remove());

  cellButtons = [];
  lightBlobs = [];

  for (let i = 0; i < NUM_CELLS; i++) {
    const row = Math.floor(i / 5);
    const col = i % 5;
    const delaySec = (((i * 37) % 13) * 0.19).toFixed(2);

    const blob = document.createElement("div");
    blob.className = "light-blob";
    blob.style.setProperty("--cell-delay", `${delaySec}s`);
    lightsEl.appendChild(blob);
    lightBlobs.push(blob);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cell";
    btn.dataset.index = String(i);
    btn.setAttribute("role", "gridcell");
    btn.setAttribute("aria-label", `Row ${row + 1}, Column ${col + 1}`);
    btn.setAttribute("aria-pressed", "false");
    btn.style.setProperty("--cell-delay", `${delaySec}s`);
    btn.style.setProperty("--wave-delay", `${(row + col) * 40}ms`);

    const marker = document.createElement("span");
    marker.className = "cell-marker";
    marker.setAttribute("aria-hidden", "true");
    btn.appendChild(marker);

    gridEl.appendChild(btn);
    cellButtons.push(btn);
  }

  // ONE delegated click listener on the board container
  gridEl.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest(".cell") : null;
    if (!target || !gridEl.contains(target)) return;
    if (state.autoSolving || state.paused || state.won) return;
    const idx = Number(target.dataset.index);
    if (Number.isInteger(idx) && idx >= 0 && idx < NUM_CELLS) {
      spawnFrameRipple(idx);
      onCellPress(idx);
    }
  });
}

export function spawnFrameRipple(cellIndex) {
  if (!lightLayerEl || !cellButtons[cellIndex]) return;
  const cell = cellButtons[cellIndex];
  const rect = cell.getBoundingClientRect();
  const layerRect = lightLayerEl.getBoundingClientRect();
  if (!layerRect.width) return;

  const ripple = document.createElement("div");
  ripple.className = "frame-ripple";
  ripple.style.left = `${rect.left - layerRect.left + rect.width / 2}px`;
  ripple.style.top = `${rect.top - layerRect.top + rect.height / 2}px`;
  lightLayerEl.appendChild(ripple);
  registerBoardTimeout(() => ripple.remove(), 520);
}

export function playBoardIntroWave() {
  cellButtons.forEach((btn) => {
    btn.classList.remove("wave-in");
    void btn.offsetWidth;
    btn.classList.add("wave-in");
  });
  registerBoardTimeout(() => {
    cellButtons.forEach((btn) => btn.classList.remove("wave-in"));
  }, 680);
}

export function playWinPulseWave() {
  cellButtons.forEach((btn) => {
    btn.classList.remove("win-pulse");
    void btn.offsetWidth;
    btn.classList.add("win-pulse");
  });
  registerBoardTimeout(() => {
    cellButtons.forEach((btn) => btn.classList.remove("win-pulse"));
  }, 1100);
}

/**
 * Sync DOM classes, aria-pressed, light blobs, and --lit CSS variable from state.board.
 */
export function renderBoard({ pressedIndex = null } = {}) {
  const litTotal = countLit(state.board);
  const litRatio = (litTotal / NUM_CELLS).toFixed(3);
  document.documentElement.style.setProperty("--lit", litRatio);

  const pressedRow = pressedIndex !== null ? Math.floor(pressedIndex / 5) : 0;
  const pressedCol = pressedIndex !== null ? pressedIndex % 5 : 0;

  for (let i = 0; i < NUM_CELLS; i++) {
    const isOn = state.board[i] === 1;
    const wasOn = prevBoard[i] === 1;
    const btn = cellButtons[i];
    const blob = lightBlobs[i];
    if (!btn || !blob) continue;

    if (pressedIndex !== null) {
      const r = Math.floor(i / 5);
      const c = i % 5;
      const dist = Math.abs(r - pressedRow) + Math.abs(c - pressedCol);
      btn.style.setProperty("--ripple-delay", `${dist * 25}ms`);
    } else {
      btn.style.setProperty("--ripple-delay", "0ms");
    }

    btn.classList.toggle("on", isOn);
    btn.classList.toggle("hint", state.hintCell === i);
    btn.setAttribute("aria-pressed", isOn ? "true" : "false");
    btn.disabled = state.autoSolving || state.paused;

    blob.classList.toggle("on", isOn);

    if (pressedIndex !== null && isOn !== wasOn) {
      btn.classList.remove("flash-on", "fade-off");
      void btn.offsetWidth;
      btn.classList.add(isOn ? "flash-on" : "fade-off");
    }
  }

  prevBoard = [...state.board];
}

export function resetPrevBoardSnapshot() {
  prevBoard = [...state.board];
}

export function moveSolveCursorToCell(cellIndex, pressing = false) {
  if (!cursorEl || !boardGridEl || !cellButtons[cellIndex]) return;
  const cell = cellButtons[cellIndex];
  const frameRect = boardGridEl.offsetParent
    ? boardGridEl.offsetParent.getBoundingClientRect()
    : boardGridEl.getBoundingClientRect();
  const cellRect = cell.getBoundingClientRect();
  cursorEl.style.left = `${cellRect.left - frameRect.left + cellRect.width / 2}px`;
  cursorEl.style.top = `${cellRect.top - frameRect.top + cellRect.height / 2}px`;
  cursorEl.classList.add("visible");
  cursorEl.classList.toggle("pressing", pressing);
}

export function hideSolveCursor() {
  if (cursorEl) {
    cursorEl.classList.remove("visible", "pressing");
  }
}
