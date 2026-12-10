"""Check the real WebGL fold, one jump landing, and the render budget for a 12-face handoff."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class FoldLegacy(TestCase):
    def test_fold_landing_and_archive(self):
        default = Path(__file__).resolve().parents[1] / "games" / "jeomjeom"
        game = Path(os.environ.get("FOLD_GAME_DIR", str(default)))
        entry = "v1.html" if (game / "v1.html").is_file() else ""
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=game))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            page = browser.new_page(viewport={"width": 1920, "height": 1080})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            try:
                page.goto(f"http://127.0.0.1:{server.server_port}/{entry}?qa")
                page.wait_for_function("window.JeomJeom?.getDebugState().webgl3d")
                page.keyboard.press("d")
                # Only the incoming 2D artifact is a fixture. The fold and landing use the normal runtime.
                page.evaluate("""() => {
                  const engine = JeomJeom.debugEngine;
                  const seed = engine.buildHandoffSnapshot();
                  const face = (n, x, y, color) => ({
                    id: 'ink-' + n, pos: { x, y }, areaPx2: 10000, elementColor: color,
                    vertices: 4, tier: 'shield', closedAtMs: n, purified: n < 4,
                    outline: [[x-50,y-50],[x+50,y-50],[x+50,y+50],[x-50,y+50]],
                  });
                  const faces = [face(0, 240, 440, 'cobalt'), face(1, 910, 220, 'ochre'),
                    face(2, 400, 530, 'ink'), face(3, 1100, 250, 'none')];
                  for (let i = 4; i < 12; i++) faces.push(face(i, 420 + 95 * (i % 4),
                    100 + 120 * Math.floor(i / 4), 'vermilion'));
                  seed.collectedFaces = faces;
                  seed.legacy = { style0D: 'whip', style1D: 'ward', purifiedCount: 4,
                    dominantShape: 'square', lineageTitle: 'Coiled Whip → Ward Keeper → Bulwark',
                    purifiedFaces: faces.slice(0, 4) };
                  window.foldSample = { max: 0, oldStyle: !engine.recordLegacyFace, seed };
                  JeomJeom.handoff(seed);
                  const st = engine.stage3d;
                  const render = st.render.bind(st);
                  st.render = () => { render(); foldSample.max = Math.max(foldSample.max, st.renderer.info.render.calls); };
                  foldSample.before = st._groundAt(-4, 0.8);
                }""")
                page.wait_for_function("JeomJeom.getDebugState().stage3d.phase === 'play'", timeout=65000)
                observed = page.evaluate("""() => ({
                    oldStyle: foldSample.oldStyle, max: foldSample.max, before: foldSample.before,
                    platforms: JeomJeom.getDebugState().stage3d.purifiedPlatforms
                })""")
                print(f"12 faces, 1920×1080, observed fold/render peak {observed['max']} draw calls.", flush=True)
                if observed["oldStyle"] and os.environ.get("FOLD_BASELINE"):
                    return
                self.assertEqual(observed["before"], 0)
                self.assertLessEqual(observed["max"], 60)
                platforms = observed["platforms"]
                self.assertEqual(len(platforms), 4)
                self.assertTrue(all(p["solid"] for p in platforms))
                self.assertTrue(platforms[1]["onRiser"])
                self.assertAlmostEqual(platforms[0]["top"], 0.45)
                # Release as soon as the player reaches the center, before the jump descends.
                page.evaluate("""() => new Promise((resolve, reject) => {
                  const engine = JeomJeom.debugEngine, stage = engine.stage3d;
                  const start = stage.playT, platform = stage.platforms[0];
                  function key(type, code) {
                    window.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : 'ArrowRight' }));
                  }
                  let moving = true;
                  key('keydown', 'ArrowRight'); key('keydown', 'Space'); key('keyup', 'Space');
                  function check() {
                    if (moving && stage.player.x > platform.x - 0.12) {
                      key('keyup', 'ArrowRight'); moving = false;
                    }
                    if (stage.platformLanded.has(platform.id)) { key('keyup', 'ArrowRight'); resolve(); }
                    else if (stage.playT - start > 2) { key('keyup', 'ArrowRight'); reject(Error('No landing: '+JSON.stringify(stage.getDebug()))); }
                    else requestAnimationFrame(check);
                  }
                  requestAnimationFrame(check);
                })""")
                title = page.evaluate("""() => {
                    const game = JeomJeom.debugEngine;
                    const title = game.lastHandoffState.legacy.lineageTitle;
                    const rendered = [];
                    const context = CanvasRenderingContext2D.prototype;
                    const draw = context.fillText;
                    context.fillText = function(text, ...args) {
                      if (text === title) rendered.push([this.canvas.width, this.canvas.height]);
                      return draw.call(this, text, ...args);
                    };
                    try {
                      JeomJeom.complete3D({ok: true, origamiSilhouette: []});
                      game.stageFactories.downloadArchivePng(game);
                    } finally {
                      context.fillText = draw;
                    }
                    return { rendered, title: document.querySelector('#result-lineage').textContent,
                      record: JSON.parse(localStorage.getItem('jeomjeom_recent_v110'))[0].lineageTitle,
                      handoff: game.lastHandoffState.legacy.lineageTitle };
                }""")
                self.assertEqual(title["title"], title["handoff"])
                self.assertEqual(title["record"], title["handoff"])
                self.assertEqual(title["rendered"], [[960, 540], [1920, 1080]])
                compatibility = page.evaluate("""() => {
                    const game = JeomJeom.debugEngine;
                    game.restart(true);
                    const old = { ...foldSample.seed, collectedFaces: [] };
                    delete old.legacy;
                    JeomJeom.handoff(old);
                    const stage = game.stage3d;
                    const first = stage.partsCount;
                    JeomJeom.handoff(old);
                    const retried = stage.partsCount;
                    stage.gliders.shift(); // model an already-spent gift at context loss
                    game._fallbackFromLostGL();
                    return { first, retried, fallback: game.stage3d.parts.length,
                      support: !!stage.support, terrain: stage.platforms.length };
                }""")
                self.assertEqual(compatibility, {"first": 2, "retried": 2, "fallback": 1,
                                                "support": False, "terrain": 0})
                cards = measure_card_effects(page)
                for width in cards["widthRatios"]:
                    self.assertAlmostEqual(width, 1.15)
                for speed in cards["wingRatios"]:
                    self.assertAlmostEqual(speed, 1.10)
                echo = cards["echo"]
                self.assertEqual(echo["count"], 2)
                self.assertAlmostEqual(echo["initial"], 0.65)
                self.assertAlmostEqual(echo["duringGrace"], 0.65)
                self.assertLess(echo["afterGrace"], 0.65)
                self.assertEqual(cards["defenses"], [["shield", 3, 3], ["margin", 3, 3],
                                                     ["fortress", 3, 3], ["ink", 2, 2]])
                self.assertEqual(cards["restore"], [[3, 0], [3, 0], [0, "result"]])
                self.assertFalse(errors, errors)
                print(f"Landed on {platforms[0]['id']} from keyboard input at y=0.45. "
                      f"Archive and incoming lineage agree: {title['title']}.")
            finally:
                browser.close()


def measure_card_effects(page):
    # Incoming v2 snapshots isolate each choice on the same scene. The tests use the
    # game's movement, hit and charge logic to compare selected and unselected builds.
    return page.evaluate("""() => {
      const game = JeomJeom.debugEngine;
      const dt = 1 / 60;
      const face = {
        id: 'm4', pos: {x: 240, y: 440}, vertices: 4, areaPx2: 9000,
        elementColor: 'ochre', tier: 'shield',
        outline: [[195,395], [285,395], [285,485], [195,485]],
      };
      const width = landing => landing && landing.z1 - landing.z0;
      function enter(picks = [], charges = {}, options = {}) {
        game.restart(true);
        game.ink = options.ink ?? 3;
        const state = game.buildHandoffSnapshot();
        state.collectedFaces = options.shield ? [face] : [];
        state.legacy.purifiedFaces = options.platform ? [face] : [];
        state.augments = {schema: 'jeomjeom.augment/v1', poolVersion: 'jam-mvp-1', picks, charges};
        JeomJeom.handoff(state);
        const stage = game.stage3d;
        const initialWidth = width(stage.platforms[0]);
        while (stage.phase === 'intro') stage.update(dt, {});
        return {stage, initialWidth, stairWidth: width(stage.steps[0]), platformWidth: width(stage.platforms[0])};
      }
      function jump(card) {
        const {stage} = enter([null, null, card]);
        stage._updatePlayer(dt, {spacePressed: true, right: true});
        const launchSpeed = stage.player.vy + stage.b.P3_GRAVITY * dt;
        for (let i = 0; i < 10; i++) stage._updatePlayer(dt, {right: true});
        return {launchSpeed, airSpeed: stage.player.vx};
      }
      function hit(stage) {
        game.invulnTimer = 0;
        stage._hurtPlayer('star_contact', 'probe');
        return game.trackLog.filter(event => event.name === '3d_hit').at(-1);
      }

      const normalWidth = enter().stairWidth;
      const withArchitect = enter([null, null, 'architect']).stairWidth;
      const platform = enter([null, 'purification', 'architect'], {}, {platform: true});
      const widthRatios = [withArchitect / normalWidth, platform.platformWidth / platform.initialWidth];
      const normal = jump(null);
      const wings = jump('paper_wings');

      const echoStage = enter([null, 'reverberation', null]).stage;
      const enemies = echoStage.enemies.filter(enemy => enemy.stun > 0);
      const echo = {count: enemies.length, initial: enemies[0]?.stun};
      echoStage.playT = echoStage.b.P3_GRACE_S - dt * 0.5;
      echoStage._updateEnemies(dt);
      echo.duringGrace = enemies[0]?.stun;
      echoStage.playT += dt;
      echoStage._updateEnemies(dt);
      echo.afterGrace = enemies[0]?.stun;

      const defended = enter(['margin', null, 'fortress'], {margin: 1, fortress: 1}, {shield: true});
      const defenses = [];
      for (let i = 0; i < 4; i++) {
        const log = hit(defended.stage);
        defenses.push([log.outcome, log.inkAfter, game.ink]);
      }
      const restore = [];
      enter([null, null, 'restore'], {restore: 1}, {ink: 1});
      restore.push([game.ink, game.augmentCharges.restore]);
      hit(enter([null, null, 'restore'], {restore: 1}).stage);
      restore.push([game.ink, game.augmentCharges.restore]);
      const fatal = enter([null, null, 'restore'], {restore: 1});
      game.ink = 1;
      hit(fatal.stage);
      restore.push([game.ink, game.mode]);
      return {widthRatios, wingRatios: [wings.launchSpeed / normal.launchSpeed, wings.airSpeed / normal.airSpeed],
              echo, defenses, restore};
    }""")


if __name__ == "__main__":
    main()
