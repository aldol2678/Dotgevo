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

# A browser with no WebGL: every webgl context request answers null (what a blocklisted GPU does).
NO_WEBGL = """const real = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
  return /webgl/.test(type) ? null : real.call(this, type, ...rest);
};"""

# Which models would poke out of the 3D tile: a cylinder as wide as the model's diagonal and as tall as the
# model, stood at the corners, edges and middle of the board with the camera fully tilted.
FITS_TILE = """async () => {
  const [{ BoardCamera }, { MODEL_FIT, TILE }, { KINDS }, balance] = await Promise.all([
    import('./src/v2/camera.js'), import('./src/v2/layer3d.js'), import('./src/v2/windows.js'),
    fetch('./balance.json').then(r => r.json()),
  ]);
  const a = balance.v2.ARENA, cam = new BoardCamera(a);
  cam.setTilt(1);
  const shape = window.__dotgevoV2.layer3d().tallPerWide, spill = [];
  for (const [kind, fit] of Object.entries(MODEL_FIT)) {
    const wide = fit.perR ? fit.width * KINDS[kind].r : fit.width, tall = wide * shape[kind], rad = wide * Math.SQRT2 / 2;
    for (const fx of [0, 0.5, 1]) for (const fy of [0, 0.5, 1]) {
      const x = a.x + a.w * fx, y = a.y + a.h * fy, mid = cam.project(x, y, fit.lift + tall / 2);
      for (let i = 0; i < 16; i++) for (const h of [fit.lift, fit.lift + tall]) {
        const p = cam.project(x + Math.cos(i * Math.PI / 8) * rad, y + Math.sin(i * Math.PI / 8) * rad, h);
        if (Math.abs(p.x - mid.x) > TILE.w / 2 - 2 || Math.abs(p.y - mid.y) > TILE.h / 2 - 2) {
          spill.push(`${kind} at ${fx},${fy}: ${(p.x - mid.x).toFixed(0)}, ${(p.y - mid.y).toFixed(0)}`);
        }
      }
    }
  }
  return spill;
}"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class V2Smoke(TestCase):
    @classmethod
    def setUpClass(cls):
        handler = partial(QuietHandler, directory=str(GAME))
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        cls.url = f"http://127.0.0.1:{cls.server.server_port}/"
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

    def test_previous_v2_entry_preserves_shared_link_parameters(self):
        page = self.browser.new_page()
        self.addCleanup(page.close)
        suffix = "?window=2&seed=3#play"
        page.goto(self.url + "v2.html" + suffix)
        page.wait_for_url(self.url + suffix)
        page.wait_for_function(f"{STATE}?.mode === 'ready'")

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

    def test_card_controls_and_restart(self):
        page, errors = self.open("?seed=7")
        self.addCleanup(page.close)
        page.set_viewport_size({"width": 800, "height": 600})
        page.keyboard.press("w")
        page.evaluate("window.__dotgevoV2.game._offerCards()")
        page.wait_for_function("document.querySelector('canvas').dataset.mode === 'augment'")
        before = page.evaluate(STATE)
        self.assertEqual(len(before["offer"]), 3)
        # A dash press that lands as the cards open must not confirm one.
        page.keyboard.press("Space")
        page.keyboard.press("ArrowLeft")
        page.keyboard.down("d")
        page.wait_for_timeout(450)
        self.assertEqual(page.evaluate(STATE), before)
        page.keyboard.press("Space")
        page.wait_for_function(f"{STATE}.time > {before['time']}")
        chosen = page.evaluate(STATE)
        self.assertEqual(chosen["picks"], [before["offer"][1]])
        self.assertEqual(chosen["player"]["dashCd"], 0)
        # D went down on the card screen and is still down: the player moves without pressing it again.
        page.wait_for_function(f"{STATE}.player.x > {chosen['player']['x'] + 30}")
        page.keyboard.up("d")
        page.evaluate("window.__dotgevoV2.setWindow(1);window.__dotgevoV2.game._offerCards()")
        page.wait_for_timeout(450)
        cards = page.evaluate(STATE)["offer"]
        rect = page.locator("canvas").bounding_box()
        def click(x, y):
            page.mouse.click(rect["x"] + x * rect["width"] / 1280, rect["y"] + y * rect["height"] / 720)
        click(460, 300)
        self.assertEqual(page.evaluate(STATE)["mode"], "augment")
        click(1000, 300)
        self.assertEqual(page.evaluate(STATE)["picks"], [before["offer"][1], cards[2]])
        page.evaluate("window.__dotgevoV2.restart()")
        fresh = page.evaluate(STATE)
        self.assertEqual((fresh["picks"], fresh["ink"], fresh["shield"]), ([], 100, 15))
        self.assertEqual(errors, [])

    def test_paint_fold_carries_to_viewport_after_card_and_clears_on_restart(self):
        page, errors = self.open("?seed=7&window=1")
        self.addCleanup(page.close)
        page.keyboard.press("d")
        page.evaluate("window.__dotgevoV2.game._offerCards()")
        page.wait_for_function("document.querySelector('canvas').dataset.mode === 'augment'")
        page.wait_for_timeout(500)
        page.keyboard.press("Space")
        page.evaluate("""() => {
            const g = window.__dotgevoV2.game;
            g.entities = [];
            g.spawn('pixel', 540, 370);
            g._resolveLoop({loop:[{x:440,y:280},{x:640,y:280},{x:640,y:460},{x:440,y:460}],
                centroid:{x:540,y:370},closedBy:'cross'});
        }""")
        page.wait_for_function("window.__dotgevoV2.log.some(e => e.type === 'pulse')")
        s = page.evaluate(STATE)
        self.assertEqual((s["fold"], s["finish"]), ("square", "gold"))
        page.keyboard.press("p")
        paused = page.evaluate(STATE)
        page.wait_for_timeout(200)
        self.assertEqual(page.evaluate(STATE), paused)
        page.keyboard.press("p")
        page.evaluate("window.__dotgevoV2.game._beginRip({x:540,y:370})")
        page.wait_for_function(f"{STATE}.mode === 'augment'")
        self.assertIsNone(page.evaluate(STATE)["fold"])
        page.wait_for_timeout(500)
        page.keyboard.press("Space")
        page.wait_for_function(f"{STATE}.stats.folds === 2")
        s = page.evaluate(STATE)
        self.assertEqual((s["window"], s["fold"], s["finish"]), ("viewport", "square", "gold"))
        page.evaluate("window.__dotgevoV2.restart()")
        s = page.evaluate(STATE)
        self.assertEqual((s["fold"], s["finish"], s["stats"]["folds"]), (None, "paper", 0))
        self.assertEqual(errors, [])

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

    def test_listed_pixel_sprites_replace_code_drawn_ones(self):
        # A 2x2 PNG stands in for an asset: the list names it, the game loads it and draws with it.
        png = bytes.fromhex(
            "89504e470d0a1a0a0000000d4948445200000002000000020802000000fdd49a73"
            "0000001049444154789c6378e22a0f440c100a0027020521d5628b880000000049454e44ae426082"
        )
        page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.route("**/assets/v2/sprites/index.json", lambda r: r.fulfill(
            content_type="application/json", body='{"sprites": ["findbox", "brush_cobalt"]}'))
        page.route("**/assets/v2/sprites/*.png", lambda r: r.fulfill(content_type="image/png", body=png))
        page.goto(self.url + "?seed=4&god=1")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        page.evaluate("window.__dotgevoV2.spritesReady")
        self.assertEqual(page.evaluate("window.__dotgevoV2.sprites()"), ["brush_cobalt", "findbox"])
        page.keyboard.press("d")
        page.evaluate("""() => { const g = window.__dotgevoV2.game; g.spawn('findbox', 400, 300);
            g.spawn('brush', 700, 300, { color: 'cobalt' }); g.spawn('caret', 900, 300); }""")
        page.wait_for_timeout(300)
        pixel = page.evaluate("Array.from(document.getElementById('game-canvas').getContext('2d').getImageData(400, 300, 1, 1).data)")
        self.assertEqual(pixel[:3], [228, 69, 31], "the PNG is what is drawn at the entity's centre")
        self.assertEqual(errors, [])
        page.close()

    def test_default_build_loads_every_listed_sprite_without_errors(self):
        page, errors = self.open("?seed=4")
        page.evaluate("window.__dotgevoV2.spritesReady")
        listed = page.evaluate("fetch('assets/v2/sprites/index.json').then(r => r.json()).then(j => j.sprites.slice().sort())")
        self.assertEqual(page.evaluate("window.__dotgevoV2.sprites()"), listed)
        self.assertIn("findbox", listed, "Duri's sprite pack is in the build")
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
        best = page.evaluate("window.__dotgevoV2.best()")
        self.assertTrue(best["assisted"])
        self.assertFalse(best["newBest"], "a bot run is never recorded as the best")
        self.assertIsNone(page.evaluate("localStorage.getItem('dotgevo_v2_best')"))
        self.assertEqual(errors, [])
        page.close()

    def test_paint_loop_folds_into_viewport_and_leaves_a_win_imprint(self):
        page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        self.addCleanup(page.close)
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.add_init_script('''
            window.paperLabels = new Set();
            const fillText = CanvasRenderingContext2D.prototype.fillText;
            CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
                if (typeof text === 'string' && text.includes('PAINT')) paperLabels.add(text);
                return fillText.call(this, text, ...args);
            };
        ''')
        page.goto(self.url + "?seed=7&window=1&god=1")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        page.keyboard.press("Space")
        page.evaluate('''() => {
            const g = window.__dotgevoV2.game;
            g.entities = [];
            g.spawn('pixel', 540, 370);
            g.spawn('brush', 560, 380);
            g.spawn('new3d', 585, 385);
            g._resolveLoop({
                loop: [{x: 440, y: 340}, {x: 493, y: 290}, {x: 628, y: 325},
                       {x: 635, y: 420}, {x: 550, y: 449}, {x: 461, y: 412}],
                centroid: {x: 540, y: 370}, closedBy: 'snap',
            });
        }''')
        page.wait_for_function("paperLabels.has('Your PAINT loop')")
        page.wait_for_function(f"{STATE}?.window === 'viewport' && paperLabels.has('PAINT loop')")
        self.assertEqual(page.evaluate("window.__dotgevoV2.game.paperImprint.enemies"), 2)
        self.assertEqual(page.evaluate(STATE)["mode"], "augment")
        page.wait_for_timeout(450)
        page.keyboard.press("Space")
        self.assertEqual(page.evaluate(STATE)["mode"], "play")
        page.evaluate("window.__dotgevoV2.game._finish(true)")
        page.wait_for_function("paperLabels.has('PAINT imprint')")
        self.assertTrue(page.evaluate(STATE)["won"])
        page.wait_for_function("window.__dotgevoV2.game.restartLock <= 0")
        page.keyboard.press("r")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertIsNone(page.evaluate("window.__dotgevoV2.game.paperImprint"))
        self.assertEqual(errors, [])

    def test_listed_assets_load_and_the_game_runs_without_them(self):
        page, errors = self.open("?seed=3&window=2&god=1")
        page.evaluate("window.__dotgevoV2.bgReady")
        page.evaluate("window.__dotgevoV2.modelsReady")
        self.assertEqual(page.evaluate("window.__dotgevoV2.bg()"), ["paint", "txt", "viewport"])
        self.assertEqual(page.evaluate("window.__dotgevoV2.models()"), ["boss", "gizmo"])
        # The 3D layer draws the boss model once the boss is in (the code-drawn eraser is only the fallback).
        self.assertTrue(page.evaluate("window.__dotgevoV2.layerReady"))
        page.keyboard.press("ArrowLeft")
        page.wait_for_function(f"{STATE}?.entities.boss === 1")
        page.evaluate("(() => { const g = window.__dotgevoV2.game; g.spawn('gizmo', 860, 420); })()")
        page.wait_for_function("window.__dotgevoV2.layer3d().frames.gizmo > 5")
        layer = page.evaluate("window.__dotgevoV2.layer3d()")
        self.assertTrue(layer["ok"], layer)
        self.assertEqual(layer["kinds"], ["boss", "gizmo"])
        self.assertGreater(layer["frames"]["boss"], 5)
        self.shot(page, "7-viewport-3d")
        # Each model is rendered into a small tile: at any turn, anywhere on the board, it has to fit inside it.
        spill = page.evaluate(FITS_TILE)
        self.assertEqual(spill, [], "a model would be cut off by the 3D tile")
        self.assertEqual(errors, [])
        page.close()

        # Every background and model request fails: solid page colours and code-drawn art, and the run still plays.
        page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/assets/v2/bg/*.jpg", lambda route: route.abort())
        page.route("**/assets/v2/models/*.glb", lambda route: route.abort())
        page.goto(self.url + "?seed=3&window=2&god=1")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        page.evaluate("window.__dotgevoV2.bgReady")
        page.evaluate("window.__dotgevoV2.modelsReady")
        self.assertEqual(page.evaluate("window.__dotgevoV2.bg()"), [])
        self.assertEqual(page.evaluate("window.__dotgevoV2.models()"), [])
        self.assertFalse(page.evaluate("window.__dotgevoV2.layerReady"))
        self.assertEqual(page.evaluate("window.__dotgevoV2.layer3d()")["ok"], False)
        page.keyboard.press("ArrowLeft")
        page.wait_for_function(f"{STATE}?.windowTime > 1.5")
        s = page.evaluate(STATE)
        self.assertEqual(s["mode"], "play")
        self.assertEqual(s["entities"].get("boss"), 1, s["entities"])
        self.shot(page, "8-viewport-no-assets")
        self.assertEqual(errors, [], "a missing asset is a warning, never an exception")
        page.close()

    def test_without_webgl_the_viewport_plays_in_code_drawn_art_and_logs_no_error(self):
        page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        errors, warnings = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: (errors if m.type == "error" else warnings).append(m.text)
                if m.type in ("error", "warning") else None)
        page.add_init_script(NO_WEBGL)
        page.goto(self.url + "?seed=3&window=2&god=1")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertFalse(page.evaluate("window.__dotgevoV2.layerReady"))
        self.assertEqual(page.evaluate("window.__dotgevoV2.models()"), ["boss", "gizmo"], "the models did load")
        layer = page.evaluate("window.__dotgevoV2.layer3d()")
        self.assertFalse(layer["ok"])
        self.assertEqual(layer["reason"], "WebGL2 is not available")
        page.keyboard.press("ArrowLeft")
        page.wait_for_function(f"{STATE}?.windowTime > 1.5")
        s = page.evaluate(STATE)
        self.assertEqual(s["mode"], "play")
        self.assertEqual(s["entities"].get("boss"), 1, s["entities"])
        self.shot(page, "9-viewport-no-webgl")
        self.assertEqual(errors, [], "a machine without WebGL is a normal case: one warning, no error")
        self.assertEqual(len([w for w in warnings if "3D layer is off" in w]), 1, warnings)
        page.close()

    def test_a_lost_run_shows_its_result_keeps_the_best_and_restarts_on_r(self):
        page, errors = self.open("?seed=5")
        page.keyboard.press("ArrowLeft")
        page.wait_for_function(f"{STATE}?.mode === 'play'")
        # one ink left, a cursor on top of the player: the run ends on the next step
        page.evaluate(
            "(() => { const g = window.__dotgevoV2.game; g.player.ink = 1; g.player.shield = 0; g.player.invuln = 0; g.score = 4321;"
            " g.spawn('caret', g.player.x, g.player.y); })()"
        )
        page.wait_for_function(f"{STATE}?.mode === 'result'")
        s = page.evaluate(STATE)
        self.assertFalse(s["won"])
        self.assertEqual(page.evaluate("window.__dotgevoV2.best()"), {"best": 4321, "newBest": True, "assisted": False})
        self.assertEqual(page.evaluate("localStorage.getItem('dotgevo_v2_best')"), "4321")
        page.wait_for_timeout(900)  # past the 0.6 s restart lock
        self.shot(page, "5-result-fail")
        page.keyboard.press("r")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertEqual(page.evaluate("window.__dotgevoV2.best()"), {"best": 4321, "newBest": False, "assisted": False})
        self.shot(page, "6-title-with-best")
        self.assertEqual(errors, [])
        page.close()


if __name__ == "__main__":
    main()
