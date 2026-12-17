import { PALETTE } from '../rng.js';
import { canReturnInk, INK } from './ink-return.js';

const INK_RED = PALETTE.vermilion;
const PAPER = '#fff9e9';

export function drawInkArrow(ctx, angle, returned = false) {
  ctx.save();
  ctx.rotate(angle);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(11, 0);
  ctx.lineTo(-6, -7);
  ctx.lineTo(-6, 7);
  ctx.closePath();
  ctx.fillStyle = returned ? INK_RED : PAPER;
  ctx.strokeStyle = '#241c1a';
  ctx.lineWidth = returned ? 5 : 3.6;
  ctx.stroke();
  ctx.strokeStyle = returned ? PAPER : INK_RED;
  ctx.lineWidth = returned ? 3 : 2;
  ctx.stroke();
  ctx.fill();
  if (returned) {
    ctx.strokeStyle = INK_RED;
    ctx.lineWidth = 2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-10, 2 * side);
      ctx.lineTo(-19, 5 * side);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawInkRoom(ctx, cam, g, still) {
  const room = g.inkRoom;
  if (!room || g.mode !== 'play') return;
  const lesson = room.lesson;
  const aim = lesson?.aim;
  const teaching = aim && !lesson.brush.dead && g.buffs.eye <= 0 && g.buffs.freeze <= 0;
  ctx.save();
  if (teaching) {
    const start = cam.project(lesson.brush.x, lesson.brush.y);
    const end = cam.project(aim.x, aim.y);
    ctx.strokeStyle = INK_RED;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.65;
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  if (teaching || g.entities.some(e => !e.dead && e.inkLesson && canReturnInk(e))) {
    const { x, y, w } = g.arena;
    const p = cam.project(x + w / 2, y + 34);
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PAPER;
    ctx.strokeStyle = '#1c1b19';
    ctx.lineWidth = 2;
    ctx.fillRect(p.x - 119, p.y - 14, 238, 28);
    ctx.strokeRect(p.x - 119, p.y - 14, 238, 28);
    ctx.fillStyle = '#1c1b19';
    ctx.fillText('Loop the triangle to return it', p.x, p.y);
  }
  for (const s of room.shots) {
    const p = cam.project(s.x, s.y);
    const angle = Math.atan2(s.dy, s.dx);
    const d = Math.atan2(Math.sin(angle - s.oldAngle), Math.cos(angle - s.oldAngle));
    const k = still ? 1 : Math.min(1, s.age / INK.hold);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(p.s, p.s);
    if (s.age < INK.hold) {
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.stroke();
    }
    drawInkArrow(ctx, s.oldAngle + d * k, true);
    ctx.restore();
  }
  if (room.impact) {
    const { x, y, age } = room.impact;
    const p = cam.project(x, y);
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = INK_RED;
    ctx.lineWidth = 2;
    ctx.globalAlpha = still ? 1 : 1 - age / 0.28;
    for (let i = 0; i < 5; i++) {
      ctx.rotate(Math.PI * 2 / 5);
      const r = still ? 22 : 18 + age * 40;
      ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(r + 8, 0); ctx.stroke();
    }
  }
  ctx.restore();
}
