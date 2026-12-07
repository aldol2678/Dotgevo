// The 1D circuit (GDD §3.6): touch `+`, then `−` inside the window, and 2D opens.
// Pure state machine: no game state, so it can be tested with `node --test`.

function distToSegment(px, py, s) {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - s.x1, py - s.y1);
  const t = Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / lenSq));
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
}

/** Any part of the body counts as contact (v1.2.2): ends, middle and joint alike. */
export function touchesTerminal(terminal, segments, radius) {
  for (const s of segments) {
    if (distToSegment(terminal.x, terminal.y, s) <= radius) return true;
  }
  return false;
}

export class Circuit {
  /**
   * plus / minus: terminal positions. touchR: contact radius around a terminal.
   * seqS: seconds allowed from `+` to `−`. guideS / guideShowS: when the guide line appears and for how long.
   * autoS: seconds without success after which the circuit closes itself.
   * holdPause: the `+ → −` window does not run down while an anchor holds the line.
   */
  constructor({ plus, minus, touchR, seqS, guideS, guideShowS, autoS, holdPause = true }) {
    this.plus = plus;
    this.minus = minus;
    this.touchR = touchR;
    this.seqS = seqS;
    this.guideS = guideS;
    this.guideShowS = guideShowS;
    this.autoS = autoS;
    this.holdPause = holdPause;

    this.state = 'off'; // off | idle | armed | closed
    this.sinceOn = 0;
    this.timeLeft = 0;
    this.attempts = 0;
    this.closedBy = null; // 'direct' | 'auto'
  }

  /** The terminals come on stage; the guide and auto-assist clocks start here. */
  activate() {
    if (this.state !== 'off') return;
    this.state = 'idle';
    this.sinceOn = 0;
  }

  get guideOn() {
    return this.state !== 'off' && this.state !== 'closed' &&
      this.sinceOn >= this.guideS && this.sinceOn < this.guideS + this.guideShowS;
  }

  /**
   * Advance by dt with the body as segments [{x1,y1,x2,y2}].
   * Returns what happened this step: 'armed' | 'expired' | 'closed' | 'auto' | null.
   */
  update(dt, segments, held = false) {
    if (this.state === 'off' || this.state === 'closed') return null;
    this.sinceOn += dt;

    const onPlus = touchesTerminal(this.plus, segments, this.touchR);
    const onMinus = touchesTerminal(this.minus, segments, this.touchR);

    if (this.state === 'armed') {
      if (onMinus) return this._close('direct');
      if (onPlus) {
        this.timeLeft = this.seqS; // still on `+`: the window starts when the body leaves it
      } else if (!(held && this.holdPause)) {
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) {
          this.timeLeft = 0;
          this.state = 'idle';
          return 'expired'; // no penalty: touch `+` again
        }
      }
      return null;
    }

    if (onPlus) {
      this.state = 'armed';
      this.timeLeft = this.seqS;
      this.attempts += 1;
      if (onMinus) return this._close('direct'); // a body long enough to bridge both
      return 'armed';
    }
    // An attempt in progress is never cut short: the assist waits for the window to run out.
    if (this.sinceOn >= this.autoS) return this._close('auto');
    return null;
  }

  _close(by) {
    this.state = 'closed';
    this.closedBy = by;
    this.timeLeft = 0;
    return by === 'auto' ? 'auto' : 'closed';
  }
}
