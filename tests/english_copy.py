"""Keep the English toolbar, first fold and downloadable artwork readable through the real UI."""
import os
import struct
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import expect, sync_playwright

from gameplay_smoke import GAME, STATE, QuietHandler


class EnglishCopy(TestCase):
    def setUp(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(GAME)))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        self.url = f'http://127.0.0.1:{server.server_port}/'
        pw = sync_playwright().start()
        self.addCleanup(pw.stop)
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'), args=[
            '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        ])
        self.addCleanup(browser.close)
        self.page = browser.new_page(viewport={'width': 390, 'height': 844}, locale='ko-KR', timezone_id='Asia/Seoul')
        self.page.set_default_timeout(45000)

    def test_first_fold(self):
        page = self.page
        page.emulate_media(reduced_motion='reduce')
        page.goto(self.url + 'preview/first-fold.html')
        expect(page).to_have_title('DOTGEVO · The First Fold')
        expect(page.locator('html')).to_have_attribute('lang', 'en')
        expect(page.locator('#hint')).to_have_text('Tap the paper or press an arrow key to unfold it')
        expect(page.locator('.phases .on')).to_have_text('Solid')
        page.get_by_role('button', name='Watch it unfold').click()
        expect(page.get_by_role('button', name='Take control')).to_be_visible()
        expect(page.locator('.phases .on')).to_have_text('Dot', timeout=8000)
        page.get_by_role('button', name='Take control').click()
        expect(page.get_by_role('button', name='Watch it unfold')).to_be_visible()
        # Exercise the same simulation as the demo, including its dynamic final caption.
        captions = page.evaluate('''async () => {
          const {FirstFoldScene} = await import('./first-fold-scene.js');
          const scene = new FirstFoldScene(640, 400, true);
          scene.start({x: 1, y: 0}, true);
          for (let i = 0; i < 7200 && scene.phase !== 'result'; i++) scene.update(1/60);
          if (scene.phase !== 'result') throw Error('Preview never reached the artwork');
          const read = n => { scene.faces[1].count = n; return scene.instruction(); };
          return [read(1), read(2)];
        }''')
        self.assertEqual(captions, ['Your second loop caught 1 dot', 'Your second loop caught 2 dots'])
        page.set_viewport_size({'width': 320, 'height': 568})
        self.assertTrue(page.evaluate('document.documentElement.scrollWidth <= innerWidth'))

    def test_toolbar_and_export(self):
        page = self.page
        page.add_init_script('''{
          window.printed = new Set();
          const fill = CanvasRenderingContext2D.prototype.fillText;
          CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
            window.printed.add(String(text)); return fill.call(this, text, ...args);
          };
        }''')
        page.goto(self.url + 'v1.html?qa&augments=off')
        page.wait_for_function(f"{STATE}?.mode === 'ready' && {STATE}.webgl3d")
        expect(page.locator('html')).to_have_attribute('lang', 'en')
        expect(page.locator('#title-start')).to_contain_text('Dot → Line → Plane → Solid')
        expect(page.locator('#title-start')).to_contain_text('WASD Move · Space Burst · Click/F Ink')
        expect(page.locator('#title-start')).to_contain_text('New moves unlock as you evolve')
        page.keyboard.press('ArrowRight')
        page.wait_for_function(f"{STATE}?.mode === '0d'")
        self.assertTrue(page.evaluate('JeomJeom.debugSkipTo3D({loops: [], drops: {}}).ok'))
        page.wait_for_function(f"{STATE}?.stage3d?.phase === 'play'")
        expect(page.locator('.ai-name')).to_have_text(['Generate', 'Texture', 'Sound Wave'])
        page.wait_for_function("printed.has('Stand here to unfold')")
        page.evaluate('JeomJeom.debugEngine.stage3d.promptHold = 0')
        page.keyboard.press('f')
        expect(page.locator('#hud-prompt-text')).to_have_text('Out of gliders. Stand on a vermilion diamond.')
        # Hold this real frame (and its longest inventory/prompt) across viewport resizes.
        page.evaluate('''() => {
          const game = JeomJeom.debugEngine;
          game.stage3d.promptHold = 3600;
          document.querySelector('#hud-gauge-text').textContent = 'Gliders 18 · Shields 12 · Blocks 12';
        }''')
        for w, h in [(1280, 720), (1024, 768), (844, 390), (390, 844), (320, 568)]:
            with self.subTest(viewport=(w, h)):
                page.set_viewport_size({'width': w, 'height': h})
                faults = page.evaluate('''() => {
                  const items = [...document.querySelectorAll('#hud-dim-label,#hud-gauge-text,.ai-name,#hud-prompt-text,#hud-parts-wrap,#hud-hint,#mute-btn,#pause-btn')];
                  const errors = [];
                  for (const [i, el] of items.entries()) {
                    const r = el.getBoundingClientRect();
                    if (!r.width || !r.height || r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1 || el.scrollWidth > el.clientWidth + 1)
                      errors.push(el.id || el.textContent);
                    for (const prev of items.slice(0, i)) {
                      const p = prev.getBoundingClientRect();
                      if (Math.min(r.right, p.right) - Math.max(r.left, p.left) > 1 && Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top) > 1)
                        errors.push(`${prev.id || prev.textContent} overlaps ${el.id || el.textContent}`);
                    }
                  }
                  return errors;
                }''')
                self.assertEqual(faults, [])
        page.evaluate('''() => {
          const s = JeomJeom.debugEngine.stage3d;
          for (const count of [1, 2]) {
            s.b.P3_DIAMOND_PARTS = count;
            const d = s.diamonds[s.diamondsTaken];
            Object.assign(s.player, {x:d.x, y:d.y, z:d.z}); d.pop = 1;
            s._updateDiamonds(s.b.P3_DIAMOND_UNFOLD_S + 0.01);
          }
        }''')
        page.wait_for_function("printed.has('+1 glider · Steps 1/9') && printed.has('+2 gliders · Steps 2/9')")
        expect(page.locator('#hud-key-cue')).to_contain_text('Throw glider')
        # Freeze only the result clock so rendering thumbnails on a slow GPU cannot consume the lockout.
        noon = datetime(2026, 12, 7, 12, tzinfo=timezone.utc)
        page.clock.install(time=noon)
        page.clock.pause_at(noon + timedelta(seconds=1))
        initial = page.evaluate('''() => {
          JeomJeom.complete3D({ok:false, reason:'ink'});
          const button = document.querySelector('#btn-restart');
          return [button.disabled, button.textContent];
        }''')
        self.assertEqual(initial, [True, 'Restart available in 1s'])
        page.clock.fast_forward(2100)
        page.clock.resume()
        expect(page.locator('#result-heading')).to_have_text('You became a solid · Out of ink')
        page.get_by_text('Score breakdown', exact=True).click()
        expect(page.locator('#result-breakdown')).to_contain_text('Faces closed')
        expect(page.locator('#result-breakdown')).to_contain_text('Enemy points')
        expect(page.locator('#result-credits')).to_contain_text('Review and 3D development by Athena')
        with page.expect_download() as download:
            page.get_by_role('button', name='Enter · Save artwork as PNG').click()
        self.assertRegex(download.value.suggested_filename, r'^jeomjeom_\d+_20261207\.png$')
        with download.value.path().open('rb') as png:
            header = png.read(24)
        self.assertEqual(header[:8], b'\x89PNG\r\n\x1a\n')
        self.assertEqual(struct.unpack('>II', header[16:24]), (1920, 1080))
        self.assertTrue(page.evaluate("[...printed].some(s => /^DOTGEVO · #.+ #opengamejam$/.test(s))"))
        expect(page.locator('#btn-restart')).to_have_text('R · Restart')


if __name__ == '__main__':
    main()
