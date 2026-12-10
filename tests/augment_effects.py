"""Pick all twelve cards in the live dialog and exercise their effects in controlled Chromium fixtures."""
import os
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright

from augment_choices import GAME, QuietHandler


# All three chosen cards must occur in this seed's ordinary (non-overridden) offers.
BUILDS = [
    (2, ['double_stroke', 'reverberation', 'paper_wings']),
    (2, ['magnetism', 'purification', 'architect']),
    (1, ['margin', 'precision', 'restore']),
    (5, ['velocity', 'long_memory', 'fortress']),
]

# Prepare a reproducible encounter in each live stage. Traversal and the wall-clock gate
# have separate tests; these fixtures do not represent four end-to-end clears.
PREPARE = {
    'stage1d': """
        s.enemies = []; s.looseDrops = [];
        s.vx = 0; s.vy = 0;
    """,
    'stage2d': """
        s.enemies = []; s.drops = []; s.legacyMarks = [];
        g.dropsByColor = { ink: 0, cobalt: 0, vermilion: 0, ochre: 0 };
        const square = [{x:100,y:150}, {x:190,y:150}, {x:190,y:240}, {x:100,y:240}];
    """,
    'stage3d': """
        if (!s.isWebGL) throw Error('WebGL effects require the real 3D scene');
        if (s.phase === 'intro') s.update(3, {});
        if (s.phase !== 'play') throw Error('Fold did not enter play');
    """,
}

EFFECTS = {
    'double_stroke': ("""
        s._spawnGearAt(s.x + 40, s.y, 1);
        s._updateEnemiesAndCuts(0, false);
        s._spawnGearAt(s.echo.x2, s.echo.y2, 1);
        s.enemies[0].hp = 1;
        s._updateEcho(dt);
        return [s.cutsCount, s.enemies.length];
    """, [1, 0]),
    'magnetism': ("""
        s.looseDrops.push({ x:s.x + 40, y:s.y, vx:0, vy:0, age:0, color:'cobalt' });
        const before = s.dropsRecoveredIn1D;
        s._updateLooseDrops(0);
        return s.dropsRecoveredIn1D - before;
    """, 1),
    'margin': ("""
        g.ink = 3; g.invulnTimer = 0;
        const combo = g.combo;
        g.damageEye(s.x, s.y);
        return [g.ink, g.augmentCharges.margin, g.combo === combo];
    """, [3, 0, True]),
    'velocity': ("""
        s.pads = [];
        if (g.legacyMarks) g.legacyMarks.smudges = [];
        s.boostLeft = s.smudgeLeft = 0;
        s.update(dt, {right:true, mouseX:0, mouseY:0});
        const ordinary = s.b.P1_MOVE_SPEED * Math.min(dt / s.b.P1_INERTIA_S, 1);
        return Math.round(100 * s.vx / ordinary);
    """, 112),
    'reverberation': ("""
        s.enemies = [195, 202, 214].map(x => ({type:'gray', x, y:180, r:10, stuck:false}));
        s._tryCommitFace(square, {closedBy:'cross'});
        const stuns = s.enemies.map(e => e.stunLeft || 0);
        s.enemies = [];
        return stuns;
    """, [0.65, 0.65, 0]),
    'purification': ("""
        const before = g.dotsCollectedTotal;
        s._tryCommitFace(square, {closedBy:'snap'});
        return [g.dropsByColor.ink, g.dotsCollectedTotal - before];
    """, [1, 0]),
    'precision': ("""
        s.trail = [[400,320], [470,320], [540,320], [540,400], [540,460], [460,460], [400,460], [400,410]]
            .map(([x,y]) => ({x, y, age:0}));
        s.x = 400; s.y = 366; // 46 px from the starting point; base snap is 40 px.
        s._updateTrailAndClose(dt);
        return g.collectedFaces[0]?.closedBy;
    """, 'snap'),
    'long_memory': ("""
        const oldest = {x:100, y:200, age:7.2};
        s.trail = [oldest, {x:180,y:200,age:0.4}, {x:260,y:200,age:0}, {x:340,y:200,age:0}];
        s.trailLen = 240; s.x = 340; s.y = 200;
        s._updateTrailAndClose(dt);
        const retained = s.trail.includes(oldest);
        s._updateTrailAndClose(0.85);
        return [retained, s.trail.includes(oldest)];
    """, [True, False]),
    'paper_wings': ("""
        const p = s.player;
        p.onGround = true; p.vy = 0; p.y = s._groundAt(p.x, p.z);
        s._updatePlayer(dt, {spacePressed:true});
        const jump = (p.vy + s.b.P3_GRAVITY * dt) / s.b.P3_JUMP_V;
        p.y = 2; p.vx = s.b.P3_SPEED * 1.1;
        s._updatePlayer(dt, {right:true});
        return [Math.round(100 * jump), Math.round(100 * p.vx / s.b.P3_SPEED)];
    """, [110, 110]),
    'architect': ("""
        const step = s.steps[0], box = s.b.P3_STEP_BOXES[0];
        const landing = (step.z1 - step.z0) / (box.z1 - box.z0);
        return [Math.round(100 * landing), Math.round(100 * step.mesh.scale.z), s.platforms.length];
    """, [115, 115, 0]),
}

