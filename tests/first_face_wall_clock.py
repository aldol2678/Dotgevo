"""Time the first drawn face from a real keydown, including two augment choices."""
import argparse
import json
import os
import time
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread

from playwright.sync_api import sync_playwright

from gameplay_full_run import PaperRoute, direction, set_keys
from gameplay_smoke import GAME, QuietHandler


def play(page, url, method):
    page.goto(url + '?qa')
    page.wait_for_function("window.JeomJeom?.getDebugState().mode === 'ready'")
    page.wait_for_load_state('networkidle')
    # Both performance.now() inside the game and this independent deadline use real time.
    start = time.monotonic()
    page.keyboard.down('ArrowRight')
    held = {'ArrowRight'}
    route = PaperRoute()
    seen_choices = {}
    while time.monotonic() - start < 62:
        state, world = page.evaluate('() => [JeomJeom.getDebugState(), JeomJeom.getWorldEntities()]')
        first = state['firstDirectFace']
        if first:
            result = {**first, 'seed': page.evaluate('JeomJeom.debugEngine.seed'),
                      'method': state['firstFaceCloseMethod'], 'timeTo2dMs': state['time1dEndMs']}
            print(json.dumps(result), flush=True)
            assert first['route'] == 'direct' and not any(first['caps'].values()), result
            assert first['methods'] == [method, method], result
            assert state['firstFaceCloseMethod'] in ('snap', 'cross'), result
            assert first['wallMs'] <= 60000, result
            return

        pending = state['augments']['pending']
        if pending is None:
            keys = direction(state, world, route)
        else:
            keys = set()
            first_seen = seen_choices.setdefault(pending, time.monotonic())
            if method == 'manual' and time.monotonic() - first_seen >= 1.25:
                page.keyboard.press('Enter')
        set_keys(page, held, keys)
        held = keys
        page.wait_for_timeout(55)
    raise AssertionError(f"Timed out in {state['mode']} (wall {state['wallMs']}ms, "
                         f"play {state['timeMs']}ms, choices {state['augments']['picks']})")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--method', choices=['manual', 'auto'], required=True)
    args = parser.parse_args()
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(GAME)))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), args=[
                '--disable-accelerated-2d-canvas', '--use-gl=angle', '--use-angle=swiftshader',
                '--enable-unsafe-swiftshader',
            ])
            try:
                page = browser.new_page(viewport={'width': 1280, 'height': 720})
                play(page, f'http://127.0.0.1:{server.server_port}/v1.html', args.method)
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
