/* Single source of truth for game state, 30 campaign levels, and offline JS GF(2) fallback solver */

export const GRID_SIZE = 5;
export const NUM_CELLS = 25;

// Precomputed 25-bit toggle masks for fast board transitions & offline GF(2) solver
export const TOGGLE_MASKS = (() => {
  const masks = new Array(NUM_CELLS);
  for (let i = 0; i < NUM_CELLS; i++) {
    const r = Math.floor(i / GRID_SIZE);
    const c = i % GRID_SIZE;
    let m = 1 << i;
    if (r > 0) m |= 1 << ((r - 1) * GRID_SIZE + c);
    if (r < GRID_SIZE - 1) m |= 1 << ((r + 1) * GRID_SIZE + c);
    if (c > 0) m |= 1 << (r * GRID_SIZE + (c - 1));
    if (c < GRID_SIZE - 1) m |= 1 << (r * GRID_SIZE + (c + 1));
    masks[i] = m;
  }
  return masks;
})();

const PRESS_MATRIX = (() => {
  const mat = [];
  for (let i = 0; i < NUM_CELLS; i++) {
    const row = new Array(NUM_CELLS);
    for (let j = 0; j < NUM_CELLS; j++) {
      row[j] = (TOGGLE_MASKS[j] >> i) & 1;
    }
    mat.push(row);
  }
  return mat;
})();

export function getNeighbors(idx) {
  const r = Math.floor(idx / GRID_SIZE);
  const c = idx % GRID_SIZE;
  const list = [idx];
  if (r > 0) list.push((r - 1) * GRID_SIZE + c);
  if (r < GRID_SIZE - 1) list.push((r + 1) * GRID_SIZE + c);
  if (c > 0) list.push(r * GRID_SIZE + (c - 1));
  if (c < GRID_SIZE - 1) list.push(r * GRID_SIZE + (c + 1));
  return list;
}

export function applyPress(board, idx) {
  const next = [...board];
  for (const n of getNeighbors(idx)) {
    next[n] = next[n] ? 0 : 1;
  }
  return next;
}

export function countLit(board) {
  let count = 0;
  for (let i = 0; i < NUM_CELLS; i++) {
    if (board[i]) count += 1;
  }
  return count;
}

/**
 * Pure JavaScript GF(2) Gaussian Elimination fallback solver.
 * Used transparently when the FastAPI backend is unreachable (e.g. offline mode).
 */
export function solveGF2Offline(board) {
  const t0 = performance.now();
  const aug = PRESS_MATRIX.map((row, r) => [...row, board[r] ? 1 : 0]);

  const pivotCols = [];
  const freeCols = [];
  let pivotRow = 0;

  for (let col = 0; col < NUM_CELLS; col++) {
    let found = -1;
    for (let r = pivotRow; r < NUM_CELLS; r++) {
      if (aug[r][col] === 1) {
        found = r;
        break;
      }
    }
    if (found === -1) {
      freeCols.push(col);
      continue;
    }
    if (found !== pivotRow) {
      const tmp = aug[pivotRow];
      aug[pivotRow] = aug[found];
      aug[found] = tmp;
    }
    const piv = aug[pivotRow];
    for (let r = 0; r < NUM_CELLS; r++) {
      if (r !== pivotRow && aug[r][col] === 1) {
        const rowR = aug[r];
        for (let c = col; c <= NUM_CELLS; c++) {
          rowR[c] ^= piv[c];
        }
      }
    }
    pivotCols.push(col);
    pivotRow += 1;
  }

  const rank = pivotCols.length;
  for (let r = rank; r < NUM_CELLS; r++) {
    if (aug[r][NUM_CELLS] === 1) {
      return {
        solvable: false,
        optimal_moves: [],
        optimal_count: 0,
        all_solutions: [],
        null_space_basis: [],
        null_space_dim: freeCols.length,
        rank,
        time_ms: Number((performance.now() - t0).toFixed(4)),
        source: "offline-gf2",
      };
    }
  }

  const particular = new Array(NUM_CELLS).fill(0);
  pivotCols.forEach((pcol, rIdx) => {
    particular[pcol] = aug[rIdx][NUM_CELLS];
  });

  const nullBasis = freeCols.map((fcol) => {
    const vec = new Array(NUM_CELLS).fill(0);
    vec[fcol] = 1;
    pivotCols.forEach((pcol, rIdx) => {
      vec[pcol] = aug[rIdx][fcol];
    });
    return vec;
  });

  const allSolutions = [];
  const combos = 1 << nullBasis.length;
  for (let combo = 0; combo < combos; combo++) {
    const sol = [...particular];
    nullBasis.forEach((vec, bit) => {
      if ((combo >> bit) & 1) {
        for (let c = 0; c < NUM_CELLS; c++) sol[c] ^= vec[c];
      }
    });
    const moves = [];
    for (let i = 0; i < NUM_CELLS; i++) {
      if (sol[i]) moves.push(i);
    }
    allSolutions.push(moves);
  }

  let optimalMoves = allSolutions[0];
  for (const s of allSolutions) {
    if (s.length < optimalMoves.length) optimalMoves = s;
  }

  return {
    solvable: true,
    optimal_moves: optimalMoves,
    optimal_count: optimalMoves.length,
    all_solutions: allSolutions,
    null_space_basis: nullBasis,
    null_space_dim: nullBasis.length,
    rank,
    time_ms: Number((performance.now() - t0).toFixed(4)),
    source: "offline-gf2",
  };
}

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

