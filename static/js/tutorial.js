/* Interactive 3x3 Lights Out Tutorial */

const STEPS = [
  {
    title: "1. Orthogonal Cross Toggle",
    copy: "Pressing any tile flips itself and its up, down, left, and right neighbors — never diagonals.",
    board: [0, 1, 0, 1, 1, 1, 0, 1, 0], // Press center (4) once to win!
  },
  {
    title: "2. Corners Toggle 3, Edges Toggle 4",
    copy: "Notice how corner tiles only have 2 neighbors. Try clearing this 2-move pattern.",
    board: [1, 0, 1, 1, 0, 1, 0, 1, 0], // Press 0 and 2 -> clears!
  },
  {
    title: "3. Order Never Matters",
    copy: "Pressing the same tile twice cancels out. Find the minimal set of unique presses.",
    board: [1, 1, 1, 0, 1, 0, 1, 0, 1],
  },
];

let stepIdx = 0;
let gridBoard = [...STEPS[0].board];
let stepMoves = 0;

function toggle3x3(board, idx) {
  const r = Math.floor(idx / 3);
  const c = idx % 3;
  const next = [...board];
  const targets = [idx];
  if (r > 0) targets.push((r - 1) * 3 + c);
  if (r < 2) targets.push((r + 1) * 3 + c);
  if (c > 0) targets.push(r * 3 + (c - 1));
  if (c < 2) targets.push(r * 3 + (c + 1));
  for (const t of targets) next[t] = next[t] ? 0 : 1;
  return next;
}

export function initTutorial() {
  const gridEl = document.getElementById("tutorial-grid");
  const titleEl = document.getElementById("tutorial-step-title");
  const copyEl = document.getElementById("tutorial-step-copy");
  const statusEl = document.getElementById("tutorial-status");
  const prevBtn = document.getElementById("tutorial-prev");
  const nextBtn = document.getElementById("tutorial-next");
  const resetBtn = document.getElementById("tutorial-reset");
  if (!gridEl) return;

  gridEl.innerHTML = "";
  const cells = [];
  for (let i = 0; i < 9; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cell";
    btn.dataset.index = String(i);
    btn.setAttribute("aria-label", `Tutorial cell ${i + 1}`);
    btn.setAttribute("aria-pressed", "false");
    const marker = document.createElement("span");
    marker.className = "cell-marker";
    marker.setAttribute("aria-hidden", "true");
    btn.appendChild(marker);
    gridEl.appendChild(btn);
    cells.push(btn);
  }

  function renderTutorial() {
    const step = STEPS[stepIdx];
    titleEl.textContent = step.title;
    copyEl.textContent = step.copy;

    let lit = 0;
    for (let i = 0; i < 9; i++) {
      const on = gridBoard[i] === 1;
      if (on) lit += 1;
      cells[i].classList.toggle("on", on);
      cells[i].setAttribute("aria-pressed", on ? "true" : "false");
    }

    if (lit === 0) {
      statusEl.textContent = `Cleared in ${stepMoves} move${stepMoves === 1 ? "" : "s"}.`;
    } else {
      statusEl.textContent = `${lit} of 9 lights remaining • Moves: ${stepMoves}`;
    }

    prevBtn.disabled = stepIdx === 0;
    nextBtn.textContent = stepIdx === STEPS.length - 1 ? "Restart Lesson" : "Next Step";
  }

  gridEl.addEventListener("click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest(".cell") : null;
    if (!btn) return;
    const idx = Number(btn.dataset.index);
    gridBoard = toggle3x3(gridBoard, idx);
    stepMoves += 1;
    renderTutorial();
  });

  prevBtn.addEventListener("click", () => {
    if (stepIdx > 0) {
      stepIdx -= 1;
      gridBoard = [...STEPS[stepIdx].board];
      stepMoves = 0;
      renderTutorial();
    }
  });

  nextBtn.addEventListener("click", () => {
    stepIdx = (stepIdx + 1) % STEPS.length;
    gridBoard = [...STEPS[stepIdx].board];
    stepMoves = 0;
    renderTutorial();
  });

  resetBtn.addEventListener("click", () => {
    gridBoard = [...STEPS[stepIdx].board];
    stepMoves = 0;
    renderTutorial();
  });

  renderTutorial();
}
