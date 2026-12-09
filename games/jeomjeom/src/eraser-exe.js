import { PALETTE, clamp } from './rng.js';
import { ERASER_EXE, eraserLine } from './copy.js';

const SLIDE_S = 0.18;
const HOLD_S = 2.2;
const WINDOW_W = 256;
const WINDOW_H = 50;

/**
 * ERASER.EXE: a small utility window that intrudes on the drawing whenever the stage's eraser
 * takes something. It is drawn on the paper, under everything that plays, so it can never sit
 * on top of a warning strip, an enemy or the ink.
 */
export class EraserExe {
  constructor() {
    this.reset();
  }

  reset() {
    this.line = '';
    this.key = '';
    this.left = 0; // seconds the current line still shows once undocked
    this.shown = 0; // 0..1 slide-in
    this.docked = false; // stays open while the eraser itself is on the page
    this.jolt = 0;
    this.said = 0;
  }

  /** Show one line. `values` fill the line's blanks (see copy.js). */
  say(key, ...values) {
    const line = eraserLine(key, ...values);
    if (!line) return;
    this.line = line;
    this.key = key;
    this.left = HOLD_S;
    this.jolt = key === 'struck' || key === 'crash' || key === 'hit' ? 0.3 : 0;
    this.said += 1;
  }

  /** Keep the window open (the eraser is on the page) or let it close after its last line. */
  dock(on) {
    this.docked = !!on;
  }

  get visible() {
    return this.shown > 0.01 && !!this.line;
  }

  update(dt) {
    const open = this.docked || this.left > 0;
    if (!this.docked) this.left = Math.max(0, this.left - dt);
    this.shown = clamp(this.shown + (open ? dt : -dt) / SLIDE_S, 0, 1);
    this.jolt = Math.max(0, this.jolt - dt);
  }

  state() {
    return { visible: this.visible, docked: this.docked, key: this.key, line: this.line };
  }

  /**
   * Draw the window with its top-left corner at (x, y) in logical px. `still` drops the jolt
   * for players who asked for reduced motion.
   */
  render(ctx, x, y, { alpha = 1, still = false } = {}) {
    if (!this.visible) return;
    const ease = 1 - (1 - this.shown) ** 3;
    const shake = still || !this.jolt ? 0 : Math.sin(this.jolt * 90) * 3 * (this.jolt / 0.3);
    const left = Math.round(x + shake);
    const top = Math.round(y - (1 - ease) * 14);
    ctx.save();
    ctx.globalAlpha = alpha * ease;
    // Shadow, body and frame: a plain window printed on the paper.
    ctx.fillStyle = 'rgba(20, 20, 20, 0.16)';
    ctx.fillRect(left + 3, top + 3, WINDOW_W, WINDOW_H);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(left, top, WINDOW_W, WINDOW_H);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(left, top, WINDOW_W, 17);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left + 0.75, top + 0.75, WINDOW_W - 1.5, WINDOW_H - 1.5);
    // Title bar: a rubber-pink block and the name. No close box: nothing here can be clicked.
    ctx.fillStyle = '#d3b5ac';
    ctx.fillRect(left + 6, top + 5, 11, 7);
    ctx.fillStyle = PALETTE.paper;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '700 11px ui-monospace, monospace';
    ctx.fillText(ERASER_EXE.title, left + 23, top + 9);
    // One line of status. The serious ones are in vermilion.
    const alarm = this.key === 'crash' || this.key === 'struck' || this.key === 'lastInk' || this.key === 'heart';
    ctx.fillStyle = alarm ? PALETTE.vermilion : PALETTE.ink;
    ctx.font = '600 12px ui-monospace, monospace';
    ctx.fillText(this.line, left + 9, top + 34, WINDOW_W - 18);
    ctx.restore();
  }
}

export const ERASER_EXE_SIZE = { w: WINDOW_W, h: WINDOW_H };