export function generatePuzzleOffline(difficulty = "medium", presses = null, seed = null) {
  const ranges = { easy: [3, 5], medium: [6, 10], hard: [11, 16], expert: [17, 23] };
  const [low, high] = ranges[difficulty] || ranges.medium;
  const rng = seed !== null ? mulberry32(seed) : Math.random;
  const nPresses = presses ?? Math.floor(rng() * (high - low + 1)) + low;

  let mask = 0;
  for (let attempt = 0; attempt < 16; attempt++) {
    const pool = Array.from({ length: NUM_CELLS }, (_, i) => i);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    let m = 0;
    for (let k = 0; k < nPresses; k++) m ^= TOGGLE_MASKS[pool[k]];
    if (m !== 0) {
      mask = m;
      break;
    }
  }
  if (mask === 0) mask = TOGGLE_MASKS[12];
  const board = Array.from({ length: NUM_CELLS }, (_, i) => (mask >> i) & 1);
  const solved = solveGF2Offline(board);
  return {
    board,
    optimal_moves: solved.optimal_moves,
    optimal_count: solved.optimal_count,
    scramble_count: nPresses,
    difficulty,
    seed,
  };
}

// 30 deterministic campaign levels spanning Easy (1-7), Medium (8-16), Hard (17-24), Expert (25-30)
export const CAMPAIGN_LEVELS = Array.from({ length: 30 }, (_, idx) => {
  const level = idx + 1;
  let difficulty = "easy";
  let presses = 3;
  if (level <= 7) {
    difficulty = "easy";
    presses = 3 + Math.floor((level - 1) / 3); // 3..5
  } else if (level <= 16) {
    difficulty = "medium";
    presses = 6 + Math.floor(((level - 8) / 8) * 4); // 6..10
  } else if (level <= 24) {
    difficulty = "hard";
    presses = 11 + Math.floor(((level - 17) / 7) * 5); // 11..16
  } else {
    difficulty = "expert";
    presses = 17 + (level - 25); // 17..22
  }
  const seed = 202600 + level * 97;
  const generated = generatePuzzleOffline(difficulty, presses, seed);
  return {
    level,
    difficulty,
    seed,
    presses,
    board: generated.board,
    par: generated.optimal_count,
    hintsAllowed: difficulty === "easy" ? 3 : difficulty === "medium" ? 3 : 2,
  };
});

// Single source of truth for active game session
export const state = {
  screen: "home",
  mode: "levels", // levels | time_attack | free_play | daily
  level: 1,
  difficulty: "easy",
  initial: new Array(NUM_CELLS).fill(0),
  board: new Array(NUM_CELLS).fill(0),
  moves: 0,
  undoStack: [],
  elapsedMs: 0,
  timeAttackRemainingMs: 120_000,
  timeAttackCleared: 0,
  paused: false,
  won: false,
  autoSolving: false,
  hintsUsed: 0,
  hintsLimit: 3,
  hintCell: null,
  optimalPar: 0,
  solutionCount: 4,
  algorithmName: "GF(2) Gaussian Elimination",
  lastSolveMs: 0,
  dailyDate: null,
  backendOnline: true,
};

export function loadPuzzleIntoState({
  mode,
  level = 1,
  difficulty = "medium",
  board,
  par,
  hintsLimit = 3,
  dailyDate = null,
}) {
  state.mode = mode;
  state.level = level;
  state.difficulty = difficulty;
  state.initial = [...board];
  state.board = [...board];
  state.moves = 0;
  state.undoStack = [];
  state.elapsedMs = 0;
  if (mode !== "time_attack") {
    state.timeAttackRemainingMs = 120_000;
    state.timeAttackCleared = 0;
  }
  state.paused = false;
  state.won = false;
  state.autoSolving = false;
  state.hintsUsed = 0;
  state.hintsLimit = hintsLimit;
  state.hintCell = null;
  state.optimalPar = par;
  state.dailyDate = dailyDate;
}

export function restartGameState() {
  state.board = [...state.initial];
  state.moves = 0;
  state.undoStack = [];
  state.elapsedMs = 0;
  state.paused = false;
  state.won = false;
  state.autoSolving = false;
  state.hintsUsed = 0;
  state.hintCell = null;
}
