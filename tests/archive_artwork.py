"""Compare archive pixels across known run histories, including the downloaded PNG."""
import base64
import os
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright

from gameplay_smoke import GAME, QuietHandler


# Sample gameplay coordinates on the actual preview, 480px recent thumbnail and downloaded PNG.
SAMPLE = """async ([source, url]) => {
    let canvas = document.querySelector('#archive-canvas');
    if (source !== 'preview') {
        const image = new Image();
        image.src = source === 'thumbnail'
            ? JSON.parse(localStorage.getItem('jeomjeom_recent_v110'))[0].thumb : url;
        await image.decode();
        canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext('2d').drawImage(image, 0, 0);
    }
    const ctx = canvas.getContext('2d'), scale = canvas.width / 1280;
    function pixels(x,y,w=1,h=1) {
        return [...ctx.getImageData(Math.round(x*scale), Math.round(y*scale),
            Math.max(1,Math.round(w*scale)), Math.max(1,Math.round(h*scale))).data];
    }
    const centers = [160,360,560,760,960];
    const seals = centers.map(x => {
        const patch = pixels(x-13,167,26,26);
        for (let i=0; i<patch.length; i+=4) {
            if (patch[i]-patch[i+1]>55 && patch[i]-patch[i+2]>55) return true;
        }
        return false;
    });
    return {size:[canvas.width,canvas.height], phantom:pixels(634,336,6,6),
        dots:pixels(357,317,6,6), lonePoint:pixels(277,109,8,8),
        edge:pixels(118,170,4,12), inside:pixels(178,184),
        seals};
}"""


def render(page, kind):
    page.evaluate("""kind => {
        const game = JeomJeom.debugEngine;
        game.restart(true);
        game.seed = 7291;
        game.selectedColor = 'vermilion';
        const counts = {empty:0, point:0, pencil:1, colored:5, single:1, purified:5, graphics:5};
        const count = counts[kind];
        game.reachedDimension = count ? '2D' : '0D';
        game.dotPath = count ? [{x:25,y:25},{x:35,y:35}] : [];
        if (kind === 'point') game.dotPath.push({x:281,y:113});
        const faces = [160,360,560,760,960].slice(0,count).map((x,i) => {
            const outline = [[x-40,140],[x+40,140],[x+40,220],[x-40,220]];
            const face = {id:'paper-'+i, pos:{x,y:180}, areaPx2:6400, outline,
                elementColor:kind === 'pencil' ? 'none' : 'cobalt',
                purified:kind === 'single' || kind === 'purified'};
            if (kind === 'single') face.points = outline.map(([px,py]) => ({x:px,y:py}));
            return face;
        });
        if (kind === 'purified') {
            // Older 3D payload: outlines carried in the handoff, with no optional legacy block.
            game.reachedDimension = '3D';
            game.lastHandoffState = {collectedFaces: faces};
        } else if (kind === 'graphics') {
            game.reachedDimension = '3D';
            // One face also survives among the parts and as the first-face outline. Print it once.
            game.lastHandoffState = {collectedFaces: [faces[0]], graphics: {
                firstFace: faces[0], purifiedFaces: faces.map(f => ({...f, purified:true})),
            }};
        } else game.collectedFaces = faces;
        game.facesTotal = faces.length;
        game.finishRun(kind === 'purified');
    }""", kind)
    with page.expect_download() as download:
        page.locator('#btn-save-png').click()
    data = download.value.path().read_bytes()
    assert data[:8] == b'\x89PNG\r\n\x1a\n'
    url = 'data:image/png;base64,' + base64.b64encode(data).decode('ascii')
    return {source: page.evaluate(SAMPLE, [source, url if source == 'png' else ''])
            for source in ('preview', 'thumbnail', 'png')}


class ArchiveArtwork(TestCase):
    def test_only_recorded_geometry_and_purification_are_printed(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(GAME)))
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        Thread(target=server.serve_forever, daemon=True).start()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
                                                  args=['--disable-webgl'])
            page = browser.new_page(accept_downloads=True)
            page.goto(f'http://127.0.0.1:{server.server_port}/v1.html?qa&augments=off')
            page.wait_for_function('window.JeomJeom?.debugEngine')
            # Check that a paid hit and an earned vertex become authentic, single-use marks.
            marks = page.evaluate("""() => {
                const game = JeomJeom.debugEngine;
                game.restart(true);
                game.mode = '0d';
                game.invulnTimer = 0;
                game.damageEye(255, 255);
                game.mode = '1d';
                game.addVertex(240, 240);
                game.addVertex(750, 510);
                game.mode = '2d';
                game.reachedDimension = '2D';
                const stage = game.stage2d = game.stageFactories.create2D(game);
                stage.enter();
                const rect = (x,y,w,h) => [{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
                const first = stage._tryCommitFace(rect(190, 190, 120, 120));
                const rejected = stage._tryCommitFace(rect(190, 190, 120, 120));
                const next = stage._tryCommitFace(rect(190, 190, 240, 120));
                const state = game.buildHandoffSnapshot();
                return {first, rejected, next, marks: stage.legacyMarks.map(m => !!m.purified),
                    saved: state.graphics.purifiedFaces.map(f => f.id),
                    annotated: state.collectedFaces.filter(f => f.purified).map(f => f.id)};
            }""")
            self.assertEqual(marks, {'first': True, 'rejected': 'rejected', 'next': True,
                                     'marks': [True, False, True], 'saved': ['f1'], 'annotated': ['f1']})
            scenarios = ('empty', 'point', 'pencil', 'colored', 'single', 'purified', 'graphics')
            runs = {kind: render(page, kind) for kind in scenarios}
            for source, size in [('preview', [960, 540]), ('thumbnail', [480, 270]), ('png', [1920, 1080])]:
                with self.subTest(source=source):
                    blank, point, pencil, colored, single, purified, graphics = [runs[k][source] for k in scenarios]
                    self.assertEqual(blank['size'], size)
                    self.assertEqual(blank['phantom'], pencil['phantom'], 'invented central face')
                    self.assertEqual(blank['dots'], pencil['dots'], 'invented dot trail')
                    self.assertNotEqual(point['lonePoint'], blank['lonePoint'], 'missing recorded 0D point')
                    self.assertEqual(point['dots'], blank['dots'], 'single point created extra dots')
                    self.assertNotEqual(blank['edge'], pencil['edge'], 'missing recorded outline')
                    self.assertEqual(blank['inside'], pencil['inside'], 'pencil face was filled')
                    self.assertLess(colored['inside'][0], blank['inside'][0] - 15, 'missing cobalt patch')
                    self.assertEqual(colored['inside'], purified['inside'], 'purification changed the pigment')
                    self.assertEqual(colored['seals'], [False] * 5, 'stamp on unpurified face')
                    self.assertEqual(single['inside'], colored['inside'], 'single marked face lost its fill')
                    self.assertEqual(single['seals'], [True, False, False, False, False])
                    self.assertEqual(purified['seals'], [True] * 5, 'missing vermilion stamp')
                    self.assertEqual(graphics['inside'], colored['inside'], 'duplicate first-face pigment')
                    self.assertEqual(graphics['seals'], [True] * 5, 'lost a recorded face outside the parts')
            browser.close()


if __name__ == '__main__':
    main()
