"""The first loop in 2D: the half-drawn guide, the pulsing start point, the beat on closing, the quick retry.

The plane is entered through the engine's own stage hand-overs; the rolling and the keys are real.
"""
import os
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import expect, sync_playwright

from gameplay_smoke import GAME, QuietHandler

STATE = "JeomJeom.getDebugState()"
ENGINE = "JeomJeom.debugEngine"


class LoopFeel(TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=GAME))
        self.addCleanup(self.server.server_close)
        Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.shutdown)

    def open_plane(self, pw, motion="no-preference"):
        """Start a run and hand it over to 2D. Returns the page and a frame stepper."""
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ])
        page = browser.new_page(viewport={"width": 1280, "height": 720}, reduced_motion=motion)
        self.errors = []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        epoch = datetime(2026, 1, 1, tzinfo=timezone.utc)
        page.clock.install(time=epoch)
        page.clock.pause_at(epoch + timedelta(seconds=2))
        page.goto(f"http://127.0.0.1:{self.server.server_port}/v1.html?qa&augments=off")
        page.wait_for_function("window.JeomJeom?.getDebugState().webgl3d", polling=100, timeout=30_000)

        def tick(ms=60):
            # One fast_forward renders one frame, so longer waits are a run of ordinary frames.
            for _ in range(max(1, round(ms / 60))):
                page.clock.fast_forward(60)

        page.keyboard.press("d")
        tick(1200)
        page.evaluate(f"{ENGINE}.on0DComplete()")
        tick(1200)
        page.evaluate(f"{ENGINE}.on1DComplete()")
        tick(120)
        self.assertEqual(page.evaluate(f"{STATE}.mode"), "2d")
        return page, tick

    def roll(self, page, tick, key, ms):
        page.keyboard.down(key)
        tick(ms)
        page.keyboard.up(key)

    def test_guide_pulse_beat_and_wash(self):
        with sync_playwright() as pw:
            page, tick = self.open_plane(pw)
            stage = lambda: page.evaluate(f"{STATE}.stage2d")

            # The guide starts where the plane opened, draws itself half way and stops there.
            first = stage()
            self.assertTrue(first["guide"]["showing"])
            self.assertEqual(first["guide"]["start"], {"x": first["x"], "y": first["y"]})
            self.assertLess(first["guide"]["drawn"], 0.1)
            self.assertIsNone(first["closable"])
            tick(2400)
            self.assertEqual(stage()["guide"]["drawn"], 0.5)
            tick(3000)
            self.assertEqual(stage()["guide"]["drawn"], 0.5)
            # It replaces the sentence over the triangle; the goal is still named once, in the HUD.
            self.assertIsNone(page.evaluate(f"{ENGINE}.stage2d._freshTag()"))
            expect(page.locator("#hud-hint")).to_have_text("Roll in a loop to fill the paper")

            # Three sides of a loop: the start point begins to pulse, and it is the guide's own start.
            start = first["guide"]["start"]
            self.roll(page, tick, "d", 620)
            self.assertIsNone(stage()["closable"], "a straight line closes nothing")
            self.roll(page, tick, "s", 560)
            self.roll(page, tick, "a", 620)
            tick(180)
            self.assertEqual(stage()["closable"], start)
            self.assertEqual(stage()["closedFaces"], 0)

            # Rolling back onto it closes the face. The page holds for a beat, and Space pressed inside it is kept.
            page.keyboard.down("w")
            for _ in range(20):
                tick()
                if stage()["closedFaces"]:
                    break
            page.keyboard.up("w")
            self.assertEqual(stage()["closedFaces"], 1)
            hold = page.evaluate(f"{ENGINE}.hitstopTimer")
            self.assertTrue(0 < hold <= 0.1, hold)
            at = page.evaluate(f"({{x: {ENGINE}.stage2d.x, y: {ENGINE}.stage2d.y}})")
            tick()
            self.assertEqual(page.evaluate(f"({{x: {ENGINE}.stage2d.x, y: {ENGINE}.stage2d.y}})"), at, "the page is held")
            page.keyboard.press("Space")
            tick(240)
            after = stage()
            self.assertEqual(page.evaluate(f"{ENGINE}.hitstopTimer"), 0)
            self.assertEqual(after["lunges"], 1, "a key pressed during the beat must not be lost")
            self.assertIsNone(after["closable"])
            self.assertFalse(after["guide"]["showing"])

            # The ink spread from the closing point and is dry well inside a second.
            face = page.evaluate(f"""(() => {{
                const p = {ENGINE}.stage2d.closedPolys[0];
                return {{ox: p.ox, oy: p.oy, reach: p.reach, age: p.age}};
            }})()""")
            self.assertLess(abs(face["ox"] - start["x"]) + abs(face["oy"] - start["y"]), 60)
            self.assertGreater(face["reach"], 120)
            self.assertEqual(self.errors, [])

    def test_reduced_motion_shows_the_half_loop_at_once(self):
        with sync_playwright() as pw:
            page, tick = self.open_plane(pw, motion="reduce")
            guide = page.evaluate(f"{STATE}.stage2d.guide")
            self.assertTrue(guide["showing"])
            self.assertEqual(guide["drawn"], 0.5)
            self.roll(page, tick, "d", 620)
            self.roll(page, tick, "s", 560)
            self.roll(page, tick, "a", 620)
            self.roll(page, tick, "w", 700)
            self.assertEqual(page.evaluate(f"{STATE}.stage2d.closedFaces"), 1)
            self.assertEqual(self.errors, [])

    def test_a_lost_run_restarts_within_a_second(self):
        with sync_playwright() as pw:
            page, tick = self.open_plane(pw)
            page.evaluate(f"""(() => {{
                const g = {ENGINE};
                g.ink = 1; g.invulnTimer = 0;
                g.damageEye(g.stage2d.x, g.stage2d.y);
            }})()""")
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "result")
            button = page.locator("#btn-restart")
            expect(button).to_be_disabled()
            expect(button).to_have_text("Restart available in 1s")
            # A press carried over from the fight does not restart; one after the short lock does.
            page.keyboard.press("r")
            tick(300)
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "result")
            tick(420)
            expect(button).to_be_enabled()
            expect(button).to_have_text("R · Restart")
            page.keyboard.press("r")
            tick()
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "0d")
            # The new run answers the keys straight away.
            x = page.evaluate(f"{ENGINE}.stage0d.x")
            self.roll(page, tick, "d", 300)
            self.assertGreater(page.evaluate(f"{ENGINE}.stage0d.x"), x + 20)
            self.assertEqual(self.errors, [])


if __name__ == "__main__":
    main()
