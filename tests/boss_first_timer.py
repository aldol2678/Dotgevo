"""Beat boss stage 1 the way a first-time player would, through the regular keyboard controls.

Every profile arrives at the boss gate with one ink left, only starts moving once it has seen
the heart open, takes its time, and never dodges an attack. Each must still open the vermilion
dot and reach it. The earlier dimensions are skipped with the QA hooks; the fight is not.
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

from gameplay_full_run import set_keys, steer
from gameplay_smoke import GAME, QuietHandler

STATE = "() => [JeomJeom.getDebugState(), JeomJeom.getWorldEntities()]"
TICK_MS = 50

# reaction: seconds between the heart opening and the first key; half: half the side of the square
# walked around the heart; idle: seconds spent doing nothing after the boss arrives.
PROFILES = {
    "careful": {"reaction": 0.5, "half": 62, "idle": 0},
    "slow": {"reaction": 1.3, "half": 80, "idle": 0},
    "very_slow": {"reaction": 2.4, "half": 95, "idle": 0},
    "away_first": {"reaction": 1.0, "half": 70, "idle": 25},
}


def play(page, url, name, profile, seed):
    epoch = datetime(2026, 1, 1, tzinfo=timezone.utc)
    page.clock.install(time=epoch)
    page.clock.pause_at(epoch + timedelta(milliseconds=seed - 100000))
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url + "?qa&augments=off")
    page.wait_for_function("window.JeomJeom?.getDebugState().mode === 'ready'", polling=100)

    def advance(until, limit_ms=30_000):
        for _ in range(limit_ms // TICK_MS):
            if page.evaluate(until):
                return
            page.clock.fast_forward(TICK_MS)
        raise AssertionError(f"{name}: never reached {until}")

    page.keyboard.down("ArrowRight")
    advance("JeomJeom.getDebugState().mode === '0d'")
    page.keyboard.up("ArrowRight")
    page.evaluate("JeomJeom.debugEngine.stage0d.completeByTimeCap()")
    advance("JeomJeom.getDebugState().mode === '1d'")
    page.evaluate("JeomJeom.debugEngine.stage1d.completeByTimeCap()")
    advance("JeomJeom.getDebugState().mode === '2d'")
    page.clock.fast_forward(1000)
    page.evaluate("() => { const g = JeomJeom.debugEngine; g.ink = 1; g.completeness = 85; }")
    advance("!!JeomJeom.debugEngine.stage2d.boss")

    state, world = page.evaluate(STATE)
    assert state["stage2d"]["boss"] == {**state["stage2d"]["boss"], "stage": 1, "id": "eraser", "phase": "intro"}
    assert state["ink"] == 2, "a boss stage gives one ink back as it opens"
    arrived = state["timeMs"]
    held, path, last_heart, opened_at = set(), [], None, None
    lowest_ink, phases = state["ink"], ["intro"]

    for _ in range(120_000 // TICK_MS):
        state, world = page.evaluate(STATE)
        assert state["mode"] == "2d", f"{name}: the run ended in the boss fight: {state['trackLog'][-4:]}"
        lowest_ink = min(lowest_ink, state["ink"])
        phase = state["stage2d"]["boss"]["phase"]
        if phase != phases[-1]:
            phases.append(phase)
        if world["redDot"]:
            break
        boss, player = world["eraser"], world["player"]
        now = (state["timeMs"] - arrived) / 1000
        wanted = set()
        if now >= profile["idle"] and boss["hp"]:
            heart = (boss["hp"], boss["heart"]["x"], boss["heart"]["y"])
            if heart != last_heart:
                last_heart, path, opened_at = heart, [], None
            if boss["exposed"] and opened_at is None:
                opened_at = now
            if not boss["exposed"] and not path:
                opened_at = None
            if not path and opened_at is not None and now - opened_at >= profile["reaction"]:
                x, y, half = boss["heart"]["x"], boss["heart"]["y"], profile["half"]
                corners = [(x - half, y - half), (x + half, y - half), (x + half, y + half), (x - half, y + half)]
                first = min(range(4), key=lambda i: math.dist((player["x"], player["y"]), corners[i]))
                corners = corners[first:] + corners[:first]
                path = corners + corners[:2]  # walk past the start so the trail crosses itself
            while path and math.dist((player["x"], player["y"]), path[0]) < 16:
                path.pop(0)
            if path:
                wanted = steer(player, path[0], 10)
        set_keys(page, held, wanted)
        held = wanted
        page.clock.fast_forward(TICK_MS)
    else:
        raise AssertionError(f"{name}: the eraser was not beaten in two minutes: {state['stage2d']}")

    events = state["trackLog"]
    assert [e["hp"] for e in events if e["name"] == "eraser_hit"] == [2, 1, 0]
    assert [e["stage"] for e in events if e["name"] == "boss_stage_clear"] == [1]
    assert phases == ["intro", "fight", "defeat", "cleared"], phases
    assert lowest_ink >= 1 and state["ink"] >= 1
    assert state["completeness"] >= 90
    cleared = next(e["timeMs"] for e in events if e["name"] == "boss_stage_clear")

    # The pieces opened the dot. Touching it is still the player's move.
    for _ in range(400):
        state, world = page.evaluate(STATE)
        if state["mode"] != "2d":
            break
        player, dot = world["player"], world["redDot"]
        x = dot["x"] if player["y"] < 165 or player["x"] > 1100 else player["x"]
        wanted = steer(player, (x, dot["y"]), 8)
        set_keys(page, held, wanted)
        held = wanted
        page.clock.fast_forward(TICK_MS)
    set_keys(page, held, set())
    assert state["mode"] != "2d" and state["mode"] != "result", f"{name}: the dot did not start the fold: {state['mode']}"
    assert not errors, errors
    hits_taken = page.evaluate("JeomJeom.debugEngine.hitCount")
    print(json.dumps({"profile": name, "seed": seed, "fightSeconds": round((cleared - arrived) / 1000, 1),
                      "hitsTaken": hits_taken, "lowestInk": lowest_ink, "inkAtFold": state["ink"],
                      "after": state["mode"]}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game", type=Path, default=GAME)
    parser.add_argument("--seed", type=int, default=111000)
    parser.add_argument("--profile", choices=sorted(PROFILES), action="append")
    options = parser.parse_args()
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
                for name in options.profile or sorted(PROFILES):
                    page = browser.new_page(viewport={"width": 640, "height": 400})
                    try:
                        play(page, url, name, PROFILES[name], options.seed)
                    finally:
                        page.close()
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
