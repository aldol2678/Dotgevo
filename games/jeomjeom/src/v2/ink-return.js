// PAINT-only experiment. Friendly ink is not a hostile entity: no harm, tear, score, drops or RNG.
import { distToSegment } from './lasso.js';

export const INK = {
  setup: 0.55, warning: 1.35, lessonSpeed: 104, lessonBrace: 5.2, hold: 0.11, life: 1.2,
  speed: 455, assistRange: 260, assistDot: Math.cos(26 * Math.PI / 180), interrupt: 1.25,
};

export function enterInkRoom(g) {
  g.inkRoom = null;
  if (!g.opts.inkReturn || g.windowName !== 'paint') return;
  const brush = g.entities.find(e => e.kind === 'brush' && !e.dead);
  const lesson = brush && !g.inkLessonUsed ? { brush, age: 0, aim: null } : null;
  if (lesson) {
    g.inkLessonUsed = true;
    brush.color = 'vermilion';
  }
  g.inkRoom = { lesson, shots: [], impact: null };
}

// Called by the brush after moving; the dotted line locks before release rather than tracking the player.
export function updateInkLesson(g, brush, dt) {
  const lesson = g.inkRoom?.lesson;
  if (lesson?.brush !== brush) return false;
  if (g.buffs.eye > 0 || g.exitSpawned) { g.inkRoom.lesson = null; return false; }
  lesson.age += dt;
  if (lesson.age < INK.setup) return true;
  if (!lesson.aim) {
    lesson.aim = { x: g.player.x, y: g.player.y };
    g.emit('inkWarning', { x: brush.x, y: brush.y });
  }
  if (lesson.age < INK.setup + INK.warning) return true;
  const angle = Math.atan2(lesson.aim.y - brush.y, lesson.aim.x - brush.x);
  const shot = g.spawn('paint', brush.x, brush.y, {
    vx: Math.cos(angle) * INK.lessonSpeed, vy: Math.sin(angle) * INK.lessonSpeed,
    color: 'vermilion', inkSource: brush.id, inkLesson: true,
  });
  if (shot) {
    // The demonstration holds its target still. Ordinary red brush shots never do.
    brush.lessonBrace = INK.lessonBrace;
    g.emit('inkLesson', { x: brush.x, y: brush.y, angle });
  }
  brush.fireIn = Math.max(g.WT.BRUSH_FIRE_S, shot ? INK.lessonBrace : 0);
  g.inkRoom.lesson = null;
  return true;
}

export function canReturnInk(e) {
  return e.kind === 'paint' && e.color === 'vermilion' && Number.isInteger(e.inkSource)
    && Math.hypot(e.vx, e.vy) > 0;
}

export function catchInk(g, caught, closedBy) {
  const room = g.inkRoom;
  if (!room || g.exitSpawned || !['snap', 'cross'].includes(closedBy)) return;
  const e = caught.find(canReturnInk);
  if (!e) return;
  const speed = Math.hypot(e.vx, e.vy);
  let dx = -e.vx / speed, dy = -e.vy / speed;
  let closest = INK.assistRange;
  let assist;
  for (const b of g.entities) {
    if (b.dead || b.kind !== 'brush' || caught.includes(b)) continue;
    const x = b.x - e.x, y = b.y - e.y, d = Math.hypot(x, y);
    if (d <= 0 || d > closest || (x * dx + y * dy) / d < INK.assistDot) continue;
    closest = d;
    assist = { dx: x / d, dy: y / d };
  }
  if (assist) ({ dx, dy } = assist);
  const oldAngle = Math.atan2(e.vy, e.vx);
  room.shots.push({ x: e.x, y: e.y, dx, dy, oldAngle, age: 0 });
  g.emit('inkReturn', { x: e.x, y: e.y });
}

export function tickInk(g, dt) {
  const room = g.inkRoom;
  if (!room) return;
  if (room.lesson?.brush.dead) room.lesson = null;
  if (room.impact && (room.impact.age += dt) >= 0.28) room.impact = null;
  const a = g.arena;
  room.shots = room.shots.filter(s => {
    const travel = Math.max(0, s.age + dt - INK.hold) - Math.max(0, s.age - INK.hold);
    s.age += dt;
    if (s.age > INK.life) return false;
    if (!travel) return true;
    const nx = s.x + s.dx * INK.speed * travel, ny = s.y + s.dy * INK.speed * travel;
    // Swept segment against live brushes. If a tick overlaps several, resolve the first contact.
    let hit, first = Infinity;
    for (const b of g.entities) {
      if (b.dead || b.kind !== 'brush') continue;
      const radius = b.r + 6;
      if (distToSegment(b.x, b.y, s.x, s.y, nx, ny) > radius) continue;
      const ox = b.x - s.x, oy = b.y - s.y;
      const along = ox * s.dx + oy * s.dy, side = ox * s.dy - oy * s.dx;
      const at = Math.max(0, along - Math.sqrt(Math.max(0, radius * radius - side * side)));
      if (at < first) { hit = b; first = at; }
    }
    if (hit) {
      hit.fireIn = Math.max(hit.fireIn, INK.interrupt);
      // Cancel a lesson that's still charging rather than letting it fire through the interruption.
      if (room.lesson?.brush === hit) room.lesson = null;
      room.impact = { x: hit.x, y: hit.y, age: 0 };
      g.emit('inkReturnHit', { x: hit.x, y: hit.y, brush: hit.id });
      return false;
    }
    s.x = nx; s.y = ny;
    return nx >= a.x && nx <= a.x + a.w && ny >= a.y && ny <= a.y + a.h;
  });
}
