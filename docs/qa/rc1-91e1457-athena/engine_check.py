"""Run the flag-off arm of the balance script inside the pre-installed Chromium (another V8) and save the rows."""
import json, os, sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright
root, out = sys.argv[1], sys.argv[2]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=root))
Thread(target=srv.serve_forever, daemon=True).start()
JS = """async () => {
  const { CoreGame } = await import('/games/jeomjeom/src/v2/core.js');
  const { LassoBot } = await import('/games/jeomjeom/src/v2/bot.js');
  const T = (await (await fetch('/games/jeomjeom/balance.json')).json()).v2;
  class EditPolicy extends LassoBot {
    _pick(g) {
      const active = g.entities.filter(e => !e.dead);
      const exit = active.find(e => e.kind === 'findbox' || e.kind === 'new3d'); if (exit) return exit;
      const ext = active.find(e => e.kind === 'extrude');
      if (ext && g.edit?.comboWall(ext.x, ext.y)) return ext;
      const tool = active.find(e => e.kind === 'fold') || active.find(e => e.kind === 'paste');
      return tool || super._pick(g);
    }
  }
  function runArm(seed, foldcut, startWindow) {
    const g = new CoreGame(T, { seed, foldcut, god: false, startWindow }), bot = new EditPolicy();
    const counts = { clipboard: 0, paste: 0, foldDone: 0, wallBlock: 0, wallErase: 0, foldExtrude: 0, comboHit: 0 };
    g.start(); let steps = 0;
    for (; steps < 240 * 60 && g.mode !== 'result'; steps++) {
      g.step(1 / 60, bot.input(g, 1 / 60));
      for (const e of g.events) if (Object.hasOwn(counts, e.type)) counts[e.type]++;
      g.events.length = 0;
    }
    return { seed, won: g.won, timedOut: g.mode !== 'result', seconds: +g.time.toFixed(2), ticks: steps, window: g.windowName, hits: g.stats.hits, bossHits: g.stats.bossHits, score: g.score, ...counts };
  }
  const seeds = Array.from({ length: 60 }, (_, i) => i + 1), res = {};
  for (const arm of ['base', 'edit']) res[arm] = { full: seeds.map(s => runArm(s, arm === 'edit', 0)), viewport: seeds.map(s => runArm(s, arm === 'edit', 2)) };
  res.engine = navigator.userAgent;
  res.probe = [Math.sin(1e22), Math.cos(0.7853981633974483), Math.hypot(3e-200, 4e-200), Math.atan2(1, 3), Math.sin(2.5), Math.cos(1234.5678)].map(String);
  return res;
}"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None)
    page = b.new_page()
    page.goto(f"http://127.0.0.1:{srv.server_port}/games/jeomjeom/free-fold.html")
    res = page.evaluate(JS)
    res["browser_version"] = b.version
    json.dump(res, open(out, "w"))
    print(res["engine"], b.version, res["probe"])
    b.close()
srv.shutdown()
