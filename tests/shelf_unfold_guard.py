"""3D first-play blockers (GDD v1.5 §9.1-46): the 3/9 shelf cue and no hits while a diamond unfolds.

Keyboard input moves the player through the real route. The only fixtures are the empty-inventory
fold (`debugSkipTo3D`) and, for the guard checks, one wad or star put on the player so the ordinary
contact code runs on a known frame. Set SHOTS=dir to save the shelf screenshots.
"""
import os
from datetime import datetime, timedelta, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright

from gameplay_smoke import GAME, QuietHandler
from gameplay_zero_part_clear import KeyboardRoute, observe

# Put a live wad (or a star) on the player; the next fixed step runs the normal contact check.
TOUCH = """(kind) => {
    const s = JeomJeom.debugEngine.stage3d;
    const p = s.player;
    if (kind === 'wad') {
        const bu = s.bullets.find(b => !b.active);
        Object.assign(bu, { active: true, src: 'turret_0', x: p.x, y: p.y + 0.36, z: p.z, vx: 0, vy: 0, vz: 0, life: 1 });
        bu.mesh.visible = true;
        return bu.src;
    }
    const e = s.enemies.find(e => e.type === 'star');
    Object.assign(e, { alive: true, pop: 1, pause: 0, stun: 0, x: p.x + 0.2, y: 0, z: p.z, refold: 0, deathT: 0 });
    e.mesh.visible = true;
    return e.id;
}"""


def events(state, name):
    return [e for e in state["trackLog"] if e["name"] == name]


