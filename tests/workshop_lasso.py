"""PC Chromium smoke for the optional Workshop epilogue, using only keyboard input in the room."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright

GAME = Path(__file__).resolve().parents[1] / "games" / "jeomjeom"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


class WorkshopTest(TestCase):
    def test_preview_apply_and_reach_landing(self):
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=GAME)) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            root = f"http://127.0.0.1:{server.server_port}"
            try:
                with sync_playwright() as playwright:
                    browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or None)
                    page = browser.new_page(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
                    errors, external, bad, status_ok = [], [], [], []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.on("request", lambda r: external.append(r.url) if r.url.startswith(("http://", "https://")) and not r.url.startswith(root + "/") else None)
                    page.on("response", lambda r: bad.append(r.url) if r.status >= 400 else status_ok.append(r.url))
                    page.goto(root + "/")
                    page.wait_for_function("window.__dotgevoV2")
                    self.assertFalse(page.locator("#open-workshop").is_visible())
                    # Entry fixture covers only the unlock; room inputs below are ordinary Playwright keys.
                    page.evaluate("window.__dotgevoV2.game._finish(false)")
                    page.wait_for_function("document.querySelector('canvas').dataset.mode === 'result'")
                    self.assertFalse(page.locator("#open-workshop").is_visible())
                    page.evaluate("""() => {
                        window.__dotgevoV2.restart();
                        const g = window.__dotgevoV2.game;

                        g.player.ink = g.T.INK_MAX * .72;
                        g.paperImprint = {enemies:2,outline:[{x:-.47,y:-.29},{x:.17,y:-.48},{x:.44,y:-.04},{x:.21,y:.38},{x:-.42,y:.22}]};
                        g._finish(true);
                    }""")
                    page.locator("#open-workshop").click()
                    page.wait_for_url("**/workshop.html#ink=*")
                    self.assertEqual(page.locator("#ink-number").inner_text(), "72%")

                    def move(key, criterion):
                        page.keyboard.down(key)
                        try:
                            page.wait_for_function("""c => {
                                const dot = document.querySelector('#dot').dataset;
                                const v = Number(c.axis === 'x' ? dot.boardX : dot.boardY);
                                return c.less ? v <= c.v : v >= c.v;
                            }""", arg=criterion, timeout=3500)
                        finally:
                            page.keyboard.up(key)

                    def axis(key, a, value, less=False):
                        move(key, {"axis": a, "less": less, "v": value})

                    axis("ArrowUp", "y", 140, True)
                    axis("ArrowRight", "x", 535)
                    axis("ArrowDown", "y", 400)
                    axis("ArrowLeft", "x", 285, True)
                    axis("ArrowUp", "y", 165, True)
                    page.wait_for_selector("body[data-phase=preview]")
                    page.wait_for_selector("#apply:enabled")
                    self.assertIn("SELECTION 01", page.locator(".selection").inner_text())
                    self.assertEqual(page.locator(".tool").count(), 3)
                    self.assertIn("3 tool calls", page.locator("summary").inner_text())
                    self.assertIn("Apply when mesh is ready", page.locator("#apply-note").inner_text(timeout=1500))
                    self.assertEqual(page.locator("#mesh").get_attribute("data-state"), "ready")
                    self.assertGreater(page.locator("polygon.gorge-base").count(), 0)
                    self.assertGreater(page.locator(".paper-rise").count(), 0)
                    for width in (1440, 900):
                        page.set_viewport_size({"width": width, "height": 900})
                        self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"), width)
                    page.set_viewport_size({"width": 1440, "height": 900})
                    self.assertGreaterEqual(page.locator(".cliff-face").count(), 6)
                    self.assertEqual(page.locator(".gorge-facet").count(), 2)
                    preview_points = page.locator(".tile-top").get_attribute("points")
                    shot = os.getenv("WORKSHOP_SHOT")
                    if shot:
                        page.screenshot(path=shot)
                    page.keyboard.press("Enter")
                    page.wait_for_selector("body[data-phase=cross]")
                    self.assertFalse(page.locator(".conversation").is_visible())
                    self.assertEqual(page.locator(".tile-top").get_attribute("points"), preview_points)
                    axis("ArrowDown", "y", 260)
                    page.keyboard.down("ArrowRight")
                    try:
                        page.wait_for_selector("body[data-phase=done]", timeout=3500)
                    finally:
                        page.keyboard.up("ArrowRight")
                    self.assertEqual(page.locator("#ink-number").inner_text(), "72%")
                    for name in ("paper-ivory.webp", "paper-cobalt.webp", "paper-unfold.ogg", "workshop-mesh-data.js"):
                        self.assertTrue(any(url.endswith("/"+name) for url in status_ok), name)
                    page.locator("#world-export").click()
                    page.wait_for_url("**/fold-city.html#ink=*")
                    page.wait_for_selector("polygon.plaza[data-source=player]")
                    self.assertEqual(page.locator("#ink-copy").inner_text(), "72%")
                    self.assertIn("PLAYER OUTLINE", page.locator("#trace-kind").inner_text())
                    self.assertEqual(len(page.locator(".plaza").get_attribute("points").split()), 5)
                    axis("ArrowUp", "y", 195, True)
                    axis("ArrowRight", "x", 375)
                    axis("ArrowDown", "y", 345)
                    axis("ArrowLeft", "x", 190, True)
                    axis("ArrowUp", "y", 221, True)
                    page.wait_for_selector("body[data-phase=preview]")
                    self.assertTrue(page.locator("#ghost").get_attribute("points"))
                    city_shot = os.getenv("CITY_SHOT")
                    if city_shot:
                        page.screenshot(path=city_shot)
                    page.keyboard.press("Enter")
                    page.wait_for_selector("body[data-phase=walk]")
                    axis("ArrowDown", "y", 271)
                    page.keyboard.down("ArrowRight")
                    try:
                        page.wait_for_selector("body[data-phase=done]", timeout=4200)
                    finally:
                        page.keyboard.up("ArrowRight")
                    self.assertIn("World exported", page.locator("#step").inner_text())
                    self.assertEqual(page.locator("#ink-copy").inner_text(), "72%")
                    if city_shot:
                        page.screenshot(path=city_shot.replace(".png", "-Exported.png"))
                    self.assertEqual((errors, external, bad), ([], [], []))
            finally:
                server.shutdown()


if __name__ == "__main__":
    main()
