"""Route mode in Chromium: the opt-in course with a fork after PAINT.

Real keys and clicks choose the file. Both files reach the VIEWPORT boss, the same seed offers the same
rewards, and the default run's saved records stay as they were. Set V2_SHOTS=<dir> to save screenshots.
"""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest import TestCase, main

from playwright.sync_api import sync_playwright


GAME = Path(__file__).resolve().parents[1] / "games" / "jeomjeom"
API = "window.__dotgevoV2"
STATE = f"{API}?.getDebugState()"
LOCK_MS = 450  # past ROUTE.CONFIRM_LOCK_S

# Clear the board and fill the tear gauge: the door comes on the next step.
CALL_DOOR = """() => {
  const g = window.__dotgevoV2.game;
  g.entities = [];
  g.timers.pixel = g.timers.brush = g.timers.tool = Infinity;
  g.rip = g.WT.RIP_GOAL;
}"""
# Loop the door, as a closed line round it would.
LOOP_DOOR = """() => {
  const g = window.__dotgevoV2.game, d = g.entities.find(e => e.kind === g.window.exitKind);
  g.entities = [d];
  g.player.x = d.x + 90; g.player.y = d.y;
  g.trail.reset(g.player.x, g.player.y);
  g._resolveLoop({ loop: [{ x: d.x - 80, y: d.y - 80 }, { x: d.x + 80, y: d.y - 80 }, { x: d.x + 80, y: d.y + 80 }, { x: d.x - 80, y: d.y + 80 }],
    centroid: { x: d.x, y: d.y }, closedBy: 'cross' });
}"""
# Where a map entry or a relic card is on the page (the canvas may be scaled).
MAP_POINT = """async ([type, index]) => {
  const { mapEntries } = await import('./src/v2/route-ui.js');
  const e = mapEntries(window.__dotgevoV2.game).find(e => e.type === type && e.index === index);
  const c = document.querySelector('canvas'), r = c.getBoundingClientRect();
  return [r.left + (e.x + e.w / 2) * r.width / c.width, r.top + (e.y + e.h / 2) * r.height / c.height];
}"""
RELIC_POINT = """async (index) => {
  const { rewardAt } = await import('./src/v2/route-ui.js');
  const g = window.__dotgevoV2.game, c = document.querySelector('canvas'), r = c.getBoundingClientRect();
  for (let x = 0; x < c.width; x += 6) if (rewardAt(g, x, 320) === index && rewardAt(g, x + 60, 320) === index) {
    return [r.left + (x + 60) * r.width / c.width, r.top + 320 * r.height / c.height];
  }
  return null;
}"""
# The confirm lock is measured on performance.now(). Holding that clock still while a screen opens keeps the
# lock shut for as long as the test needs, however slow the machine is; letting go runs it out as usual.
CLOCK = """(() => {
  const real = performance.now.bind(performance);
  let held = null;
  performance.now = () => held ?? real();
  window.holdClock = (on) => { held = on ? real() : null; };
})();"""
BASE_KEYS = """() => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('dotgevo_v2_') && !k.startsWith('dotgevo_v2_route_'))
  .sort().map(k => [k, localStorage.getItem(k)]))"""