class ShelfAndUnfoldGuard(TestCase):
    def setUp(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(GAME)))
        self.addCleanup(server.server_close)
        Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.shutdown)
        pw = sync_playwright().start()
        self.addCleanup(pw.stop)
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
            "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        ])
        self.addCleanup(browser.close)
        self.page = page = browser.new_page(viewport={"width": 1280, "height": 720})
        self.errors = []
        page.on("pageerror", lambda error: self.errors.append(str(error)))
        now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        page.clock.install(time=now)
        page.clock.pause_at(now + timedelta(seconds=1))
        self.advance = page.clock.fast_forward
        with page.expect_response(lambda res: res.url.endswith("/balance.json")) as loaded:
            page.goto(f"http://127.0.0.1:{server.server_port}/v1.html?qa&augments=off")
        self.balance = loaded.value.json()
        page.wait_for_load_state("networkidle")
        self.assertTrue(page.evaluate("JeomJeom.getDebugState().webgl3d"))
        self.assertEqual(page.evaluate("JeomJeom.debugSkipTo3D({ loops: [], drops: {} })"), {"ok": True, "faces": 0})
        for _ in range(60):
            self.advance(80)
            if page.evaluate("JeomJeom.getDebugState().stage3d?.phase") == "play":
                break
        self.route = KeyboardRoute(page, self.advance)

    def release(self):
        for key in self.route.held:
            self.page.keyboard.up(key)
        self.route.held = set()

    def settle(self, ms):
        """Hands off the keys for `ms`, in the same 80ms slices the route uses (one jump would run one frame)."""
        self.release()
        for _ in range(-(-ms // 80)):
            self.advance(80)
        self.route.state = observe(self.page)
        return self.route.state

    def touch(self, kind, frames=3):
        source = self.page.evaluate(TOUCH, kind)
        for _ in range(frames):
            self.advance(40)
        self.route.state = observe(self.page)
        return source

    def test_unfolding_diamond_ignores_hits_then_rules_return(self):
        d3 = self.balance["d3"]
        first, second = d3["P3_DIAMONDS"][0], d3["P3_DIAMONDS"][1]
        need = d3["P3_DIAMOND_UNFOLD_S"]
        route = self.route
        # Enemies hold still through the arrival grace; wait it out so the star's own contact check runs.
        while route.state["stage"]["stageS"] < d3["P3_GRACE_S"]:
            self.settle(80)

        # Stand on the first diamond until it is a fifth open, then let a wad and a star touch you.
        route.until("first diamond unfolding", lambda s: s["stage"]["unfold"] >= 0.2, (first["x"], first["z"]))
        state = self.settle(0)
        ink, shields = state["ink"], state["stage"]["shields"]
        for kind in ("wad", "star"):
            source = self.touch(kind)
            state = route.state
            if kind == "wad" and os.environ.get("SHOTS"):
                self.page.screenshot(path=f"{os.environ['SHOTS']}/unfold_touch.png")
            self.assertLess(state["stage"]["unfold"], 1, f"{kind}: the guard check must land while unfolding")
            self.assertEqual(state["ink"], ink, f"{kind} took ink while the diamond unfolded")
            self.assertEqual(state["stage"]["shields"], shields)
            self.assertEqual(events(state, "3d_hit"), [])
            guards = [e for e in events(state, "3d_guard") if e["sourceId"] == source]
            self.assertEqual(len(guards), 1, f"{kind}: {state['trackLog'][-4:]}")
            self.assertEqual(guards[0]["diamondsTaken"], 0)
        self.assertFalse(any(w["sourceId"] == "turret_0" for w in state["world"]["bullets"]),
                         "a wad that touched you is spent, so it cannot land after the guard ends")
        # Nothing was granted: no invulnerability carried past the guard.
        self.assertEqual(self.page.evaluate("JeomJeom.debugEngine.invulnTimer"), 0)
        # The bounced star would come back for you once the diamond opens (that is the usual rule);
        # send it home so the next check reads one known touch.
        self.page.evaluate("""() => {
            const e = JeomJeom.debugEngine.stage3d.enemies.find(e => e.type === 'star');
            Object.assign(e, { x: e.home.x, z: e.home.z, pause: 99, aggro: 0 });
        }""")

        # Keep standing: the diamond still opens on time (the wad did not knock you off it).
        route.until("first diamond taken", lambda s: s["stage"]["diamondsTaken"] == 1, (first["x"], first["z"]))
        state = self.settle(0)
        self.assertEqual(state["stage"]["unfold"], -1)

        # Opened: the ordinary rule is back on the very next touch.
        source = self.touch("wad")
        state = route.state
        hits = events(state, "3d_hit")
        self.assertEqual(len(hits), 1, state["trackLog"][-4:])
        self.assertEqual((hits[0]["sourceId"], hits[0]["outcome"]), (source, "ink"))
        self.assertEqual(state["ink"], ink - 1)

        # Stepping off part-way also ends the guard: walk onto the next diamond, leave it, get touched.
        state = self.settle(int(self.balance["common"]["INVULN_S"] * 1000) + 200)
        self.assertEqual(self.page.evaluate("JeomJeom.debugEngine.invulnTimer"), 0, state["trackLog"][-3:])
        route.until("second diamond unfolding", lambda s: s["stage"]["unfold"] >= 0.2, (second["x"], second["z"]))
        route.until("stepped off the second diamond", lambda s: s["stage"]["unfold"] == -1,
                    (second["x"] + 1.4, second["z"]))
        state = self.settle(0)
        self.assertLess(state["stage"]["diamondsTaken"], 2)
        ink = state["ink"]
        self.touch("wad")
        state = route.state
        self.assertEqual(state["ink"], ink - 1, "off the diamond the wad must land as usual")
        self.assertEqual(len(events(state, "3d_hit")), 2)
        self.assertLess(0, need)
        self.assertFalse(self.errors, self.errors)

    def test_shelf_cue_from_the_floor_to_the_first_landing(self):
        d3 = self.balance["d3"]
        diamonds = d3["P3_DIAMONDS"]
        route = self.route
        shots = os.environ.get("SHOTS")
        world = route.state["world"]
        cliff = world["cliff"]
        on_shelf = [d["x"] > cliff["x"] for d in diamonds]
        self.assertEqual(on_shelf.index(True), 3, "the first shelf diamond is the fourth (3/9)")

        # Diamonds 1–3 are on the floor: no shelf cue yet.
        for i in range(3):
            route.until(f"diamond {i + 1}", lambda s, i=i: s["stage"]["diamondsTaken"] == i + 1,
                        (diamonds[i]["x"], diamonds[i]["z"]))
            if i < 2:  # the third take raises the third stair, which is what opens the route
                self.assertFalse(route.state["stage"]["cue"]["climb"])

        # 3/9 on the floor, far from the stairs: once the third stair has risen, the stair entry shows
        # its Space · Jump arrow anyway.
        for _ in range(40):
            state = self.settle(80)
            if state["stage"]["cue"]["climb"]:
                break
        state = self.settle(300)  # the arrow fades in over about 0.2s
        steps = state["world"]["steps"]
        stairs = [s for s in steps if s["base"] == 0 and s["top"] < cliff["top"]]
        base, top = stairs[0], max(stairs, key=lambda s: s["top"])
        mid = (base["z0"] + base["z1"]) / 2
        self.assertEqual(state["stage"]["stepsUp"], 3)
        player = state["world"]["player"]
        self.assertGreater(base["x0"] - player["x"], d3["P3_CUE_JUMP_RANGE"], "start out of the old cue range")
        cue = state["stage"]["cue"]
        self.assertTrue(cue["climb"], cue)
        self.assertTrue(cue["jump"], cue)
        self.assertFalse(cue["shelf"], cue)
        self.assertEqual(self.page.locator("#hud-prompt-text").inner_text(), "Climb the steps to the shelf")
        if shots:
            self.page.screenshot(path=f"{shots}/shelf_floor_after.png")

        # Up the stairs: the stair arrow gives way to the one onto the shelf.
        route.waypoint(base["x0"] - 0.75, mid)
        route.waypoint((top["x0"] + top["x1"]) / 2, mid, top["top"], jump=True)
        state = self.settle(800)  # land the last hop
        self.assertTrue(state["stage"]["onGround"])
        self.assertAlmostEqual(state["world"]["player"]["y"], top["top"], places=2)
        cue = state["stage"]["cue"]
        self.assertTrue(cue["climb"] and cue["shelf"], cue)
        self.assertFalse(cue["jump"], cue)
        if shots:
            for _ in range(20):  # a clean frame: no crumple from a wad taken on the way up
                if self.page.evaluate("JeomJeom.debugEngine.invulnTimer") == 0:
                    break
                self.settle(80)
            self.page.screenshot(path=f"{shots}/shelf_topstep_after.png")

        # The first landing on the shelf ends the cue for this run; the fourth diamond is then reachable.
        route.waypoint(cliff["x"] + 0.48, mid, cliff["top"], jump=True)
        state = self.settle(300)
        cue = state["stage"]["cue"]
        self.assertFalse(cue["climb"] or cue["shelf"] or cue["jump"], cue)
        self.assertEqual(self.page.locator("#hud-prompt-text").inner_text(), "Stand on a vermilion diamond")
        route.until("diamond 4", lambda s: s["stage"]["diamondsTaken"] == 4, (diamonds[3]["x"], diamonds[3]["z"]))
        self.assertFalse(self.errors, self.errors)


if __name__ == "__main__":
    main()
