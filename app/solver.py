"""GF(2) linear algebra solver, BFS, greedy heuristic, and puzzle generator for 5x5 Lights Out."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
import random
import time
from typing import Literal

GRID_SIZE = 5
NUM_CELLS = GRID_SIZE * GRID_SIZE  # 25

Difficulty = Literal["easy", "medium", "hard", "expert"]

DIFFICULTY_RANGES: dict[Difficulty, tuple[int, int]] = {
    "easy": (3, 5),
    "medium": (6, 10),
    "hard": (11, 16),
    "expert": (17, 23),
}


def _build_toggle_masks() -> tuple[int, ...]:
    """Precompute the 25-bit toggle mask for pressing each cell on the 5x5 grid."""
    masks: list[int] = []
    for idx in range(NUM_CELLS):
        row, col = divmod(idx, GRID_SIZE)
        mask = 1 << idx
        if row > 0:
            mask |= 1 << ((row - 1) * GRID_SIZE + col)
        if row < GRID_SIZE - 1:
            mask |= 1 << ((row + 1) * GRID_SIZE + col)
        if col > 0:
            mask |= 1 << (row * GRID_SIZE + (col - 1))
        if col < GRID_SIZE - 1:
            mask |= 1 << (row * GRID_SIZE + (col + 1))
        masks.append(mask)
    return tuple(masks)


TOGGLE_MASKS: tuple[int, ...] = _build_toggle_masks()


def build_press_matrix() -> list[list[int]]:
    """Build the 25x25 symmetric toggle matrix A over GF(2).

    Column j of A represents the effect of pressing cell j on all 25 cells.
    Row i of A indicates which presses toggle cell i.
    """
    matrix: list[list[int]] = []
    for i in range(NUM_CELLS):
        row = [1 if (TOGGLE_MASKS[j] >> i) & 1 else 0 for j in range(NUM_CELLS)]
        matrix.append(row)
    return matrix


PRESS_MATRIX: list[list[int]] = build_press_matrix()


def validate_board(board: list[int]) -> list[int]:
    """Validate and normalize a 25-element binary board list."""
    if len(board) != NUM_CELLS:
        raise ValueError(f"Board must contain exactly {NUM_CELLS} cells, got {len(board)}.")
    normalized: list[int] = []
    for val in board:
        if val not in (0, 1):
            raise ValueError(f"Board cell values must be 0 or 1, got {val!r}.")
        normalized.append(int(val))
    return normalized


def board_to_mask(board: list[int]) -> int:
    """Convert a 25-element 0/1 list into a 25-bit integer mask (cell i -> bit i)."""
    mask = 0
    for idx, val in enumerate(board):
        if val:
            mask |= 1 << idx
    return mask


def mask_to_board(mask: int) -> list[int]:
    """Convert a 25-bit integer mask into a 25-element 0/1 list."""
    return [(mask >> idx) & 1 for idx in range(NUM_CELLS)]


def apply_press(board: list[int], index: int) -> list[int]:
    """Return a new board after pressing cell `index` (toggles cell + 4-neighbors)."""
    if not 0 <= index < NUM_CELLS:
        raise ValueError(f"Cell index must be in [0, {NUM_CELLS - 1}], got {index}.")
    mask = board_to_mask(board) ^ TOGGLE_MASKS[index]
    return mask_to_board(mask)


def apply_moves(board: list[int], moves: list[int]) -> list[int]:
    """Return a new board after pressing every cell index in `moves`."""
    mask = board_to_mask(board)
    for idx in moves:
        if not 0 <= idx < NUM_CELLS:
            raise ValueError(f"Cell index must be in [0, {NUM_CELLS - 1}], got {idx}.")
        mask ^= TOGGLE_MASKS[idx]
    return mask_to_board(mask)


@dataclass(frozen=True)
class GF2SolveResult:
    """Result of solving a 5x5 Lights Out board via Gaussian elimination over GF(2)."""

    solvable: bool
    optimal_moves: list[int]
    optimal_count: int
    all_solutions: list[list[int]]
    null_space_basis: list[list[int]]
    null_space_dim: int
    rank: int
    time_ms: float


def solve_gf2(board: list[int]) -> GF2SolveResult:
    """Solve A*x = b (mod 2) using Gaussian elimination over GF(2).

    Because the 5x5 toggle matrix A has rank 23 over GF(2), its null space has
    dimension 2 (4 elements). Every solvable board therefore has exactly 4 valid
    press-sets (modulo pressing a cell twice), and only 2^23 / 2^25 = 1/4 of all
    possible 5x5 configurations are solvable.

    We compute the Reduced Row Echelon Form (RREF) of [A | b], extract a
    particular solution and the 2-dimensional null space basis, enumerate all 4
    solutions, and select the one with minimal Hamming weight (optimal par).
    """
    clean_board = validate_board(board)
    start_ns = time.perf_counter_ns()

    # Build augmented matrix [A | b] (25 rows x 26 cols)
    aug: list[list[int]] = [
        PRESS_MATRIX[r][:] + [clean_board[r]] for r in range(NUM_CELLS)
    ]

    pivot_cols: list[int] = []
    free_cols: list[int] = []
    pivot_row = 0

    for col in range(NUM_CELLS):
        found_row = None
        for r in range(pivot_row, NUM_CELLS):
            if aug[r][col] == 1:
                found_row = r
                break

        if found_row is None:
            free_cols.append(col)
            continue

        if found_row != pivot_row:
            aug[pivot_row], aug[found_row] = aug[found_row], aug[pivot_row]

        # Eliminate this column from all other rows over GF(2)
        piv = aug[pivot_row]
        for r in range(NUM_CELLS):
            if r != pivot_row and aug[r][col] == 1:
                row_r = aug[r]
                for c in range(col, NUM_CELLS + 1):
                    row_r[c] ^= piv[c]

        pivot_cols.append(col)
        pivot_row += 1

    rank = len(pivot_cols)

    # Check consistency in rows below the rank
    for r in range(rank, NUM_CELLS):
        if aug[r][NUM_CELLS] == 1:
            elapsed_ms = (time.perf_counter_ns() - start_ns) / 1_000_000.0
            return GF2SolveResult(
                solvable=False,
                optimal_moves=[],
                optimal_count=0,
                all_solutions=[],
                null_space_basis=[],
                null_space_dim=len(free_cols),
                rank=rank,
                time_ms=round(elapsed_ms, 4),
            )

    # Particular solution (setting all free variables to 0)
    particular = [0] * NUM_CELLS
    for r_idx, pcol in enumerate(pivot_cols):
        particular[pcol] = aug[r_idx][NUM_CELLS]

    # Basis of ker(A): one vector per free column
    null_basis: list[list[int]] = []
    for fcol in free_cols:
        basis_vec = [0] * NUM_CELLS
        basis_vec[fcol] = 1
        for r_idx, pcol in enumerate(pivot_cols):
            # Over GF(2), x_pcol + aug[r_idx][fcol]*x_fcol = 0 => x_pcol = aug[r_idx][fcol]
            basis_vec[pcol] = aug[r_idx][fcol]
        null_basis.append(basis_vec)

    # Enumerate all 2^null_dim solutions (4 solutions for 5x5)
    all_solutions_moves: list[list[int]] = []
    num_combos = 1 << len(null_basis)
    for combo in range(num_combos):
        sol_vec = particular[:]
        for bit_idx, basis_vec in enumerate(null_basis):
            if (combo >> bit_idx) & 1:
                for c in range(NUM_CELLS):
                    sol_vec[c] ^= basis_vec[c]
        moves = [idx for idx, pressed in enumerate(sol_vec) if pressed]
        all_solutions_moves.append(moves)

    optimal_moves = min(all_solutions_moves, key=len)
    elapsed_ms = (time.perf_counter_ns() - start_ns) / 1_000_000.0

    return GF2SolveResult(
        solvable=True,
        optimal_moves=optimal_moves,
        optimal_count=len(optimal_moves),
        all_solutions=all_solutions_moves,
        null_space_basis=null_basis,
        null_space_dim=len(null_basis),
        rank=rank,
        time_ms=round(elapsed_ms, 4),
    )


@dataclass(frozen=True)
class BFSSolveResult:
    """Result of solving a board with Breadth-First Search."""

    solved: bool
    moves: list[int]
    move_count: int
    states_explored: int
    time_ms: float
    note: str


def solve_bfs(
    board: list[int],
    max_depth: int = 8,
    max_states: int = 120_000,
) -> BFSSolveResult:
    """Find a shortest press sequence using Breadth-First Search over 25-bit states.

    BFS guarantees optimality when it completes within `max_depth` and `max_states`,
    but its branching factor makes deep boards intractable without state limits.
    """
    clean_board = validate_board(board)
    start_ns = time.perf_counter_ns()
    start_mask = board_to_mask(clean_board)

    if start_mask == 0:
        elapsed_ms = (time.perf_counter_ns() - start_ns) / 1_000_000.0
        return BFSSolveResult(
            solved=True,
            moves=[],
            move_count=0,
            states_explored=1,
            time_ms=round(elapsed_ms, 4),
            note="Board already solved.",
        )

    # parent[state] = (prev_state, move_index, last_move_for_ordering)
    # Using canonical move ordering (next_move > last_move) dramatically prunes
    # commutative duplicates while preserving exact shortest paths!
    visited: dict[int, tuple[int, int]] = {start_mask: (-1, -1)}
    queue: deque[tuple[int, int, int]] = deque([(start_mask, 0, -1)])
    explored = 0

    while queue:
        state, depth, last_move = queue.popleft()
        explored += 1

        if depth >= max_depth:
            continue

        for move in range(last_move + 1, NUM_CELLS):
            next_state = state ^ TOGGLE_MASKS[move]
            if next_state == 0:
                # Reconstruct path
                path = [move]
                curr = state
                while curr != start_mask:
                    prev, prev_move = visited[curr]
                    path.append(prev_move)
                    curr = prev
                path.reverse()
                elapsed_ms = (time.perf_counter_ns() - start_ns) / 1_000_000.0
                return BFSSolveResult(
                    solved=True,
                    moves=path,
                    move_count=len(path),
                    states_explored=explored,
                    time_ms=round(elapsed_ms, 4),
                    note=f"Found shortest path at depth {len(path)}.",
                )

            if next_state not in visited:
                visited[next_state] = (state, move)
                if len(visited) >= max_states:
                    elapsed_ms = (time.perf_counter_ns() - start_ns) / 1_000_000.0
                    return BFSSolveResult(
                        solved=False,
                        moves=[],
                        move_count=0,
                        states_explored=explored,
                        time_ms=round(elapsed_ms, 4),
                        note=f"Reached {max_states:,} state cap before finding target.",
                    )
                queue.append((next_state, depth + 1, move))

    elapsed_ms = (time.perf_counter_ns() - start_ns) / 1_000_000.0
    return BFSSolveResult(
        solved=False,
        moves=[],
        move_count=0,
        states_explored=explored,
        time_ms=round(elapsed_ms, 4),
        note=f"No solution within depth limit {max_depth}.",
    )


@dataclass(frozen=True)
class GreedySolveResult:
    """Result of solving a board with a greedy steepest-descent heuristic."""

    solved: bool
    moves: list[int]
    move_count: int
    remaining_lit: int
    time_ms: float
    note: str


def solve_greedy(board: list[int], max_steps: int = NUM_CELLS) -> GreedySolveResult:
    """Solve greedily by repeatedly pressing the unpressed cell that reduces lit lights most.

    Demonstrates why greedy local search often gets trapped in local minima on XOR
    puzzles or produces suboptimal move sequences compared to GF(2) elimination.
    """
    clean_board = validate_board(board)
    start_ns = time.perf_counter_ns()
    state = board_to_mask(clean_board)
    moves: list[int] = []
    used: set[int] = set()

    for _ in range(max_steps):
        if state == 0:
            break

        current_lit = state.bit_count()
        best_move = -1
        best_next_state = state
        best_lit = current_lit

        for idx in range(NUM_CELLS):
            if idx in used:
                continue
            candidate = state ^ TOGGLE_MASKS[idx]
            candidate_lit = candidate.bit_count()
            if candidate_lit < best_lit:
                best_lit = candidate_lit
                best_move = idx
                best_next_state = candidate

        if best_move == -1:
            # Local minimum reached: no single press strictly reduces lit lights
            elapsed_ms = (time.perf_counter_ns() - start_ns) / 1_000_000.0
            return GreedySolveResult(
                solved=False,
                moves=moves,
                move_count=len(moves),
                remaining_lit=current_lit,
                time_ms=round(elapsed_ms, 4),
                note=f"Stopped at local minimum with {current_lit} light{'s' if current_lit != 1 else ''} remaining.",
            )

        used.add(best_move)
        moves.append(best_move)
        state = best_next_state

    elapsed_ms = (time.perf_counter_ns() - start_ns) / 1_000_000.0
    remaining = state.bit_count()
    solved = remaining == 0
    note = (
        f"Cleared board in {len(moves)} greedy steps."
        if solved
        else f"Max steps reached with {remaining} lights remaining."
    )
    return GreedySolveResult(
        solved=solved,
        moves=moves,
        move_count=len(moves),
        remaining_lit=remaining,
        time_ms=round(elapsed_ms, 4),
        note=note,
    )


@dataclass(frozen=True)
class GeneratedPuzzle:
    """A guaranteed-solvable generated Lights Out puzzle."""

    board: list[int]
    optimal_moves: list[int]
    optimal_count: int
    scramble_count: int
    difficulty: Difficulty
    seed: int | None


def generate_puzzle(
    difficulty: Difficulty = "medium",
    presses: int | None = None,
    seed: int | None = None,
) -> GeneratedPuzzle:
    """Generate a guaranteed-solvable board by applying N random presses from all-off.

    Easy: 3-5 presses, Medium: 6-10, Hard: 11-16, Expert: 17-23.
    Because pressing a cell twice cancels out, distinct random presses produce a
    solvable puzzle; we then compute its true minimal par via GF(2) elimination.
    """
    rng = random.Random(seed)
    low, high = DIFFICULTY_RANGES[difficulty]
    n_presses = presses if presses is not None else rng.randint(low, high)
    n_presses = max(1, min(NUM_CELLS, n_presses))

    board_mask = 0
    # Guard against choosing a null-space vector (which yields an already-solved all-off board)
    for _ in range(16):
        chosen = rng.sample(range(NUM_CELLS), n_presses)
        mask = 0
        for idx in chosen:
            mask ^= TOGGLE_MASKS[idx]
        if mask != 0:
            board_mask = mask
            break

    if board_mask == 0:
        # Deterministic non-zero fallback if every sample hit ker(A)
        board_mask = TOGGLE_MASKS[12]

    board = mask_to_board(board_mask)
    solved = solve_gf2(board)

    return GeneratedPuzzle(
        board=board,
        optimal_moves=solved.optimal_moves,
        optimal_count=solved.optimal_count,
        scramble_count=n_presses,
        difficulty=difficulty,
        seed=seed,
    )


def compare_algorithms(board: list[int]) -> dict:
    """Benchmark GF(2), BFS, and Greedy heuristic on the same board state."""
    clean_board = validate_board(board)
    gf2_res = solve_gf2(clean_board)
    bfs_res = solve_bfs(clean_board)
    greedy_res = solve_greedy(clean_board)

    optimal_par = gf2_res.optimal_count if gf2_res.solvable else None

    algorithms = [
        {
            "name": "GF(2) Gaussian Elimination",
            "key": "gf2",
            "solved": gf2_res.solvable,
            "moves": gf2_res.optimal_moves,
            "move_count": gf2_res.optimal_count,
            "optimal": gf2_res.solvable,
            "time_ms": gf2_res.time_ms,
            "note": (
                f"Exact linear algebra over F_2 (rank {gf2_res.rank}, "
                f"{len(gf2_res.all_solutions)} solutions)."
                if gf2_res.solvable
                else "Detected unsolvable board (inconsistent augmented system)."
            ),
        },
        {
            "name": "Breadth-First Search (BFS)",
            "key": "bfs",
            "solved": bfs_res.solved,
            "moves": bfs_res.moves,
            "move_count": bfs_res.move_count,
            "optimal": bool(
                bfs_res.solved and optimal_par is not None and bfs_res.move_count == optimal_par
            ),
            "time_ms": bfs_res.time_ms,
            "states_explored": bfs_res.states_explored,
            "note": bfs_res.note,
        },
        {
            "name": "Greedy Steepest Descent",
            "key": "greedy",
            "solved": greedy_res.solved,
            "moves": greedy_res.moves,
            "move_count": greedy_res.move_count,
            "optimal": bool(
                greedy_res.solved
                and optimal_par is not None
                and greedy_res.move_count == optimal_par
            ),
            "time_ms": greedy_res.time_ms,
            "remaining_lit": greedy_res.remaining_lit,
            "note": greedy_res.note,
        },
    ]

    return {
        "solvable": gf2_res.solvable,
        "optimal_par": optimal_par,
        "solution_count": len(gf2_res.all_solutions),
        "null_space_dim": gf2_res.null_space_dim,
        "rank": gf2_res.rank,
        "algorithms": algorithms,
    }
