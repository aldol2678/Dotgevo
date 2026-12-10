"""Play a seeded 0D-to-result run through the regular keyboard controls.

By default run both with and without augments. For an offered build, use for example
--on --seed 111001 --cards double_stroke reverberation paper_wings.
"""
import argparse
import json
import math
import os
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

from gameplay_smoke import GAME, QuietHandler
from gameplay_zero_part_clear import KeyboardRoute


def steer(player, target, margin):
    dx, dy = target[0] - player["x"], target[1] - player["y"]
    keys = set()
    if abs(dx) > margin:
        keys.add("ArrowRight" if dx > 0 else "ArrowLeft")
    if abs(dy) > margin:
        keys.add("ArrowDown" if dy > 0 else "ArrowUp")
    return keys


def set_keys(page, held, wanted):
    for key in sorted(held - wanted):
        page.keyboard.up(key)
    for key in sorted(wanted - held):
        page.keyboard.down(key)


def square(x, y, side):
    return [(x, y), (x + side, y), (x + side, y + side), (x, y + side)]


class PaperRoute:
    # Accessible, mostly unpainted patches on each successive lap.
    TILES = [(590, 240, 170), (795, 240, 170), (575, 445, 150), (355, 430, 165),
             (175, 430, 160), (120, 240, 140), (365, 235, 155), (675, 65, 135),
             (900, 65, 120), (380, 40, 105), (90, 45, 140)]

    def __init__(self):
        self.path = []
        self.last_heart = None
        self.tile = 0
        self.wait_for_heart = False
        self.waypoint_ticks = 0

    def keys(self, world, quills):
        p = world["player"]
        xy = (p["x"], p["y"])
        if world["redDot"]:
            dot = world["redDot"]
            # The untouched upper lane passes the eastern vertical wall.
            x = dot["x"] if p["y"] < 165 or p["x"] > 1100 else p["x"]
            return steer(p, (x, dot["y"]), 8)
        boss = world.get("eraser")
        heart = (boss["hp"], boss["heart"]["x"], boss["heart"]["y"]) if boss else None
        if heart != self.last_heart:
            self.path.clear()
            self.wait_for_heart = False
            self.last_heart = heart
        if not self.path:
            if boss:
                x, y = boss["heart"]["x"], boss["heart"]["y"]
                corners = square(x - 54, y - 54, 108)
                first = min(range(4), key=lambda i: math.dist(xy, corners[i]))
                corners = corners[first:] + corners[:first]
            else:
                corners = square(*self.TILES[self.tile % len(self.TILES)])
                self.tile += 1
            self.path = corners + corners[:1]
            self.waypoint_ticks = 0
        while self.path and math.dist(xy, self.path[0]) < 15:
            self.path.pop(0)
            self.waypoint_ticks = 0
            self.wait_for_heart = bool(boss and len(self.path) == 1)
        if not self.path:
            return set()
        self.waypoint_ticks += 1
        if self.waypoint_ticks > 70:
            self.path.clear()  # The approach was obstructed. Pick the next visible patch.
            return set()
        if self.wait_for_heart:
            if not boss["exposed"]:
                return set()  # the ward raises itself when a shot comes close
            self.wait_for_heart = False
        return steer(p, self.path[0], 9)


def direction(state, world, paper):
    mode, p = state["mode"], world.get("player")
    if mode == "2d":
        return paper.keys(world, state["quills"])
    if mode == "0d":
        targets = world["drops"]
    elif mode == "1d":
        if world.get("terminals"):
            name = "minus" if state["stage1d"]["circuit"] == "armed" else "plus"
            terminal = world["terminals"][name]
            return steer(p, (terminal["x"], terminal["y"]), 9)
        targets = world["enemies"]
    else:
        return set()
    if not targets:
        return set()
    nearest = min(targets, key=lambda obj: math.hypot(obj["x"] - p["x"], obj["y"] - p["y"]))
    keys = steer(p, (nearest["x"], nearest["y"]), 5 if mode == "0d" else 6)
    if mode == "0d" and state["stage0d"]["stage"] >= 3:
        keys.add("f")  # hold the ink action: the magnet
    return keys


