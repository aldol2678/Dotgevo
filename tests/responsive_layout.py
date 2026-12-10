"""Check silent HUDs and scrollable dialogs at 320, 390 and 1280 CSS pixels."""
import os
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright

from gameplay_smoke import GAME, QuietHandler


SIZES = [(320, 640), (390, 844), (1280, 720)]


def check_row(page, selector):
    """Find missing elements or text/glyph overflow, including outside the viewport."""
    failures = page.locator(selector).evaluate_all("""els => {
        if (!els.length) return ['missing'];
        return els.filter(e => {
            const r = e.getBoundingClientRect();
            return !r.width || !r.height || r.left < -0.5 || r.right > innerWidth + 0.5 ||
                   e.scrollWidth > e.clientWidth + 1;
        }).map(e => e.id || e.textContent);
    }""")
    assert not failures, (selector, failures)


def check_viewports(page, inspect):
    for width, height in SIZES:
        page.set_viewport_size({"width": width, "height": height})
        inspect(width)
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")


def tap(page, selector):
    """Scroll the actual scroll owner as needed, then hit-test and click the control."""
    x, y = page.locator(selector).evaluate("""e => {
        e.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
        const r=e.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
        if (!e.contains(document.elementFromPoint(x,y))) throw Error('Control obscured: '+e.id);
        return [x,y];
    }""")
    page.mouse.click(x, y)


