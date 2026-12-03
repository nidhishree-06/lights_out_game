"""Unit tests for the GF(2) linear algebra solver, BFS, greedy heuristic, and generator."""

import pytest

from app.solver import (
    NUM_CELLS,
    PRESS_MATRIX,
    apply_moves,
    apply_press,
    compare_algorithms,
    generate_puzzle,
    solve_bfs,
    solve_gf2,
    solve_greedy,
)


def test_press_matrix_structure_and_symmetry() -> None:
    """Toggle matrix A must be 25x25 symmetric with 3/4/5 toggles for corner/edge/center."""
    assert len(PRESS_MATRIX) == NUM_CELLS
    assert all(len(row) == NUM_CELLS for row in PRESS_MATRIX)

    for i in range(NUM_CELLS):
        for j in range(NUM_CELLS):
            assert PRESS_MATRIX[i][j] == PRESS_MATRIX[j][i]

    # Corner (0,0) -> index 0 toggles 3 cells
    assert sum(PRESS_MATRIX[0]) == 3
    # Top edge (0,2) -> index 2 toggles 4 cells
    assert sum(PRESS_MATRIX[2]) == 4
    # Center (2,2) -> index 12 toggles 5 cells
    assert sum(PRESS_MATRIX[12]) == 5


def test_apply_press_toggles_exact_orthogonal_neighbors() -> None:
    """Pressing a cell toggles itself and orthogonal neighbors only (no diagonals)."""
    empty = [0] * NUM_CELLS

    # Corner 0 -> toggles 0, 1, 5
    corner_board = apply_press(empty, 0)
    assert [i for i, v in enumerate(corner_board) if v] == [0, 1, 5]

    # Edge 4 (0,4) -> toggles 3, 4, 9
    edge_corner = apply_press(empty, 4)
    assert [i for i, v in enumerate(edge_corner) if v] == [3, 4, 9]

    # Edge 1 (0,1) -> toggles 0, 1, 2, 6
    edge_board = apply_press(empty, 1)
    assert [i for i, v in enumerate(edge_board) if v] == [0, 1, 2, 6]

    # Center 12 (2,2) -> toggles 7, 11, 12, 13, 17
    center_board = apply_press(empty, 12)
    assert [i for i, v in enumerate(center_board) if v] == [7, 11, 12, 13, 17]

    # Pressing twice cancels out
    assert apply_press(center_board, 12) == empty


@pytest.mark.parametrize("difficulty", ["easy", "medium", "hard", "expert"])
def test_generated_puzzles_are_solvable_with_4_solutions(difficulty: str) -> None:
    """Every generated puzzle must be solvable, have 4 solutions, and clear to all-off."""
    for idx in range(10):
        puzzle = generate_puzzle(difficulty=difficulty, seed=1000 + idx)  # type: ignore[arg-type]
        assert len(puzzle.board) == NUM_CELLS
        assert any(puzzle.board), "Generated puzzle should not start already solved."

        result = solve_gf2(puzzle.board)
        assert result.solvable is True
        assert result.rank == 23
        assert result.null_space_dim == 2
        assert len(result.all_solutions) == 4

        # Optimal solution must clear the board completely
        cleared = apply_moves(puzzle.board, result.optimal_moves)
        assert cleared == [0] * NUM_CELLS
        assert result.optimal_count == len(result.optimal_moves)

        # Every one of the 4 enumerated solutions must also clear the board
        distinct_solutions = {tuple(sorted(sol)) for sol in result.all_solutions}
        assert len(distinct_solutions) == 4
        for sol in result.all_solutions:
            assert apply_moves(puzzle.board, sol) == [0] * NUM_CELLS
            assert len(sol) >= result.optimal_count


def test_null_space_basis_produces_zero_effect() -> None:
    """Applying each null space basis vector from all-off returns all-off."""
    res = solve_gf2([0] * NUM_CELLS)
    assert res.solvable is True
    assert len(res.null_space_basis) == 2

    empty = [0] * NUM_CELLS
    for basis_vec in res.null_space_basis:
        moves = [i for i, bit in enumerate(basis_vec) if bit]
        assert len(moves) > 0
        assert apply_moves(empty, moves) == empty


def test_unsolvable_boards_detected() -> None:
    """Unsolvable boards (3/4 of 2^25 space) must be flagged as unsolvable."""
    # Single light at index 0 is known to be unsolvable on 5x5 Lights Out
    single_corner = [1] + [0] * 24
    res = solve_gf2(single_corner)
    assert res.solvable is False
    assert res.all_solutions == []
    assert res.optimal_moves == []

    # Verify exactly 1/4 of a deterministic sample of boards are solvable (e.g., 4 of 16 cosets)
    # Using basis perturbations of a 2-bit non-solvable subspace:
    # Flipping cell 0 and/or cell 1 from all-off gives 4 boards: [0,0], [1,0], [0,1], [1,1]
    solvable_count = 0
    for c0 in (0, 1):
        for c1 in (0, 1):
            b = [0] * NUM_CELLS
            b[0] = c0
            b[1] = c1
            if solve_gf2(b).solvable:
                solvable_count += 1
    assert solvable_count == 1  # Only [0, 0] (all-off) is solvable among these 4!


def test_hint_reduces_optimal_distance() -> None:
    """Taking the first move of optimal_moves reduces optimal remaining moves by 1."""
    puzzle = generate_puzzle(difficulty="hard", seed=42)
    res_before = solve_gf2(puzzle.board)
    assert res_before.solvable and res_before.optimal_count > 0

    hint_cell = res_before.optimal_moves[0]
    assert 0 <= hint_cell < NUM_CELLS

    next_board = apply_press(puzzle.board, hint_cell)
    res_after = solve_gf2(next_board)
    assert res_after.solvable is True
    assert res_after.optimal_count == res_before.optimal_count - 1


def test_seeded_puzzle_determinism() -> None:
    """Same seed produces identical puzzles for Daily Puzzle reproducibility."""
    p1 = generate_puzzle(difficulty="medium", seed=20261202)
    p2 = generate_puzzle(difficulty="medium", seed=20261202)
    assert p1.board == p2.board
    assert p1.optimal_moves == p2.optimal_moves


def test_bfs_and_greedy_and_comparison() -> None:
    """BFS finds optimal solution on small scramble; compare_algorithms reports all 3."""
    small = generate_puzzle(difficulty="easy", presses=4, seed=7)
    bfs_res = solve_bfs(small.board, max_depth=6)
    gf2_res = solve_gf2(small.board)

    assert bfs_res.solved is True
    assert bfs_res.move_count == gf2_res.optimal_count
    assert apply_moves(small.board, bfs_res.moves) == [0] * NUM_CELLS

    greedy_res = solve_greedy(small.board)
    assert greedy_res.time_ms >= 0

    comparison = compare_algorithms(small.board)
    assert comparison["solvable"] is True
    assert comparison["solution_count"] == 4
    assert len(comparison["algorithms"]) == 3
    keys = {alg["key"] for alg in comparison["algorithms"]}
    assert keys == {"gf2", "bfs", "greedy"}
