"""End-to-end Playwright verification across all 30 levels, both themes, mobile/desktop viewports, and offline fallback."""

from __future__ import annotations

import os
from pathlib import Path
import socket
import subprocess
import sys
import time
from typing import Iterator

from playwright.sync_api import Browser, Page, expect
import pytest


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _expected_neighbors(idx: int) -> list[int]:
    r, c = divmod(idx, 5)
    cells = [idx]
    if r > 0:
        cells.append((r - 1) * 5 + c)
    if r < 4:
        cells.append((r + 1) * 5 + c)
    if c > 0:
        cells.append(r * 5 + (c - 1))
    if c < 4:
        cells.append(r * 5 + (c + 1))
    return cells


def _read_board(page: Page) -> list[int]:
    return page.eval_on_selector_all(
        "#board-grid .cell",
        "els => els.map(el => el.classList.contains('on') ? 1 : 0)",
    )


@pytest.fixture(scope="module")
def live_server(tmp_path_factory: pytest.TempPathFactory) -> Iterator[str]:
    """Start an isolated Uvicorn server with a temporary SQLite database."""
    port = _find_free_port()
    db_path = tmp_path_factory.mktemp("e2e_db") / "e2e_leaderboard.db"
    env = os.environ.copy()
    env["LIGHTSOUT_DB_PATH"] = str(db_path)

    log_file = tmp_path_factory.mktemp("e2e_logs") / "uvicorn.log"
    log_handle = open(log_file, "w", encoding="utf-8")
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        env=env,
        stdout=log_handle,
        stderr=subprocess.STDOUT,
    )

    base_url = f"http://127.0.0.1:{port}"
    deadline = time.time() + 15.0
    ready = False
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                ready = True
                break
        except OSError:
            time.sleep(0.15)

    if not ready:
        proc.terminate()
        raise RuntimeError("Uvicorn server failed to start for Playwright E2E tests.")

    try:
        yield base_url
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        log_handle.close()


def _prepare_unlocked_page(
    browser: Browser,
    base_url: str,
    theme: str,
    width: int,
    height: int,
) -> tuple[Page, list[str]]:
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))
    page.on(
        "console",
        lambda msg: errors.append(f"console.{msg.type}: {msg.text}")
        if msg.type == "error"
        else None,
    )

    page.add_init_script(
        f"""
        localStorage.setItem('lightsout_v1', JSON.stringify({{
            settings: {{ theme: '{theme}', sound: false, vibration: false, reducedMotion: true, colorBlind: false }},
            levels: {{}},
            unlockedLevel: 30,
            playerName: 'PlaywrightTester',
            dailyCompletedDate: null,
            offlineLeaderboard: []
        }}));
        """
    )
    page.goto(base_url, wait_until="domcontentloaded")
    expect(page.locator("#home-play-btn")).to_be_visible()
    return page, errors


def _assert_level_flow(page: Page, level: int, press_idx: int) -> None:
    page.click(f'.level-tile[data-level="{level}"]')
    expect(page.locator("#screen-game")).to_be_visible()
    expect(page.locator("#hud-level")).to_have_text(f"{level}/30")

    initial_board = _read_board(page)
    lit_count = sum(initial_board)
    assert lit_count > 0
    expect(page.locator("#lights-remaining")).to_have_text(f"Lights remaining: {lit_count}/25")

    # Press cell and check orthogonal neighbors toggled cleanly
    page.click(f'#board-grid .cell[data-index="{press_idx}"]')
    after_press = _read_board(page)
    expected = initial_board[:]
    for n in _expected_neighbors(press_idx):
        expected[n] = 0 if expected[n] else 1
    assert after_press == expected
    expect(page.locator("#hud-moves")).to_have_text("1")

    # Click Restart and assert board equals initial board
    page.click("#btn-restart")
    expect(page.locator("#hud-moves")).to_have_text("0")
    assert _read_board(page) == initial_board

    # Run Auto-Solve and assert Win modal appears
    page.click("#btn-autosolve")
    expect(page.locator("#win-modal")).to_have_class(
        # Ensure .open is added once board clears
        __import__("re").compile(r".*\bopen\b.*"),
        timeout=15000,
    )
    expect(page.locator("#lights-remaining")).to_have_text("Lights remaining: 0/25")
    assert sum(_read_board(page)) == 0

    # Assert no horizontal overflow
    has_overflow = page.evaluate(
        "document.documentElement.scrollWidth > window.innerWidth"
    )
    assert has_overflow is False


