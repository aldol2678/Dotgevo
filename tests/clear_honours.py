"""What a hit and a clear show: the crumple, ERASER.EXE, the timelapse, the title and the Stage 2 banner.

Stages are entered through QA shortcuts; the hits, the boss and the result screen are the real ones.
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
LOOPS = "[[[300,200],[520,200],[520,400],[300,400]], [[700,300],[900,260],[860,480]]]"
# The artwork canvas must already be the finished work while the timelapse plays over it.
ARTWORK_IS_FINAL = f"""() => {{
    const game = {ENGINE}, shown = document.querySelector('#archive-canvas');
    const full = document.createElement('canvas');
    full.width = shown.width; full.height = shown.height;
    return import('./src/result.js').then(m => {{
        m.renderArtworkCanvas(game, full);
        return full.toDataURL() === shown.toDataURL();
    }});
}}"""


class ClearHonours(TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=GAME))
        self.addCleanup(self.server.server_close)
        Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.shutdown)

    def open(self, browser, motion="no-preference"):
        page = browser.new_page(viewport={"width": 1280, "height": 720}, reduced_motion=motion)
        self.errors = []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        epoch = datetime(2026, 1, 1, tzinfo=timezone.utc)
        page.clock.install(time=epoch)
        page.clock.pause_at(epoch + timedelta(seconds=2))
        page.goto(f"http://127.0.0.1:{self.server.server_port}/v1.html?qa&augments=off")
        page.wait_for_function("window.JeomJeom?.getDebugState().webgl3d", polling=100, timeout=30_000)

        def tick(ms=80):
            # One fast_forward renders one frame, so longer waits are a run of ordinary frames.
            for _ in range(max(1, round(ms / 60))):
                page.clock.fast_forward(60)
        return page, tick

    def clear_stage(self, page, tick):
        """Fold a small drawing into 3D and touch the vermilion dot."""
        page.evaluate(f"JeomJeom.debugSkipTo3D({{loops: {LOOPS}, drops: {{cobalt: 3, vermilion: 3}}}})")
        for _ in range(120):
            tick()
            if page.evaluate(f"{STATE}.stage3d?.phase") == "play":
                break
        self.assertEqual(page.evaluate(f"{STATE}.stage3d.phase"), "play")
        page.evaluate("""JeomJeom.complete3D({ok: true, origamiSilhouette:
            [{x:500,y:150},{x:820,y:210},{x:760,y:520},{x:430,y:470}]})""")
        tick(60)

    def test_hit_report_boss_window_and_clear(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            page, tick = self.open(browser)
            page.keyboard.press("d")
            tick(4500)
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "0d")
            self.assertFalse(page.evaluate(f"{STATE}.eraserExe.visible"))

            # ---- A hit: the page crumples where it landed and ERASER.EXE says what it took.
            page.evaluate(f"() => {{ const g = {ENGINE}; g.invulnTimer = 0; g.damageEye(400, 300); }}")
            tick(180)
            state = page.evaluate(STATE)
            self.assertEqual(state["crumple"], {"x": 400, "y": 300})
            self.assertEqual(state["eraserExe"], {"visible": True, "docked": False, "key": "hit",
                                                 "line": "1 mark erased."})
            # The window is on the paper, clear of the frame's top bar, and nowhere near the ink.
            corner = page.evaluate(f"{ENGINE}._paperCorner()")
            top_bar = page.locator("#frame-top").bounding_box()
            ink = page.locator("#hud-ink").bounding_box()
            self.assertGreaterEqual(corner["y"], top_bar["height"])
            self.assertLess(corner["x"] + 256, ink["x"])
            tick(900)
            self.assertIsNone(page.evaluate(f"{STATE}.crumple"), "The crumple springs flat within a second")
            tick(2400)
            self.assertFalse(page.evaluate(f"{STATE}.eraserExe.visible"), "A hit report closes by itself")

            # ---- 2D boss: the window opens with the eraser and stays for the fight.
            page.evaluate(f"() => {{ const g = {ENGINE}; g.dropsByColor.ink = 3; g.on0DComplete(); }}")
            tick(1200)
            page.evaluate(f"() => {{ const g = {ENGINE}; g.quills = 5; g.on1DComplete(); }}")
            tick(1200)
            page.evaluate(f"{ENGINE}.completeness = 86")
            tick(300)
            exe = page.evaluate(f"{STATE}.eraserExe")
            self.assertEqual((exe["docked"], exe["line"]), (True, "Opening your drawing…"))
            tick(3400)
            exe = page.evaluate(f"{STATE}.eraserExe")
            self.assertTrue(exe["visible"] and exe["docked"])
            self.assertIn(exe["key"], ("heart", "sweep", "charge", "crumbs"))
            self.assertEqual(page.evaluate(f"{STATE}.stage2d.boss.phase"), "fight")
            # Three hearts: two error reports, then the crash, and the window closes with the eraser.
            lines = page.evaluate(f"""() => {{
                const stage = {ENGINE}.stage2d, boss = stage.boss, said = [];
                for (let i = 0; i < 3; i++) {{
                    boss.actor._setTurn('open');
                    boss.strike(stage);
                    said.push({ENGINE}.eraserExe.line);
                }}
                return said;
            }}""")
            self.assertEqual(lines, ["Error: heart 1 of 3 lost.", "Error: heart 2 of 3 lost.",
                                     "ERASER.EXE has stopped working."])
            self.assertFalse(page.evaluate(f"{STATE}.eraserExe.docked"))
            # The crash report outlasts the eraser's break-up (1.6s) and then closes by itself.
            tick(1700)
            self.assertTrue(page.evaluate(f"{STATE}.eraserExe.visible"))
            tick(1100)
            self.assertFalse(page.evaluate(f"{STATE}.eraserExe.visible"))

            # ---- Clear: the banner, then the run redrawn dimension by dimension, then the title.
            self.clear_stage(page, tick)
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "result")
            banner = page.locator("#result-unlock")
            expect(banner).to_be_visible()
            expect(page.locator("#result-unlock-title")).to_have_text("STAGE 2 : THE SCISSORS UNLOCKED")
            expect(page.locator("#result-unlock-line")).to_have_text("Something sharper is waiting.")
            self.assertIn("fresh", banner.get_attribute("class"))
            self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('dotgevo_progress_v1'))"),
                             {"unlocked": 2, "clears": {"1": 1}})

            wrap = page.locator("#result-archive-wrap")
            self.assertEqual(wrap.get_attribute("data-lapse"), "playing")
            self.assertTrue(page.locator("#timelapse-canvas").is_visible())
            self.assertTrue(page.evaluate(ARTWORK_IS_FINAL), "The saved artwork must not wait for the timelapse")
            steps = page.locator("#timelapse-steps li")
            expect(steps).to_have_text(["0D · Dot", "1D · Line", "2D · Plane", "3D · Solid"])
            seen = []
            for _ in range(140):
                now = page.locator("#timelapse-steps li.now").all_text_contents()
                if now and (not seen or seen[-1] != now[0]):
                    seen.append(now[0])
                if wrap.get_attribute("data-lapse") != "playing":
                    break
                tick(60)
            self.assertEqual(seen, ["0D · Dot", "1D · Line", "2D · Plane", "3D · Solid"])
            self.assertIsNone(wrap.get_attribute("data-lapse"))
            self.assertFalse(page.locator("#timelapse-canvas").is_visible())

            title = page.locator("#result-title")
            self.assertIn("stamped", title.get_attribute("class"))
            handoff_title = page.evaluate(f"{ENGINE}.lastHandoffState.legacy.lineageTitle")
            self.assertEqual(page.locator("#result-lineage").evaluate("e => e.textContent"), handoff_title)
            expect(page.locator("#result-lineage .lineage-step")).to_have_count(3)
            epithet = page.locator("#result-epithet").text_content()
            self.assertRegex(epithet, r"^(Razor|Tempered|Barbed|Woven) (Glider|Bastion|Crane)$",
                             "One hit was taken, so the title is not Unerased")

            # ---- A second clear: the banner stays but is no longer news; a click skips the timelapse.
            page.clock.fast_forward(2100)
            page.keyboard.press("r")
            tick(200)
            self.clear_stage(page, tick)
            self.assertNotIn("fresh", page.locator("#result-unlock").get_attribute("class") or "")
            expect(page.locator("#result-unlock-line")).to_have_text("Still waiting for you.")
            self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('dotgevo_progress_v1')).clears['1']"), 2)
            self.assertTrue(page.locator("#result-epithet").text_content().startswith("Unerased "))
            self.assertEqual(wrap.get_attribute("data-lapse"), "playing")
            page.locator("#timelapse-canvas").click()
            self.assertIsNone(wrap.get_attribute("data-lapse"))

            # ---- A lost run earns none of it.
            page.clock.fast_forward(2100)
            page.keyboard.press("r")
            tick(200)
            page.keyboard.press("d")
            tick(300)
            page.evaluate(f"() => {{ const g = {ENGINE}; g.ink = 1; g.invulnTimer = 0; g.damageEye(400, 300); }}")
            tick(120)
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "result")
            self.assertFalse(page.locator("#result-unlock").is_visible())
            self.assertFalse(page.locator("#result-title").is_visible())
            self.assertIsNone(wrap.get_attribute("data-lapse"))

            self.assertEqual(self.errors, [])
            browser.close()

    def test_reduced_motion_shows_the_finished_result_at_once(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            page, tick = self.open(browser, motion="reduce")
            page.keyboard.press("d")
            tick(600)
            self.clear_stage(page, tick)
            self.assertIsNone(page.locator("#result-archive-wrap").get_attribute("data-lapse"))
            self.assertFalse(page.locator("#timelapse-canvas").is_visible())
            self.assertIn("stamped", page.locator("#result-title").get_attribute("class"))
            expect(page.locator("#result-unlock")).to_be_visible()
            self.assertEqual(self.errors, [])
            browser.close()


if __name__ == "__main__":
    main()
