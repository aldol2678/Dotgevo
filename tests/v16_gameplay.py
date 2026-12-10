"""GDD v1.6 group A in the browser: the clean-page line, a face chain, a real eraser sweep that leaves a
rubbed-out mark, restoring it by rolling over it, and the clear's stamps and title codex.

The dimensions are entered through QA shortcuts; the sweep, the restore, the boss and the result screen
are the real ones. Set SHOTS=<dir> to keep screenshots of the rubbed-out mark and the result card.
"""
import json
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
SHOTS = os.environ.get("SHOTS")


class V16Gameplay(TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=GAME))
        self.addCleanup(self.server.server_close)
        Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.shutdown)

    def test_chain_rub_out_restore_and_clear_honours(self):
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            epoch = datetime(2026, 1, 1, tzinfo=timezone.utc)
            page.clock.install(time=epoch)
            page.clock.pause_at(epoch + timedelta(seconds=2))
            page.goto(f"http://127.0.0.1:{self.server.server_port}/v1.html?qa&augments=off")
            page.wait_for_function("window.JeomJeom?.getDebugState().webgl3d", polling=100, timeout=30_000)

            def tick(ms=80):
                for _ in range(max(1, round(ms / 60))):
                    page.clock.fast_forward(60)

            page.keyboard.press("d")
            tick(600)
            page.evaluate(f"() => {{ const g = {ENGINE}; g.dropsByColor.ink = 3; g.on0DComplete(); }}")
            tick(1200)
            page.evaluate(f"() => {{ const g = {ENGINE}; g.quills = 5; g.on1DComplete(); }}")
            tick(300)
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "2d")
            exe = page.evaluate(f"{STATE}.eraserExe")
            self.assertEqual((exe["key"], exe["line"]), ("clean", "No mistakes found. Yet."))

            # ---- Three faces a second apart make a chain of three.
            gains = []
            for i in range(3):
                before = page.evaluate(f"{ENGINE}.completeness")
                page.evaluate(f"""() => {{
                    const s = {ENGINE}.stage2d, x = 160 + {i} * 150;
                    s._tryCommitFace([{{x, y: 560}}, {{x: x + 90, y: 560}}, {{x: x + 90, y: 650}}, {{x, y: 650}}],
                        {{ closedBy: 'cross' }});
                }}""")
                gains.append(page.evaluate(f"{ENGINE}.completeness") - before)
                tick(1000)
            self.assertEqual(page.evaluate(f"{STATE}.stage2d.chain"), 3)
            self.assertEqual(page.evaluate(f"{STATE}.honours.faceChainMax"), 3)
            self.assertGreater(gains[2], gains[0], "the third face of a chain adds more")
            self.assertEqual(page.evaluate(f"{STATE}.eraserExe.key"), "chain")

            # ---- The eraser arrives; its first opening is let go, so its first attack is the sweep.
            page.evaluate(f"{ENGINE}.completeness = 86")
            tick(300)
            self.assertEqual(page.evaluate(f"{STATE}.honours.bossEnteredBy"), "completeness")
            for _ in range(80):
                tick(60)
                if page.evaluate(f"{STATE}.stage2d.boss.phase") == "fight":
                    break
            for _ in range(40):
                if page.evaluate(f"{STATE}.stage2d.eraser.turn") == "open":
                    break
                tick(60)
            heart = page.evaluate(f"{STATE}.stage2d.eraser.heart")
            # A line drawn straight through the heart's patch, ending where the eye rests.
            page.evaluate(f"""() => {{
                const s = {ENGINE}.stage2d, h = {json.dumps(heart)};
                const y = h.y, x0 = Math.max(80, h.x - 200), x1 = Math.min(s.W - 80, h.x + 200);
                s.trail = [];
                for (let x = x0; x <= x1; x += 12) s.trail.push({{ x, y, age: 0 }});
                s.trailLen = x1 - x0;
                s.x = x1; s.y = y + 160;
                s.trail.push({{ x: s.x, y: s.y, age: 0 }});
            }}""")
            for _ in range(140):
                tick(60)
                if page.evaluate(f"{STATE}.stage2d.residues.length"):
                    break
            self.assertEqual(page.evaluate(f"{STATE}.stage2d.eraser.pattern"), "sweep")
            tick(900)  # the sweep finishes
            residues = page.evaluate(f"{STATE}.stage2d.residues")
            self.assertEqual(len(residues), 1, residues)
            self.assertGreater(residues[0]["length"], 100)
            self.assertFalse(residues[0]["restored"])
            self.assertGreaterEqual(page.evaluate(f"{STATE}.honours.linesErased"), 1)
            if SHOTS:
                page.screenshot(path=os.path.join(SHOTS, "v16-residue.png"))

            # ---- Roll back over it with the keyboard: the line comes back.
            start = page.evaluate(f"""() => {{
                const s = {ENGINE}.stage2d, pts = s.residues[0].pts;
                s.x = pts[0].x; s.y = pts[0].y; s.trail = [{{ x: s.x, y: s.y, age: 0 }}];
                return {{ x: pts[0].x, end: pts[pts.length - 1].x }};
            }}""")
            key = "ArrowRight" if start["end"] > start["x"] else "ArrowLeft"
            page.keyboard.down(key)
            for _ in range(60):
                tick(60)
                if page.evaluate(f"{STATE}.honours.residuesRestored"):
                    break
            page.keyboard.up(key)
            self.assertEqual(page.evaluate(f"{STATE}.honours.residuesRestored"), 1)
            self.assertTrue(page.evaluate(f"{STATE}.stage2d.residues[0].restored"))
            self.assertEqual(page.evaluate(f"{STATE}.eraserExe.line"), "Undo detected. Line restored.")
            if SHOTS:
                tick(400)
                page.screenshot(path=os.path.join(SHOTS, "v16-restored.png"))

            # ---- Three hearts, the vermilion dot, and the folded world.
            page.evaluate(f"""() => {{
                const stage = {ENGINE}.stage2d, boss = stage.boss;
                for (let i = 0; i < 3; i++) {{ boss.actor._setTurn('open'); boss.strike(stage); }}
            }}""")
            for _ in range(60):
                tick(60)
                if page.evaluate(f"{STATE}.stage2d.boss.phase") == "cleared":
                    break
            page.evaluate(f"() => {{ const s = {ENGINE}.stage2d, d = s.b.P2_RED_DOT_POS; s.x = d.x; s.y = d.y; }}")
            for _ in range(200):
                tick(60)
                if page.evaluate(f"{STATE}.stage3d?.phase") == "play":
                    break
            self.assertEqual(page.evaluate(f"{STATE}.stage3d.phase"), "play")
            page.evaluate("""JeomJeom.complete3D({ok: true, origamiSilhouette:
                [{x:500,y:150},{x:820,y:210},{x:760,y:520},{x:430,y:470}]})""")
            tick(60)
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "result")

            stamps = page.evaluate(f"{STATE}.honours.stamps")
            self.assertIn("one_stroke", stamps)
            self.assertIn("speed_fold", stamps)
            self.assertNotIn("clean_sheet", stamps, "the sweep took a line")
            page.locator("#timelapse-canvas").click()  # skip to the finished card
            chips = page.locator("#result-stamps .stamp-chip")
            expect(chips).to_have_count(len(stamps))
            self.assertIn("ONE STROKE", chips.all_text_contents())
            self.assertIn("stamped", page.locator("#result-stamps").get_attribute("class"))

            epithet = page.locator("#result-epithet").text_content()
            codex = page.locator("#title-codex")
            expect(codex).to_be_visible()
            expect(page.locator("#title-codex-count")).to_have_text("Titles 1 / 24")
            codex.locator("summary").click()
            expect(page.locator("#title-codex-list li")).to_have_count(24)
            expect(page.locator("#title-codex-list li.fresh")).to_have_text(epithet)
            self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('dotgevo_titles_v1'))"), [epithet])
            if SHOTS:
                page.screenshot(path=os.path.join(SHOTS, "v16-result.png"))

            # The saved artwork is the finished work with its stamps, ready at once.
            same = page.evaluate(f"""() => {{
                const game = {ENGINE}, shown = document.querySelector('#archive-canvas');
                const full = document.createElement('canvas');
                full.width = shown.width; full.height = shown.height;
                return import('./src/result.js').then(m => {{
                    m.renderArtworkCanvas(game, full);
                    const bare = document.createElement('canvas');
                    bare.width = shown.width; bare.height = shown.height;
                    const kept = game.stamps;
                    game.stamps = [];
                    m.renderArtworkCanvas(game, bare);
                    game.stamps = kept;
                    return [full.toDataURL() === shown.toDataURL(), bare.toDataURL() !== shown.toDataURL()];
                }});
            }}""")
            self.assertEqual(same, [True, True])
            self.assertEqual(errors, [])
            browser.close()


if __name__ == "__main__":
    main()
