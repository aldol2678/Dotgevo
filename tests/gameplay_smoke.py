"""Exercise first input and the zero-part 2D-to-WebGL handoff in Chromium."""
import json
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import expect, sync_playwright


GAME = Path(__file__).resolve().parents[1] / "games" / "jeomjeom"
STATE = "window.JeomJeom?.getDebugState()"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class GameplaySmoke(TestCase):
    def test_first_input_pickup_and_throw(self):
        handler = partial(QuietHandler, directory=str(GAME))
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)

        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get("CHROMIUM_PATH"),
                args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
            )
            page = browser.new_page(viewport={"width": 800, "height": 600})
            page.set_default_timeout(30_000)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
            page.on("requestfailed", lambda req: errors.append(f"{req.url}: {req.failure}"))
            page.on("response", lambda res: errors.append(f"{res.status} {res.url}") if res.status >= 400 else None)
            try:
                with page.expect_response(lambda res: res.url.endswith("/balance.json")) as loaded:
                    page.goto(f"http://127.0.0.1:{server.server_port}/?qa")
                self.assertTrue(loaded.value.ok)
                balance = loaded.value.json()
                page.wait_for_function(f"{STATE}?.mode === 'ready'")
                page.keyboard.down("ArrowRight")
                try:
                    page.wait_for_function(f"{STATE}?.mode === '0d'")
                    start = page.evaluate("JeomJeom.getWorldEntities().player.x")
                    page.wait_for_function("x => JeomJeom.getWorldEntities().player.x > x", arg=start)
                finally:
                    page.keyboard.up("ArrowRight")

                page.wait_for_function(f"{STATE}?.webgl3d")
                skipped = page.evaluate("JeomJeom.debugSkipTo3D({loops: [], drops: {}})")
                self.assertEqual(skipped, {"ok": True, "faces": 0})
                page.wait_for_function(f"{STATE}?.stage3d?.phase === 'play'")
                stage = page.evaluate(f"{STATE}.stage3d")
                self.assertEqual(stage["partsRemaining"], 0)
                self.assertEqual(stage["diamondsTaken"], 0)

                page.wait_for_function("JeomJeom.getWorldEntities().diamonds.length > 0")
                world = page.evaluate("JeomJeom.getWorldEntities()")
                target = world["diamonds"][0]
                for axis, backward, forward in [("x", "ArrowLeft", "ArrowRight"), ("z", "ArrowUp", "ArrowDown")]:
                    position = page.evaluate("axis => JeomJeom.getWorldEntities().player[axis]", axis)
                    delta = target[axis] - position
                    if abs(delta) < 0.1:
                        continue
                    direction = 1 if delta > 0 else -1
                    key = forward if direction > 0 else backward
                    page.keyboard.down(key)
                    try:
                        page.wait_for_function(
                            "([axis, goal, sign]) => (goal - JeomJeom.getWorldEntities().player[axis]) * sign <= 0.1",
                            arg=[axis, target[axis], direction],
                        )
                    finally:
                        page.keyboard.up(key)

                page.wait_for_function(f"{STATE}?.stage3d?.diamondsTaken === 1")
                pickup = page.evaluate(f"{STATE}.stage3d")
                self.assertEqual(pickup["gliders"], balance["d3"]["P3_DIAMOND_PARTS"])
                self.assertGreater(pickup["gliders"], 0)
                self.assertTrue(pickup["cue"]["f"])
                self.assertIsNone(pickup["cue"]["firstThrowMs"])
                cue = page.locator("#hud-key-cue")
                expect(cue).to_be_visible()
                expect(cue.locator("kbd")).to_have_text("F")

                page.keyboard.press("f")
                # Observe the same visible glider at two positions on separate renders.
                flight = page.wait_for_function("""() => {
                    const shot = JeomJeom.debugEngine.stage3d.shots.find(s => s.active && s.mesh.visible);
                    return shot && { shot, start: shot.mesh.position.clone() };
                }""", timeout=5_000)
                page.wait_for_function(
                    "({ shot, start }) => shot.active && shot.mesh.visible && !shot.mesh.position.equals(start)",
                    arg=flight,
                    timeout=5_000,
                )
                page.wait_for_function(f"{STATE}?.stage3d?.cue.firstThrowMs > 0")
                after = page.evaluate(f"{STATE}.stage3d")
                self.assertEqual(after["gliders"], pickup["gliders"] - 1)
                self.assertFalse(after["cue"]["f"])
                expect(cue).to_be_hidden()
                # The viewport filename is longest. Its document mark must leave room for the last ink pip.
                page.set_viewport_size({"width": 320, "height": 740})
                expect(page.locator("#editor-mark")).to_be_in_viewport(ratio=1)
                expect(page.locator("#hud-ink .ink-pip").last).to_be_in_viewport(ratio=1)
                self.check_face_paint(page)
                self.assertFalse(errors, errors)
                print(f"First input moved the dot. WebGL pickup: 0 → {pickup['gliders']} gliders; throw → {after['gliders']}.")
            except Exception:
                print("Browser errors:", errors, flush=True)
                print("Last game state:", json.dumps(page.evaluate(STATE), ensure_ascii=False), flush=True)
                raise
            finally:
                browser.close()

    def check_face_paint(self, page):
        # Close six separate faces through the normal scoring path. No field drops alter the stock.
        result = page.evaluate("""() => {
            const game = JeomJeom.debugEngine;
            game.restart();
            game.mode = '2d';
            game.reachedDimension = '2D';
            game.stage2d = game.stageFactories.create2D(game);
            game.stage2d.enter(game.eyeX, game.eyeY);
            game.stage2d.drops = [];
            game.dropsByColor.vermilion = 3;
            game.selectColor('vermilion');
            const ledger = [];
            const faces = [[90, 90], [270, 90], [450, 90], [630, 90], [830, 210], [1110, 90]];
            for (const [x, width] of faces) {
                const generation = game.generation;
                const loop = [{x, y:200}, {x:x+width, y:200}, {x:x+width, y:310}, {x, y:310}];
                if (!game.stage2d._tryCommitFace(loop)) throw new Error('Expected an accepted face');
                ledger.push([generation, game.stage2d.closedPolys.at(-1).color, game.totalDropsRemaining]);
            }
            const handoff = game.buildHandoffSnapshot().collectedFaces.map(f => [f.id, f.elementColor]);
            return {ledger, handoff, first:game.firstFaceOutline.color};
        }""")
        expected = [
            [1, "none", 3], [2, "none", 3], [2, "none", 3],
            [3, "vermilion", 2], [3, "vermilion", 0], [4, "none", 0],
        ]
        self.assertEqual(result["ledger"], expected)
        self.assertEqual(dict(result["handoff"]), {f"f{i}": row[1] for i, row in enumerate(expected, 1)})
        self.assertEqual(result["first"], "none")

        # Existing 3D QA callers may supply a late-game stock and coloured loop directly.
        skipped = page.evaluate("""() => {
            JeomJeom.restart2D();
            return JeomJeom.debugSkipTo3D({drops:{cobalt:1}, loops:[{color:'cobalt', pts:[[200,200],[360,200],[280,300]]}]});
        }""")
        self.assertEqual(skipped, {"ok": True, "faces": 1})
        page.wait_for_function(f"{STATE}?.handoffPayload?.collectedFaces?.length === 1")
        fixture_color = page.evaluate(f"{STATE}.handoffPayload.collectedFaces[0].elementColor")
        self.assertEqual(fixture_color, "cobalt")


if __name__ == "__main__":
    main()
