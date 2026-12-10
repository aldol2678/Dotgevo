"""Check that each legacy support troop is shown as folded paper in the WebGL scene, from the rules' own state."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright


GAME = Path(__file__).resolve().parents[1] / "games" / "jeomjeom"
STATE = "window.JeomJeom?.getDebugState()"

# Runs in the page: a fresh troop of `shape` that arrives at once, and a per-frame record of what is drawn.
START = """async shape => {
  const st = JeomJeom.debugEngine.stage3d;
  const { LegacySupport } = await import('/src/legacy-support.js');
  JeomJeom.debugEngine.invulnTimer = 999;
  st.player.x = -4.2; st.player.z = 0.6; st.player.faceX = 1; st.player.faceZ = 0;
  const view = st.supportView;
  const batch = view.batches[shape];
  st.support = new LegacySupport(shape);
  st.support.cooldown = 0.02;
  // The overlay drawing the meshes replaced must stay unused.
  let overlayDraws = 0;
  st.support.draw = () => { overlayDraws++; };
  const frames = [];
  const others = Object.entries(view.batches).filter(([key]) => key !== shape).map(([, b]) => b.mesh);
  const render = st.render.bind(st);
  const sample = {};
  st.render = () => {
    // Compare the very same scene with and without the troop. Projectiles share a draw call.
    if (batch.mesh.visible && sample.without === undefined) {
      batch.mesh.visible = false;
      render();
      sample.without = st.renderer.info.render.calls;
      batch.mesh.visible = true;
    }
    render();
    if (sample.without !== undefined && sample.with === undefined) sample.with = st.renderer.info.render.calls;
    const a = st.support.active;
    const ys = [];
    for (let i = 1; i < batch.pos.length; i += 3) ys.push(batch.pos[i]);
    frames.push({
      active: !!a, visible: batch.mesh.visible, showing: view.showing,
      othersVisible: others.some(mesh => mesh.visible),
      calls: st.renderer.info.render.calls,
      top: Math.max(...ys), first: [batch.pos[0], batch.pos[1], batch.pos[2]],
      plates: view.plateK.map(k => Math.round(k * 100) / 100),
      charges: a ? a.charges : null,
      plane: a && a.planes && Number.isFinite(a.planes[0].x) && !a.planes[0].spent
        ? [a.planes[0].x, a.planes[0].y, a.planes[0].z] : null,
      crane: a && a.angle !== undefined ? [a.x, a.y, a.z] : null,
      wall: a && a.charges !== undefined ? [a.x, a.y, a.z] : null,
    });
  };
  window.supportProbe = { frames, sample, overlayDraws: () => overlayDraws };
}"""

# Two wads fired straight at the wall's face, so two plates must fold.
FIRE = """() => {
  const st = JeomJeom.debugEngine.stage3d;
  const a = st.support.active;
  let n = 0;
  for (const bu of st.bullets) {
    if (n >= 2) break;
    if (bu.active) continue;
    Object.assign(bu, { active: true, src: 'qa', life: 4, x: a.x + a.dirX * (1 + n * 0.8), y: a.y + 0.45,
      z: a.z + a.dirZ * (1 + n * 0.8), vx: -a.dirX * 2.9, vy: 0, vz: -a.dirZ * 2.9 });
    n++;
  }
}"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class LegacySupportView(TestCase):
    def test_each_troop_is_folded_paper(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(GAME)))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            try:
                for shape in ("triangle", "square", "poly"):
                    with self.subTest(shape=shape):
                        self.check(browser, server.server_port, shape)
            finally:
                browser.close()

    def check(self, browser, port, shape):
        page = browser.new_page(viewport={"width": 800, "height": 600})
        page.set_default_timeout(40_000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        try:
            page.goto(f"http://127.0.0.1:{port}/v1.html?qa")
            page.wait_for_function(f"{STATE}?.mode === 'ready'")
            page.keyboard.down("ArrowRight")
            page.wait_for_function(f"{STATE}?.mode === '0d'")
            page.keyboard.up("ArrowRight")
            page.wait_for_function(f"{STATE}?.webgl3d")
            self.assertTrue(page.evaluate("JeomJeom.debugSkipTo3D({loops: [], drops: {}})")["ok"])
            page.wait_for_function(f"{STATE}?.stage3d?.phase === 'play' && {STATE}.stage3d.stageS >= 2.1")

            page.evaluate(START, shape)
            page.wait_for_function("supportProbe.frames.some(f => f.active)")
            if shape == "square":
                page.wait_for_function("supportProbe.frames.at(-1).plates.every(k => k > 0.95)")
                page.evaluate(FIRE)
            page.wait_for_function("(() => { const f = supportProbe.frames; return f.some(x => x.active) && !f.at(-1).active; })()")
            page.wait_for_function("supportProbe.frames.at(-1).showing === null")
            probe = page.evaluate("({ frames: supportProbe.frames, sample: supportProbe.sample, overlayDraws: supportProbe.overlayDraws() })")
            debug = page.evaluate(f"{STATE}.stage3d.support")
        finally:
            page.close()

        frames = probe["frames"]
        live = [f for f in frames if f["active"]]
        self.assertTrue(live, "the troop never arrived")
        # While the rules have a troop out, its mesh is on screen — and only its mesh.
        self.assertTrue(all(f["visible"] and f["showing"] == shape for f in live))
        self.assertFalse(any(f["othersVisible"] for f in frames))
        sample = probe["sample"]
        self.assertEqual(sample["with"] - sample["without"], 1, sample)
        self.assertLessEqual(max(f["calls"] for f in frames), 60)
        self.assertEqual(probe["overlayDraws"], 0)
        # Gone once it has folded away, and the stage read-out agrees.
        self.assertFalse(frames[-1]["visible"])
        self.assertEqual(debug, {"shape": shape, "active": False, "showing": None})

        if shape == "triangle":
            flying = [f for f in live if f["plane"]]
            self.assertTrue(flying, "no plane was seen in flight")
            # The leader's first vertex is its nose: it stays within the dart's length of the rules' position.
            for f in flying:
                gap = sum((a - b) ** 2 for a, b in zip(f["first"], f["plane"])) ** 0.5
                self.assertLess(gap, 0.5, f)
            warning = [f for f in live if not f["plane"]]
            self.assertTrue(warning and all(f["visible"] for f in warning), "planes must show during the warning")
        elif shape == "square":
            self.assertAlmostEqual(max(f["top"] for f in live), live[0]["wall"][1] + 0.9, delta=0.02)
            # A plate folds for every wad the rules count, whoever fired it.
            for f in live[3:]:
                standing = sum(1 for k in f["plates"] if k > 0.5)
                self.assertLessEqual(abs(standing - f["charges"]), 1, f)
            self.assertLessEqual(min(f["charges"] for f in live), 1)
            settled = [f for f in live if f["charges"] == 1]
            if settled:
                self.assertEqual(sum(1 for k in settled[-1]["plates"] if k > 0.5), 1)
            # It folds away after the rules drop it rather than blinking out.
            after = [f for f in frames[frames.index(live[-1]) + 1:] if f["visible"]]
            self.assertTrue(after, "the wall vanished without folding")
            self.assertLess(after[-1]["top"], after[0]["top"] + 1e-6)
        else:
            for f in live:
                gap = sum((a - b) ** 2 for a, b in zip(f["first"], f["crane"])) ** 0.5
                self.assertLess(gap, 0.6, f)
            after = [f for f in frames[frames.index(live[-1]) + 1:] if f["visible"]]
            self.assertTrue(after, "the crane vanished without unfolding")
        self.assertFalse(errors, errors)
        print(f"{shape}: {len(live)} frames shown, {sample['without']} → {sample['with']} draw calls")


if __name__ == "__main__":
    main()
