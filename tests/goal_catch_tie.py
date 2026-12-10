"""Check that a fatal wad landing on the frame the player reaches the vermilion dot ends the run cleanly."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright


GAME = Path(__file__).resolve().parents[1] / "games" / "jeomjeom"
STATE = "window.JeomJeom?.getDebugState()"

# Runs in the page, inside one stage step: the dot rests where it fled to and the player arrives on the last
# ink cell. With `wad`, a paper wad lands on the player in that same step.
ARRANGE = """wad => {
  const game = JeomJeom.debugEngine, st = game.stage3d;
  window.clearChimes = 0;
  const chime = game.audio.playEvolve.bind(game.audio);
  game.audio.playEvolve = (...args) => { window.clearChimes++; return chime(...args); };
  const update = st.update.bind(st);
  st.update = (dt, input) => {
    st.update = update;
    st.flee = null; st.fled = true;
    game.ink = 1; game.invulnTimer = 0;
    const p = st.player;
    Object.assign(p, { x: st.goal.x, y: st.goal.y - 0.36, z: st.goal.z, vy: 0 });
    if (wad) {
      const bu = st.bullets.find(b => !b.active);
      Object.assign(bu, { active: true, src: 'qa', life: 2, x: p.x, y: p.y + 0.36, z: p.z, vx: 0, vy: 0, vz: 0 });
    }
    update(dt, input);
  };
}"""

RESULT = """() => ({
  won: JeomJeom.getDebugState().won, ink: JeomJeom.debugEngine.ink,
  phase: JeomJeom.debugEngine.stage3d.phase, chimes: window.clearChimes,
  heading: document.getElementById('result-heading').textContent,
  events: JeomJeom.getDebugState().trackLog.map(e => e.name),
})"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class GoalCatchTie(TestCase):
    def test_fatal_wad_on_the_arrival_frame_ends_the_run(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(GAME)))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            try:
                lost = self.play(browser, server.server_port, wad=True)
                self.assertFalse(lost["won"], lost)
                self.assertEqual(lost["ink"], 0)
                self.assertIn("Out of ink", lost["heading"])
                # The stage must not celebrate a run that has just ended.
                self.assertEqual(lost["phase"], "play", lost)
                self.assertEqual(lost["chimes"], 0, lost)
                self.assertEqual(lost["events"].count("3d_hit"), 1)
                self.assertNotIn("3d_clear", lost["events"])

                # The same arrival without the wad is a clear, so the fixture really is at the dot.
                caught = self.play(browser, server.server_port, wad=False)
                self.assertTrue(caught["won"], caught)
                self.assertEqual(caught["ink"], 1)
                self.assertNotIn("Out of ink", caught["heading"])
                self.assertEqual((caught["phase"], caught["chimes"]), ("clear", 1), caught)
                self.assertEqual(caught["events"].count("3d_clear"), 1)
                self.assertNotIn("3d_hit", caught["events"])
            finally:
                browser.close()

    def play(self, browser, port, wad):
        page = browser.new_page(viewport={"width": 640, "height": 400})
        page.set_default_timeout(40_000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        try:
            page.goto(f"http://127.0.0.1:{port}/v1.html?qa&augments=off")
            page.wait_for_function(f"{STATE}?.mode === 'ready'")
            page.keyboard.down("ArrowRight")
            page.wait_for_function(f"{STATE}?.mode === '0d'")
            page.keyboard.up("ArrowRight")
            page.wait_for_function(f"{STATE}?.webgl3d")
            self.assertTrue(page.evaluate("JeomJeom.debugSkipTo3D({loops: [], drops: {}})")["ok"])
            page.wait_for_function(f"{STATE}?.stage3d?.phase === 'play'")
            page.evaluate(ARRANGE, wad)
            page.wait_for_function(f"{STATE}?.mode === 'result'")
            result = page.evaluate(RESULT)
        finally:
            page.close()
        self.assertFalse(errors, errors)
        return result


if __name__ == "__main__":
    main()
