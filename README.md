# LightsOut — Frosted Glass AI Puzzle

A production-quality web implementation of the classic **5×5 Lights Out** puzzle featuring a **GF(2) linear algebra solver** in Python, an **AI Lab** comparing GF(2), BFS, and Greedy heuristics, **30 campaign levels**, **Time Attack**, **Daily Puzzle**, **SQLite leaderboard**, offline JS GF(2) fallback, and a hand-crafted **torchlight-behind-frosted-glass** UI in both Dark and Light themes.

## Features

- **Exact GF(2) Linear Algebra AI (`app/solver.py`)**: Builds the 25×25 toggle matrix $A$, solves $A \cdot x = b \pmod 2$ via Gaussian elimination, computes the 2D null space basis, enumerates all 4 valid solutions, and picks the minimal Hamming-weight optimal par.
- **AI Lab**: Benchmarks **GF(2) Gaussian Elimination**, **Breadth-First Search (BFS)**, and **Greedy Steepest Descent** side-by-side with timing bars, optimality checks, and a mathematical walkthrough.
- **Game Modes**: 30 progressive Campaign Levels (1–3 stars), 2-minute Time Attack, seeded Daily Puzzle, and Free Play.
- **Torchlight Behind Frosted Glass UI**: 3-layer board stack (25 glow blobs + beam sweep → single `backdrop-filter` frost sheet → 25 non-nested glass tiles), dynamic `--lit` room dimming, Dark & Light themes, Colour-Blind mode, Reduced Motion, and subtle Web Audio sound effects.
- **Offline Fallback & PWA**: Transparent JS GF(2) fallback solver when the API is unreachable, plus a network-first Service Worker (`sw.js`).

## Screenshots

- *Desktop Dark & Light (Home, Game, Win Modal, AI Lab)* — placeholder for deployment screenshots
- *Mobile 390px Dark & Light (Game, Levels, Settings)* — placeholder for deployment screenshots

## GF(2) Mathematics

Pressing a cell toggles itself and its orthogonal neighbors (no diagonals). Because toggling is addition modulo 2 ($\mathbb{F}_2$) and order does not matter:

1. Each move $j \in \{0..24\}$ adds column $j$ of the symmetric $25 \times 25$ matrix $A$.
2. Over $\mathbb{F}_2$, $\text{rank}(A) = 23$ and $\dim(\ker A) = 2$.
3. Because $|\text{Im}(A)| = 2^{23}$ out of $2^{25}$ total states, **only 1 in 4** random 5×5 boards is solvable.
4. Every solvable board has **$2^2 = 4$ distinct solutions** $x_p \oplus c_1 n_1 \oplus c_2 n_2$ ($c_1, c_2 \in \{0,1\}$); choosing the solution with the fewest 1s yields the exact optimal par.

## Algorithm Comparison

| Algorithm | Optimal? | Completeness | Speed (5×5) | Notes |
| --- | --- | --- | --- | --- |
| **GF(2) Gaussian Elimination** | Always | 100% (detects unsolvable) | `< 0.5 ms` | $O(n^3)$ with $n=25$, enumerates all 4 coset solutions |
| **Breadth-First Search (BFS)** | When within depth/state cap | Exponential blowup | Fast for $\le 6$ moves | Prunes commutative orderings; hits cap on deep boards |
| **Greedy Steepest Descent** | Not guaranteed | Can trap in local minima | `< 0.2 ms` | Fails when every single press increases lit count |

## Running Locally

```bash
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000` in your browser, or view interactive API docs at `http://127.0.0.1:8000/docs`.

### Running Tests

```bash
# Unit + API tests
pytest tests/test_solver.py tests/test_api.py -v --timeout=30

# Playwright E2E tests (requires `playwright install chromium`)
pytest tests/e2e/test_game.py -v --timeout=30
```

## REST API Endpoints

- `GET /api/health` — Service health & solver metadata
- `POST /api/new-puzzle` — Generate a guaranteed-solvable puzzle (`easy` | `medium` | `hard` | `expert`, optional `presses` / `seed`)
- `POST /api/hint` — Return next optimal cell index from a 25-value `0/1` board
- `POST /api/solve` — Return optimal moves, all 4 solutions, rank, and 2D null-space basis
- `POST /api/compare` — Benchmark GF(2), BFS, and Greedy on any 25-cell board
- `GET /api/daily` — Deterministic UTC-seeded Daily Puzzle
- `GET /api/leaderboard` & `POST /api/leaderboard` — SQLite-persisted scores

## Deployment

### Render
1. Push this repository to GitHub.
2. Create a new **Web Service** on Render and connect the repo (`render.yaml` is pre-configured with `uvicorn app.main:app --host 0.0.0.0 --port $PORT`).

### Railway
1. Connect the repository in Railway (`Procfile` and `runtime.txt` are included).
2. Railway automatically builds with `requirements.txt` and launches `uvicorn app.main:app --host 0.0.0.0 --port $PORT`.

### Docker
```bash
docker build -t lightsout .
docker run -p 8000:8000 lightsout
```

## License

MIT License — see [LICENSE](LICENSE).
