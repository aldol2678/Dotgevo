"""Check embedded input, silent fallback play, and WebGL resources across ten restarts."""
import os
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import expect, sync_playwright

from gameplay_smoke import GAME, STATE, QuietHandler


class ReleaseRuntime(TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(GAME)))
        Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.url = f"http://127.0.0.1:{self.server.server_port}/v1.html"
        self.playwright = sync_playwright().start()
        self.addCleanup(self.playwright.stop)

    def page(self, args):
        browser = self.playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=args)
        self.addCleanup(browser.close)
        page = browser.new_page(viewport={"width": 900, "height": 640})
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        self.addCleanup(self.assertEqual, errors, [])
        return page

    def test_cross_origin_frame_without_webgl(self):
        page = self.page(["--disable-webgl"])
        iframe_page = (
            f'<iframe title="Game" sandbox="allow-scripts allow-same-origin" '
            f'src="{self.url}?qa&amp;augments=off" width="860" height="575"></iframe>'
        ).encode()

        class EmbedHost(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Type", "text/html")
                self.end_headers()
                self.wfile.write(iframe_page)

            def log_message(self, *args):
                pass

        host = ThreadingHTTPServer(("127.0.0.1", 0), EmbedHost)
        self.addCleanup(host.server_close)
        self.addCleanup(host.shutdown)
        Thread(target=host.serve_forever, daemon=True).start()
        page.goto(f"http://127.0.0.1:{host.server_port}/")
        frame = page.frame_locator("iframe")
        expect(frame.locator("#game-canvas")).to_be_visible()
        game = next(f for f in page.frames if f.url.startswith(self.url))
        game.wait_for_function(f"{STATE}?.mode === 'ready'")
        frame.locator("#game-canvas").click()
        game.wait_for_function(f"{STATE}?.mode === '0d'")
        x = game.evaluate("JeomJeom.getWorldEntities().player.x")
        page.keyboard.down("ArrowRight")
        try:
            game.wait_for_function("x => JeomJeom.getWorldEntities().player.x > x + 5", arg=x)
        finally:
            page.keyboard.up("ArrowRight")
        frame.locator("#mute-btn").click()
        self.assertTrue(game.evaluate("JeomJeom.debugEngine.audio.muted"))
        self.assertFalse(game.evaluate(f"{STATE}.webgl3d"))
        self.assertTrue(game.evaluate("JeomJeom.debugSkipTo3D({loops:[]}).ok"))
        game.wait_for_function(f"{STATE}.stage3d?.distToGoal > 0")
        # Walk to the actual fallback goal with normal keys. The shortcut only sets up the fold.
        page.keyboard.down("ArrowRight")
        page.keyboard.down("ArrowUp")
        try:
            game.wait_for_function(f"{STATE}.stage3d.pz <= -1.55")
            page.keyboard.up("ArrowUp")
            game.wait_for_function(f"{STATE}.mode === 'result'")
        finally:
            page.keyboard.up("ArrowUp")
            page.keyboard.up("ArrowRight")
        self.assertTrue(game.evaluate("JeomJeom.debugEngine.won"))
        expect(frame.locator("#result-overlay")).to_be_visible()
        expect(frame.locator("#btn-restart")).to_be_enabled()
        frame.locator("#btn-restart").click()
        game.wait_for_function(f"{STATE}.mode === '0d'")
        self.assertTrue(game.evaluate("JeomJeom.debugEngine.audio.muted"))

    def test_pause_isolates_gameplay_input(self):
        page = self.page(["--disable-webgl", "--autoplay-policy=no-user-gesture-required"])
        page.goto(self.url + "?qa&augments=off")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        handoff = page.evaluate("""JeomJeom.debugSkipTo3D({
            drops: {cobalt: 2},
            loops: [{color: 'cobalt', pts: [[60,60], [260,60], [260,160], [60,160]]}]
        })""")
        self.assertEqual(handoff, {"ok": True, "faces": 1})
        parts = f"{STATE}.stage3d?.partsRemaining"
        page.wait_for_function(f"{parts} === 1 && {STATE}.actionLock === 0")

        # A line being spoken stops with the game and carries on with it.
        line = "JeomJeom.debugEngine.audio._narrClip"
        page.evaluate("JeomJeom.debugEngine.audio.playNarration('n3')")
        page.wait_for_function(f"{line} && !{line}.paused && {line}.currentTime > 0")

        page.keyboard.press("p")
        resume = page.locator("#btn-resume")
        expect(resume).to_be_focused()
        self.assertTrue(page.evaluate(f"{line}.paused"), "narration kept playing behind the pause menu")
        held_at = page.evaluate(f"{line}.currentTime")
        frozen = page.evaluate(f"{STATE}.timeMs")
        x = page.evaluate("JeomJeom.getWorldEntities().player.x")
        page.keyboard.press("f")
        page.keyboard.down("ArrowRight")
        page.keyboard.press("Tab")
        expect(page.locator("#btn-pause-restart")).to_be_focused()
        page.keyboard.press("Shift+Tab")
        expect(resume).to_be_focused()
        page.keyboard.press("Enter")
        page.wait_for_function(f"t => {line} && !{line}.paused && {line}.currentTime > t", arg=held_at)
        page.keyboard.down("ArrowRight")  # Still held across Resume.
        page.wait_for_function(f"time => {STATE}.timeMs > time + 100", arg=frozen)
        self.assertEqual(page.evaluate("JeomJeom.getWorldEntities().player.x"), x)
        page.keyboard.up("ArrowRight")
        page.keyboard.down("ArrowRight")
        try:
            page.wait_for_function("x => JeomJeom.getWorldEntities().player.x > x", arg=x)
        finally:
            page.keyboard.up("ArrowRight")
        self.assertEqual(page.evaluate(parts), 1, "F pressed during pause spent a part on resume")
        page.keyboard.press("f")
        page.wait_for_function(f"{parts} === 0")

        page.evaluate("JeomJeom.debugEngine.audio.playNarration('n1')")
        page.wait_for_function(f"{line} && !{line}.paused && {line}.currentTime > 0")
        page.keyboard.down("p")
        page.keyboard.down("p")  # Browser key repeat without releasing P.
        page.keyboard.up("p")
        expect(page.locator("#pause-overlay")).to_be_visible()
        self.assertTrue(page.evaluate(f"{line}.paused"))
        previous_run = page.evaluate("JeomJeom.debugEngine.runId")
        page.keyboard.down("r")
        page.wait_for_function(f"{STATE}.mode === '0d'")
        self.assertTrue(page.evaluate(f"{line} === null && JeomJeom.debugEngine.audio._heldClips.size === 0"),
                        "a run restarted from the pause menu went on with the old run's narration")
        restarted_run = page.evaluate("JeomJeom.debugEngine.runId")
        self.assertNotEqual(previous_run, restarted_run)
        page.keyboard.down("r")
        page.keyboard.up("r")
        self.assertEqual(page.evaluate("JeomJeom.debugEngine.runId"), restarted_run)

    def test_webgl_context_recovers_or_continues_in_canvas(self):
        page = self.page(["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page.goto(self.url + "?qa&augments=off")
        page.wait_for_function(f"{STATE}?.webgl3d")
        page.keyboard.press("ArrowRight")
        self.assertTrue(page.evaluate("JeomJeom.debugSkipTo3D({loops:[]}).ok"))
        page.wait_for_function(f"{STATE}.stage3d?.phase === 'play'")
        self.assertTrue(page.evaluate("""() => {
            const gl = document.querySelector('#gl-canvas').getContext('webgl2');
            window.testContextLoss = gl.getExtension('WEBGL_lose_context');
            return Boolean(window.testContextLoss);
        }"""))
        page.evaluate("testContextLoss.loseContext()")
        page.wait_for_function(f"{STATE}.glLost")
        frozen = page.evaluate(f"{STATE}.timeMs")
        page.wait_for_timeout(150)
        self.assertEqual(page.evaluate(f"{STATE}.timeMs"), frozen)
        page.evaluate("testContextLoss.restoreContext()")
        page.wait_for_function(f"{STATE}.trackLog.some(e => e.name === 'gl_context_restored')")
        page.wait_for_function(f"time => {STATE}.timeMs > time && !{STATE}.glLost", arg=frozen)

        page.evaluate("testContextLoss.loseContext()")
        page.wait_for_function(f"{STATE}.trackLog.some(e => e.name === 'gl_fallback')")
        page.wait_for_function(f"{STATE}.stage3d?.distToGoal > 0")
        self.assertFalse(page.evaluate(f"{STATE}.glLost"))
        self.assertEqual(page.evaluate(f"{STATE}.mode"), "3d")

    def test_ten_webgl_restarts_reuse_scene_resources(self):
        page = self.page(["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page.goto(self.url + "?qa&augments=off")
        page.wait_for_function(f"{STATE}?.webgl3d")
        page.keyboard.press("ArrowRight")
        # Repeat exactly the same handoff. Distinct triangles allocate real face geometry on each entry.
        loops = [[[190, 220], [320, 220], [250, 320]], [[520, 320], [660, 320], [580, 420]]]
        snapshots = []
        for _ in range(10):
            result = page.evaluate("loops => JeomJeom.debugSkipTo3D({loops})", loops)
            self.assertEqual(result, {"ok": True, "faces": 2})
            page.wait_for_function(f"{STATE}.stage3d?.phase === 'play'")
            snapshots.append(page.evaluate("""() => {
                const stage = JeomJeom.debugEngine.stage3d;
                const {geometries, textures} = stage.renderer.info.memory;
                return [geometries, textures, stage.scene.children.length,
                        document.querySelectorAll('#stage-shell canvas').length];
            }"""))
            # This is a lifecycle test. The separate route test earns the win through play.
            self.assertTrue(page.evaluate("JeomJeom.complete3D({ok:true}).ok"))
            expect(page.locator("#btn-restart")).to_be_enabled()
            page.locator("#btn-restart").click()
            page.wait_for_function(f"{STATE}.mode === '0d'")
        self.assertEqual(len(set(map(tuple, snapshots))), 1, snapshots)
        print(f"10 WebGL restarts: geometries, textures, scene children, canvases = {snapshots[0]}", flush=True)


if __name__ == "__main__":
    main()
