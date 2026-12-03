/* AI Lab screen: GF(2) vs BFS vs Greedy benchmark table, bar chart, and GF(2) math breakdown */

import { apiCompare, apiNewPuzzle } from "./api.js";
import { countLit, state } from "./state.js";

const BAR_COLORS = {
  gf2: "linear-gradient(90deg, #2dd4bf, #3b82f6)",
  bfs: "linear-gradient(90deg, #7c5cff, #a855f7)",
  greedy: "linear-gradient(90deg, #ff9f1c, #ff5e3a)",
};

let labBoard = null;

function renderMiniBoard(el, board) {
  el.innerHTML = "";
  for (let i = 0; i < 25; i++) {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = `cell ${board[i] ? "on" : ""}`;
    cell.dataset.index = String(i);
    cell.setAttribute("aria-label", `Lab cell ${i + 1}`);
    cell.setAttribute("aria-pressed", board[i] ? "true" : "false");
    const marker = document.createElement("span");
    marker.className = "cell-marker";
    marker.setAttribute("aria-hidden", "true");
    cell.appendChild(marker);
    el.appendChild(cell);
  }
}

function renderComparison(data) {
  const summaryEl = document.getElementById("ailab-summary");
  const tbody = document.getElementById("ailab-tbody");
  const barsEl = document.getElementById("ailab-chart-bars");
  if (!summaryEl || !tbody || !barsEl) return;

  if (!data.solvable) {
    summaryEl.textContent = `Unsolvable configuration (rank ${data.rank}/25, inconsistent GF(2) system). Only 1 in 4 random 5x5 boards is solvable.`;
  } else {
    summaryEl.textContent = `Solvable over GF(2) • Rank ${data.rank} • Null-space dim ${data.null_space_dim} (${data.solution_count} valid solutions) • Optimal par: ${data.optimal_par} moves`;
  }

  tbody.innerHTML = "";
  barsEl.innerHTML = "";

  const maxTime = Math.max(0.05, ...data.algorithms.map((a) => Number(a.time_ms) || 0));

  for (const alg of data.algorithms) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${alg.name}</strong></td>
      <td>${alg.solved ? "Yes" : "No"}</td>
      <td>${alg.solved ? alg.move_count : "—"}</td>
      <td>${alg.optimal ? "Optimal" : alg.solved ? "Suboptimal" : "—"}</td>
      <td>${Number(alg.time_ms).toFixed(3)} ms</td>
      <td>${alg.note}</td>
    `;
    tbody.appendChild(tr);

    const row = document.createElement("div");
    row.className = "chart-row";
    const pct = Math.max(4, Math.min(100, (Number(alg.time_ms) / maxTime) * 100));
    row.innerHTML = `
      <div class="chart-row-head">
        <span>${alg.name}</span>
        <span>${Number(alg.time_ms).toFixed(3)} ms${alg.solved ? ` • ${alg.move_count} moves` : " • stopped"}</span>
      </div>
      <div class="chart-track">
        <div class="chart-fill" style="width:${pct.toFixed(1)}%; background:${BAR_COLORS[alg.key] || BAR_COLORS.gf2}"></div>
      </div>
    `;
    barsEl.appendChild(row);
  }
}

export async function runLabBenchmark(board) {
  const miniEl = document.getElementById("ailab-board");
  const litEl = document.getElementById("ailab-lit-count");
  labBoard = [...board];
  if (miniEl) renderMiniBoard(miniEl, labBoard);
  if (litEl) litEl.textContent = `${countLit(labBoard)} / 25 lights on (click tiles to toggle custom pattern)`;

  const report = await apiCompare(labBoard);
  renderComparison(report);
}

export function initAILab() {
  const miniEl = document.getElementById("ailab-board");
  const btnCurrent = document.getElementById("ailab-use-current");
  const btnEasy = document.getElementById("ailab-gen-easy");
  const btnHard = document.getElementById("ailab-gen-hard");
  const btnUnsolvable = document.getElementById("ailab-gen-unsolvable");

  if (!miniEl) return;

  miniEl.addEventListener("click", async (e) => {
    const cell = e.target instanceof Element ? e.target.closest(".cell") : null;
    if (!cell || !labBoard) return;
    const idx = Number(cell.dataset.index);
    // Toggle single raw light in AI Lab to let students test unsolvable vs solvable states directly!
    labBoard[idx] = labBoard[idx] ? 0 : 1;
    await runLabBenchmark(labBoard);
  });

  btnCurrent?.addEventListener("click", async () => {
    const board = countLit(state.board) > 0 ? state.board : state.initial;
    await runLabBenchmark(board);
  });

  btnEasy?.addEventListener("click", async () => {
    const p = await apiNewPuzzle({ difficulty: "easy", presses: 4 });
    await runLabBenchmark(p.board);
  });

  btnHard?.addEventListener("click", async () => {
    const p = await apiNewPuzzle({ difficulty: "hard", presses: 14 });
    await runLabBenchmark(p.board);
  });

  btnUnsolvable?.addEventListener("click", async () => {
    const unsolvable = new Array(25).fill(0);
    unsolvable[0] = 1; // Single corner light is mathematically unsolvable over GF(2)
    await runLabBenchmark(unsolvable);
  });
}

export async function refreshAILabOnOpen() {
  if (!labBoard) {
    const p = await apiNewPuzzle({ difficulty: "easy", presses: 4 });
    await runLabBenchmark(p.board);
  } else {
    await runLabBenchmark(labBoard);
  }
}
