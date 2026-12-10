"""Follow the first drawn face past the 12-part cutoff, through the fold, into the exported PNG."""
import base64
import os
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright

from gameplay_smoke import GAME, QuietHandler


DRAW_AND_FOLD = """async ({generation, stock}) => {
  const game = JeomJeom.debugEngine;
  game.restart(true);
  game.mode = '2d';
  game.reachedDimension = '2D';
  game.stage2d = game.stageFactories.create2D(game);
  game.stage2d.enter(118, 460);
  game.stage2d.drops.length = 0;
  game.generation = generation;
  game.dropsByColor = { ink: stock, cobalt: stock, ochre: 0, vermilion: 0 };
  game.ensureValidSelectedColor();
  if (stock) game.selectColor('cobalt');

  // Close the first face with the movement handler and its normal snap/cross logic.
  for (const key of ['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown']) {
    window.dispatchEvent(new KeyboardEvent('keydown', {key, code: key}));
    for (let tick = 0; tick < 17; tick++) game._fixedUpdate(1 / 60);
    window.dispatchEvent(new KeyboardEvent('keyup', {key, code: key}));
  }
  const first = game.firstArtworkFace;
  if (!first) throw Error('The keyboard loop did not close a face');
  const editor = game.firstFaceOutline;
  const cobaltLeft = game.dropsByColor.cobalt;
  const selected = game.selectedColor;

  // Twelve larger, distant faces evict the first from the combat inventory.
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const x = 405 + col * 185, y = 85 + row * 190;
      const outline = [[x,y], [x+145,y], [x+145,y+145], [x,y+145]];
      if (!game.stage2d._tryCommitFace(outline.map(([x,y]) => ({x,y})))) {
        throw Error(`Filler face (${row}, ${col}) was rejected`);
      }
    }
  }
  game._render();
  game.on2DComplete();
  const stage = game.stage3d;
  if (stage.phase !== 'intro') throw Error('Missing WebGL fold');
  for (let tick = 0; tick < 240 && stage.phase === 'intro'; tick++) stage.update(1 / 60, {});
  game._fixedUpdate(1 / 60);
  game._render();

  const canvas = document.querySelector('#editor-mark');
  const expected = canvas.cloneNode();
  const { drawEditorMark } = await import('./src/editor-marks.js');
  drawEditorMark(expected, 'blender', editor);
  return {
    first, cobaltLeft, selected, phase: stage.phase, method: game.firstFaceCloseMethod,
    editorOutline: editor.points.map(({x, y}) => [x, y]), editorColor: editor.color,
    foldedMarkMatches: canvas.toDataURL() === expected.toDataURL(),
    handoffFirst: stage.handoff.graphics.firstFace, parts: stage.parts.map(p => p.id),
  };
}"""


SAMPLE_PNG = """async ({png, outline}) => {
  const bitmap = new Image();
  bitmap.src = 'data:image/png;base64,' + png;
  await bitmap.decode();
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  const sample = ([x, y]) => Array.from(ctx.getImageData(Math.floor(x * canvas.width / 1280),
    Math.floor(y * canvas.height / 720), 1, 1).data).slice(0, 3);
  const edges = outline.map(([x, y], i) => {
    const next = outline[(i + 1) % outline.length];
    return sample([(x + next[0]) / 2, (y + next[1]) / 2]);
  });
  const center = outline.reduce(([cx, cy], [x, y]) => [cx + x, cy + y], [0, 0]);
  return {width: bitmap.width, height: bitmap.height, edges,
    inside: sample(center.map(sum => sum / outline.length))};
}"""


class FirstFaceArtwork(TestCase):
    def test_first_face_survives_selection_fold_and_export(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=GAME))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), args=[
                '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            ])
            page = browser.new_page(viewport={'width': 960, 'height': 640})
            page.goto(f'http://127.0.0.1:{server.server_port}/v1.html?qa&augments=off')
            page.wait_for_function('window.JeomJeom?.getDebugState().webgl3d')
            for generation, stock, color in ((3, 1, 'cobalt'), (1, 1, 'none'), (3, 0, 'none')):
                with self.subTest(generation=generation, stock=stock):
                    seen = page.evaluate(DRAW_AND_FOLD, {'generation': generation, 'stock': stock})
                    face = seen['first']
                    self.assertEqual(face, {'id': 'f1', 'elementColor': color, 'outline': seen['editorOutline']})
                    self.assertEqual(seen['editorColor'], color)
                    self.assertIn(seen['method'], ('snap', 'cross'))
                    self.assertEqual(seen['cobaltLeft'], stock - int(color == 'cobalt'))
                    self.assertEqual(seen['selected'], 'cobalt' if generation == 1 else 'ink')
                    self.assertEqual(seen['phase'], 'play')
                    self.assertTrue(seen['foldedMarkMatches'])
                    self.assertEqual(seen['handoffFirst'], face)
                    self.assertEqual(len(seen['parts']), 12)
                    self.assertNotIn(face['id'], seen['parts'])

                    page.evaluate('JeomJeom.complete3D({ok: true})')
                    with page.expect_download() as downloaded:
                        page.locator('#btn-save-png').click()
                    download = downloaded.value
                    self.assertTrue(download.suggested_filename.endswith('.png'))
                    png = base64.b64encode(download.path().read_bytes()).decode('ascii')
                    pixels = page.evaluate(SAMPLE_PNG, {'png': png, 'outline': face['outline']})
                    self.assertEqual((pixels['width'], pixels['height']), (1920, 1080))
                    r, g, b = pixels['inside']
                    if color == 'cobalt':
                        self.assertGreater(b - r, 25, pixels)
                        self.assertTrue(all(max(rgb) < 145 for rgb in pixels['edges']), pixels)
                    else:
                        self.assertGreater(min(r, g, b), 200, pixels)
                        self.assertTrue(all(max(rgb) < 195 for rgb in pixels['edges']), pixels)
            browser.close()


if __name__ == '__main__':
    main()
