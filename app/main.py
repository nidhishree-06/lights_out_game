"""FastAPI application serving the LightsOut REST API and static frontend."""

from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
import hashlib
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.database import add_leaderboard_entry, init_db, list_leaderboard_entries
from app.models import (
    BoardRequest,
    CompareResponse,
    DailyPuzzleResponse,
    HealthResponse,
    HintResponse,
    LeaderboardCreate,
    LeaderboardEntry,
    LeaderboardResponse,
    NewPuzzleRequest,
    NewPuzzleResponse,
    SolveResponse,
)
from app.solver import compare_algorithms, generate_puzzle, solve_gf2

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Initialize SQLite schema on startup."""
    init_db()
    yield


app = FastAPI(
    title="LightsOut AI API",
    description="GF(2) linear algebra solver, AI benchmarks, puzzle generator, and leaderboard API for 5x5 Lights Out.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health", response_model=HealthResponse, tags=["system"])
def health_check() -> HealthResponse:
    """Return service health metadata."""
    return HealthResponse(status="ok", solver="gf2", version="1.0.0")


@app.post("/api/new-puzzle", response_model=NewPuzzleResponse, tags=["puzzle"])
def create_new_puzzle(payload: NewPuzzleRequest | None = None) -> NewPuzzleResponse:
    """Generate a guaranteed-solvable 5x5 puzzle for the requested difficulty."""
    req = payload or NewPuzzleRequest()
    puzzle = generate_puzzle(
        difficulty=req.difficulty,
        presses=req.presses,
        seed=req.seed,
    )
    return NewPuzzleResponse(
        board=puzzle.board,
        optimal_moves=puzzle.optimal_moves,
        optimal_count=puzzle.optimal_count,
        scramble_count=puzzle.scramble_count,
        difficulty=puzzle.difficulty,
        seed=puzzle.seed,
    )


@app.post("/api/hint", response_model=HintResponse, tags=["solver"])
def get_hint(payload: BoardRequest) -> HintResponse:
    """Return a single optimal cell press from the current board state."""
    res = solve_gf2(payload.board)
    if not res.solvable:
        return HintResponse(
            solvable=False,
            hint_cell=None,
            optimal_count=0,
            time_ms=res.time_ms,
            message="Board is unsolvable over GF(2).",
        )
    hint_cell = res.optimal_moves[0] if res.optimal_moves else None
    return HintResponse(
        solvable=True,
        hint_cell=hint_cell,
        optimal_count=res.optimal_count,
        time_ms=res.time_ms,
        message=None if hint_cell is not None else "All lights are already off.",
    )


@app.post("/api/solve", response_model=SolveResponse, tags=["solver"])
def solve_board(payload: BoardRequest) -> SolveResponse:
    """Solve the board over GF(2), returning all 4 solutions and the optimal par."""
    res = solve_gf2(payload.board)
    return SolveResponse(
        solvable=res.solvable,
        optimal_moves=res.optimal_moves,
        optimal_count=res.optimal_count,
        all_solutions=res.all_solutions,
        null_space_basis=res.null_space_basis,
        null_space_dim=res.null_space_dim,
        rank=res.rank,
        time_ms=res.time_ms,
        message=None if res.solvable else "Board is unsolvable over GF(2).",
    )


@app.post("/api/compare", response_model=CompareResponse, tags=["ai-lab"])
def compare_solvers(payload: BoardRequest) -> CompareResponse:
    """Benchmark GF(2), BFS, and Greedy heuristic on the provided board."""
    report = compare_algorithms(payload.board)
    return CompareResponse(**report)


@app.get("/api/daily", response_model=DailyPuzzleResponse, tags=["puzzle"])
def get_daily_puzzle() -> DailyPuzzleResponse:
    """Return today's deterministic seeded Daily Puzzle (UTC date)."""
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    seed = int.from_bytes(hashlib.sha256(f"lightsout:{today}".encode()).digest()[:4], "big")
    puzzle = generate_puzzle(difficulty="hard", presses=12, seed=seed)
    return DailyPuzzleResponse(
        date=today,
        seed=seed,
        difficulty=puzzle.difficulty,
        board=puzzle.board,
        optimal_moves=puzzle.optimal_moves,
        optimal_count=puzzle.optimal_count,
    )


@app.get("/api/leaderboard", response_model=LeaderboardResponse, tags=["leaderboard"])
def get_leaderboard(
    mode: str | None = Query(default=None, description="Filter by mode or 'all'."),
    limit: int = Query(default=50, ge=1, le=100),
) -> LeaderboardResponse:
    """Fetch top leaderboard scores persisted in SQLite."""
    init_db()
    rows = list_leaderboard_entries(mode=mode, limit=limit)
    return LeaderboardResponse(entries=[LeaderboardEntry(**row) for row in rows])


@app.post(
    "/api/leaderboard",
    response_model=LeaderboardEntry,
    status_code=status.HTTP_201_CREATED,
    tags=["leaderboard"],
)
def submit_leaderboard(payload: LeaderboardCreate) -> LeaderboardEntry:
    """Persist a completed game score to SQLite."""
    init_db()
    row = add_leaderboard_entry(
        name=payload.name,
        mode=payload.mode,
        level=payload.level,
        moves=payload.moves,
        time_ms=payload.time_ms,
        stars=payload.stars,
    )
    return LeaderboardEntry(**row)


# Serve static frontend assets and PWA entry points
if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/sw.js", include_in_schema=False)
def service_worker() -> FileResponse:
    """Serve service worker from root scope so it can manage all app routes."""
    return FileResponse(STATIC_DIR / "sw.js", media_type="application/javascript")


@app.get("/", include_in_schema=False)
def serve_index() -> FileResponse:
    """Serve the single-page LightsOut frontend."""
    return FileResponse(STATIC_DIR / "index.html", media_type="text/html")
