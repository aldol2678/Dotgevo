"""Route mode in Chromium: the opt-in course with a fork in each program, from TXT to the result.

Real keys and clicks choose the files. Every file reaches the VIEWPORT boss, the same seed and choices hand
out the same rewards, and the default run's saved records stay as they were. Doors are opened by the test
(the tear gauge is filled and the door looped): what is under test is the route, not the fight.
Set V2_SHOTS=<dir> to save screenshots.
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
# Remove cubes the way a loop does: a room with no door counts them.
CUT_CUBES = """(n) => {
  const g = window.__dotgevoV2.game;
  for (let i = 0; i < n; i++) g._kill(g.entities.find(e => e.kind === 'cube' && !e.dead) ?? g.spawn('cube', 300 + i * 40, 300), 'lasso');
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

    def card(self, page):
        """Take the tool card a program offers (as in the default run), if one is open."""
        page.wait_for_function(f"['play', 'augment'].includes({STATE}.mode)")
        if page.evaluate(STATE)["mode"] == "augment":
            page.wait_for_timeout(LOCK_MS)
            page.keyboard.press("Space")
            self.mode(page, "play")

    def torn_into(self, page, window):
        """Past the tear, into `window`, its tool card taken."""
        page.wait_for_function(f"{STATE}.window === '{window}' && ['play', 'augment'].includes({STATE}.mode)")
        self.card(page)

    def cut_cubes(self, page, then, locked=False):
        """Clear a room that has no door (VIEWPORT) by removing the cubes it counts."""
        if locked:
            page.evaluate("window.holdClock(true)")
        page.evaluate(CUT_CUBES, page.evaluate(STATE)["route"]["count"]["goal"])
        self.mode(page, then)
        self.frame(page)

    def through_door(self, page, then, locked=False):
        """Open the door of the room being played and loop it. `locked`: the screen that opens stays in its confirm lock."""
        self.card(page)
        page.evaluate(CALL_DOOR)
        page.wait_for_function(f"{STATE}.exitSpawned")
        self.card(page)  # TXT shows its first card before the door can be taken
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

    def boss(self, page):
        """The Eraser comes in once the last file before it is done."""
        page.wait_for_function(f"{STATE}.route.at === 'boss' && !!{STATE}.boss", timeout=20000)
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
    def test_keyboard_opens_every_fight_file_from_txt_to_the_boss(self):
        page, errors = self.open("?mode=route&seed=7&god=1")
        page.keyboard.press("w")
        self.mode(page, "play")
        # ---- TXT: the first map
        self.through_door(page, "map", locked=True)
        before = page.evaluate(STATE)
        self.assertEqual((before["window"], before["route"]["map"]["options"]), ("txt", ["blink", "margin"]))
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
        page.keyboard.press("ArrowUp")
        self.assertEqual(page.evaluate(f"{API}.mapFocus()"), 0)
        self.shot(page, "route-2-map-txt")
        page.keyboard.press("Enter")
        self.mode(page, "play")
        s = page.evaluate(STATE)
        self.assertEqual((s["window"], s["windowIndex"], s["route"]["room"]), ("txt", 0, "BLINK"))
        self.assertEqual(s["entities"].get("caret"), 2)
        page.wait_for_function(f"{STATE}.windowTime > 2.4")
        self.shot(page, "route-3-blink-room")
        self.through_door(page, "rip")
        supply = page.evaluate(STATE)["route"]["items"]
        self.assertEqual(len(supply), 1, "the fight in TXT hands over one supply")
        # ---- PAINT: the second map
        self.torn_into(page, "paint")
        self.through_door(page, "map")
        s = page.evaluate(STATE)
        self.assertEqual(s["route"]["map"]["options"], ["storm", "desk"])
        self.unlock(page)
        page.keyboard.press("ArrowDown")
        page.keyboard.press("ArrowDown")
        focus = page.evaluate(f"{API}.mapFocus()")
        self.assertEqual(focus, 2 if s["route"]["items"] else 0, "a supply in the bag can be reached by key")
        page.keyboard.press("w")
        page.keyboard.press("w")
        self.assertEqual(page.evaluate(f"{API}.mapFocus()"), 0)
        self.shot(page, "route-4-map-paint")
        page.keyboard.down("Enter")
        self.mode(page, "play")
        s = page.evaluate(STATE)
        self.assertEqual((s["window"], s["windowIndex"], s["route"]["room"], s["ripGoal"]), ("paint", 1, "STORM", 16))
        self.assertGreaterEqual(s["entities"].get("brush", 0), 1)
        page.wait_for_function(f"{STATE}.windowTime > 2.6")
        self.shot(page, "route-5-storm-room")
        # Enter is still held when the room is cleared: a held key takes no relic.
        self.through_door(page, "reward", locked=True)
        page.keyboard.down("Enter")
        page.keyboard.press("Space")  # a fresh press inside the lock takes nothing either
        first = page.evaluate(STATE)["route"]["offer"]
        self.assertEqual(sorted(first), ["flap", "ruler", "tracing"])
        self.assertEqual(page.evaluate(STATE)["mode"], "reward")
        self.unlock(page)
        page.keyboard.down("Enter")  # auto-repeat of the held key, after the lock
        self.assertEqual(page.evaluate(STATE)["mode"], "reward")
        page.keyboard.up("Enter")
        page.keyboard.press("d")
        self.shot(page, "route-6-relic-offer")
        page.keyboard.press("Space")
        page.keyboard.press("Space")
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["route"]["relics"]), ("rip", [first[1]]))
        # ---- VIEWPORT: the landing, the third map, the cube room, the boss
        self.torn_into(page, "viewport")
        s = page.evaluate(STATE)
        self.assertEqual((s["route"]["at"], s["route"]["room"], s["boss"]), ("landing", "LANDING", None))
        self.assertEqual(s["route"]["count"]["goal"], 3)
        self.shot(page, "route-7-landing")
        self.cut_cubes(page, "map")
        self.assertEqual(page.evaluate(STATE)["route"]["map"]["options"], ["cubes", "plane"])
        self.unlock(page)
        self.shot(page, "route-8-map-viewport")
        page.keyboard.press("Space")
        self.mode(page, "play")
        s = page.evaluate(STATE)
        self.assertEqual((s["window"], s["windowIndex"], s["route"]["room"], s["boss"]), ("viewport", 2, "CUBES", None))
        page.wait_for_function(f"{STATE}.windowTime > 2")
        self.shot(page, "route-9-cube-room")
        self.cut_cubes(page, "reward")
        second = page.evaluate(STATE)["route"]["offer"]
        self.assertEqual(sorted(second), sorted(set(first) - {first[1]}), "the relic already held is not offered again")
        self.unlock(page)
        page.keyboard.press("Enter")
        s = self.boss(page)
        self.assertEqual(s["route"]["path"], ["txt", "blink", "paint", "storm", "landing", "cubes", "boss"])
        self.assertEqual(s["route"]["relics"], [first[1], second[0]])
        self.assertEqual((s["window"], s["route"]["room"], s["ripGoal"]), ("viewport", None, None))
        self.shot(page, "route-10-boss-after-fights")
        self.assertEqual(errors, [])

    # ------------------------------------------------------------------------------------------ mouse
    def test_mouse_opens_every_rest_file_from_txt_to_the_boss(self):
        page, errors = self.open("?mode=route&seed=7&god=1")
        page.mouse.click(640, 300)
        self.mode(page, "play")
        # ---- TXT
        self.through_door(page, "map", locked=True)
        page.evaluate(f"{API}.game.player.ink = 15")
        margin = page.evaluate(MAP_POINT, ["node", 1])
        page.mouse.click(*margin)  # the click that closed the door must not open a file
        self.assertEqual(page.evaluate(STATE)["mode"], "map")
        self.unlock(page)
        page.mouse.click(640, 700)  # not on a file: nothing opens
        self.assertEqual(page.evaluate(STATE)["mode"], "map")
        page.mouse.move(*margin)
        self.assertEqual(page.evaluate(f"{API}.mapFocus()"), 1, "pointing at a file selects it")
        self.shot(page, "route-11-map-mouse")
        page.mouse.click(*margin)
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["ink"], s["route"]["path"]), ("rip", 35, ["txt", "margin"]))
        # ---- PAINT (a cartridge is put in the bag here: the rest files hand over none)
        self.torn_into(page, "paint")
        self.through_door(page, "map", locked=True)
        page.evaluate(f"(() => {{ const g = {API}.game; g.player.ink = 55; g.route.addItem(g, 'cartridge'); }})()")
        desk = page.evaluate(MAP_POINT, ["node", 1])
        page.mouse.click(*page.evaluate(MAP_POINT, ["item", 0]))
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["ink"], s["route"]["items"]), ("map", 55, ["cartridge"]), "no supply is used inside the lock")
        self.unlock(page)
        page.mouse.click(*page.evaluate(MAP_POINT, ["item", 0]))
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["ink"], s["route"]["items"]), ("map", 75, []), "the cartridge restores 20 ink on the map")
        page.mouse.dblclick(*desk)
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["ink"]), ("rip", 95), "the repair desk restores 20 ink")
        self.assertEqual(s["route"]["path"], ["txt", "margin", "paint", "desk"], "a double click opens one file")
        self.frame(page)
        self.assertEqual([e["id"] for e in page.evaluate(f"{API}.log") if e["type"] == "node"], ["margin", "desk"])
        # ---- VIEWPORT
        self.torn_into(page, "viewport")
        self.cut_cubes(page, "map")
        page.evaluate(f"{API}.game.player.ink = 40")
        self.unlock(page)
        page.mouse.dblclick(*page.evaluate(MAP_POINT, ["node", 1]))
        s = page.evaluate(STATE)
        self.assertEqual((s["mode"], s["ink"], s["route"]["at"]), ("play", 60, "boss"), "no tear: the boss is in this program")
        s = self.boss(page)
        self.assertEqual(s["route"]["path"], ["txt", "margin", "paint", "desk", "landing", "plane", "boss"])
        self.assertEqual(s["route"]["relics"], [])
        self.shot(page, "route-12-boss-after-rests")
        self.assertEqual(errors, [])

    def test_mouse_takes_a_relic(self):
        page, errors = self.open("?mode=route&seed=9&window=1&god=1")
        page.keyboard.press("d")
        self.mode(page, "play")
        self.through_door(page, "map")
        self.unlock(page)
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
        for _ in range(480):
            s = page.evaluate(STATE)
            if boss is None and s["boss"]:
                boss = s
            if s["mode"] == "result":
                break
            page.wait_for_timeout(250)
        return page, errors, boss, page.evaluate(STATE), page.evaluate(f"{API}.log")

    def test_the_bot_clears_the_course_without_god_mode_and_the_same_seed_hands_out_the_same_rewards(self):
        seen = {}
        files = {"fights": ["txt", "blink", "paint", "storm", "landing", "cubes", "boss"],
                 "rests": ["txt", "margin", "paint", "desk", "landing", "plane", "boss"]}
        for name, path in (("fights", [0, 0, 0]), ("rests", [1, 1, 1])):
            page, errors, boss, s, log = self.bot_run("?mode=route&seed=2&speed=8", path)
            self.assertEqual(s["mode"], "result", s)
            self.assertTrue(s["won"], s)
            self.assertIsNotNone(boss, f"{name}: the boss came")
            self.assertEqual(boss["route"]["path"], files[name])
            self.assertEqual(len(s["stats"]["windowTimes"]), 3)
            self.shot(page, f"route-13-result-{name}")
            self.assertTrue(page.evaluate(f"{API}.best()")["assisted"])
            self.assertEqual(page.evaluate(ROUTE_KEYS), {}, "a bot run is never recorded")
            seen[name] = {"relics": s["route"]["relics"]}
            self.assertEqual(errors, [])
        self.assertEqual(len(seen["fights"]["relics"]), 2, "one relic from each corrupt file")
        self.assertEqual(seen["rests"]["relics"], [], "the rest files offer no relic")
        # The same seed and the same choices, played differently (god mode, every door opened by the test).
        page, errors = self.open("?mode=route&seed=2&god=1")
        page.keyboard.press("a")
        self.mode(page, "play")
        self.through_door(page, "map")
        self.unlock(page)
        page.keyboard.press("Enter")
        self.mode(page, "play")
        self.through_door(page, "rip")
        self.torn_into(page, "paint")
        self.through_door(page, "map")
        self.unlock(page)
        page.keyboard.press("Enter")
        self.mode(page, "play")
        self.through_door(page, "reward")
        self.unlock(page)
        page.keyboard.press("Enter")  # the bot also takes the first relic
        self.torn_into(page, "viewport")
        self.cut_cubes(page, "map")
        self.unlock(page)
        page.keyboard.press("Enter")
        self.mode(page, "play")
        self.cut_cubes(page, "reward")
        self.unlock(page)
        page.keyboard.press("Enter")
        s = self.boss(page)
        self.assertEqual(s["route"]["path"], files["fights"])
        self.assertEqual(s["route"]["relics"], seen["fights"]["relics"], "the same relics, in the same order")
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
        # An unassisted route run through the rest files, from TXT to a win. The player cannot be hurt on
        # the way (the test is about the records), but no QA flag is set: the run counts.
        page.keyboard.press("d")
        self.mode(page, "play")
        page.evaluate(f"setInterval(() => {{ {API}.game.player.invuln = 5; }}, 50)")
        self.assertFalse(page.evaluate(f"{API}.best()")["assisted"])
        self.through_door(page, "map")
        self.unlock(page)
        page.keyboard.press("s")
        page.keyboard.press("Enter")
        self.torn_into(page, "paint")
        self.through_door(page, "map")
        self.unlock(page)
        page.keyboard.press("s")
        page.keyboard.press("Enter")
        self.torn_into(page, "viewport")
        self.cut_cubes(page, "map")
        self.unlock(page)
        page.keyboard.press("s")
        page.keyboard.press("Enter")
        s = self.boss(page)
        self.assertEqual(s["route"]["path"], ["txt", "margin", "paint", "desk", "landing", "plane", "boss"])
        page.evaluate("(() => { const g = window.__dotgevoV2.game; g.score = 98765; g._finish(true); })()")
        self.mode(page, "result")
        self.assertEqual(page.evaluate(f"{API}.best()"), {"best": 98765, "newBest": True, "assisted": False})
        self.assertEqual(len(page.evaluate(STATE)["stats"]["windowTimes"]), 3)
        routed = page.evaluate(ROUTE_KEYS)
        self.assertEqual(routed["dotgevo_v2_route_best"], "98765")
        self.assertEqual(routed["dotgevo_v2_route_difficulty"], "normal")
        self.assertEqual(page.evaluate(BASE_KEYS), before, "no default key was written, added or removed")
        page.wait_for_function(f"{API}.game.restartLock <= 0")
        self.shot(page, "route-14-result-recorded")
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
