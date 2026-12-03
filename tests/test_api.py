"""API integration tests for FastAPI endpoints and SQLite leaderboard."""

from __future__ import annotations

from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    """Provide a TestClient backed by an isolated temporary SQLite database."""
    db_file = tmp_path / "test_leaderboard.db"
    monkeypatch.setenv("LIGHTSOUT_DB_PATH", str(db_file))
    with TestClient(app) as test_client:
        yield test_client


def test_health_and_docs(client: TestClient) -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "solver": "gf2", "version": "1.0.0"}

    docs_res = client.get("/docs")
    assert docs_res.status_code == 200


def test_new_puzzle_and_solve_and_hint(client: TestClient) -> None:
    gen = client.post("/api/new-puzzle", json={"difficulty": "medium", "seed": 77})
    assert gen.status_code == 200
    data = gen.json()
    assert len(data["board"]) == 25
    assert set(data["board"]).issubset({0, 1})
    assert data["optimal_count"] > 0

    hint = client.post("/api/hint", json={"board": data["board"]})
    assert hint.status_code == 200
    hint_data = hint.json()
    assert hint_data["solvable"] is True
    assert hint_data["hint_cell"] == data["optimal_moves"][0]

    solved = client.post("/api/solve", json={"board": data["board"]})
    assert solved.status_code == 200
    solve_data = solved.json()
    assert solve_data["solvable"] is True
    assert solve_data["null_space_dim"] == 2
    assert len(solve_data["all_solutions"]) == 4
    assert solve_data["optimal_moves"] == data["optimal_moves"]


def test_board_validation_rejects_invalid_inputs(client: TestClient) -> None:
    # Wrong length
    assert client.post("/api/solve", json={"board": [0, 1, 0]}).status_code == 422
    # Invalid cell value (2)
    bad_val = [0] * 24 + [2]
    assert client.post("/api/hint", json={"board": bad_val}).status_code == 422
    # Boolean value rejected
    bool_board = [True] + [0] * 24
    assert client.post("/api/solve", json={"board": bool_board}).status_code == 422


def test_unsolvable_board_response(client: TestClient) -> None:
    unsolvable = [1] + [0] * 24
    res = client.post("/api/solve", json={"board": unsolvable})
    assert res.status_code == 200
    data = res.json()
    assert data["solvable"] is False
    assert data["all_solutions"] == []

    hint_res = client.post("/api/hint", json={"board": unsolvable})
    assert hint_res.status_code == 200
    assert hint_res.json()["solvable"] is False
    assert hint_res.json()["hint_cell"] is None


def test_compare_and_daily_endpoints(client: TestClient) -> None:
    daily1 = client.get("/api/daily")
    daily2 = client.get("/api/daily")
    assert daily1.status_code == 200
    assert daily1.json()["board"] == daily2.json()["board"]
    assert daily1.json()["seed"] == daily2.json()["seed"]

    cmp_res = client.post("/api/compare", json={"board": daily1.json()["board"]})
    assert cmp_res.status_code == 200
    cmp_data = cmp_res.json()
    assert cmp_data["solvable"] is True
    assert cmp_data["solution_count"] == 4
    assert len(cmp_data["algorithms"]) == 3


def test_leaderboard_crud(client: TestClient) -> None:
    empty = client.get("/api/leaderboard")
    assert empty.status_code == 200
    assert empty.json()["entries"] == []

    p1 = client.post(
        "/api/leaderboard",
        json={"name": "  Ada  Lovelace ", "mode": "levels", "level": 5, "moves": 7, "time_ms": 14200, "stars": 3},
    )
    assert p1.status_code == 201
    assert p1.json()["name"] == "Ada Lovelace"

    p2 = client.post(
        "/api/leaderboard",
        json={"name": "Alan", "mode": "levels", "level": 5, "moves": 9, "time_ms": 11000, "stars": 2},
    )
    assert p2.status_code == 201

    listing = client.get("/api/leaderboard?mode=levels")
    assert listing.status_code == 200
    entries = listing.json()["entries"]
    assert len(entries) == 2
    assert entries[0]["name"] == "Ada Lovelace"
    assert entries[1]["name"] == "Alan"
