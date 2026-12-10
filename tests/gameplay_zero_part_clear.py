"""Walk the three-act WebGL route after an empty handoff. Set DOTGEVO_REALTIME=1 to use the wall clock."""
import json
import math
import os
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright

from gameplay_smoke import GAME, QuietHandler


def observe(page):
    return page.evaluate("""() => {
        const { mode, ink, stage3d, trackLog } = JeomJeom.getDebugState();
        return { mode, ink, stage: stage3d, world: JeomJeom.getWorldEntities(), trackLog };
    }""")


class KeyboardRoute:
    """Move and defend through the public input handlers; QA snapshots are read-only."""

    def __init__(self, page, advance):
        self.page = page
        self.advance = advance
        self.held = set()
        self.last_throw = -10
        self.state = observe(page)

    def steer(self, x, z, jump):
        stage, world = self.state["stage"], self.state["world"]
        player = world["player"]
        dx, dz = x - player["x"], z - player["z"]
        keys = set()
        if abs(dx) > 0.12:
            keys.add("ArrowRight" if dx > 0 else "ArrowLeft")
        if abs(dz) > 0.12:
            keys.add("ArrowDown" if dz > 0 else "ArrowUp")
        for key in self.held - keys:
            self.page.keyboard.up(key)
        for key in keys - self.held:
            self.page.keyboard.down(key)
        self.held = keys
        if jump and keys and stage["onGround"]:
            self.page.keyboard.press("Space")

        # F aims at the nearest live enemy. Allow a thrown glider time to arrive.
        nearest = min((math.dist((player["x"], player["y"], player["z"]),
                                 (e["x"], e["y"], e["z"])) for e in world["enemies"]), default=math.inf)
        if stage["gliders"] and nearest < 4.8 and stage["stageS"] - self.last_throw >= 0.65:
            self.page.keyboard.press("f")
            self.last_throw = stage["stageS"]

    def until(self, label, reached, target, jump=False):
        for _ in range(180):
            if reached(self.state):
                return
            if self.state["mode"] != "3d":
                break
            self.steer(*target, jump)
            # Advance browser animation in bounded increments. Physics and all enemies
            # use the ordinary fixed timestep; only the keyboard changes game state.
            self.advance(80)
            self.state = observe(self.page)
        details = {key: self.state[key] for key in ("mode", "ink", "stage", "trackLog")}
        raise AssertionError(f"{label} was not reached: {json.dumps(details, ensure_ascii=False)}")

    def waypoint(self, x, z, min_y=0, jump=False):
        def arrived(state):
            player = state["world"].get("player")
            return player and math.hypot(player["x"] - x, player["z"] - z) < 0.22 and player["y"] >= min_y
        self.until(f"waypoint ({x:.2f}, {z:.2f}, height {min_y:.2f})", arrived, (x, z), jump)

    def climb_cliff(self, steps, cliff):
        base = steps[0]
        mid = (base["z0"] + base["z1"]) / 2
        self.waypoint(base["x0"] - 0.75, mid)
        self.waypoint(cliff["x"] + 0.48, mid, cliff["top"], jump=True)

    def collect_diamonds_and_touch_goal(self, balance):
        world = self.state["world"]
        steps, cliff = world["steps"], world["cliff"]
        diamonds = balance["P3_DIAMONDS"]
        assert len(diamonds) == len(steps) == 9
        for i, d in enumerate(diamonds):
            if i == 3:
                self.climb_cliff(steps, cliff)
            elif i == 6:
                # Step off the southern edge of the plateau beyond the cliff stairs.
                self.waypoint(steps[0]["x0"] - 0.7, steps[0]["z1"] + 0.5)
            self.until(f"diamond {i + 1}", lambda s: s["stage"] and s["stage"]["diamondsTaken"] == i + 1,
                        (d["x"], d["z"]))
            assert self.state["stage"]["stepsUp"] == i + 1
            stage = self.state["stage"]
            print(f"Diamond {i + 1}/9: {stage['stageS']:.2f}s, ink {self.state['ink']}", flush=True)

        assert self.state["stage"]["fled"]
        self.climb_cliff(steps, cliff)
        tower = steps[3]
        tower_x = (tower["x0"] + tower["x1"]) / 2
        bridge_z = (steps[-1]["z0"] + steps[-1]["z1"]) / 2
        self.waypoint(tower_x, tower["z1"] + 0.6, cliff["top"])
        self.waypoint(tower_x, bridge_z, steps[-1]["top"], jump=True)
        assert all(step["up"] for step in self.state["world"]["steps"])
        goal = self.state["world"]["goal"]
        self.until("contact with the final dot", lambda s: s["stage"] and s["stage"]["phase"] == "clear",
                    (goal["x"], goal["z"]))
        assert self.state["stage"]["distToGoal"] <= balance["P3_GOAL_R"] + 0.005
        assert self.state["ink"] > 0


class ZeroPartClear(TestCase):
    def test_all_diamonds_bridge_and_result(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(GAME)))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            try:
                page = browser.new_page(viewport={"width": 640, "height": 400})
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                advance = page.wait_for_timeout
                if os.environ.get("DOTGEVO_REALTIME") != "1":
                    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
                    page.clock.install(time=now)
                    page.clock.pause_at(now + timedelta(seconds=1))
                    advance = page.clock.fast_forward
                with page.expect_response(lambda res: res.url.endswith("/balance.json")) as loaded:
                    page.goto(f"http://127.0.0.1:{server.server_port}/v1.html?qa&augments=off")
                self.assertTrue(loaded.value.ok)
                balance = loaded.value.json()["d3"]
                page.wait_for_load_state("networkidle")
                self.assertTrue(page.evaluate("JeomJeom.getDebugState().webgl3d"))

                # This is the only fixture: start the real fold with zero inherited faces and drops.
                self.assertEqual(page.evaluate("JeomJeom.debugSkipTo3D({ loops: [], drops: {} })"),
                                 {"ok": True, "faces": 0})
                for _ in range(60):
                    advance(80)
                    stage = page.evaluate("JeomJeom.getDebugState().stage3d")
                    if stage and stage["phase"] == "play":
                        break
                self.assertEqual(stage["phase"], "play")
                self.assertEqual((stage["partsRemaining"], stage["stepsUp"], stage["diamondsTaken"]), (0, 0, 0))

                route = KeyboardRoute(page, advance)
                route.collect_diamonds_and_touch_goal(balance)
                for _ in range(16):
                    advance(80)
                    if page.evaluate("JeomJeom.getDebugState().mode") == "result":
                        break
                final = observe(page)
                self.assertEqual(final["mode"], "result")
                self.assertTrue(page.locator("#result-overlay").is_visible())
                # Touching the dot is a win on the result sheet too, not only a finished stage.
                self.assertNotIn("Out of ink", page.locator("#result-heading").inner_text())
                self.assertIs(page.evaluate("JeomJeom.getDebugState().won"), True)
                clear = [event for event in final["trackLog"] if event["name"] == "3d_clear"]
                self.assertEqual(len(clear), 1)
                print(f"Bridge tip reached: {clear[0]['stageMs']} ms, ink {final['ink']}, kills {clear[0]['kills']}.")
                self.assertFalse(errors, errors)
            finally:
                browser.close()


if __name__ == "__main__":
    main()