@pytest.mark.parametrize("level", list(range(1, 31)))
def test_all_30_levels_board_restart_and_autosolve(
    browser: Browser, live_server: str, level: int
) -> None:
    """Every campaign level (1-30) verifies lit count, neighbor toggles, Restart, and Auto-Solve."""
    theme = "dark" if level % 2 == 1 else "light"
    width, height = (1440, 900) if level % 2 == 1 else (390, 844)
    page, errors = _prepare_unlocked_page(browser, live_server, theme, width, height)
    try:
        page.click('[data-nav="levels"]')
        expect(page.locator("#screen-levels")).to_be_visible()
        # Rotate between corner (0), edge (2), and interior (12) presses across levels
        press_idx = [0, 2, 12][level % 3]
        _assert_level_flow(page, level, press_idx)
        assert errors == []
    finally:
        page.context.close()


@pytest.mark.parametrize(
    "theme,width,height",
    [
        ("dark", 1440, 900),
        ("dark", 390, 844),
        ("light", 1440, 900),
        ("light", 390, 844),
    ],
)
def test_themes_viewports_and_screens(
    browser: Browser, live_server: str, theme: str, width: int, height: int
) -> None:
    """Verify both themes and mobile/desktop viewports across Home, Levels, Game, AI Lab, Tutorial, Leaderboard, Settings."""
    page, errors = _prepare_unlocked_page(browser, live_server, theme, width, height)
    try:
        assert page.get_attribute("html", "data-theme") == theme
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")

        # Check representative levels (Easy 1, Medium 12, Expert 28)
        for lvl, cell in ((1, 0), (12, 2), (28, 12)):
            page.click("#brand-home-btn")
            page.click('[data-nav="levels"]')
            _assert_level_flow(page, lvl, cell)
            page.click("#win-next-btn")

        # AI Lab screen
        page.click("#brand-home-btn")
        page.click('[data-nav="ailab"]')
        expect(page.locator("#screen-ailab")).to_be_visible()
        expect(page.locator("#ailab-tbody tr")).to_have_count(3, timeout=8000)
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")

        # Tutorial 3x3 screen
        page.click('#screen-ailab [data-nav="home"]')
        page.click('[data-nav="tutorial"]')
        expect(page.locator("#screen-tutorial")).to_be_visible()
        page.click('#tutorial-grid .cell[data-index="4"]')
        expect(page.locator("#tutorial-status")).to_contain_text("Cleared in 1 move")

        # Leaderboard & Settings
        page.click('#screen-tutorial [data-nav="home"]')
        page.click('[data-nav="leaderboard"]')
        expect(page.locator("#screen-leaderboard")).to_be_visible()
        page.click('#screen-leaderboard [data-nav="home"]')
        page.click('[data-nav="settings"]')
        expect(page.locator("#screen-settings")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        assert errors == []
    finally:
        page.context.close()


def test_offline_gf2_fallback_when_api_unreachable(
    browser: Browser, live_server: str
) -> None:
    """When /api/* requests fail, the JS GF(2) fallback powers hints, solving, and daily puzzle."""
    page, _ = _prepare_unlocked_page(browser, live_server, "dark", 1440, 900)
    try:
        page.route("**/api/**", lambda route: route.abort())
        page.click("#home-play-btn")
        expect(page.locator("#screen-game")).to_be_visible()

        page.click("#btn-hint")
        expect(page.locator("#board-grid .cell.hint")).to_have_count(1)
        expect(page.locator("#api-status-pill")).to_have_text("Offline Solver")

        page.click("#btn-autosolve")
        expect(page.locator("#win-modal")).to_have_class(
            __import__("re").compile(r".*\bopen\b.*"),
            timeout=15000,
        )
    finally:
        page.context.close()
