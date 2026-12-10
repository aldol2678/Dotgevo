"""Exercise context loss during live WebGL play, including a late restore after fallback."""
import os
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import expect, sync_playwright

from gameplay_smoke import GAME, QuietHandler


class WebGLRecoveryTest(TestCase):
    @classmethod
    def setUpClass(cls):
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(GAME)))
        cls.addClassCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.shutdown)
        cls.game_url = f"http://127.0.0.1:{server.server_port}/v1.html"

        playwright = sync_playwright().start()
        cls.addClassCleanup(playwright.stop)
        cls.browser = playwright.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.page = self.browser.new_page(viewport={"width": 640, "height": 400})
        self.addCleanup(self.page.close)
        errors = []
        self.page.on("pageerror", lambda exc: errors.append(str(exc)))
        self.page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        self.addCleanup(self.assertEqual, errors, [])

    def enter_webgl(self):
        page = self.page
        page.goto(self.game_url + "?qa&augments=off")
        page.wait_for_function("window.JeomJeom?.getDebugState().webgl3d", timeout=30_000)
        # Close one coloured glider-sized face so a fresh or empty handoff is distinguishable.
        result = page.evaluate("""JeomJeom.debugSkipTo3D({
            drops: { cobalt: 2 },
            loops: [{color: 'cobalt', pts: [[60, 60], [260, 60], [260, 160], [60, 160]]}]
        })""")
        self.assertEqual(result, {"ok": True, "faces": 1})
        page.wait_for_function("JeomJeom.getDebugState().stage3d?.phase === 'play'", timeout=30_000)
        handoff = page.evaluate("JeomJeom.getDebugState().handoffPayload")
        self.assertEqual(handoff["collectedFaces"][0]["elementColor"], "cobalt")
        return handoff

    def lose_context(self):
        page = self.page
        extension = page.locator("#gl-canvas").evaluate_handle(
            "canvas => canvas.getContext('webgl2').getExtension('WEBGL_lose_context')"
        )
        self.assertTrue(extension.evaluate("ext => !!ext"), "WEBGL_lose_context is required")
        extension.evaluate("ext => ext.loseContext()")
        expect(page.locator("#gl-lost-overlay")).to_be_visible()
        # Observe two animation frames while the actual context is unavailable.
        frozen = page.evaluate("""async () => {
            const time = JeomJeom.getDebugState().timeMs;
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const state = JeomJeom.getDebugState();
            return state.glLost && state.stage3d.contextLost && state.timeMs === time;
        }""")
        self.assertTrue(frozen, "Game time should freeze under the context-loss notice")
        return extension

    def assert_recovered(self, event, handoff):
        state = self.page.evaluate("JeomJeom.getDebugState()")
        self.assertEqual(state["mode"], "3d")
        self.assertFalse(state["glLost"])
        recovery_events = [e["name"] for e in state["trackLog"] if e["name"].startswith("gl_")]
        self.assertEqual(recovery_events, ["gl_context_lost", event])
        self.assertEqual(self.page.evaluate("JeomJeom.debugEngine.runId"), handoff["run"]["runId"])
        self.assertEqual(self.page.evaluate("JeomJeom.debugEngine.stage3d.handoff"), handoff)
        expect(self.page.locator("#gl-lost-overlay")).to_be_hidden()

    def move_right(self):
        page = self.page
        start = page.evaluate("JeomJeom.getWorldEntities().player.x")
        page.keyboard.down("ArrowRight")
        try:
            page.wait_for_function("x => JeomJeom.getWorldEntities().player.x > x + 0.25", arg=start)
        finally:
            page.keyboard.up("ArrowRight")

    def wait_for_webgl_frames(self):
        # Three.js resets its counters when rebuilding the context. Observe new draws
        # on two frames so cached pre-loss counters cannot pass this check.
        self.page.wait_for_function("""() => {
            const stage = JeomJeom.debugEngine.stage3d;
            return stage?.isWebGL && stage.phase === 'play' && !stage.contextLost;
        }""")
        frame = self.page.evaluate("JeomJeom.debugEngine.stage3d.renderer.info.render.frame")
        self.page.wait_for_function("""frame => {
            const {calls, frame: current} = JeomJeom.debugEngine.stage3d.renderer.info.render;
            return current > frame && calls > 0;
        }""", arg=frame)

    def test_restore_resumes_existing_webgl_stage(self):
        handoff = self.enter_webgl()
        self.assertEqual(self.page.evaluate("JeomJeom.getDebugState().stage3d.gliders"), 1)
        self.page.keyboard.press("f")
        self.page.wait_for_function("JeomJeom.getDebugState().stage3d.gliders === 0")
        extension = self.lose_context()
        extension.evaluate("ext => ext.restoreContext()")
        self.wait_for_webgl_frames()
        self.assert_recovered("gl_context_restored", handoff)
        expect(self.page.locator("#gl-canvas")).to_be_visible()
        self.assertEqual(self.page.evaluate("JeomJeom.getDebugState().stage3d.gliders"), 0)
        self.move_right()

    def test_timeout_continues_in_canvas_with_original_handoff(self):
        handoff = self.enter_webgl()
        timing = self.page.evaluate_handle("""() => {
            const observed = { waitMs: JeomJeom.debugEngine.balance.common.GL_RESTORE_WAIT_S * 1000 };
            window.addEventListener('jeomjeom:track', ({ detail }) => {
                if (detail.name === 'gl_context_lost') observed.lostAt = performance.now();
                if (detail.name === 'gl_fallback') observed.fallbackAt = performance.now();
            });
            return observed;
        }""")
        extension = self.lose_context()
        self.page.wait_for_function("observed => observed.fallbackAt !== undefined", arg=timing)
        times = timing.json_value()
        # Event dispatch can lag the engine's own start timestamp by a fraction of a frame.
        self.assertGreaterEqual(times["fallbackAt"] - times["lostAt"], times["waitMs"] - 20)
        self.assert_recovered("gl_fallback", handoff)
        expect(self.page.locator("#gl-canvas")).to_be_hidden()
        expect(self.page.locator("#game-canvas")).to_be_visible()
        self.assertEqual(self.page.evaluate("JeomJeom.getDebugState().stage3d.partsRemaining"), 1)
        self.page.keyboard.press("f")
        self.page.wait_for_function("JeomJeom.getDebugState().stage3d.partsRemaining === 0")
        self.move_right()

        # A late restore may rewarm Three.js, but this run must keep its Canvas2D progress.
        extension.evaluate("ext => ext.restoreContext()")
        self.page.wait_for_function("!JeomJeom.debugEngine.stage3dGL.contextLost")
        self.assert_recovered("gl_fallback", handoff)
        expect(self.page.locator("#gl-canvas")).to_be_hidden()
        self.assertEqual(self.page.evaluate("JeomJeom.getDebugState().stage3d.partsRemaining"), 0)
        self.move_right()

        self.page.keyboard.press("r")
        self.page.wait_for_function("JeomJeom.getDebugState().mode === '0d'")
        self.assertNotEqual(self.page.evaluate("JeomJeom.debugEngine.runId"), handoff["run"]["runId"])
        self.assertEqual(self.page.evaluate("JeomJeom.debugSkipTo3D()"), {"ok": True, "faces": 0})
        self.wait_for_webgl_frames()
        expect(self.page.locator("#gl-canvas")).to_be_visible()
        self.move_right()


if __name__ == "__main__":
    main()
