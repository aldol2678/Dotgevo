"""v2.0 core in Chromium: boots, takes real key input, and the lasso bot tears through all three windows.

Bot play (god mode, clock at 4x for the full run), synthetic keys. Not a human feel or timing measurement.
Set V2_SHOTS=<dir> to save one screenshot per window.
"""
import json
import os
import shutil
import subprocess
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

    def test_the_same_seed_plays_the_same_run_in_node_and_in_this_browser(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node is not installed, so there is no second engine to compare with")
        out = subprocess.run([node, str(GAME / "tests" / "v2-run-digest.mjs")], capture_output=True, text=True, check=True)
        in_node = json.loads(out.stdout)
        page, errors = self.open("?seed=1")
        in_browser = page.evaluate("""async () => {
          const [{ digests }, balance] = await Promise.all([
            import('./tests/v2-run-digest.mjs'), fetch('./balance.json').then(r => r.json()),
          ]);
          return digests(balance.v2);
        }""")
        self.assertEqual(in_browser["dmath"], in_node["dmath"], "the trig itself differs between the engines")
        self.assertEqual(len(in_node["runs"]), 30)
        self.assertEqual(len(in_browser["runs"]), 30)
        for here, there in zip(in_browser["runs"], in_node["runs"]):
            self.assertEqual(here, there, "the same seed and bot played a different run in the browser")
        self.assertEqual(errors, [])
        page.close()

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

    def test_foldcut_viewport_with_and_without_webgl(self):
        # Deterministic integration fixture uses actual CoreGame loop resolution;
        # existing keyboard smoke still covers real input.
        for no_gl in (False, True):
            with self.subTest(no_webgl=no_gl):
                page = self.browser.new_page(viewport={"width": 1280, "height": 720})
                self.addCleanup(page.close)
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
                if no_gl:
                    page.add_init_script(NO_WEBGL)
                page.goto(self.url + "?seed=7&window=2&god=1&foldcut=1")
                page.wait_for_function(f"{STATE}?.mode === 'ready'")
                layer = page.evaluate("window.__dotgevoV2.layerReady")
                self.assertEqual(layer, not no_gl)
                page.evaluate("""() => {
                    const g=window.__dotgevoV2.game;
                    g.start(); g.entities=[]; g.timers.bossAt=Infinity;
                    const loopAt=(x,y)=>g._resolveLoop({loop:[
                      {x:x-80,y:y-80},{x:x+80,y:y-80},{x:x+80,y:y+80},{x:x-80,y:y+80},{x:x-80,y:y-80}],
                      area:25600,centroid:{x,y},closedBy:'snap'});
                    for(let i=0;i<3;i++)g.spawn('cube',450+i*10,300);
                    loopAt(460,300);const p=g.entities.find(e=>e.kind==='paste'&&!e.dead);
                    loopAt(p.x,p.y);const f=g.entities.find(e=>e.kind==='fold'&&!e.dead);
                    loopAt(f.x,f.y);
                }""")
                page.wait_for_function(f"{STATE}?.foldcut.walls[0]?.fold?.done === true")
                s = page.evaluate(STATE)
                self.assertEqual(s["foldcut"]["walls"][0]["hp"], 8)
                self.assertEqual(s["foldcut"]["walls"][0]["fold"]["angle"], 90)
                self.assertTrue(page.evaluate("window.__dotgevoV2.best().assisted"))
                page.wait_for_timeout(300)
                self.shot(page, f"10-fold-{'fallback' if no_gl else 'webgl'}")
                self.assertEqual(errors, [])
                page.close()

    def test_foldcut_combo_and_rub(self):
        page, errors = self.open("?seed=7&window=2&god=1&foldcut=1")
        self.addCleanup(page.close)
        result = page.evaluate("""() => {
          const g=window.__dotgevoV2.game;g.start();g.entities=[];g.timers.bossAt=Infinity;
          const mat=Array.from({length:3},()=>({kind:'cube'}));
          const make=(x,y,fold)=>{g.edit.collect(mat,'viewport');const w=g.edit.paste(x,y,g.player,g.arena);
            if(fold){g.edit.startFold(w.id,g.arena);g.edit.tick(g.edit.T.FOLD_S);}return w;};
          const b=g.spawn('boss',850,300,{hp:5,maxHp:5,hitCd:0,stun:0});g.boss=b;
          make(450,300,true);g.queueExtrude({x:450,y:300});g._updatePillars(g.WT.PILLAR_DELAY_S);
          const hp=b.hp;g.edit.tick(g.edit.T.PASTE_CD_S);make(500,300,false);
          g.hazards=[{type:'band',x1:400,y1:300,x2:600,y2:300,w:70,t:0,life:1}];
          g._updateHazards(1/60);
          return {hp,walls:g.edit.walls.length,combo:g.events.some(e=>e.type==='comboHit'),erase:g.events.some(e=>e.type==='wallErase')};
        }""")
        self.assertEqual(result, {"hp":3,"walls":0,"combo":True,"erase":True})
        page.wait_for_timeout(300)
        self.assertEqual(errors, [])
        page.close()

    def test_m5_keyboard_edit_flow(self):
        # Real keyboard input, controlled targets only. No _resolveLoop calls.
        page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        self.addCleanup(page.close)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.add_init_script(NO_WEBGL)
        page.goto(self.url + "?seed=7&window=2&god=1&foldcut=1")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        page.evaluate("""() => {
          const g=window.__dotgevoV2.game;g.start();g.entities=[];g.timers.bossAt=Infinity;g.buffs.freeze=999;
          for(let i=0;i<3;i++)g.spawn('cube',490+i*10,300);
        }""")
        def loop(x, y):
            h = 70
            page.evaluate("""([x,y,h]) => {const g=window.__dotgevoV2.game;
                g.player.x=x-h;g.player.y=y-h;g.trail.reset(g.player.x,g.player.y);}""", [x,y,h])
            for key, axis, op, edge in (
                ("d","x",">=",x+h),("s","y",">=",y+h),
                ("a","x","<=",x-h),("w","y","<=",y-h+5)):
                page.keyboard.down(key)
                try:
                    page.wait_for_function(f"{STATE}?.player.{axis} {op} {edge}", timeout=7000)
                finally:
                    page.keyboard.up(key)
        loop(500,300)
        page.wait_for_function(f"{STATE}?.foldcut.fragment?.kind === 'cube'")
        p = page.evaluate("window.__dotgevoV2.game.entities.find(e=>e.kind==='paste'&&!e.dead)")
        loop(p["x"],p["y"])
        page.wait_for_function(f"{STATE}?.foldcut.walls.length === 1")
        f = page.evaluate("window.__dotgevoV2.game.entities.find(e=>e.kind==='fold'&&!e.dead)")
        loop(f["x"],f["y"])
        page.wait_for_function(f"{STATE}?.foldcut.walls[0]?.fold?.done === true")
        self.assertEqual(page.evaluate(STATE)["foldcut"]["walls"][0]["hp"],8)
        self.assertEqual(errors,[])
        self.shot(page,"12-m5-keyboard-fold")
        # Controlled target fixture only; actual keyboard movement resolves EXTRUDE.
        page.evaluate("""() => {
          const g=window.__dotgevoV2.game;
          const b=g.spawn('boss',900,350,{hp:5,maxHp:5,hitCd:0,stun:999});
          g.boss=b; g.spawn('extrude',700,350);
        }""")
        e=page.evaluate("window.__dotgevoV2.game.entities.find(e=>e.kind==='extrude'&&!e.dead)")
        loop(e["x"],e["y"])
        page.wait_for_function("window.__dotgevoV2.log.some(e=>e.type==='foldExtrude')")
        page.wait_for_function("window.__dotgevoV2.log.some(e=>e.type==='comboHit')")
        self.assertEqual(errors,[])

    def test_m5_frame_samples(self):
        # Same controlled scene in both arms; software-rendered Chromium metrics, not GPU certification.
        for enabled in (False,True):
            with self.subTest(foldcut=enabled):
                page,errors=self.open("?seed=7&window=2&god=1"+("&foldcut=1" if enabled else ""))
                self.addCleanup(page.close)
                page.evaluate("window.__dotgevoV2.layerReady")
                page.evaluate("""() => {
                  const g=window.__dotgevoV2.game;g.start();g.entities=[];g.timers.bossAt=Infinity;g.buffs.freeze=999;
                  for(let i=0;i<80;i++)g.spawn('cube',200+(i%10)*82,150+Math.floor(i/10)*55);
                  if(g.edit){const m=Array.from({length:3},()=>({kind:'cube'}));
                    for(const x of [430,800]){g.edit.collect(m,'viewport');const w=g.edit.paste(x,350,g.player,g.arena);
                    g.edit.startFold(w.id,g.arena);g.edit.tick(g.edit.T.PASTE_CD_S);}
                  }
                }""")
                result=page.evaluate("""() => new Promise(resolve=>{
                  const a=[];let last=0;const step=t=>{if(last)a.push(t-last);last=t;
                    if(a.length<60)requestAnimationFrame(step);else{a.sort((x,y)=>x-y);
                      resolve({frames:a.length,p50:a[30],p95:a[56],max:a[59]});}};
                  requestAnimationFrame(step);
                })""")
                print(f"M5 frame sample foldcut={enabled}: {result}",flush=True)
                self.assertEqual(result["frames"],60)
                self.assertGreater(result["p50"],0)
                self.assertEqual(errors,[])
                page.close()

    def test_m6_free_fold_lab_pointer_and_angle(self):
        page = self.browser.new_page(viewport={"width": 1280, "height": 900})
        self.addCleanup(page.close)
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.on("console",lambda m:errors.append(m.text) if m.type=="error" else None)
        page.add_init_script(NO_WEBGL)
        page.goto(self.url+"free-fold.html")
        page.wait_for_function("window.__freeFoldLab && document.body.dataset.valid === 'true'")
        box=page.locator("#sheet").bounding_box()
        page.mouse.move(box["x"]+box["width"]*.05,box["y"]+box["height"]*.25)
        page.mouse.down()
        page.mouse.move(box["x"]+box["width"]*.95,box["y"]+box["height"]*.75,steps=12)
        page.mouse.up()
        state=page.evaluate("window.__freeFoldLab.state()")
        self.assertTrue(state["split"]["ok"])
        page.locator("#angle").fill("135")
        self.assertEqual(page.evaluate("window.__freeFoldLab.state().angle"),135)
        page.locator("#flip").click()
        self.assertEqual(page.evaluate("window.__freeFoldLab.state().side"),-1)
        page.locator("#apply").click()
        self.assertEqual(page.locator("body").get_attribute("data-committed"),"true")
        page.locator("#bx").fill(page.locator("#ax").input_value())
        page.locator("#by").fill(page.locator("#ay").input_value())
        self.assertTrue(page.locator("#apply").is_disabled())
        page.locator("#reset").click()
        self.assertTrue(page.locator("#apply").is_enabled())
        self.assertEqual(errors,[])
        self.shot(page,"13-m6-free-fold")

    def test_rc1_mobile_touch_and_cancel(self):
        # Real Chromium touch dispatch through CDP, emulated viewport, not physical Android.
        for width in (320,390,430):
            with self.subTest(width=width):
                ctx=self.browser.new_context(viewport={"width":width,"height":844},is_mobile=True,has_touch=True,device_scale_factor=2)
                self.addCleanup(ctx.close)
                page=ctx.new_page();errors=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("console",lambda m:errors.append(m.text) if m.type=="error" else None)
                page.add_init_script(NO_WEBGL)
                page.goto(self.url+"free-fold.html")
                page.wait_for_function("window.__freeFoldLab && document.body.dataset.valid === 'true'")
                page.locator("#sheet").scroll_into_view_if_needed()
                box=page.locator("#sheet").bounding_box()
                cdp=ctx.new_cdp_session(page)
                def touch(kind,x=None,y=None):
                    cdp.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":[] if x is None else [{"x":x,"y":y,"id":1}]})
                x1=box["x"]+box["width"]*.05;x2=box["x"]+box["width"]*.95
                y=box["y"]+box["height"]*.5
                touch("touchStart",x1,y)
                self.assertTrue(page.locator("#apply").is_disabled())
                for i in range(1,9):touch("touchMove",x1+(x2-x1)*i/8,y)
                touch("touchEnd")
                state=page.evaluate("window.__freeFoldLab.state()")
                self.assertTrue(state["split"]["ok"])
                self.assertLess(abs(state["split"]["axis"]["a"]["y"]-200),3)
                before=page.evaluate("[...document.querySelectorAll('.coords input')].map(e=>e.value)")
                touch("touchStart",x1,y-20);touch("touchMove",x2,y-20);touch("touchCancel")
                self.assertEqual(page.evaluate("[...document.querySelectorAll('.coords input')].map(e=>e.value)"),before)
                self.assertTrue(page.locator("#apply").is_enabled())
                page.locator("#angle").fill("160")
                page.locator("#flip").tap();page.locator("#apply").tap()
                self.assertEqual(page.locator("body").get_attribute("data-committed"),"true")
                self.assertEqual(page.evaluate("window.__freeFoldLab.state().angle"),160)
                self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"))
                self.assertTrue(page.evaluate("[...document.querySelectorAll('button,.coords input,header a')].every(e=>e.getBoundingClientRect().height>=44)"))
                self.assertEqual(errors,[])
                self.shot(page,f"14-rc1-mobile-{width}")
                ctx.close()

    def test_rc2_touch_combat_move_cancel_dash(self):
        for width in (320,390,430):
            with self.subTest(width=width):
                ctx=self.browser.new_context(viewport={"width":width,"height":844},is_mobile=True,has_touch=True)
                self.addCleanup(ctx.close)
                page=ctx.new_page(); errors=[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.add_init_script(NO_WEBGL)
                page.goto(self.url+"?seed=7&god=1&foldcut=1")
                page.wait_for_function(f"{STATE}?.mode === 'ready'")
                box=page.locator("#touch-stick").bounding_box()
                x=box["x"]+box["width"]/2; y=box["y"]+box["height"]/2
                cdp=ctx.new_cdp_session(page)
                def touch(kind,xx=None,yy=None):
                    cdp.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":[] if xx is None else [{"x":xx,"y":yy,"id":1}]})
                before=page.evaluate(STATE)["player"]["x"]
                touch("touchStart",x,y); touch("touchMove",x+40,y)
                page.wait_for_function(f"{STATE}?.player.x > {before+35}")
                touch("touchCancel"); page.wait_for_timeout(100)
                stopped=page.evaluate(STATE)["player"]["x"]
                page.wait_for_timeout(250)
                self.assertEqual(page.evaluate(STATE)["player"]["x"],stopped)
                page.locator("#touch-dash").tap()
                page.wait_for_function("window.__dotgevoV2.log.some(e=>e.type==='dash')")
                page.locator("#touch-pause").tap()
                page.wait_for_function("document.querySelector('#touch-pause').textContent === 'Resume' && document.querySelector('#touch-pause').getAttribute('aria-pressed') === 'true'")
                frozen=page.evaluate(STATE)["windowTime"]
                page.wait_for_timeout(300)
                self.assertEqual(page.evaluate(STATE)["windowTime"],frozen)
                page.locator("#touch-pause").tap()
                page.wait_for_function("document.querySelector('#touch-pause').textContent === 'Pause' && document.querySelector('#touch-pause').getAttribute('aria-pressed') === 'false'")
                page.wait_for_function(f"{STATE}?.windowTime > {frozen}")
                self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth+1"))
                self.assertTrue(page.evaluate("[...document.querySelectorAll('#touch-actions button')].every(e=>e.getBoundingClientRect().height>=44)"))
                self.assertEqual(errors,[])
                ctx.close()

    def test_a_lost_run_shows_its_result_keeps_the_best_and_restarts_on_r(self):
        page, errors = self.open("?seed=5")
        page.keyboard.press("ArrowLeft")
        page.wait_for_function(f"{STATE}?.mode === 'play'")
        # one ink left, a cursor on top of the player: the run ends on the next step
        page.evaluate(
            "(() => { const g = window.__dotgevoV2.game; g.player.ink = 1; g.player.invuln = 0; g.score = 4321;"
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
