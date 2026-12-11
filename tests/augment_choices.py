"""Exercise dimension-choice controls, clocks, reset and the disabled baseline in a browser."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest import TestCase, main
from playwright.sync_api import expect, sync_playwright

GAME = Path(__file__).resolve().parents[1] / 'games' / 'jeomjeom'


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class AugmentChoices(TestCase):
    def test_choices_and_restart(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=GAME))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        url = f'http://127.0.0.1:{server.server_port}/v1.html?qa'
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get('CHROMIUM_PATH'),
                args=['--disable-webgl'],
            )
            page = browser.new_page(viewport={'width': 390, 'height': 844})
            problems = []
            page.on('pageerror', lambda err: problems.append(str(err)))
            page.goto(url)
            page.wait_for_function("window.JeomJeom?.getDebugState().mode === 'ready'")
            page.clock.install()
            page.keyboard.down('ArrowRight')
            # Exercise the real time-cap gates, skipping just the wait to reach them.
            page.evaluate("() => {const g=JeomJeom.debugEngine; g.timeMs=30000; g._checkTimeCaps();}")
            dialog = page.locator('#augment-dialog')
            cards = dialog.get_by_role('button')
            expect(dialog).to_be_visible()
            expect(cards).to_have_count(3)
            expect(cards.locator('.augment-mark img')).to_have_count(3)
            expected_icons = page.evaluate('JeomJeom.getDebugState().augments.offered[0].ids')
            icon_urls = cards.locator('.augment-mark img').evaluate_all(
                "(images) => images.map(image => [image.src, image.naturalWidth, image.alt])")
            for augment_id, (src, width, alt) in zip(expected_icons, icon_urls, strict=True):
                self.assertTrue(src.endswith('/assets/paper/augments/' + augment_id + '.png'), src)
                self.assertEqual((width, alt), (128, ''))
            self.assertTrue(page.evaluate("() => [...document.querySelectorAll('#augment-cards button')].every(e => e.scrollWidth <= e.clientWidth)"))
            frozen = page.evaluate("JeomJeom.getDebugState().timeMs")
            passive = page.evaluate("JeomJeom.debugEngine.stage0d.elapsed")
            # The arrow held through the gate must be released before it can navigate.
            page.keyboard.down('ArrowRight')
            expect(cards.nth(1)).to_be_focused()
            page.keyboard.up('ArrowRight')
            page.keyboard.press('ArrowRight')
            expect(cards.nth(2)).to_be_focused()
            # A and D browse like the arrows.
            page.keyboard.press('a')
            expect(cards.nth(1)).to_be_focused()
            page.keyboard.press('d')
            expect(cards.nth(2)).to_be_focused()
            page.keyboard.press('Escape')
            page.clock.run_for(8100)
            self.assertEqual(page.evaluate("JeomJeom.getDebugState().timeMs"), frozen)
            self.assertEqual(page.evaluate("JeomJeom.debugEngine.stage0d.elapsed"), passive)
            expect(dialog).to_be_hidden()
            expect(page.get_by_role('dialog', name='Paused')).to_be_visible()
            expect(page.locator('#btn-resume')).to_be_focused()
            page.keyboard.press('Enter')
            page.clock.run_for(3100)
            expect(dialog).to_be_visible()  # inspecting a card extends once to eight seconds
            page.keyboard.press('Space')  # Space confirms like Enter once the cards have been up a moment
            state = page.evaluate("JeomJeom.getDebugState()")
            self.assertEqual(state['mode'], '1d')
            self.assertEqual(state['augments']['picks'][0]['method'], 'manual')
            self.assertEqual(state['augments']['picks'][0]['id'], state['augments']['offered'][0]['ids'][2])
            page.evaluate("() => {const g=JeomJeom.debugEngine; g.timeMs=g.time0dEndMs+28001; g._checkTimeCaps();}")
            expect(dialog).to_be_visible()
            page.clock.run_for(3100)
            self.assertEqual(page.evaluate("JeomJeom.getDebugState().augments.picks[1].method"), 'auto')
            self.assertEqual(page.evaluate("JeomJeom.getDebugState().augments.picks[1].choiceMs"), 3000)
            page.evaluate("JeomJeom.debugEngine.on2DComplete()")
            expect(dialog).to_be_visible()
            page.clock.run_for(400)  # past the guard against a press that was already on its way
            cards.nth(0).click()
            page.clock.run_for(2900)
            state = page.evaluate("JeomJeom.getDebugState()")
            self.assertEqual(state['mode'], '3d')
            self.assertEqual(state['handoffPayload']['augments']['picks'], [p['id'] for p in state['augments']['picks']])
            page.evaluate("JeomJeom.complete3D({ok:true})")
            expect(page.locator('#result-augments span')).to_have_count(3)
            expect(page.locator('#result-augments img')).to_have_count(3)
            expect(page.locator('#result-overlay')).to_have_attribute('data-won', 'true')
            page.locator('#augment-archive summary').click()
            expect(page.locator('#augment-archive-content')).to_contain_text('3/12 augments')
            self.assertEqual(page.evaluate("JSON.parse(localStorage.getItem('jeomjeom.augment.archive.v1')).completedRuns"), 1)
            page.clock.run_for(2100)
            page.keyboard.press('r')
            self.assertEqual(page.evaluate("JeomJeom.getDebugState().augments.picks"), [])
            expect(dialog).to_be_hidden()

            page.goto(url + '&augments=off')
            page.wait_for_function("window.JeomJeom?.getDebugState().mode === 'ready'")
            page.keyboard.press('a')
            page.evaluate("JeomJeom.debugEngine.stage0d.completeByTimeCap()")
            self.assertEqual(page.evaluate("JeomJeom.getDebugState().mode"), '1d')
            expect(page.get_by_role('dialog')).to_be_hidden()
            self.assertEqual(page.evaluate("JeomJeom.getDebugState().augments.offered"), [])
            self.assertFalse(problems, problems)
            browser.close()


if __name__ == '__main__':
    main()