ROUTE_KEYS = """() => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('dotgevo_v2_route_'))
  .sort().map(k => [k, localStorage.getItem(k)]))"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class V2Route(TestCase):
    @classmethod
    def setUpClass(cls):
        handler = partial(QuietHandler, directory=str(GAME))
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        cls.url = f"http://127.0.0.1:{cls.server.server_port}/"
        Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def open(self, query="", storage=None):
        context = self.browser.new_context(viewport={"width": 1280, "height": 720})
        self.addCleanup(context.close)
        if storage:
            context.add_init_script(
                "if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');"
                + "".join(f"localStorage.setItem({k!r}, {v!r});" for k, v in storage.items())
                + "}"
            )
        context.add_init_script(CLOCK)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto(self.url + query)
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        return page, errors

    def shot(self, page, name):
        out = os.environ.get("V2_SHOTS")
        if out:
            Path(out).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(Path(out) / f"{name}.png"))

    def mode(self, page, mode):
        page.wait_for_function(f"{STATE}?.mode === '{mode}'")

    def through_door(self, page, then, locked=False):
        """Open the door of the room being played and loop it. `locked`: the screen that opens stays in its confirm lock."""
        page.evaluate(CALL_DOOR)
        page.wait_for_function(f"{STATE}.exitSpawned")
        if locked:
            page.evaluate("window.holdClock(true)")
        page.evaluate(LOOP_DOOR)
        self.mode(page, then)
        self.frame(page)  # the page has drawn the new screen (in play the loop closes inside a frame)

    def frame(self, page):
        page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")

    def unlock(self, page):
        page.evaluate("window.holdClock(false)")
        page.wait_for_timeout(LOCK_MS)

    def to_boss(self, page):
        """Past the tear into VIEWPORT (taking the tool card it offers, as in the default run) until the boss is in."""
        page.wait_for_function(f"{STATE}.window === 'viewport' && ['play', 'augment'].includes({STATE}.mode)")
        if page.evaluate(STATE)["mode"] == "augment":
            page.wait_for_timeout(LOCK_MS)
            page.keyboard.press("Space")
            self.mode(page, "play")
        page.wait_for_function(f"{STATE}.window === 'viewport' && !!{STATE}.boss", timeout=20000)
        return page.evaluate(STATE)

    # ------------------------------------------------------------------------------------------ title
    def test_route_mode_is_opt_in_on_the_title_and_not_remembered(self):
        page, errors = self.open("?seed=3")
        canvas = "document.querySelector('canvas').dataset"
        self.assertFalse(page.evaluate(f"{API}.route()"), "a visit opens on the default run")
        self.assertNotIn("route", page.evaluate(STATE))
        self.assertIsNone(page.evaluate(f"{canvas}.route ?? null"))
        self.shot(page, "route-0-title-default")
        page.keyboard.press("r")
        s = page.evaluate(STATE)
        self.assertEqual(s["mode"], "ready", "switching the mode does not start the run")
        self.assertEqual(s["route"]["path"], ["txt"])
        page.wait_for_function(f"{canvas}.route === 'on'")
        self.shot(page, "route-1-title-route")
        chip = page.evaluate(
            """async () => {
              const { ROUTE_CHIP: b } = await import('./src/v2/studio.js');
              const c = document.querySelector('canvas'), r = c.getBoundingClientRect();
              return [r.left + (b.x + b.w / 2) * r.width / c.width, r.top + (b.y + b.h / 2) * r.height / c.height];
            }"""
        )
        page.mouse.click(*chip)
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], "route" in s), ("ready", False), "a click on the chip switches back, and only switches")
        page.mouse.click(*chip)
        self.assertTrue(page.evaluate(f"{API}.route()"))
        # once the run is on, the mode stays
        page.keyboard.down("d")
        self.mode(page, "play")
        page.keyboard.up("d")
        page.keyboard.press("r")
        page.mouse.click(*chip)
        self.assertTrue(page.evaluate(f"{API}.route(false)"), "the QA call cannot switch a run either")
        self.assertIn("route", page.evaluate(STATE))
        self.assertEqual(page.evaluate(ROUTE_KEYS), {}, "choosing the mode stores nothing")
        page.reload()
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertFalse(page.evaluate(f"{API}.route()"), "the next visit is the default run again")
        page.goto(self.url + "?seed=3&mode=route")
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertTrue(page.evaluate(f"{API}.route()"), "a link can open route mode")
        self.assertEqual(errors, [])

    # ------------------------------------------------------------------------------------------ keyboard
    def test_keyboard_opens_the_storm_room_takes_a_relic_and_reaches_the_boss(self):
        page, errors = self.open("?mode=route&seed=7&window=1&god=1")
        page.keyboard.press("w")
        self.mode(page, "play")
        self.through_door(page, "map", locked=True)
        before = page.evaluate(STATE)
        self.assertEqual(before["route"]["map"]["options"], ["storm", "desk"])
        self.assertEqual(before["window"], "paint")
        # A dash press that lands as the map opens must not open a file; Escape and P do nothing here.
        page.keyboard.press("Space")
        page.keyboard.press("Enter")
        page.keyboard.press("Escape")
        page.keyboard.press("p")
        self.assertEqual(page.evaluate(STATE), before)
        self.unlock(page)
        page.keyboard.press("Escape")
        page.keyboard.press("p")
        self.assertEqual(page.evaluate(STATE), before)
        page.keyboard.press("s")
        self.assertEqual(page.evaluate(f"{API}.mapFocus()"), 1)
        page.keyboard.press("ArrowDown")
        self.assertEqual(page.evaluate(f"{API}.mapFocus()"), 2, "the supply found here can be reached by key")
        page.keyboard.press("ArrowUp")
        page.keyboard.press("w")
        self.assertEqual(page.evaluate(f"{API}.mapFocus()"), 0)
        self.shot(page, "route-2-map-keyboard")
        page.keyboard.down("Enter")
        self.mode(page, "play")
        s = page.evaluate(STATE)
        self.assertEqual((s["window"], s["windowIndex"], s["route"]["room"], s["route"]["path"]), ("paint", 1, "STORM", ["paint", "storm"]))
        self.assertEqual(s["ripGoal"], 16)
        self.assertGreaterEqual(s["entities"].get("brush", 0), 1)
        page.wait_for_function(f"{STATE}.windowTime > 2.6")
        self.shot(page, "route-3-storm-room")
        # Enter is still held when the room is cleared: a held key takes no relic.
        self.through_door(page, "reward", locked=True)
        page.keyboard.down("Enter")
        page.keyboard.press("Space")  # a fresh press inside the lock takes nothing either
        offer = page.evaluate(STATE)["route"]["offer"]
        self.assertEqual(sorted(offer), ["flap", "ruler", "tracing"])
        self.assertEqual(page.evaluate(STATE)["mode"], "reward")
        self.unlock(page)
        page.keyboard.down("Enter")  # auto-repeat of the held key, after the lock
        self.assertEqual(page.evaluate(STATE)["mode"], "reward")
        page.keyboard.up("Enter")
        page.keyboard.press("d")
        self.shot(page, "route-4-relic-offer")
        page.keyboard.press("Space")
        page.keyboard.press("Space")
        s = page.evaluate(STATE)
        self.assertEqual(s["route"]["relics"], [offer[1]])
        self.assertEqual(s["mode"], "rip")
        s = self.to_boss(page)
        self.assertEqual(s["route"]["path"], ["paint", "storm", "boss"])
        self.assertEqual(s["route"]["relics"], [offer[1]])
        self.assertEqual(s["ripGoal"], None)
        self.shot(page, "route-5-boss-after-storm")
        self.assertEqual(errors, [])

    # ------------------------------------------------------------------------------------------ mouse
    def test_mouse_uses_a_supply_opens_the_repair_desk_and_reaches_the_boss(self):
        page, errors = self.open("?mode=route&seed=7&window=1&god=1")
        page.mouse.click(640, 300)
        self.mode(page, "play")
        self.through_door(page, "map", locked=True)
        page.evaluate(f"{API}.game.player.ink = 55")
        s = page.evaluate(STATE)
        self.assertEqual(s["route"]["items"], ["cartridge"], "seed 7 finds a cartridge at the fork")
        desk = page.evaluate(MAP_POINT, ["node", 1])
        page.mouse.click(*desk)  # the click that closed the door must not open a file
        page.mouse.click(*page.evaluate(MAP_POINT, ["item", 0]))
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["ink"], s["route"]["items"]), ("map", 55, ["cartridge"]))
        self.unlock(page)
        page.mouse.click(640, 700)  # not on a file: nothing opens
        self.assertEqual(page.evaluate(STATE)["mode"], "map")
        page.mouse.move(*desk)
        self.assertEqual(page.evaluate(f"{API}.mapFocus()"), 1, "pointing at a file selects it")
        self.shot(page, "route-6-map-mouse")
        page.mouse.click(*page.evaluate(MAP_POINT, ["item", 0]))
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["ink"], s["route"]["items"]), ("map", 75, []), "the cartridge restores 20 ink on the map")
        page.mouse.dblclick(*desk)
        s = page.evaluate(STATE)
        self.assertEqual(s["mode"], "rip")
        self.assertEqual(s["ink"], 95, "the repair desk restores 20 ink")
        self.assertEqual(s["route"]["path"], ["paint", "desk"], "a double click opens one file")
        self.frame(page)
        self.assertEqual(len([e for e in page.evaluate(f"{API}.log") if e["type"] == "node"]), 1)
        s = self.to_boss(page)
        self.assertEqual(s["route"]["path"], ["paint", "desk", "boss"])
        self.assertEqual(s["route"]["relics"], [])
        self.shot(page, "route-7-boss-after-desk")
        self.assertEqual(errors, [])

    def test_mouse_takes_a_relic(self):
        page, errors = self.open("?mode=route&seed=9&window=1&god=1")
        page.keyboard.press("d")
        self.mode(page, "play")
        self.through_door(page, "map")
        page.wait_for_timeout(LOCK_MS)
        page.mouse.click(*page.evaluate(MAP_POINT, ["node", 0]))
        self.mode(page, "play")
        self.through_door(page, "reward", locked=True)
        offer = page.evaluate(STATE)["route"]["offer"]
        spot = page.evaluate(RELIC_POINT, 2)
        page.mouse.click(*spot)  # inside the lock: nothing is taken
        self.assertEqual(page.evaluate(STATE)["mode"], "reward")
        self.unlock(page)
        page.mouse.click(640, 690)  # not on a relic
        self.assertEqual(page.evaluate(STATE)["mode"], "reward")
        page.mouse.dblclick(*spot)
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["route"]["relics"]), ("rip", [offer[2]]))
        self.assertEqual(errors, [])

    # ------------------------------------------------------------------------------------------ bot runs
    def bot_run(self, query, path):
        page, errors = self.open(query)
        page.evaluate(f"{API}.bot(true, {path})")
        boss = None
        for _ in range(400):
            s = page.evaluate(STATE)
            if boss is None and s["boss"]:
                boss = s
            if s["mode"] == "result":
                break
            page.wait_for_timeout(250)
        return page, errors, boss, page.evaluate(STATE), page.evaluate(f"{API}.log")

    def test_the_bot_clears_both_files_without_god_mode_and_the_same_seed_offers_the_same_rewards(self):
        seen = {}
        for file, path in (("storm", [0]), ("desk", [1])):
            page, errors, boss, s, log = self.bot_run("?mode=route&seed=2&speed=8", path)
            self.assertEqual(s["mode"], "result", s)
            self.assertTrue(s["won"], s)
            self.assertIsNotNone(boss, f"{file}: the boss came")
            self.assertEqual(boss["route"]["path"], ["txt", "paint", file, "boss"])
            self.assertEqual(len(s["stats"]["windowTimes"]), 3)
            self.shot(page, f"route-8-result-{file}")
            best = page.evaluate(f"{API}.best()")
            self.assertTrue(best["assisted"])
            self.assertEqual(page.evaluate(ROUTE_KEYS), {}, "a bot run is never recorded")
            seen[file] = {
                "supply": [e["id"] for e in log if e["type"] == "itemFound"],
                "offer": [e["ids"] for e in log if e["type"] == "rewardOffer"],
            }
            self.assertEqual(errors, [])
        self.assertEqual(len(seen["storm"]["offer"]), 1)
        self.assertEqual(seen["desk"]["offer"], [], "the desk offers no relic")
        self.assertEqual(seen["storm"]["supply"], seen["desk"]["supply"], "the supply at the fork does not depend on the file chosen")
        # The same seed again, played differently (god mode, PAINT only, the door forced): the same rewards.
        page, errors = self.open("?mode=route&seed=2&window=1&god=1")
        page.keyboard.press("a")
        self.mode(page, "play")
        page.wait_for_timeout(1500)
        self.through_door(page, "map")
        self.assertEqual(page.evaluate(STATE)["route"]["items"], seen["storm"]["supply"])
        page.wait_for_timeout(LOCK_MS)
        page.keyboard.press("Enter")
        self.mode(page, "play")
        page.wait_for_timeout(700)
        self.through_door(page, "reward")
        self.assertEqual(page.evaluate(STATE)["route"]["offer"], seen["storm"]["offer"][0])
        self.assertEqual(errors, [])

    # ------------------------------------------------------------------------------------------ records
    def test_route_records_are_kept_apart_and_the_default_ones_do_not_change(self):
        saved = {
            "dotgevo_v2_best": "4321", "dotgevo_v2_best_hard": "777", "dotgevo_v2_best_easy": "55",
            "dotgevo_v2_stamps": '["bigLoop"]', "dotgevo_v2_difficulty": "hard",
        }
        page, errors = self.open("?seed=5", storage=saved)
        before = page.evaluate(BASE_KEYS)
        self.assertEqual(before, saved)
        self.assertEqual(page.evaluate(f"{API}.best()")["best"], 777, "the default title shows the default Hard best")
        page.keyboard.press("r")
        s = page.evaluate(STATE)
        self.assertEqual(s["difficulty"], "hard", "route mode starts from the level chosen before")
        self.assertEqual(page.evaluate(f"{API}.best()")["best"], 0, "and has no best of its own yet")
        page.keyboard.press("2")
        self.assertEqual(page.evaluate(ROUTE_KEYS), {"dotgevo_v2_route_difficulty": "normal"})
        self.assertEqual(page.evaluate(BASE_KEYS), before)
        # An unassisted route run: PAINT, the fork, the repair desk, the boss, a win.
        page.keyboard.press("d")
        self.mode(page, "play")
        self.assertFalse(page.evaluate(f"{API}.best()")["assisted"])
        page.evaluate("(() => { const g = window.__dotgevoV2.game; g._enterWindow(1); g.mode = 'play'; })()")
        self.through_door(page, "map")
        page.wait_for_timeout(LOCK_MS)
        page.keyboard.press("s")
        page.keyboard.press("Enter")
        s = self.to_boss(page)
        self.assertEqual(s["route"]["path"], ["txt", "paint", "desk", "boss"])
        page.evaluate("(() => { const g = window.__dotgevoV2.game; g.score = 98765; g._finish(true); })()")
        self.mode(page, "result")
        self.assertEqual(page.evaluate(f"{API}.best()"), {"best": 98765, "newBest": True, "assisted": False})
        routed = page.evaluate(ROUTE_KEYS)
        self.assertEqual(routed["dotgevo_v2_route_best"], "98765")
        self.assertEqual(routed["dotgevo_v2_route_difficulty"], "normal")
        self.assertEqual(page.evaluate(BASE_KEYS), before, "no default key was written, added or removed")
        page.wait_for_function(f"{API}.game.restartLock <= 0")
        self.shot(page, "route-9-result-recorded")
        # Back on the default title the old records are what they were.
        page.keyboard.press("Escape")
        self.mode(page, "ready")
        page.keyboard.press("r")
        self.assertFalse(page.evaluate(f"{API}.route()"))
        self.assertEqual(page.evaluate(STATE)["difficulty"], "hard")
        self.assertEqual(page.evaluate(f"{API}.best()")["best"], 777)
        self.assertEqual(page.evaluate(f"{API}.records()")["all"]["normal"]["best"], 4321)
        self.assertEqual(page.evaluate(BASE_KEYS), before)
        page.reload()
        page.wait_for_function(f"{STATE}?.mode === 'ready'")
        self.assertEqual(page.evaluate(BASE_KEYS), before)
        self.assertEqual(page.evaluate(f"{API}.best()")["best"], 777)
        self.assertEqual(errors, [])


if __name__ == "__main__":
    main()