HIT_FIXTURE = """
    s.shields = []; g.invulnTimer = 0; g.ink = 3;
    const before = g.augmentCharges[id];
    s._hurtPlayer('star_contact', 'augment-fixture');
    const event = g.trackLog.filter(e => e.name === '3d_hit').at(-1);
    return [before, g.augmentCharges[id], g.ink, event.outcome, event.inkAfter];
"""
EFFECTS['restore'] = (HIT_FIXTURE, [1, 0, 3, 'ink', 3])
EFFECTS['fortress'] = (HIT_FIXTURE, [1, 0, 3, 'fortress', 3])

GATES = [
    ('stage1d', 'JeomJeom.debugEngine.stage0d.completeByTimeCap()'),
    ('stage2d', 'JeomJeom.debugEngine.stage1d.completeByTimeCap()'),
    ('stage3d', 'JeomJeom.debugEngine.on2DComplete()'),
]


class AugmentEffects(TestCase):
    def test_twelve_selected_effects(self):
        server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=GAME))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                executable_path=os.environ.get('CHROMIUM_PATH'),
                args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
            )
            for seed, cards in BUILDS:
                page = browser.new_page(viewport={'width': 820, 'height': 560})
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                try:
                    page.clock.install(time='2030-01-01T00:00:00Z')
                    page.goto(f'http://127.0.0.1:{server.server_port}/v1.html?qa')
                    page.wait_for_function("window.JeomJeom?.getDebugState().webgl3d")
                    # Slow software rendering must not let the real three-second auto-pick beat a fixture.
                    # The separate choice-clock test validates that deadline.
                    page.clock.pause_at('2030-01-01T01:00:00Z')
                    page.evaluate('seed => JeomJeom.debugEngine._initRunState(seed)', seed)
                    page.keyboard.press('ArrowUp')
                    for card, (stage, gate) in zip(cards, GATES):
                        page.evaluate(gate)
                        index = page.evaluate('id => JeomJeom.debugEngine.choice.offer.ids.indexOf(id)', card)
                        self.assertGreaterEqual(index, 0, (seed, card))
                        if index != 1:
                            page.keyboard.press('ArrowLeft' if index == 0 else 'ArrowRight')
                        page.keyboard.press('Enter')
                        fixture, expected = EFFECTS[card]
                        code = f'id => {{ const g = JeomJeom.debugEngine, s = g.{stage}, dt = 1/60; {PREPARE[stage]} {fixture} }}'
                        self.assertEqual(page.evaluate(code, card), expected, card)
                    self.assertEqual(page.evaluate('JeomJeom.getDebugState().handoffPayload.augments.picks'), cards)
                    self.assertFalse(errors, errors)
                finally:
                    page.close()
            browser.close()


if __name__ == '__main__':
    main()