class ResponsiveLayout(TestCase):
    def test_muted_game_with_and_without_reduced_motion(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=GAME))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
                "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            ])
            try:
                for motion in ("reduce", "no-preference"):
                    with self.subTest(motion=motion):
                        page = browser.new_page(viewport={"width": 320, "height": 640}, reduced_motion=motion)
                        try:
                            self.check_stages(page, f"http://127.0.0.1:{server.server_port}/v1.html?qa", motion)
                        finally:
                            page.close()
            finally:
                browser.close()

    def check_stages(self, page, url, motion):
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        epoch = datetime(2026, 1, 1, tzinfo=timezone.utc)
        page.clock.install(time=epoch)
        page.clock.pause_at(epoch + timedelta(seconds=2))
        page.goto(url)
        page.wait_for_load_state("networkidle")
        page.clock.fast_forward(80)

        def title(_):
            check_row(page, ".opening-wordmark,.opening-tagline,#title-start")
            blink = page.locator("#frame-cursor").evaluate("e => getComputedStyle(e).animationName")
            self.assertEqual(blink == "none", motion == "reduce")
            self.assertTrue(page.evaluate("JeomJeom.getDebugState().firstFrameMs !== null"))

        check_viewports(page, title)
        tap(page, "#title-start")
        page.clock.fast_forward(80)
        tap(page, "#mute-btn")
        self.assertEqual(page.locator("#mute-btn").get_attribute("aria-pressed"), "true")

        def cards(_):
            check_row(page, "#augment-cards button,#augment-cards strong,#augment-help")
            fits = page.locator("#augment-dialog").evaluate("""dialog => {
                const d=dialog.getBoundingClientRect(), panel=dialog.firstElementChild.getBoundingClientRect();
                return panel.top >= d.top-1 && panel.bottom <= d.bottom+1;
            }""")
            self.assertTrue(fits, "The choices or their keyboard instructions are clipped")

        def palette(width):
            check_row(page, ".swatch,#hud-quill,#hud-faces,#mute-btn,#pause-btn,#hud-ink .ink-pip")
            if width >= 620:
                check_row(page, "#frame-left-bar .tool-slot.active")
                # The key legend names at least movement, and stands clear of the bottom bar.
                check_row(page, "#hud-keys .key-chip")
                clear = page.evaluate("""() => document.querySelector('#hud-keys').getBoundingClientRect().bottom <=
                    document.querySelector('#frame-bottom').getBoundingClientRect().top""")
                self.assertTrue(clear, "The key legend covers the bottom bar")
            else:
                check_row(page, "#hud-hint")
                self.assertFalse(page.locator("#hud-keys").is_visible())

        # Layout fixtures advance the stage gate. Choices, palette, jab, mute and
        # result details all use the same controls as ordinary play.
        for transition, expected in [("on0DComplete", "1d"), ("on1DComplete", "2d"), ("on2DComplete", "3d")]:
            page.evaluate("gate => JeomJeom.debugEngine[gate]()", transition)
            page.clock.fast_forward(80)
            check_viewports(page, cards)
            if expected == "1d":
                # Leave the hit unshielded so both rendering preferences see the same feedback.
                i = page.evaluate("JeomJeom.getDebugState().augments.offered[0].ids.findIndex(id => id !== 'margin')")
                # A click that lands as the cards open is an action input, not a choice.
                tap(page, f'#augment-cards button[data-index="{i}"]')
                self.assertEqual(page.evaluate("JeomJeom.getDebugState().augments.pending"), 1)
                page.clock.fast_forward(400)
                tap(page, f'#augment-cards button[data-index="{i}"]')
            else:
                page.keyboard.press("Enter")
            for _ in range(36 if expected == "3d" else 6):
                page.clock.fast_forward(80)
            self.assertEqual(page.evaluate("JeomJeom.getDebugState().mode"), expected)
            if expected in ("1d", "2d"):
                check_viewports(page, palette)
                page.evaluate("JeomJeom.debugEngine.addDropToInventory('cobalt', 1)")
                page.clock.fast_forward(80)
                page.set_viewport_size({"width": 320, "height": 640})
                tap(page, '.swatch[data-color="cobalt"]')
                self.assertEqual(page.evaluate("JeomJeom.debugEngine.selectedColor"), "cobalt")
            if expected == "2d":
                # The lunge is not in the triangle's hands until the first face (or a quarter minute) has passed.
                page.keyboard.press("Space")
                page.clock.fast_forward(80)
                self.assertEqual(page.evaluate("JeomJeom.getDebugState().stage2d.lungeCd"), 0)
                page.evaluate("JeomJeom.debugEngine.stage2d.elapsed = JeomJeom.debugEngine.balance.d2.P2_LUNGE_UNLOCK_S")
                page.clock.fast_forward(80)
                page.keyboard.press("Space")
                page.clock.fast_forward(80)
                self.assertGreater(page.evaluate("JeomJeom.getDebugState().stage2d.lungeCd"), 0)
                shifted = page.evaluate("""() => {
                    const g=JeomJeom.debugEngine, ctx=g.ctx, draw=ctx.drawImage;
                    let shifted;
                    ctx.drawImage=function(source, ...args) {
                        if (source === g.paperBg) {
                            const {e,f}=ctx.getTransform();
                            shifted = Math.abs(e)+Math.abs(f) > 1e-6;
                        }
                        return draw.call(this, source, ...args);
                    };
                    try {
                        const inkBefore=g.ink;
                        g.damageEye(g.eyeX, g.eyeY);
                        if (g.ink !== inkBefore-1 || g.shakeTimer <= 0) throw Error('Expected an unshielded hit');
                        g._render();
                        return shifted;
                    } finally { ctx.drawImage=draw; }
                }""")
                self.assertEqual(shifted, motion != "reduce")

        check_viewports(page, lambda _: check_row(page, "#hud-ai-tools .ai-tool,#hud-ink .ink-pip"))
        # The tool slots are buttons: a tap is the same press as its number key.
        page.set_viewport_size({"width": 320, "height": 640})
        tap(page, '#hud-ai-tools .ai-tool[data-tool="voice"]')
        page.clock.fast_forward(80)
        self.assertEqual(page.evaluate("JeomJeom.getDebugState().stage3d.toolUses"), 1)
        self.assertTrue(page.evaluate("JeomJeom.debugEngine.audio.muted"))
        page.evaluate("JeomJeom.complete3D({ok:true})")
        page.clock.fast_forward(2100)
        tap(page, "#result-details summary")
        tap(page, "#augment-archive summary")

        def result(_):
            check_row(page, ".result-card,#result-stats>div,#result-actions button,#result-lineage,#result-credits")
            layout = page.locator(".result-card").evaluate("""card => {
                const children=[...card.children].filter(e => e.getBoundingClientRect().height);
                const overlapping=children.slice(1).filter((e,i) =>
                    children[i].getBoundingClientRect().bottom > e.getBoundingClientRect().top + 1);
                const credits=card.querySelector('#result-credits');
                credits.scrollIntoView({block:'nearest', behavior:'instant'});
                const c=credits.getBoundingClientRect(), r=card.getBoundingClientRect();
                return {overlapping:overlapping.map(e=>e.id), footer:c.bottom<=r.bottom+1 && c.top>=r.top-1};
            }""")
            self.assertEqual(layout, {"overlapping": [], "footer": True})
            self.assertTrue(page.locator("#btn-restart").is_enabled())
            self.assertTrue(page.locator("#btn-save-png").is_visible())

        check_viewports(page, result)
        self.assertFalse(errors, errors)


if __name__ == "__main__":
    main()
