// Independent probes of CUT/PASTE/FOLD/EXTRUDE/rub (not the candidate's tests). argv[2] = repo root.
import { readFileSync } from 'node:fs';
const root = process.argv[2];
const { CoreGame } = await import(root + '/games/jeomjeom/src/v2/core.js');
const { FoldCut, sweptEntry } = await import(root + '/games/jeomjeom/src/v2/foldcut.js');
const { KINDS } = await import(root + '/games/jeomjeom/src/v2/windows.js');
const T = JSON.parse(readFileSync(root + '/games/jeomjeom/balance.json', 'utf8')).v2, F = T.FOLD_CUT, DT = 1 / 60;
const res = []; const check = (name, ok, detail = '') => res.push({ name, ok: !!ok, detail: String(detail).slice(0, 160) });
let s = 12345; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
const arena = T.ARENA, player = { dirX: 1, dirY: 0 };
const pix = n => Array.from({ length: n }, () => ({ kind: 'pixel' })), cubes = n => Array.from({ length: n }, () => ({ kind: 'cube' }));

// ---- P1 swept collision: never tunnels, first impact is the nearest, corner over-reach is bounded
{
  let miss = 0, falseHit = 0, worstCorner = 0, n = 0;
  const wall = { x: 600, y: 400, w: F.WALL_THICKNESS, h: F.WALL_LENGTH };
  const exact = (x0, y0, x1, y1, r) => { // capsule vs rectangle by dense sampling of the segment
    for (let i = 0; i <= 4000; i++) { const t = i / 4000, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      const dx = Math.max(Math.abs(x - wall.x) - wall.w / 2, 0), dy = Math.max(Math.abs(y - wall.y) - wall.h / 2, 0);
      if (Math.hypot(dx, dy) <= r) return true; } return false; };
  for (let i = 0; i < 40000; i++) {
    const r = 3 + rnd() * 6, speed = 100 + rnd() * 60000, ang = rnd() * 6.283, x0 = 600 + (rnd() - 0.5) * 500, y0 = 400 + (rnd() - 0.5) * 500;
    const x1 = x0 + Math.cos(ang) * speed * DT, y1 = y0 + Math.sin(ang) * speed * DT;
    const got = sweptEntry(x0, y0, x1, y1, wall, r) !== null, want = exact(x0, y0, x1, y1, r); n++;
    if (want && !got) miss++;
    if (got && !want) { falseHit++; // only allowed in the square corners of the expanded box
      let best = Infinity; for (let k = 0; k <= 400; k++) { const t = k / 400, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; best = Math.min(best, Math.hypot(Math.max(Math.abs(x - wall.x) - wall.w / 2, 0), Math.max(Math.abs(y - wall.y) - wall.h / 2, 0)) - r); }
      worstCorner = Math.max(worstCorner, best / r); }
  }
  check('P1 fast bullets never pass through a wall (up to 60000 px/s)', miss === 0, `${n} shots, missed ${miss}`);
  check('P1 extra hits are corner-only, within 0.42 radius', worstCorner <= 0.4143, `false hits ${falseHit}/${n}, worst overshoot ${(worstCorner).toFixed(3)} radius`);
  const fc = new FoldCut(F); fc.walls = [{ id: 1, x: 700, y: 400, w: 14, h: 124, hp: 5, life: 9 }, { id: 2, x: 500, y: 400, w: 14, h: 124, hp: 5, life: 9 }];
  const hit = fc.block({ x: 900, y: 400, r: 5 }, 300, 400);
  check('P1 a shot crossing two walls hits the first on its way, not the oldest', hit?.id === 2 && fc.walls.find(w => w.id === 1).hp === 5, `hit wall ${hit?.id}`);
  const fc2 = new FoldCut(F); fc2.walls = [{ id: 1, x: 500, y: 400, w: 14, h: 124, hp: 1, life: 9 }];
  fc2.block({ x: 900, y: 400, r: 5 }, 300, 400);
  check('P1 a wall at 1 HP is removed by the hit and cannot block again', fc2.walls.length === 0 && fc2.block({ x: 900, y: 400, r: 5 }, 300, 400) === null);
}
// ---- P3/P4 clipboard and paste rules
{
  const fc = new FoldCut(F);
  check('P3 fewer than MIN_PIECES is not material', !fc.collect(pix(F.MIN_PIECES - 1), 'paint') && !fc.clipboard.fragment);
  check('P3 the wrong kind for the window is not material', !fc.collect(cubes(5), 'paint') && !fc.collect(pix(5), 'viewport') && !fc.collect(pix(5), 'txt'));
  check('P3 material is taken once; a second catch does not replace or stack it', fc.collect(pix(4), 'paint') && !fc.collect(pix(9), 'paint') && fc.clipboard.fragment.count === 4);
  check('P3 the fragment is frozen', Object.isFrozen(fc.clipboard.fragment));
  check('P4 non-finite position: no wall and the material is kept', fc.paste(NaN, 300, player, arena) === null && fc.paste(300, Infinity, player, arena) === null && !!fc.clipboard.fragment && fc.walls.length === 0);
  const w1 = fc.paste(-5000, 99999, player, arena);
  check('P4 a wall asked for outside the arena is placed fully inside it', w1 && w1.x - w1.w / 2 >= arena.x && w1.x + w1.w / 2 <= arena.x + arena.w && w1.y - w1.h / 2 >= arena.y && w1.y + w1.h / 2 <= arena.y + arena.h, JSON.stringify(w1));
  check('P4 pasting uses the material up and starts the cooldown', !fc.clipboard.fragment && fc.cooldown === F.PASTE_CD_S && !fc.canPaste());
  fc.collect(pix(3), 'paint');
  check('P4 no paste during the cooldown, and the material survives the attempt', fc.paste(300, 300, player, arena) === null && !!fc.clipboard.fragment);
  for (let i = 0; i < Math.ceil(F.PASTE_CD_S / DT) + 1; i++) fc.tick(DT);
  check('P4 cooldown ends on time', fc.cooldown === 0 && fc.canPaste());
  fc.paste(300, 300, player, arena); for (let i = 0; i < Math.ceil(F.PASTE_CD_S / DT) + 1; i++) fc.tick(DT);
  fc.collect(pix(3), 'paint');
  check(`P4 wall cap ${F.WALL_CAP} holds`, fc.walls.length === F.WALL_CAP && !fc.canPaste() && fc.paste(400, 400, player, arena) === null && fc.walls.length === F.WALL_CAP);
  check('P4 wall ids are unique', new Set(fc.walls.map(w => w.id)).size === fc.walls.length);
  const o1 = new FoldCut(F); o1.collect(pix(3), 'paint'); const a = o1.paste(300, 300, { dirX: 0, dirY: -1 }, arena);
  const o2 = new FoldCut(F); o2.collect(pix(3), 'paint'); const b = o2.paste(300, 300, { dirX: 1, dirY: 0 }, arena);
  check('P4 the wall stands across the way the player faces', a.w > a.h && b.h > b.w, `${a.w}x${a.h} / ${b.w}x${b.h}`);
}
// ---- P5 life, fold, reinforcement
{
  const fc = new FoldCut(F); fc.collect(cubes(3), 'viewport'); const w = fc.paste(600, 300, player, arena);
  let ticks = 0; while (fc.walls.length && ticks < 10000) { fc.tick(DT); ticks++; }
  check('P5 an untouched wall expires at WALL_LIFE_S', Math.abs(ticks * DT - F.WALL_LIFE_S) <= DT + 1e-9, `${(ticks * DT).toFixed(3)} s`);
  const g = new FoldCut(F); g.collect(cubes(3), 'viewport'); const v = g.paste(600, 300, player, arena);
  check('P5 only cube walls fold', (() => { const p = new FoldCut(F); p.collect(pix(3), 'paint'); const pw = p.paste(600, 300, player, arena); return !p.canFold(pw) && p.startFold(pw.id, arena) === null; })());
  g.block({ x: 700, y: 300, r: 5 }, 500, 300); // 5 -> 4 HP before folding
  const lifeBefore = v.life; g.startFold(v.id, arena);
  check('P5 a second fold of the same wall is refused', g.startFold(v.id, arena) === null && !g.canFold(v));
  let n = 0; while (!v.fold.done && n < 1000) { g.tick(DT); n++; }
  check('P5 the fold takes FOLD_S and ends at FOLD_ANGLE_DEG', Math.abs(n * DT - F.FOLD_S) <= DT + 1e-9 && v.fold.angle === F.FOLD_ANGLE_DEG, `${(n * DT).toFixed(3)} s, ${v.fold.angle} deg`);
  check('P5 reinforcement adds the bonus once, without healing earlier damage', v.hp === F.WALL_HP - 1 + F.FOLD_HP_BONUS, `hp ${v.hp}`);
  for (let i = 0; i < 60; i++) g.tick(DT);
  check('P5 the bonus is not added again on later ticks', v.hp === F.WALL_HP - 1 + F.FOLD_HP_BONUS);
  check('P5 folding does not refresh the wall\'s life', Math.abs((lifeBefore - v.life) - (n + 60) * DT) < 1e-6, `life went down by ${(lifeBefore - v.life).toFixed(3)} s`);
  const late = new FoldCut(F); late.collect(cubes(3), 'viewport'); const lw = late.paste(600, 300, player, arena); lw.life = F.FOLD_S; // not enough time left
  check('P5 a wall with FOLD_S or less left cannot start a fold', !late.canFold(lw) && late.startFold(lw.id, arena) === null);
  const mid = new FoldCut(F); mid.collect(cubes(3), 'viewport'); const mw = mid.paste(600, 300, player, arena); mid.startFold(mw.id, arena); mid.tick(DT); mw.hp = 0; mid.tick(DT);
  check('P5 a wall destroyed mid-fold is removed and never reinforced', mid.walls.length === 0 && mw.hp === 0 && !mw.fold.done);
}
// ---- P6 combo wall: one use
{
  const fc = new FoldCut(F); fc.collect(cubes(3), 'viewport'); const w = fc.paste(600, 300, player, arena);
  check('P6 an unfolded wall is not a combo wall', fc.comboWall(0, 0) === null && fc.consumeCombo(0, 0) === null && fc.walls.length === 1);
  fc.startFold(w.id, arena); fc.tick(DT);
  check('P6 a wall still folding is not a combo wall', fc.comboWall(0, 0) === null);
  for (let i = 0; i < 40; i++) fc.tick(DT);
  const c1 = fc.consumeCombo(0, 0), c2 = fc.consumeCombo(0, 0);
  check('P6 a folded wall is consumed once; the second attempt gets nothing', c1 === w && c2 === null && fc.walls.length === 0);
}
// ---- P9 rub band vs walls: capsule test against dense sampling
{
  let wrong = 0, n = 0;
  for (let i = 0; i < 20000; i++) {
    const fc = new FoldCut(F); const w = { id: 1, x: 600, y: 400, w: rnd() < 0.5 ? 14 : 124, h: 0, hp: 5, life: 9 }; w.h = w.w === 14 ? 124 : 14; fc.walls = [w];
    const h = { x1: 600 + (rnd() - 0.5) * 700, y1: 400 + (rnd() - 0.5) * 700, x2: 600 + (rnd() - 0.5) * 700, y2: 400 + (rnd() - 0.5) * 700, w: 20 + rnd() * 120 };
    let min = Infinity; for (let k = 0; k <= 3000; k++) { const t = k / 3000, x = h.x1 + (h.x2 - h.x1) * t, y = h.y1 + (h.y2 - h.y1) * t; min = Math.min(min, Math.hypot(Math.max(Math.abs(x - w.x) - w.w / 2, 0), Math.max(Math.abs(y - w.y) - w.h / 2, 0))); }
    if (Math.abs(min - h.w / 2) < 0.5) continue; // too close to call with sampling
    n++; if ((fc.eraseBand(h).length === 1) !== (min <= h.w / 2)) wrong++;
  }
  check('P9 the rub band erases exactly the walls it overlaps', wrong === 0, `${n} bands, ${wrong} wrong`);
}
// ---- in the game: tools give no score, no tear, no combo; windows and restarts clear the edit state; EXTRUDE combo
function ringAround(g, x, y, r = 60) { // walk the player round a point with real steps until a loop closes there
  const p = g.player; let guard = 0, a0 = Math.atan2(p.y - y, p.x - x), ang = a0, closedEvents = [];
  while (guard++ < 2000) { const tx = x + Math.cos(ang) * r, ty = y + Math.sin(ang) * r, dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
    if (d < 12) ang += 0.25; g.step(DT, { x: dx / (d || 1), y: dy / (d || 1) });
    const ev = g.events.splice(0); closedEvents.push(...ev); if (ev.some(e => e.type === 'cut' || e.type === 'emptyLoop' || e.type === 'paste' || e.type === 'foldStart')) break; }
  return closedEvents;
}
{
  const g = new CoreGame(T, { seed: 7, startWindow: 1, foldcut: true, god: true }); g.start();
  g.entities = []; g.timers = { pixel: 1e9, brush: 1e9, tool: 1e9, toolIx: 0 }; // an empty canvas, nothing spawning
  const px = g.player.x + 150, py = g.player.y;
  for (let i = 0; i < 4; i++) g.spawn('pixel', px + (i % 2) * 8, py + (i >> 1) * 8).update = null;
  for (const e of g.entities) { e.vx = 0; e.vy = 0; }
  g.buffs.freeze = 60; // pixels hold still
  const ev1 = ringAround(g, px + 4, py + 4, 70);
  check('G1 looping 4 pixels in PAINT gives material and a PASTE tool', ev1.some(e => e.type === 'clipboard') && g.count('paste') === 1 && !!g.edit.clipboard.fragment, ev1.map(e => e.type).filter((t, i, a) => a.indexOf(t) === i).join(','));
  const tool = g.entities.find(e => e.kind === 'paste');
  const before = { score: g.score, rip: g.rip, combo: g.combo, captures: g.stats.captures, weapons: g.stats.weapons, empty: g.stats.emptyLoops, biggest: g.stats.biggest };
  const ev2 = ringAround(g, tool.x, tool.y, 60);
  const after = { score: g.score, rip: g.rip, combo: g.combo, captures: g.stats.captures, weapons: g.stats.weapons, empty: g.stats.emptyLoops, biggest: g.stats.biggest };
  check('G2 looping the PASTE tool places a wall', ev2.some(e => e.type === 'paste') && g.edit.walls.length === 1 && g.count('paste') === 0);
  check('G2 ...and adds no score, tear, combo, capture or empty-loop count', JSON.stringify(before) === JSON.stringify(after), JSON.stringify(before) + ' -> ' + JSON.stringify(after));
  check('G2 no score event came from the tool', !ev2.some(e => e.type === 'score' || e.type === 'cut'));
  g._enterWindow(2);
  check('G3 tearing into the next window clears walls, material and cooldown', g.edit.walls.length === 0 && !g.edit.clipboard.fragment && g.edit.cooldown === 0);
  const r = new CoreGame(T, { seed: 7, startWindow: 1, foldcut: true }); r.start(); r.edit.clipboard.collect(pix(3), 'pixel'); r.edit.walls.push({ id: 9, x: 300, y: 300, w: 14, h: 124, hp: 5, life: 5 }); r.reset(8);
  check('G3 restart clears walls and material', r.edit.walls.length === 0 && !r.edit.clipboard.fragment);
  const off = new CoreGame(T, { seed: 7, startWindow: 1 }); off.start();
  check('G4 flag off: no edit object, no paste or fold tools can exist', off.edit === null && (() => { for (let i = 0; i < 1200; i++) off.step(DT, { x: Math.cos(i / 30), y: Math.sin(i / 30) }); return off.count('paste') === 0 && off.count('fold') === 0 && !('foldcut' in off.debugState()); })());
}
{
  // VIEWPORT: paste, fold, then EXTRUDE with and without a folded wall
  const mk = () => { const g = new CoreGame(T, { seed: 3, startWindow: 2, foldcut: true, god: true }); g.start(); for (let i = 0; i < 90; i++) g.step(DT, {}); g.events.length = 0; return g; };
  const g = mk(); const hp0 = g.boss.hp;
  g.edit.clipboard.collect(cubes(3), 'cube'); const w = g.edit.paste(g.player.x + 100, g.player.y, g.player, g.arena);
  g.step(DT, {}); 
  check('V1 a cube wall in VIEWPORT gets a FOLD tool on it', g.entities.some(e => e.kind === 'fold' && e.wallId === w.id));
  const sc = g.score; g._foldTool(g.entities.find(e => e.kind === 'fold'));
  for (let i = 0; i < 30; i++) g.step(DT, {});
  check('V1 the fold completes, reinforces, and its tool is gone', w.fold?.done && w.hp === F.WALL_HP + F.FOLD_HP_BONUS && g.count('fold') === 0 && g.score === sc);
  const ex = g.entities.find(e => e.kind === 'extrude');
  g.boss.hitCd = 0; KINDS.extrude.onCapture(ex, g);
  check('V2 EXTRUDE with a folded wall uses the wall up at once', g.edit.walls.length === 0 && g.pillars.length === 1 && g.pillars[0].combo === true);
  KINDS.extrude.onCapture(ex, g);
  check('V2 a second EXTRUDE has no wall to use: a plain pillar', g.pillars.length === 2 && !g.pillars[1].combo);
  for (let i = 0; i < 40; i++) g.step(DT, {});
  check(`V2 the combo pillar takes ${F.EXTRUDE_COMBO_DAMAGE} HP and the plain one in the same second is absorbed by hit-invulnerability`, g.boss.hp === hp0 - F.EXTRUDE_COMBO_DAMAGE, `boss ${hp0} -> ${g.boss.hp}`);
  // wasted combo: the boss is still invulnerable from an earlier hit
  const h = mk(); h.edit.walls.push({ id: 1, kind: 'cube', x: 300, y: 300, w: 14, h: 124, hp: 8, life: 6, fold: { done: true, angle: 90, elapsed: 0.35, axis: {} } });
  const hpB = h.boss.hp; h.boss.hitCd = 5; KINDS.extrude.onCapture(h.entities.find(e => e.kind === 'extrude'), h); for (let i = 0; i < 40; i++) h.step(DT, {});
  check('V3 (design note) a combo fired while the boss is hit-invulnerable is spent for nothing', h.edit.walls.length === 0 && h.boss.hp === hpB, `wall used, boss ${hpB} -> ${h.boss.hp}`);
  // overkill and scoring
  const k = mk(); k.boss.hp = 1; k.boss.hitCd = 0; k.edit.walls.push({ id: 1, kind: 'cube', x: 300, y: 300, w: 14, h: 124, hp: 8, life: 6, fold: { done: true, angle: 90, elapsed: 0.35, axis: {} } });
  const s0 = k.score, bh0 = k.stats.bossHits; KINDS.extrude.onCapture(k.entities.find(e => e.kind === 'extrude'), k); for (let i = 0; i < 40 && k.mode === 'play'; i++) k.step(DT, {});
  check('V4 a 2-damage combo on a 1-HP boss ends the run at exactly 0 HP, one hit counted', k.won === true && k.stats.bossHits === bh0 + 1 && k.events.some(e => e.type === 'bossHit' && e.hp === 0), `score +${k.score - s0}`);
  // no boss: nothing is consumed
  const nb = new CoreGame(T, { seed: 3, startWindow: 2, foldcut: true }); nb.start(); nb.edit.walls.push({ id: 1, kind: 'cube', x: 300, y: 300, w: 14, h: 124, hp: 8, life: 6, fold: { done: true, angle: 90, elapsed: 0.35, axis: {} } });
  KINDS.extrude.onCapture(nb.entities.find(e => e.kind === 'extrude'), nb);
  check('V5 EXTRUDE before the boss is in: no pillar, and the folded wall is kept', nb.pillars.length === 0 && nb.edit.walls.length === 1);
  // rub erases walls in the viewport game loop
  const rb = mk(); rb.edit.walls.push({ id: 1, kind: 'cube', x: 600, y: 400, w: 14, h: 124, hp: 8, life: 6 });
  rb.hazards.push({ type: 'band', x1: 300, y1: 400, x2: 900, y2: 400, w: 70, t: 0, life: 0.35 }); rb.player.x = 100; rb.player.y = 100; rb.step(DT, {});
  check('V6 the Eraser\'s rub removes a wall it crosses and says so', rb.edit.walls.length === 0 && rb.events.some(e => e.type === 'wallErase'));
  // bullets in the game loop: a crumb crossing a wall dies, the wall loses 1 HP
  const bl = mk(); bl.entities = bl.entities.filter(e => e.kind === 'boss' || e.kind === 'extrude'); bl.edit.walls.push({ id: 1, kind: 'cube', x: 600, y: 400, w: 14, h: 124, hp: 5, life: 6 });
  const c = bl.spawn('crumb', 560, 400, { vx: 6000, vy: 0 }); bl.player.x = 100; bl.player.y = 600; bl.step(DT, {});
  check('V7 a crumb moving 100 px in one tick across a 14 px wall is stopped', c.dead && bl.edit.walls[0].hp === 4 && bl.events.some(e => e.type === 'wallBlock'), `crumb at ${c.x}`);
}
const failed = res.filter(r => !r.ok);
console.log(JSON.stringify({ checks: res.length, passed: res.length - failed.length, failed, all: res }, null, 1));
