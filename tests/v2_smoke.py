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


# Records every clip the page starts, so a test can say which sound a moment played (and that a mute played none).
PLAY_SPY = """window.played = [];
const play = HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play = function () { window.played.push(this.src.split('/').pop()); return play.call(this); };"""

# PAINT with one finish card, the player parked, and a fold of four corners round two pixels.
SQUARE_FOLD = """(card) => {
  const g = window.__dotgevoV2.game;
  window.__dotgevoV2.god(true);
  if (card && !g.picks.length) g.picks.push({ id: card, stage: 1 });
  g.entities = []; g.fold = null; g.foldTimer = 0;
  g.player.x = 540; g.player.y = 370;
  g.spawn('pixel', 530, 380); g.spawn('pixel', 550, 380);
  g._resolveLoop({loop:[{x:440,y:280},{x:640,y:280},{x:640,y:460},{x:440,y:460}], centroid:{x:540,y:370}, closedBy:'cross'});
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
        cls.server.server_close()

    def open(self, query=""):
        page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(self.url + query)
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        return page, errors

    def enter_boss_fixture(self, page):
        # These checks isolate the boss visuals from route traversal, which v2_route covers separately.
        page.wait_for_function(f"{STATE}?.mode === 'play' && {STATE}?.window === 'viewport'")
        page.evaluate("() => { const g = window.__dotgevoV2.game; if (g.route.at !== 'boss') g.route._go(g, 'boss'); }")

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

    def test_release_key_survives_warm_reload(self):
        page, errors = self.open("?seed=9")
        self.addCleanup(page.close)
        for _ in range(2):
            version = page.evaluate("window.__dotgevoV2.version")
            self.assertRegex(version, r"^[0-9a-f]{16}$")
            urls = page.evaluate("""() => performance.getEntriesByType('resource')
                .map(r => new URL(r.name))
                .filter(u => u.pathname.startsWith('/src/') || u.pathname === '/balance.json')
                .map(u => [u.pathname, u.searchParams.get('v')])""")
            assets = {path for path, key in urls}
            self.assertTrue({'/src/v2/main.js', '/src/v2/core.js', '/src/v2/windows.js', '/balance.json'} <= assets)
            self.assertEqual({key for path, key in urls}, {version})
            page.reload()
            page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertEqual(errors, [])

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

    def test_first_trail_projectile_nicks_then_second_cuts(self):
        page, errors = self.open("?seed=3&window=1")
        self.addCleanup(page.close)
        page.evaluate("""() => {
            const g = window.__dotgevoV2.game;
            g.start();
            g.entities = [];
            for (const k of Object.keys(g.timers)) g.timers[k] = Infinity;
            g.player.x = 690; g.player.y = 360;
            g.trail.reset(390, 360);
            for (let x = 402; x <= 690; x += 12) g.trail.update(1/60, x, 360);
            g.spawn('paint', 533, 360, { vx: 0, vy: 0 });
            g._contacts();
        }""")
        page.wait_for_function("window.__dotgevoV2.log.some(e => e.type === 'trailNick')")
        self.assertEqual(page.evaluate(f"{STATE}.stats.trailCuts"), 0)
        self.assertGreater(page.evaluate(f"{STATE}.trailPoints"), 20)
        self.shot(page, "trail-b-first-shot")
        page.wait_for_function("window.__dotgevoV2.game.time >= window.__dotgevoV2.game.trail.guardUntil")
        page.evaluate("""() => {
            const g = window.__dotgevoV2.game;
            g.spawn('paint', 533, 360, { vx: 0, vy: 0 });
            g._contacts();
        }""")
        page.wait_for_function("window.__dotgevoV2.log.some(e => e.type === 'trailCut')")
        self.assertEqual(page.evaluate(f"{STATE}.stats.trailCuts"), 1)
        self.assertLess(page.evaluate(f"{STATE}.trailPoints"), 20)
        self.assertEqual(errors, [])

    def test_fold_preview_matches_first_wall_and_disappears_on_cooldown(self):
        page, errors = self.open("?seed=7&window=1")
        self.addCleanup(page.close)
        page.evaluate("""() => {
          const g = window.__dotgevoV2.game;
          window.labels = new Set();
          const ctx = document.getElementById("game-canvas").getContext("2d");
          const fill = ctx.fillText.bind(ctx);
          ctx.fillText = (text,...args) => { labels.add(text); fill(text,...args); };
          g.start();
          g.entities = [];
          g.buffs.freeze = 6;
          g.spawn('pixel', 600, 360);
          g.player.x = 480; g.player.y = 480;
          g.trail.reset(480,480);
        }""")
        page.wait_for_function("labels.has('Try 4 corners around a foe → Wall')")
        page.evaluate("""() => {
          const g = window.__dotgevoV2.game;
          for (let y=465; y>=240; y-=15) g.trail.update(0,480,y);
          for (let x=495; x<=720; x+=15) g.trail.update(0,x,240);
          for (let y=255; y<=480; y+=15) g.trail.update(0,720,y);
          g.player.x = 720;
        }""")
        page.wait_for_function("labels.has('4 corners → Wall')", timeout=4000)
        self.shot(page, "fold-preview")
        page.keyboard.down("a")
        page.wait_for_function("labels.has('Wall blocks shots and pushes foes')", timeout=4000)
        page.keyboard.up("a")
        self.assertEqual(page.evaluate(STATE)["fold"], "square")
        page.evaluate("labels.clear()")
        page.wait_for_function("labels.has('Bulwark')")
        self.assertFalse(page.evaluate("labels.has('4 corners → Wall')"))
        self.shot(page, "first-wall")
        self.assertEqual(errors, [])

    def test_viewport_dodge_and_followup_cues(self):
        page, errors = self.open("?seed=3&window=2")
        self.addCleanup(page.close)
        page.evaluate("""() => {
          const g = window.__dotgevoV2.game;
          const ctx = document.getElementById('game-canvas').getContext('2d');
          const fill = ctx.fillText.bind(ctx);
          window.cues = new Map();
          ctx.fillText = (text,x,y,...rest) => { cues.set(text,y); fill(text,x,y,...rest); };
          g.start();
          g.entities = [];
          g.timers.bossAt = Infinity;
          g.boss = g.spawn('boss',640,220,{ hp:4, maxHp:6, stun:0, attackIn:20 });
          g.spawn('extrude',420,450);
          g.spawn('gizmo',480,450);
          g.damageBoss(1,'lasso');
        }""")
        page.wait_for_function("cues.has('XYZ · Loop to stop a dodge') && window.__dotgevoV2.game.boss.stun === 0")
        gap = page.evaluate("Math.abs(cues.get('XYZ · Loop to stop a dodge') - cues.get('loop it: raise a pillar'))")
        self.assertGreaterEqual(gap, 19)
        page.evaluate("""() => {
          const g = window.__dotgevoV2.game;
          g._resolveLoop({loop:[{x:375,y:400},{x:465,y:400},{x:465,y:500},{x:375,y:500}],
                          centroid:{x:420,y:450},closedBy:'cross'});
        }""")
        page.wait_for_function("cues.has('DODGING · Loop XYZ to interrupt')", timeout=4000)
        self.shot(page, "evade")
        page.wait_for_function("cues.has('OPEN · Next pillar will track')", timeout=4000)
        self.assertEqual(page.evaluate(STATE)["boss"]["hp"], 3)
        self.assertEqual(errors, [])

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
        # The offer pool can grow. Select Gold by identity, not by its old middle position.
        offer = page.evaluate(STATE)["offer"]
        self.assertIn("double_stroke", offer)
        gold = offer.index("double_stroke")
        if gold != 1:
            page.keyboard.press("ArrowLeft" if gold == 0 else "ArrowRight")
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

    def fold_page(self, query="?seed=7&window=1", init=None, **context):
        ctx = self.browser.new_context(viewport={"width": 1280, "height": 720}, **context)
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.add_init_script(PLAY_SPY)
        if init:
            page.add_init_script(init)
        page.goto(self.url + query)
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        page.evaluate("window.__dotgevoV2.foldReady")
        page.keyboard.press("d")
        return page, errors

    def test_fold_studio_assets_cues_mute_and_restart(self):
        page, errors = self.fold_page()
        page.wait_for_function("window.__dotgevoV2.foldArt().length === 14")
        # The proposed allies are off by default, so only the crane and the stairs are fetched.
        self.assertFalse(page.evaluate(STATE)["allies"])
        self.assertEqual(page.evaluate("window.__dotgevoV2.layer3d().props"), ["crane", "stairs"])
        self.assertEqual(page.evaluate("window.__dotgevoV2.foldModels()"), ["crane", "stairs"])
        self.assertEqual(page.evaluate("window.__dotgevoV2.layer3d().kinds"), ["boss", "gizmo"])

        # Gold wall: the wall cue at its pulse, and shots that really went back play reflect, never block with it.
        page.evaluate(SQUARE_FOLD, "double_stroke")
        page.evaluate("""() => { const g = window.__dotgevoV2.game;
            g.spawn('pixel', 620, 370); for (let i = 0; i < 2; i++) g.spawn('paint', 575, 370); }""")
        page.wait_for_function("window.__dotgevoV2.log.some(e => e.type === 'pulse')")
        played = page.evaluate("window.played")
        self.assertIn("bulwark.mp3", played)
        self.assertEqual((played.count("reflect.mp3"), played.count("block.mp3")), (1, 0), played)
        self.assertNotIn("sfx-13-land.mp3", played, "the boss landing stays the boss's")
        self.assertNotIn("sfx-15-tear.mp3", played, "the tear stays the window's")
        self.shot(page, "8-fold-wall-gold")
        # It runs its course: one unfold, and a crease is left on the page.
        page.wait_for_function(f"{STATE}.fold === null", timeout=8000)
        page.wait_for_function("window.played.includes('unfold.mp3')")
        self.assertIn("trace", page.evaluate("window.__dotgevoV2.foldFx().live"))

        # Muted: the next fold plays nothing at all.
        page.keyboard.press("m")
        self.assertTrue(page.evaluate("window.__dotgevoV2.audio.muted"))
        page.evaluate("window.played.length = 0")
        page.evaluate(SQUARE_FOLD, None)
        page.wait_for_function("window.__dotgevoV2.log.filter(e => e.type === 'pulse').length === 2")
        self.assertEqual(page.evaluate("window.played"), [])
        page.keyboard.press("m")

        # Paused: the fold and its effects hold still.
        page.keyboard.press("p")
        held = page.evaluate(f"[{STATE}.foldCooldown, window.__dotgevoV2.foldFx().live.length]")
        page.wait_for_timeout(300)
        self.assertEqual(page.evaluate(f"[{STATE}.foldCooldown, window.__dotgevoV2.foldFx().live.length]"), held)
        page.keyboard.press("p")

        # Restarted mid-fold: gone with its effects, and no goodbye sound.
        self.assertEqual(page.evaluate(STATE)["fold"], "square")
        page.evaluate("window.played.length = 0; window.__dotgevoV2.restart()")
        page.wait_for_timeout(400)
        s = page.evaluate(STATE)
        self.assertEqual((s["fold"], s["ally"], s["allyUse"]["shapes"]), (None, None, []))
        self.assertEqual(page.evaluate("window.__dotgevoV2.foldFx().live"), [])
        self.assertNotIn("unfold.mp3", page.evaluate("window.played"))
        self.assertEqual(errors, [])

    def carry_dragon(self, page):
        """The best PAINT loop (three foes, all three shapes folded) comes back in VIEWPORT with the dragon."""
        page.evaluate("""() => { const g = window.__dotgevoV2.game; window.__dotgevoV2.god(true);
            g.entities = []; g.player.x = 540; g.player.y = 370; g.allyUse.shapes = ['square', 'poly'];
            for (const x of [520, 540, 560]) g.spawn('pixel', x, 400);
            g._resolveLoop({loop:[{x:480,y:260},{x:640,y:470},{x:330,y:470}], centroid:{x:540,y:400}, closedBy:'cross'});
            g._beginRip({x:540,y:370}); }""")
        page.wait_for_function(f"{STATE}.mode === 'augment'")
        page.wait_for_timeout(500)
        page.keyboard.press("Space")
        page.wait_for_function(f"{STATE}.stats.folds === 2")
        s = page.evaluate(STATE)
        self.assertEqual((s["window"], s["fold"], s["ally"]), ("viewport", "triangle", "dragon" if s["allies"] else None))
        self.assertEqual(page.evaluate("window.__dotgevoV2.foldFx().seen.rise"), 1)

    def test_default_run_keeps_the_rise_without_the_proposed_allies(self):
        # Same loop, same unlocks met, allies off (the default): the planes come back and stand up, nothing joins.
        page, errors = self.fold_page()
        ink = page.evaluate(STATE)["ink"]
        self.carry_dragon(page)
        self.enter_boss_fixture(page)
        page.wait_for_function(f"{STATE}.boss !== null")
        page.wait_for_function("window.__dotgevoV2.layer3d().propFrames.stairs > 5")
        page.wait_for_function(f"{STATE}.fold === null", timeout=8000)
        s = page.evaluate(STATE)
        self.assertEqual((s["stats"]["allies"], s["stats"]["allyHealed"], s["boss"]["hp"]), (0, 0, 6))
        self.assertLessEqual(s["ink"], ink + 10, "only the window crossing healed")
        self.assertEqual(errors, [])

    def test_fold_models_wait_for_a_working_3d_layer_and_for_paint(self):
        def watch(init=None, query="?seed=7"):
            ctx = self.browser.new_context(viewport={"width": 1280, "height": 720})
            self.addCleanup(ctx.close)
            page = ctx.new_page()
            got = []
            page.on("request", lambda r: got.append(r.url.split("/")[-1]) if "/fold/mesh/" in r.url else None)
            if init:
                page.add_init_script(init)
            page.goto(self.url + query)
            page.wait_for_function(f"{STATE}?.mode === 'ready'")
            page.evaluate("window.__dotgevoV2.layerReady")
            return page, got

        # No WebGL: not one companion model is requested, at the title or after reaching PAINT and VIEWPORT.
        page, got = watch(NO_WEBGL)
        page.keyboard.press("d")
        page.evaluate("window.__dotgevoV2.setWindow(1)")
        page.wait_for_function("window.__dotgevoV2.foldReady !== null")
        self.assertFalse(page.evaluate("window.__dotgevoV2.foldReady"))
        page.evaluate("window.__dotgevoV2.setWindow(2)")
        page.wait_for_timeout(400)
        self.assertEqual(got, [])

        # WebGL works: still nothing at the title or in TXT. Reaching PAINT starts the download, ahead of VIEWPORT.
        page, got = watch()
        page.wait_for_timeout(400)
        page.keyboard.press("d")
        page.wait_for_timeout(300)
        self.assertEqual(got, [])
        self.assertIsNone(page.evaluate("window.__dotgevoV2.foldReady"))
        page.evaluate("window.__dotgevoV2.setWindow(1)")
        page.wait_for_function("window.__dotgevoV2.foldReady !== null")
        self.assertTrue(page.evaluate("window.__dotgevoV2.foldReady"))
        self.assertEqual(sorted(got), ["crane.glb", "index.json", "stairs.glb"])

        # The window change does not wait for a slow download: VIEWPORT plays on the WebP until the model lands.
        ctx = self.browser.new_context(viewport={"width": 1280, "height": 720})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        held = []
        page.route("**/fold/mesh/*.glb", lambda route: held.append(route))
        page.goto(self.url + "?seed=7&window=1")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        page.keyboard.press("d")
        self.carry_dragon(page)
        page.wait_for_function("window.__dotgevoV2.log.some(e => e.type === 'pulse')")
        self.assertEqual(page.evaluate("window.__dotgevoV2.layer3d().props"), [])
        self.assertEqual(len(held), 2)
        for route in held:
            route.continue_()
        self.assertTrue(page.evaluate("window.__dotgevoV2.foldReady"))
        self.assertEqual(page.evaluate("window.__dotgevoV2.layer3d().props"), ["crane", "stairs"])
        self.assertEqual(errors, [])

    def test_a_failed_companion_stamp_falls_back_and_the_boss_still_draws(self):
        # Review (Ion): make the 2D stamp of a companion throw, in VIEWPORT with the boss in.
        page, errors = self.fold_page("?seed=7&window=1&allies=1")
        self.carry_dragon(page)
        self.enter_boss_fixture(page)
        page.wait_for_function("window.__dotgevoV2.layer3d().propFrames.dragon > 5")
        page.wait_for_function(f"{STATE}.entities.boss === 1")
        page.evaluate("""() => {
            const real = CanvasRenderingContext2D.prototype.drawImage;
            window.depth = 0;
            for (const [name, step] of [['save', 1], ['restore', -1]]) {
                const fn = CanvasRenderingContext2D.prototype[name];
                CanvasRenderingContext2D.prototype[name] = function () { if (this.canvas.id === 'game-canvas') window.depth += step; return fn.call(this); };
            }
            // Only a companion's stamp fails: the flag is up while drawProp runs, and it fails once.
            const layer = window.__dotgevoV2.renderer.layer3d, drawProp = layer.drawProp;
            layer.drawProp = function (...args) {
                window.inProp = true;
                try { return drawProp.apply(this, args); } finally { window.inProp = false; }
            };
            CanvasRenderingContext2D.prototype.drawImage = function (src, ...rest) {
                if (window.failStamp && window.inProp) {
                    window.failStamp = false;
                    throw new Error('stamp refused');
                }
                return real.call(this, src, ...rest);
            };
            window.__dotgevoV2.game.fold.age = 0; // keep the dragon on the board for this check
            const frames = window.__dotgevoV2.layer3d().frames.boss;
            window.failStamp = true;
            window.bossAtFail = frames;
        }""")
        page.wait_for_function("window.failStamp === false")
        page.wait_for_function("window.__dotgevoV2.layer3d().frames.boss > window.bossAtFail + 5")
        layer = page.evaluate("window.__dotgevoV2.layer3d()")
        self.assertTrue(layer["ok"], "the boss and gizmo keep their 3D")
        self.assertEqual((layer["props"], layer["propsOff"]), ([], "stamp refused"))
        # Frames end where they began: the canvas state stack did not grow by the failed stamp.
        depths = page.evaluate("""() => new Promise(done => { const seen = [];
            const tick = () => { seen.push(window.depth); seen.length < 5 ? requestAnimationFrame(tick) : done(seen); };
            requestAnimationFrame(tick); })""")
        self.assertEqual(len(set(depths)), 1, depths)
        self.assertEqual(page.evaluate(STATE)["ally"], "dragon")
        self.shot(page, "12-after-failed-stamp")
        self.assertEqual(errors, [])

    def test_best_paint_companion_stands_up_in_viewport(self):
        page, errors = self.fold_page("?seed=7&window=1&allies=1")
        self.assertEqual(page.evaluate("window.__dotgevoV2.layer3d().props"), ["butterfly", "crane", "dragon", "fox", "stairs"])
        self.carry_dragon(page)
        page.wait_for_timeout(450)
        self.shot(page, "9-rise-dragon")
        page.wait_for_function("window.__dotgevoV2.layer3d().propFrames.dragon > 20")
        layer = page.evaluate("window.__dotgevoV2.layer3d()")
        self.assertTrue(layer["ok"], layer)
        self.assertGreater(layer["propFrames"]["stairs"], 5, "the paper stairs carried it up")
        page.wait_for_function("window.__dotgevoV2.foldFx().rise === null")
        self.assertEqual(errors, [])

    def test_fold_companions_without_webgl_and_with_reduced_motion(self):
        # No WebGL: the same run, the companion drawn from its WebP.
        page, errors = self.fold_page("?seed=7&window=1&allies=1", init=NO_WEBGL)
        self.assertFalse(page.evaluate("window.__dotgevoV2.foldReady"))
        self.carry_dragon(page)
        page.wait_for_timeout(700)
        self.shot(page, "10-rise-no-webgl")
        layer = page.evaluate("window.__dotgevoV2.layer3d()")
        self.assertEqual((layer["ok"], layer["props"]), (False, []))
        self.assertIn("dragon", page.evaluate("window.__dotgevoV2.foldArt()"))
        self.assertEqual(errors, [])

        # Reduced motion: the companion is simply there, nothing rises, and the fold still works.
        page, errors = self.fold_page("?seed=7&window=1&allies=1", reduced_motion="reduce")
        self.carry_dragon(page)
        self.assertIsNone(page.evaluate("window.__dotgevoV2.foldFx().rise"))
        page.wait_for_function("window.__dotgevoV2.log.some(e => e.type === 'pulse')")
        self.shot(page, "11-fold-reduced-motion")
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
        self.assertIsNone(page.evaluate("localStorage.getItem('dotgevo_v2_route_best')"))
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
        page.wait_for_function(f"{STATE}.mode === 'map'")
        page.wait_for_timeout(450)  # a separate input is required after the map opens
        page.keyboard.press("ArrowDown")
        page.keyboard.press("Enter")  # Repair Desk crosses into VIEWPORT without a second PAINT loop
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
        page.wait_for_function(f"{STATE}?.mode === 'play'")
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
        self.enter_boss_fixture(page)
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
        self.enter_boss_fixture(page)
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
        self.enter_boss_fixture(page)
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
        self.assertEqual(page.evaluate("localStorage.getItem('dotgevo_v2_route_best')"), "4321")
        page.wait_for_timeout(900)  # past the 0.6 s restart lock
        self.shot(page, "5-result-fail")
        page.keyboard.press("r")
        page.wait_for_function(f"{STATE}?.mode === 'play'")
        self.assertEqual(page.evaluate("window.__dotgevoV2.best()"), {"best": 4321, "newBest": False, "assisted": False})
        for key, mode in [("Enter", "play"), ("Escape", "ready")]:
            page.evaluate("window.__dotgevoV2.game._finish(false)")
            page.wait_for_function("window.__dotgevoV2.game.restartLock <= 0")
            page.keyboard.press(key)
            page.wait_for_function(f"{STATE}?.mode === '{mode}'")
        self.shot(page, "6-title-with-best")
        self.assertEqual(errors, [])
        page.close()


    def chip(self, page, index):
        """Where on the page the title's difficulty chip `index` is (the canvas may be scaled)."""
        return page.evaluate(
            """async (i) => {
              const { CHIP } = await import('./src/v2/studio.js');
              const c = document.querySelector('canvas'), r = c.getBoundingClientRect();
              const x = CHIP.x + i * (CHIP.w + CHIP.gap) + CHIP.w / 2, y = CHIP.y + CHIP.h / 2;
              return [r.left + x * r.width / c.width, r.top + y * r.height / c.height];
            }""",
            index,
        )

    def test_difficulty_is_chosen_on_the_title_shown_there_and_kept_for_the_next_visit(self):
        page, errors = self.open("?seed=3")
        self.assertEqual(page.evaluate(STATE)["difficulty"], "normal", "a first visit plays Normal")
        self.assertIsNone(page.evaluate("localStorage.getItem('dotgevo_v2_route_difficulty')"))
        page.keyboard.press("3")
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["difficulty"]), ("ready", "hard"), "choosing a level does not start the run")
        self.assertEqual(page.evaluate("localStorage.getItem('dotgevo_v2_route_difficulty')"), "hard")
        self.shot(page, "7-title-hard")
        page.mouse.click(*self.chip(page, 0))
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["difficulty"]), ("ready", "easy"), "a click on a chip chooses, and only chooses")
        self.assertEqual(page.evaluate("window.__dotgevoV2.game.trail.o.life"), 4.5)
        page.wait_for_function("document.querySelector('canvas').dataset.difficulty === 'easy'")
        self.shot(page, "7-title-easy")
        page.reload()
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertEqual(page.evaluate(STATE)["difficulty"], "easy", "the level chosen last time")
        # a link can name the level for one visit without changing the stored choice
        page.goto(self.url + "?seed=3&difficulty=hard")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertEqual(page.evaluate(STATE)["difficulty"], "hard")
        self.assertEqual(page.evaluate("localStorage.getItem('dotgevo_v2_route_difficulty')"), "easy")
        # once the run is on, the level stays: keys, the QA call and a click where the chips were do nothing
        page.keyboard.down("d")
        page.wait_for_function(f"{STATE}?.mode === 'play'")
        page.keyboard.up("d")
        page.keyboard.press("1")
        page.mouse.click(*self.chip(page, 1))
        self.assertEqual(page.evaluate("window.__dotgevoV2.difficulty('normal')"), "hard")
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["difficulty"]), ("play", "hard"))
        self.assertEqual(page.evaluate("localStorage.getItem('dotgevo_v2_route_difficulty')"), "easy")
        self.assertEqual(errors, [])
        page.close()

    def test_a_best_saved_before_levels_is_the_normal_best_and_each_level_keeps_its_own(self):
        page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        self.addCleanup(page.close)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        # what v2.2.2 left in a returning player's browser: one best and no level (it kept no stamps)
        page.add_init_script(
            "if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');"
            " localStorage.setItem('dotgevo_v2_route_best', '5000'); }"
        )
        page.goto(self.url + "?seed=5")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        api = "window.__dotgevoV2"
        self.assertEqual(page.evaluate(STATE)["difficulty"], "normal")
        self.assertEqual(page.evaluate(f"{api}.best()"), {"best": 5000, "newBest": False, "assisted": False})
        self.assertEqual(page.evaluate(f"{api}.records().stamps.kept"), [])
        page.evaluate("localStorage.setItem('dotgevo_v2_route_stamps', JSON.stringify(['bigLoop']))")  # a Normal stamp
        page.keyboard.press("3")
        self.assertEqual(page.evaluate(f"{api}.best()")["best"], 0, "Hard starts with no record of its own")
        self.assertEqual(page.evaluate(f"{api}.records().stamps.kept"), [])
        page.keyboard.press("ArrowLeft")
        page.wait_for_function(f"{STATE}?.mode === 'play'")
        page.evaluate(
            "(() => { const g = window.__dotgevoV2.game; g.player.ink = 1; g.player.shield = 0; g.player.invuln = 0; g.score = 4321;"
            " g.spawn('caret', g.player.x, g.player.y); })()"
        )
        page.wait_for_function(f"{STATE}?.mode === 'result'")
        self.assertEqual(page.evaluate(f"{api}.best()"), {"best": 4321, "newBest": True, "assisted": False})
        self.assertEqual(page.evaluate("localStorage.getItem('dotgevo_v2_route_best_hard')"), "4321")
        self.assertEqual(page.evaluate("localStorage.getItem('dotgevo_v2_route_best')"), "5000", "the Normal best is untouched")
        self.assertIsNone(page.evaluate("localStorage.getItem('dotgevo_v2_route_best_easy')"))
        page.wait_for_timeout(900)
        self.shot(page, "8-result-hard")  # the bar reads "Difficulty  HARD"
        page.keyboard.press("Escape")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertEqual(page.evaluate(STATE)["difficulty"], "hard", "back on the title with the level just played")
        self.assertEqual(page.evaluate(f"{api}.best()")["best"], 4321)
        page.keyboard.press("2")
        self.assertEqual(page.evaluate(f"{api}.best()")["best"], 5000)
        self.assertEqual(
            page.evaluate(f"{api}.records().all"),
            {"easy": {"best": 0, "stamps": []}, "normal": {"best": 5000, "stamps": ["bigLoop"]}, "hard": {"best": 4321, "stamps": []}},
        )
        self.assertEqual(errors, [])

    def test_easy_and_hard_paint_runs_and_the_tool_combo_notice(self):
        for level in ("easy", "hard"):
            page, errors = self.open(f"?seed=6&window=1&difficulty={level}&toolcombo=1")
            page.evaluate("window.__dotgevoV2.god(true)")
            page.keyboard.press("ArrowRight")
            page.wait_for_function(f"{STATE}?.mode === 'play' && {STATE}.window === 'paint'")
            s = page.evaluate(STATE)
            self.assertEqual(s["difficulty"], level)
            flankers = page.evaluate("window.__dotgevoV2.game.entities.filter(e => e.kind === 'pixel' && e.flank).length")
            hints = page.evaluate("window.__dotgevoV2.game.T.GUIDE")
            if level == "hard":
                self.assertGreater(flankers, 0, "some of the opening pixels come round the side")
                self.assertEqual(hints, {"TOOL_HINTS_REPEAT": False, "TOOL_POINTER": False, "TOOL_NOTICE": False})
            else:
                self.assertEqual(flankers, 0)
                self.assertEqual(hints, {"TOOL_HINTS_REPEAT": True, "TOOL_POINTER": True, "TOOL_NOTICE": True})
            page.wait_for_timeout(600)
            self.shot(page, f"9-paint-{level}")
            # four pixels and an Eraser in one loop: the Eraser lasts 1.8x as long and the loop adds 2 TEAR
            page.evaluate(
                """(() => { const g = window.__dotgevoV2.game; g.entities = []; g.player.x = 300; g.player.y = 600;
                  for (let i = 0; i < 4; i++) g.spawn('pixel', 500 + i * 12, 350);
                  g.spawn('tool_eraser', 540, 380);
                  g._resolveLoop({loop:[{x:440,y:280},{x:640,y:280},{x:640,y:460},{x:440,y:460}], centroid:{x:540,y:370}, closedBy:'cross'}); })()"""
            )
            s = page.evaluate(STATE)
            self.assertEqual(s["stats"]["toolCombos"], 1)
            self.assertEqual(s["tearSources"]["tool"], 2)
            self.assertGreater(s["buffs"]["eraser"], 10)
            page.wait_for_timeout(400)
            self.shot(page, f"9-tool-combo-{level}")
            page.evaluate("window.__dotgevoV2.speed(4); window.__dotgevoV2.bot(true)")
            page.wait_for_function(f"{STATE}?.window === 'viewport' || {STATE}?.mode === 'result'", timeout=90000)
            self.assertEqual(page.evaluate(STATE)["window"], "viewport", "the bot tears PAINT on this level")
            self.assertEqual(errors, [])
            page.close()

    def test_paint_combo_is_off_without_qa_and_override_cannot_save_records(self):
        for query, forced, expected in (("", None, 0), ("&toolcombo=1", True, 1), ("&toolcombo=0", False, 0)):
            page, errors = self.open("?seed=6" + query)
            self.assertEqual(page.evaluate("window.__dotgevoV2.game.opts.toolCombo"), forced)
            self.assertEqual(page.evaluate("window.__dotgevoV2.best()")["assisted"], forced is not None)
            page.keyboard.press("ArrowRight")
            page.wait_for_function(f"{STATE}?.mode === 'play'")
            page.evaluate(
                """(() => { const v = window.__dotgevoV2; v.setWindow(1); const g = v.game; g.entities = [];
                  for (let i = 0; i < 4; i++) g.spawn('pixel', 500 + i * 12, 350);
                  g.spawn('tool_eraser', 540, 380);
                  g._resolveLoop({loop:[{x:440,y:280},{x:640,y:280},{x:640,y:460},{x:440,y:460}],
                    centroid:{x:540,y:370}, closedBy:'cross'}); })()"""
            )
            s = page.evaluate(STATE)
            self.assertEqual(s["stats"]["toolCombos"], expected)
            self.assertEqual(s["tearSources"]["tool"], expected * 2)
            self.assertEqual(errors, [])
            page.close()

    def test_the_tool_combo_can_be_switched_off_for_a_qa_run_that_is_not_recorded(self):
        page, errors = self.open("?seed=6&window=1&toolcombo=0")
        self.assertTrue(page.evaluate("window.__dotgevoV2.best()")["assisted"])
        page.keyboard.press("ArrowRight")
        page.wait_for_function(f"{STATE}?.mode === 'play'")
        page.evaluate(
            """(() => { const g = window.__dotgevoV2.game; g.entities = [];
              for (let i = 0; i < 4; i++) g.spawn('pixel', 500 + i * 12, 350);
              g.spawn('tool_eraser', 540, 380);
              g._resolveLoop({loop:[{x:440,y:280},{x:640,y:280},{x:640,y:460},{x:440,y:460}], centroid:{x:540,y:370}, closedBy:'cross'}); })()"""
        )
        s = page.evaluate(STATE)
        self.assertEqual(s["stats"]["toolCombos"], 0)
        self.assertEqual(s["tearSources"]["tool"], 0)
        self.assertLessEqual(s["buffs"]["eraser"], 6)
        self.assertEqual(errors, [])
        page.close()

    def test_an_older_cached_balance_file_plays_every_level_as_normal_without_errors(self):
        """A refresh can pair the new scripts with a balance.json the browser cached before this patch."""
        def older(route):
            reply = route.fetch()
            data = reply.json()
            for key in ("DIFFICULTY", "GUIDE"):
                data["v2"].pop(key)
            data["v2"]["PAINT"].pop("TOOL_COMBO")
            route.fulfill(response=reply, json=data)

        page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        self.addCleanup(page.close)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.route("**/balance.json*", older)
        page.goto(self.url + "?seed=6&window=1&difficulty=hard")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertEqual(page.evaluate("'DIFFICULTY' in window.__dotgevoV2.game.base"), False, "the old file is what loaded")
        self.shot(page, "10-title-old-balance")
        page.keyboard.press("1")
        self.assertEqual(page.evaluate(STATE)["difficulty"], "easy", "the level can still be chosen")
        self.assertEqual(page.evaluate("window.__dotgevoV2.game.trail.o.life"), 3.5, "and plays with the Normal numbers")
        page.keyboard.press("3")
        page.evaluate("window.__dotgevoV2.god(true)")
        page.keyboard.press("ArrowRight")
        page.wait_for_function(f"{STATE}?.mode === 'play'")
        self.assertEqual(page.evaluate("window.__dotgevoV2.game.entities.filter(e => e.flank).length"), 0)
        page.evaluate(
            """(() => { const g = window.__dotgevoV2.game; g.entities = [];
              for (let i = 0; i < 4; i++) g.spawn('pixel', 500 + i * 12, 350);
              g.spawn('layer_lock', 540, 380);
              g._resolveLoop({loop:[{x:440,y:280},{x:640,y:280},{x:640,y:460},{x:440,y:460}], centroid:{x:540,y:370}, closedBy:'cross'}); })()"""
        )
        s = page.evaluate(STATE)
        self.assertEqual((s["stats"]["toolCombos"], s["buffs"]["freeze"] <= 3), (0, True))
        page.evaluate("window.__dotgevoV2.speed(4); window.__dotgevoV2.bot(true)")
        page.wait_for_function(f"{STATE}?.window === 'viewport' || {STATE}?.mode === 'result'", timeout=90000)
        self.assertEqual(page.evaluate(STATE)["window"], "viewport")
        self.assertEqual(errors, [])


if __name__ == "__main__":
    main()
