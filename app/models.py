"""Pydantic request and response models for the LightsOut REST API."""

from __future__ import annotations

from typing import Annotated, Literal
from pydantic import BaseModel, Field, field_validator

from app.solver import NUM_CELLS, Difficulty

GameMode = Literal["levels", "time_attack", "free_play", "daily"]


def _validate_binary_board(board: object) -> list[int]:
    if not isinstance(board, list) or len(board) != NUM_CELLS:
        raise ValueError(f"board must be a list of exactly {NUM_CELLS} elements.")
    for idx, val in enumerate(board):
        if isinstance(val, bool) or not isinstance(val, int) or val not in (0, 1):
            raise ValueError(f"board[{idx}] must be strictly integer 0 or 1.")
    return board


class BoardRequest(BaseModel):
    """Request payload containing a 25-cell 0/1 board vector."""

    board: list[int] = Field(
        ...,
        min_length=NUM_CELLS,
        max_length=NUM_CELLS,
        description="Flat 5x5 board state as 25 integers (0 = off, 1 = on).",
    )

    @field_validator("board", mode="before")
    @classmethod
    def check_binary_values(cls, v: object) -> list[int]:
        return _validate_binary_board(v)


class NewPuzzleRequest(BaseModel):
    """Request payload for generating a new solvable puzzle."""

    difficulty: Difficulty = Field(default="medium", description="Puzzle difficulty tier.")
    presses: Annotated[int | None, Field(ge=1, le=NUM_CELLS)] = Field(
        default=None,
        description="Optional explicit number of scramble presses (1-25).",
    )
    seed: int | None = Field(default=None, description="Optional RNG seed for reproducibility.")


class NewPuzzleResponse(BaseModel):
    """Generated puzzle with its exact GF(2) optimal par."""

    board: list[int]
    optimal_moves: list[int]
    optimal_count: int
    scramble_count: int
    difficulty: Difficulty
    seed: int | None


class HintResponse(BaseModel):
    """Single optimal next-move hint."""

    solvable: bool
    hint_cell: int | None
    optimal_count: int
    time_ms: float
    message: str | None = None


class SolveResponse(BaseModel):
    """Full GF(2) solution breakdown including 2D null space and all 4 solutions."""

    solvable: bool
    optimal_moves: list[int]
    optimal_count: int
    all_solutions: list[list[int]]
    null_space_basis: list[list[int]]
    null_space_dim: int
    rank: int
    time_ms: float
    message: str | None = None


class AlgorithmMetric(BaseModel):
    """Benchmark row for one solver algorithm."""

    name: str
    key: str
    solved: bool
    moves: list[int]
    move_count: int
    optimal: bool
    time_ms: float
    note: str
    states_explored: int | None = None
    remaining_lit: int | None = None


class CompareResponse(BaseModel):
    """Algorithm comparison benchmark across GF(2), BFS, and Greedy."""

    solvable: bool
    optimal_par: int | None
    solution_count: int
    null_space_dim: int
    rank: int
    algorithms: list[AlgorithmMetric]


class DailyPuzzleResponse(BaseModel):
    """Deterministic daily puzzle keyed by UTC date."""

    date: str
    seed: int
    difficulty: Difficulty
    board: list[int]
    optimal_moves: list[int]
    optimal_count: int


class LeaderboardCreate(BaseModel):
    """Payload to submit a score to the persistent SQLite leaderboard."""

    name: str = Field(..., min_length=1, max_length=32, description="Player display name.")
    mode: GameMode = Field(default="levels")
    level: int = Field(default=1, ge=0, le=100)
    moves: int = Field(..., ge=0, le=9999)
    time_ms: int = Field(..., ge=0, le=86_400_000)
    stars: int = Field(default=3, ge=0, le=3)

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        cleaned = " ".join(v.strip().split())
        if not cleaned:
            raise ValueError("name must not be empty.")
        return cleaned


class LeaderboardEntry(BaseModel):
    """Stored leaderboard row."""

    id: int
    name: str
    mode: GameMode
    level: int
    moves: int
    time_ms: int
    stars: int
    created_at: str


class LeaderboardResponse(BaseModel):
    """Leaderboard query response."""

    entries: list[LeaderboardEntry]


class HealthResponse(BaseModel):
    """Service health status."""

    status: str
    solver: str
    version: str
