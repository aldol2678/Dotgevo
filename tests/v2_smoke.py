"""v2.0 core in Chromium: boots, takes real key input, and the lasso bot tears through all three windows.

Bot play (god mode, clock at 4x for the full run), synthetic keys. Not a human feel or timing measurement.
Set V2_SHOTS=<dir> to save one screenshot per window.
"""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright


GAME = Path(__file__).resolve().parents[1] / "games" / "jeomjeom"
STATE = "window.__dotgevoV2?.getDebugState()"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class V2Smoke(TestCase):
    @classmethod
    def setUpClass(cls):
        handler = partial(QuietHandler, directory=str(GAME))
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        cls.url = f"http://127.0.0.1:{cls.server.server_port}/v2.html"
        Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()

    def open(self, query=""):
        page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(self.url + query)
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        return page, errors

    def shot(self, page, name):
        out = os.environ.get("V2_SHOTS")
        if out:
            Path(out).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(Path(out) / f"{name}.png"))

    def test_first_key_starts_and_moves(self):
        page, errors = self.open("?seed=3")
        self.shot(page, "0-title")
        before = page.evaluate(STATE)["player"]
        page.keyboard.down("d")
        page.wait_for_timeout(500)
        page.keyboard.up("d")
        state = page.evaluate(STATE)
        self.assertEqual(state["mode"], "play")
        self.assertGreater(state["player"]["x"], before["x"] + 60)
        self.assertGreater(state["trailPoints"], 3)
        # Ctrl+F is left to the browser: the game does not react to it
        page.keyboard.press("Control+f")
        self.assertEqual(page.evaluate(STATE)["mode"], "play")
        self.assertEqual(errors, [])
        page.close()

    def test_keyboard_loop_cuts(self):
        page, errors = self.open("?seed=5&god=1")
        page.keyboard.press("w")
        # draw a square with real keys: right, down, left, up past the start
        for key, ms in (("d", 700), ("s", 700), ("a", 700), ("w", 820)):
            page.keyboard.down(key)
            page.wait_for_timeout(ms)
            page.keyboard.up(key)
        stats = page.evaluate(STATE)["stats"]
        self.assertGreaterEqual(stats["loops"], 1, stats)
        self.assertEqual(errors, [])
        page.close()

    def test_bot_tears_through_all_windows(self):
        page, errors = self.open("?seed=2&god=1&bot=1&speed=4")
        page.evaluate("window.__dotgevoV2.bot(true)")
        seen = set()
        for _ in range(480):
            s = page.evaluate(STATE)
            if s["window"] not in seen and s["mode"] == "play" and s["windowTime"] > 8:
                seen.add(s["window"])
                self.shot(page, f"{len(seen)}-{s['window']}")
            if s["mode"] == "result":
                break
            page.wait_for_timeout(500)
        s = page.evaluate(STATE)
        self.shot(page, "4-result")
        self.assertEqual(s["mode"], "result", s)
        self.assertTrue(s["won"], s)
        self.assertEqual(seen, {"txt", "paint", "viewport"})
        self.assertEqual(len(s["stats"]["windowTimes"]), 3)
        self.assertEqual(errors, [])
        page.close()


if __name__ == "__main__":
    main()
