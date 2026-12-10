"""Drive the three taught inputs (move, Space, click or F) through the real key and mouse handlers.

Each dimension is entered through its ordinary gate; only the wait to reach an unlock is skipped.
"""
import math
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


def legend(page):
    """The chips on screen, as the player reads them."""
    return page.locator("#hud-keys .key-chip").evaluate_all(
        "chips => chips.map(c => c.textContent + (c.classList.contains('new') ? '*' : '') + (c.classList.contains('off') ? ' (off)' : ''))")


class MinimalKeys(TestCase):
    def test_three_inputs_across_four_dimensions(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=GAME))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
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
            page.goto(f"http://127.0.0.1:{server.server_port}/v1.html?qa&augments=off")
            page.wait_for_function(f"window.JeomJeom?.getDebugState().webgl3d", polling=100, timeout=30_000)
            def tick(ms=80):
                # One fast_forward renders one frame, so longer waits are a run of ordinary frames.
                for _ in range(max(1, round(ms / 60))):
                    page.clock.fast_forward(60)
            canvas = page.locator("#game-canvas").bounding_box()
            cx, cy = canvas["x"] + canvas["width"] / 2, canvas["y"] + canvas["height"] / 2

            # ---- Title: the path and the three inputs, nothing else to learn before starting.
            start = page.locator("#title-start")
            expect(start).to_contain_text("Dot → Line → Plane → Solid")
            expect(start.locator("kbd")).to_have_text(["WASD", "Space", "Click", "F"])
            self.assertFalse(page.locator("#hud-keys").is_visible())

            # ---- 0D: movement only, then Space, then the held ink action.
            page.keyboard.press("d")
            tick()
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "0d")
            self.assertEqual(legend(page), ["WASDMove*"])
            page.keyboard.press("Space")
            page.mouse.move(cx, cy - 150)
            page.mouse.down()
            tick(900)
            page.mouse.up()
            stage = lambda field: page.evaluate(f"{ENGINE}.stage0d.{field}")
            self.assertEqual([stage("dashUses"), stage("pullUses")], [0, 0], "A locked move answered")

            page.evaluate(f"() => {{ const s = {ENGINE}.stage0d; s.stage = 3; s.stageFloor = s.b.P0_EVOLVE_3; s.gauge = s.b.P0_EVOLVE_3; }}")
            tick()
            self.assertEqual(legend(page)[1:], ["SpaceDash*", "Click/FHold: Magnet*"])
            # A held click is the magnet and nothing else. It used to dash on the press as well.
            page.mouse.down()
            tick(900)
            page.mouse.up()
            tick()
            self.assertEqual([stage("dashUses"), stage("pullUses")], [0, 1])
            page.keyboard.press("Space")
            tick()
            self.assertEqual([stage("dashUses"), stage("pullUses")], [1, 1])
            self.assertEqual(legend(page)[1:], ["SpaceDash", "Click/FHold: Magnet"])
            tick(500)
            # Holding Space is one dash, never a magnet charge.
            page.evaluate(f"() => {{ const s = {ENGINE}.stage0d; s.magnetCd = 0; s.magnetActive = 0; s.dashCd = 0; }}")
            page.keyboard.down("Space")
            tick(900)
            page.keyboard.up("Space")
            self.assertEqual([stage("dashUses"), stage("pullUses")], [2, 1])
            tick(500)
            # Shift, the old dash key, still answers but is taught nowhere.
            page.evaluate(f"{ENGINE}.stage0d.dashCd = 0")
            page.keyboard.press("ShiftLeft")
            tick()
            self.assertEqual(stage("dashUses"), 3)
            self.assertNotIn("Shift", page.locator("#art-frame").inner_text())
            # F holds the magnet like the click.
            page.evaluate(f"() => {{ const s = {ENGINE}.stage0d; s.magnetCd = 0; s.magnetActive = 0; }}")
            page.keyboard.down("f")
            tick(900)
            page.keyboard.up("f")
            self.assertEqual(stage("pullUses"), 2)

            # ---- 1D: the line aims itself; click or F shoots; scroll or E changes colour.
            page.evaluate(f"""() => {{ const g = {ENGINE}; g.dropsByColor = {{ ink: 3, vermilion: 0, cobalt: 4, ochre: 0 }};
                g.selectedColor = 'ink'; g.on0DComplete(); }}""")
            tick(600)
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "1d")
            line = lambda: page.evaluate(f"{STATE}.stage1d")
            self.assertEqual(legend(page), ["WASDMove", "Click/FShoot*", "Scroll/EColor"])
            self.assertEqual(page.locator("#unlock-toast").inner_text(), "")
            # Keyboard only: the line turns the way it moves.
            page.keyboard.down("s")
            tick(700)
            page.keyboard.up("s")
            self.assertAlmostEqual(line()["angle"], 1.57, places=2)
            self.assertEqual(line()["aimBy"], "keys")
            # The pointer takes the aim; a click fires at it.
            player = page.evaluate("JeomJeom.getWorldEntities().player")
            scale = canvas["width"] / 1280
            page.mouse.move(canvas["x"] + (player["x"] - 300) * scale, canvas["y"] + player["y"] * scale)
            tick(700)
            self.assertEqual(line()["aimBy"], "mouse")
            self.assertLess(math.cos(line()["angle"]), -0.97)
            page.mouse.click(canvas["x"] + (player["x"] - 300) * scale, canvas["y"] + player["y"] * scale)
            tick()
            self.assertEqual(line()["shotsFired"], 1)
            self.assertEqual(legend(page)[1], "Click/FShoot")
            # Scroll and E step over the empty bottles; 2 (empty) is refused with a reason.
            colour = lambda: page.evaluate(f"{STATE}.selectedColor")
            self.assertEqual(colour(), "ink")
            page.mouse.wheel(0, 120)
            tick()
            self.assertEqual(colour(), "cobalt")
            page.keyboard.press("e")
            tick()
            self.assertEqual(colour(), "ink")
            page.mouse.wheel(0, -120)
            tick(200)
            self.assertEqual(colour(), "cobalt")
            page.keyboard.press("2")
            tick()
            self.assertEqual(colour(), "cobalt")
            expect(page.locator("#hud-hint")).to_have_text("No Vermilion drops yet")
            self.assertIn("refuse", page.locator('.swatch[data-color="vermilion"]').get_attribute("class"))
            page.keyboard.press("1")
            tick()
            self.assertEqual(colour(), "ink")
            # Q, the old pivot key, and the right button do nothing now.
            angle = line()["angle"]
            page.keyboard.down("q")
            page.mouse.down(button="right")
            page.mouse.move(cx + 200, cy + 200)
            page.mouse.move(canvas["x"] + (player["x"] - 300) * scale, canvas["y"] + player["y"] * scale)
            tick(300)
            page.mouse.up(button="right")
            page.keyboard.up("q")
            self.assertLess(math.cos(line()["angle"]), -0.97)
            # An emptied colour hands over to the next loaded one by itself.
            page.evaluate(f"() => {{ const g = {ENGINE}; g.dropsByColor.ink = 0; g.stage1d.shotCd = 0; }}")
            page.keyboard.press("f")
            tick()
            self.assertEqual([colour(), line()["shotsFired"]], ["cobalt", 2])
            # The launch arrives at stage 2; caught by an anchor, one press of Space snaps free.
            page.evaluate(f"{ENGINE}.stage1d._addGauge({ENGINE}.balance.d1.P1_EVOLVE_2)")
            tick(1200)
            self.assertIn("SpaceHold: Launch*", legend(page))
            page.evaluate(f"""() => {{ const s = {ENGINE}.stage1d; s.enemies.length = 0; s._spawnAnchor('plus');
                const a = s.enemies[0]; a.spawnT = 0; a.x = s.x + 50; a.y = s.y; }}""")
            tick(120)
            self.assertTrue(line()["latched"])
            self.assertIn("SpaceSnap free*", legend(page))
            expect(page.locator("#hud-hint")).to_have_text("Caught! Press Space to snap free")
            page.keyboard.press("Space")
            tick(60)
            self.assertFalse(line()["latched"])
            self.assertEqual(line()["snaps"], 1)

            # ---- 2D: roll first; the lunge after the first face; the slash after the second; the ward by itself.
            page.evaluate(f"() => {{ const g = {ENGINE}; g.quills = 5; g.on1DComplete(); }}")
            tick(600)
            self.assertEqual(page.evaluate(f"{STATE}.mode"), "2d")
            plane = lambda: page.evaluate(f"{STATE}.stage2d")
            self.assertEqual(legend(page)[0], "WASDRoll")
            self.assertNotIn("Space", "".join(legend(page)))
            page.keyboard.press("Space")
            page.keyboard.press("f")
            page.mouse.click(cx, cy)
            page.mouse.click(cx, cy, button="right")
            page.keyboard.press("q")
            tick()
            self.assertEqual([plane()["lunges"], plane()["slashes"], plane()["wards"], page.evaluate(f"{STATE}.quills")],
                             [0, 0, 0, 5])
            page.evaluate(f"{ENGINE}.facesTotal = 1")
            tick()
            self.assertEqual(legend(page)[:2], ["WASDRoll", "SpaceLunge*"])
            page.mouse.click(cx, cy)  # a click is no longer a lunge
            tick()
            self.assertEqual([plane()["lunges"], plane()["slashes"]], [0, 0])
            page.keyboard.press("Space")
            tick()
            self.assertEqual(plane()["lunges"], 1)
            page.evaluate(f"{ENGINE}.facesTotal = {ENGINE}.balance.d2.P2_SLASH_UNLOCK_FACES")
            tick(400)
            self.assertIn("Click/FSlash ╱2*", legend(page))
            page.mouse.click(cx, cy)
            tick()
            self.assertEqual([plane()["slashes"], page.evaluate(f"{STATE}.quills")], [1, 3])
            # A shot inside the ward's reach raises it: one fragment, no key.
            page.evaluate(f"""() => {{ const s = {ENGINE}.stage2d;
                s.bullets.push({{ x: s.x + 45, y: s.y, vx: 0, vy: 0, life: 1, r: 2 }}); }}""")
            tick(40)
            self.assertEqual([plane()["wards"], page.evaluate(f"{STATE}.quills")], [1, 2])
            # Out of fragments the slash says what it needs instead of failing silently.
            page.evaluate(f"() => {{ const g = {ENGINE}; g.quills = 0; g.stage2d.slashCd = 0; }}")
            page.keyboard.press("f")
            tick()
            expect(page.locator("#hud-hint")).to_have_text("Slash needs 2 line fragments ╱")
            self.assertIn("Click/FSlash ╱2 (off)", legend(page))
            # The pause menu lists this dimension's keys and only these.
            page.keyboard.press("Escape")
            keys = page.locator("#pause-keys .key-chip").all_inner_texts()
            self.assertEqual([k.replace("\n", "") for k in keys][:3], ["WASDRoll", "SpaceLunge", "Click/FSlash ╱2"])
            page.keyboard.press("Escape")
            tick()

            # ---- 3D: Space jumps, click or F throws, 1 / 2 / 3 or a click on the slot runs a tool.
            self.assertTrue(page.evaluate("JeomJeom.debugSkipTo3D({loops: [], drops: {cobalt: 3}}).ok"))
            for _ in range(60):
                tick()
                if page.evaluate(f"{STATE}.stage3d?.phase") == "play":
                    break
            solid = lambda: page.evaluate(f"{STATE}.stage3d")
            self.assertEqual(solid()["phase"], "play")
            self.assertEqual(legend(page), ["WASDMove", "SpaceJump", "1/2/3AI tools*"])
            expect(page.locator("#hud-ai-tools .ai-key")).to_have_text(["1", "2", "3"])
            page.keyboard.press("3")
            tick()
            self.assertEqual(solid()["toolUses"], 1)
            self.assertEqual(page.evaluate(f"{STATE}.selectedColor"), "cobalt", "A digit changed the colour in 3D")
            for _ in range(80):
                tick()
                if not page.evaluate(f"!!{ENGINE}.stage3d.tool"):
                    break
            page.locator('#hud-ai-tools .ai-tool[data-tool="texture"]').click()
            tick()
            self.assertEqual(solid()["toolUses"], 2)
            self.assertEqual(page.evaluate(f"{ENGINE}.stage3d.tool.idx"), 1)
            for _ in range(80):
                tick()
                if not page.evaluate(f"!!{ENGINE}.stage3d.tool"):
                    break
            page.keyboard.press("5")  # the old Generate key still answers, untaught
            tick()
            self.assertEqual(solid()["toolUses"], 2, "Generate ran without a part to spend")
            # Gliders in hand: the legend shows the throw, and a click throws like F.
            page.evaluate(f"""() => {{ const s = {ENGINE}.stage3d;
                s.gliders.push({{ color: 'cobalt' }}, {{ color: 'cobalt' }}); s.blocks.push({{ color: 'ink' }}); }}""")
            tick()
            self.assertIn("Click/FThrow glider", legend(page))
            page.mouse.click(cx, cy)
            tick()
            self.assertEqual(solid()["gliders"], 1)
            page.evaluate(f"{ENGINE}.stage3d.fireCd = 0")
            page.keyboard.press("f")
            tick()
            self.assertEqual(solid()["gliders"], 0)
            self.assertNotIn("Click/FThrow glider", legend(page))
            # In midair with a block, Space reads "Air block" and places it.
            page.keyboard.press("Space")
            for _ in range(12):
                tick(40)
                if solid()["canAirBlock"]:
                    break
            self.assertTrue(solid()["canAirBlock"])
            self.assertIn("SpaceAir block*", legend(page))
            page.keyboard.press("Space")
            tick(40)
            self.assertEqual([solid()["airBlocks"], solid()["blocks"]], [1, 0])
            self.assertIn("SpaceJump", legend(page))

            self.assertLessEqual(page.evaluate(f"{STATE}.toastCount"), page.evaluate(f"{ENGINE}.balance.effects.TOAST_MAX_PER_RUN"))
            self.assertEqual(errors, [])
            browser.close()


if __name__ == "__main__":
    main()