def play(page, url, enabled, seed, cards):
    # Fix the browser clock, which seeds an ordinary new run. Never set a game field
    # or call a stage transition; the same key handlers drive all four dimensions.
    epoch = datetime(2026, 1, 1, tzinfo=timezone.utc)
    page.clock.install(time=epoch)
    page.clock.pause_at(epoch + timedelta(milliseconds=seed - 100000))
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    with page.expect_response(lambda r: r.url.endswith("/balance.json")) as response:
        page.goto(url + ("?qa" if enabled else "?qa&augments=off"))
    assert response.value.ok
    balance = response.value.json()["d3"]
    # The WebGL stage is imported after boot, while the browser animation clock is paused.
    page.wait_for_function("window.JeomJeom?.getDebugState().webgl3d", polling=100, timeout=30_000)

    page.keyboard.down("ArrowRight")
    held = {"ArrowRight"}
    paper = PaperRoute()
    previous = None
    for tick in range(3600):
        state, world = page.evaluate("() => [JeomJeom.getDebugState(), JeomJeom.getWorldEntities()]")
        augments = state["augments"]
        eraser = world.get("eraser") or {}
        progress = (state["mode"], state["facesTotal"], eraser.get("hp"), augments["pending"])
        if progress != previous or tick % 300 == 0:
            print(f"{state['timeMs'] / 1000:.2f}s: {progress}, ink {state['ink']}", flush=True)
            previous = progress
        assert augments["enabled"] == enabled
        if augments["pending"] is not None:
            set_keys(page, held, set())
            held.clear()
            page.clock.fast_forward(600)
            if cards:
                stage = augments["pending"]
                offer = next(o for o in augments["offered"] if o["stage"] == stage)
                index = offer["ids"].index(cards[stage - 1])
                if index != 1:
                    page.keyboard.press("ArrowLeft" if index == 0 else "ArrowRight")
            page.keyboard.press("Enter")
            page.clock.fast_forward(60)
            continue
        if state["mode"] == "3d" and state["stage3d"]["phase"] == "play":
            set_keys(page, held, set())
            break
        if state["mode"] == "result":
            raise AssertionError(f"Run ended before WebGL: {state['trackLog']}")
        wanted = direction(state, world, paper)
        set_keys(page, held, wanted)
        held = wanted
        page.clock.fast_forward(60)
    else:
        raise AssertionError(f"WebGL not reached: {state['mode']}, {state['stage2d']}")
    assert state["handoffPayload"]["schema"] == "jeomjeom.handoff/v2"
    assert state["facesTotal"] > 0 and state["firstDirectFace"]
    events = state["trackLog"]
    assert [e["hp"] for e in events if e["name"] == "eraser_hit"] == [2, 1, 0]
    assert any(e["name"] == "eraser_start" and e["by"] == "completeness" for e in events)
    assert any(e["name"] == "circuit" and e["by"] == "direct" for e in events)
    picks = augments["picks"]
    assert len(picks) == (3 if enabled else 0)
    assert all(p["method"] == "manual" for p in picks)
    if cards:
        assert [p["id"] for p in picks] == cards

    route = KeyboardRoute(page, page.clock.fast_forward)
    route.collect_diamonds_and_touch_goal(balance)
    for _ in range(15):
        page.clock.fast_forward(80)
    final = page.evaluate("JeomJeom.getDebugState()")
    assert final["mode"] == "result" and page.locator("#result-overlay").is_visible()
    assert sum(e["name"] == "3d_clear" for e in final["trackLog"]) == 1
    # A clear event alone does not prove that the game awarded the win.
    heading = page.locator("#result-heading")
    assert heading.is_visible()
    heading_text = heading.inner_text()
    won = page.evaluate("JeomJeom.debugEngine.won")
    assert won is True and heading_text == "You became a solid", (won, heading_text)
    saved_wins = None
    if enabled:
        archive = page.evaluate("JSON.parse(localStorage.getItem('jeomjeom.augment.archive.v1'))")
        run_id = state["handoffPayload"]["run"]["runId"]
        records = [run for run in archive["recentRuns"] if run["runId"] == run_id]
        assert len(records) == 1 and records[0]["success"] is True, records
        saved_wins = len(records)
    assert not errors, errors
    print(json.dumps({"seed": seed, "augments": [p["id"] for p in picks],
                      "firstFace": state["firstDirectFace"], "faces": state["facesTotal"],
                      "hearts": [e["timeMs"] for e in events if e["name"] == "eraser_hit"],
                      "clearMs": final["timeMs"], "ink": final["ink"], "resultHeading": heading_text,
                      "won": won, "savedWinsForRun": saved_wins}, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game", type=Path, default=GAME)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--on", action="store_true")
    selection.add_argument("--off", action="store_true")
    parser.add_argument("--seed", type=int, default=111000)
    parser.add_argument("--cards", nargs=3)
    options = parser.parse_args()
    if options.cards and not options.on:
        parser.error("--cards requires --on")
    if not 100001 <= options.seed < 1000000:
        parser.error("--seed must be between 100001 and 999999")
    game = options.game.resolve()
    entry = "v1.html" if (game / "v1.html").is_file() else ""
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(game)))
    url = f"http://127.0.0.1:{server.server_port}/{entry}"
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            try:
                modes = [options.on] if options.on or options.off else [False, True]
                for enabled in modes:
                    page = browser.new_page(viewport={"width": 640, "height": 400})
                    try:
                        play(page, url, enabled, options.seed, options.cards)
                    finally:
                        page.close()
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
