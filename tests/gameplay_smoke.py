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
    def check_mobile_fold_edges(self, page):
        page.set_viewport_size({"width": 390, "height": 844})
        pixels = page.evaluate("""() => {
            const engine = JeomJeom.debugEngine;
            const stage = engine.stage3d;
            const paper = document.createElement('canvas');
            paper.width = engine.W;
            paper.height = engine.H;
            const ctx = paper.getContext('2d');
            ctx.fillStyle = '#466da9';
            ctx.fillRect(0, 0, paper.width, paper.height);
            stage.enter({...engine.lastHandoffState, collectedFaces: []}, paper);
            stage.render();
            const gl = stage.renderer.getContext();
            const w = gl.drawingBufferWidth;
            const y = Math.floor(gl.drawingBufferHeight / 2);
            return [0, Math.floor(w / 2), w - 1].map(x => {
                const pixel = new Uint8Array(4);
                gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
                return Array.from(pixel);
            });
        }""")
        for actual, expected in zip(pixels[1], [70, 109, 169, 255], strict=True):
            self.assertAlmostEqual(actual, expected, delta=1)
        self.assertEqual(pixels, [pixels[1]] * 3)

    def check_3d_budget(self, page):
        # A rendering fixture. Advance the real fold and trigger the normal part handlers in a single browser turn.
        measured = page.evaluate("""() => {
            const engine = JeomJeom.debugEngine;
            const stage = engine.stage3d;
            const faces = ['shield', 'shield', 'glider', 'glider', 'block'].map((tier, i) => ({
                id: 'budget-' + i, tier, elementColor: ['ink','cobalt','ink','vermilion','ochre'][i],
            }));
            const fullSheet = Array.from({length: 12}, (_, i) => ({
                ...faces[i % faces.length], id: 'fold-' + i, elementColor: i % 2 ? 'none' : 'cobalt',
                pos: {x: 120 + (i % 4) * 280, y: 100 + Math.floor(i / 4) * 220},
            }));
            stage.enter({...engine.lastHandoffState, collectedFaces: fullSheet}, engine.foldSnapshot);
            let foldPeak = 0;
            let visibleFaces = 0;
            for (let i = 0; i < 240 && stage.phase === 'intro'; i++) {
                stage.update(1 / 60, {});
                if (i % 3 === 0) {
                    stage.render();
                    foldPeak = Math.max(foldPeak, stage.renderer.info.render.calls);
                    visibleFaces = Math.max(visibleFaces, stage.faceLifts.filter(f => f.mesh.visible).length);
                }
            }
            const legacy = {...engine.lastHandoffState.legacy, dominantShape: 'square'};
            stage.enter({ ...engine.lastHandoffState, legacy, collectedFaces: faces }, engine.foldSnapshot);
            for (let i = 0; i < 240 && stage.phase === 'intro'; i++) stage.update(1 / 60, {});
            if (stage.phase !== 'play') throw Error('The fold did not reach play');
            const draw = () => {
                stage._syncVisuals(0);
                stage.render();
                return stage.renderer.info.render.calls;
            };
            for (const step of stage.steps) step.up = step.target = 1;
            for (const d of stage.diamonds) { d.taken = true; d.mesh.visible = false; }
            stage.stepsUp = stage.diamondsTaken = stage.steps.length;
            stage.player.y = 1.2;
            stage._popBlock();
            stage._updateBlocks(0.18);
            stage._throwGlider();
            const turrets = stage.enemies.filter(e => e.type === 'turret');
            for (const turret of turrets.slice(0, 2)) stage._fireBullet(turret);
            stage.support.activate(stage);
            stage._syncVisuals(1 / 60);
            if (stage.supportView.showing !== 'square') throw Error('Missing support wall in the draw-call fixture');
            const encounter = draw();
            const visible = [
                stage.shieldRing.count,
                stage.shots.filter(s => s.active && s.mesh.visible).length,
                stage.blockPool.filter(b => b.life > 0 && b.mesh.visible).length,
                stage.bullets.filter(b => b.active && b.mesh.visible).length,
            ];

            // Exercise the pooled renderers at capacity, including a crane, retexture wash and wave.
            while (stage.shields.length < stage.shieldRing.instanceMatrix.count) stage.shields.push({color: 'cobalt'});
            for (const shot of stage.shots) {
                if (shot.active) continue;
                stage.gliders.push({color: 'ink'});
                stage.fireCd = 0;
                stage._throwGlider();
            }
            for (const block of stage.blockPool) {
                if (block.life > 0) continue;
                stage.blocks.push({color: 'ochre'});
                stage.player.x += 0.4;
                stage._popBlock();
            }
            stage._updateBlocks(0.16);
            for (const bullet of stage.bullets) {
                if (!bullet.active) stage._fireBullet(turrets[0]);
            }
            stage.craneState = {t: 4, x: 0, y: 1.8, z: 0, color: 'ink', yaw: 0, flap: 0.9};
            stage.wave = {x: 0, y: 0, z: 0, t: 0.25};
            stage.washMesh.visible = true;
            const counts = [];
            for (let n = 0; n <= stage.steps.length; n++) {
                stage.steps.forEach((step, i) => { step.up = i < n ? 1 : i === n ? 0.5 : 0; });
                stage.diamonds.forEach((d, i) => { d.taken = i < n; d.mesh.visible = false; d.pop = i === n ? 1 : 0; });
                stage.stepsUp = stage.diamondsTaken = n;
                stage.cue.jumpK = n >= 1 ? 1 : 0;
                counts.push(draw());
            }
            return {visible, visibleFaces, foldPeak, encounter, peak: Math.max(...counts)};
        }""")
        self.assertEqual(measured["visibleFaces"], 12)
        self.assertLessEqual(measured["foldPeak"], 60)
        self.assertEqual(measured["visible"], [2, 1, 1, 2])
        self.assertGreater(measured["encounter"], 0)
        self.assertLessEqual(measured["encounter"], 60)
        self.assertLessEqual(measured["peak"], 60)
        print(f"3D draw calls: full fold {measured['foldPeak']}, mixed encounter with support {measured['encounter']}, "
              f"full pools, tools and support peak {measured['peak']}.")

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
                    page.goto(f"http://127.0.0.1:{server.server_port}/v1.html?qa&augments=off")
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
                print(f"First input moved the dot. WebGL pickup: 0 → {pickup['gliders']} gliders; throw → {after['gliders']}.")
                self.check_3d_budget(page)
                self.check_mobile_fold_edges(page)
                # The viewport filename is longest. Its document mark must leave room for the last ink pip.
                page.set_viewport_size({"width": 320, "height": 740})
                expect(page.locator("#editor-mark")).to_be_in_viewport(ratio=1)
                expect(page.locator("#hud-ink .ink-pip").last).to_be_in_viewport(ratio=1)
                self.check_face_paint(page)
                self.assertFalse(errors, errors)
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
