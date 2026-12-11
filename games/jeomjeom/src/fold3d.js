import { PALETTE, getElementHex, clamp } from './rng.js';
import { paperFoldGuide } from './paper-assets.js';

/**
 * 2D -> 3D Paper Fold Transition (§3.8.1, §8.8).
 * No cuts or fades: preserves the final 2D canvas frame on the folding sheet.
 * 1. Crease (0.0 - 0.3s)
 * 2. Fold-up (0.3 - 1.1s)
 * 3. Pop-up (1.1 - 2.0s)
 * 4. Handoff (2.0 - 2.6s)
 */
export class FoldTransition {
  constructor(game) {
    this.game = game;
    this.fx = game.balance.effects;
    this.W = game.balance.common.WORLD_W;
    this.H = game.balance.common.WORLD_H;

    this.snapshot = document.createElement('canvas');
    this.snapshot.width = this.W;
    this.snapshot.height = this.H;
    this.snapCtx = this.snapshot.getContext('2d');

    this.t = 0;
    this.stepFired = 0;
    this.done = false;
  }

  enter(sourceCanvas) {
    this.snapCtx.clearRect(0, 0, this.W, this.H);
    this.snapCtx.drawImage(sourceCanvas, 0, 0);
    this.t = 0;
    this.stepFired = 0;
    this.done = false;
    this.game.audio.playFold(1);
    this.stepFired = 1;
  }

  update(dt) {
    if (this.done) return;
    this.t += dt;

    const tCrease = this.fx.FOLD_CREASE_S; // 0.3
    const tFoldEnd = tCrease + this.fx.FOLD_UP_S; // 1.1
    const tPopupEnd = tFoldEnd + this.fx.FOLD_POPUP_S; // 2.0
    const tTotal = tPopupEnd + this.fx.FOLD_HANDOFF_S; // 2.6

    if (this.stepFired < 2 && this.t >= tCrease) {
      this.stepFired = 2;
      this.game.audio.playFold(2);
    }
    if (this.stepFired < 3 && this.t >= tFoldEnd) {
      this.stepFired = 3;
      this.game.audio.playFold(3);
      this.game.audio.setMusicLayer(4);
    }
    if (this.stepFired < 4 && this.t >= tPopupEnd) {
      this.stepFired = 4;
      this.game.hud.setFrame('blender', 'VIEWPORT_3D.BLEND');
    }
    if (this.t >= tTotal) {
      this.done = true;
      this.game.executeHandoff();
    }
  }

  render(ctx) {
    const tCrease = this.fx.FOLD_CREASE_S;
    const tFoldEnd = tCrease + this.fx.FOLD_UP_S;
    const tPopupEnd = tFoldEnd + this.fx.FOLD_POPUP_S;
    const tTotal = tPopupEnd + this.fx.FOLD_HANDOFF_S;

    const creaseP = clamp(this.t / tCrease, 0, 1);
    const foldP = clamp((this.t - tCrease) / this.fx.FOLD_UP_S, 0, 1);
    const popupP = clamp((this.t - tFoldEnd) / this.fx.FOLD_POPUP_S, 0, 1);
    const tiltP = clamp((this.t - tPopupEnd) / this.fx.FOLD_HANDOFF_S, 0, 1);

    // Smooth ease
    const ease = (x) => x * x * (3 - 2 * x);
    const foldE = ease(foldP);
    const popE = ease(popupP);
    const tiltE = ease(tiltP);

    const creaseX = Math.round(this.W * (2 / 3)); // right 1/3 folds up (§3.8.1)
    const flapW = this.W - creaseX;

    // Desk/paper underside background visible as right flap lifts
    ctx.fillStyle = PALETTE.paperShade;
    ctx.fillRect(0, 0, this.W, this.H);

    ctx.save();
    // Step 4: gentle 15° camera tilt into 3D space
    if (tiltE > 0) {
      ctx.translate(this.W / 2, this.H / 2);
      ctx.scale(1 - tiltE * 0.06, 1 - tiltE * 0.14);
      ctx.rotate((-tiltE * 4 * Math.PI) / 180);
      ctx.translate(-this.W / 2, -this.H / 2);
    }

    // Left 2/3 flat 2D snapshot (preserved intact!)
    ctx.drawImage(this.snapshot, 0, 0, creaseX, this.H, 0, 0, creaseX, this.H);

    // Under-flap shadow on the desk where right 1/3 was
    if (foldE > 0.01) {
      ctx.save();
      ctx.fillStyle = 'rgba(20, 20, 20, 0.18)';
      ctx.fillRect(creaseX, 0, flapW, this.H);
      // Dynamic deepening shadow cast onto left sheet as flap rises
      const shadowW = foldE * 140;
      const sg = ctx.createLinearGradient(creaseX - shadowW, 0, creaseX, 0);
      sg.addColorStop(0, 'rgba(20, 20, 20, 0)');
      sg.addColorStop(1, `rgba(20, 20, 20, ${0.28 * foldE})`);
      ctx.fillStyle = sg;
      ctx.fillRect(creaseX - shadowW, 0, shadowW, this.H);
      ctx.restore();
    }

    // Right 1/3 folding upward along creaseX with perspective shear + paper thickness
    const angleRad = foldE * (Math.PI * 0.42); // 0 -> ~75 deg
    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);
    const projW = Math.max(12, flapW * cosA);
    const liftY = sinA * 95;

    ctx.save();
    // Affine transform simulating upward 2.5D fold of the right flap
    ctx.setTransform(
      projW / flapW,
      -liftY / flapW,
      0,
      1,
      creaseX,
      0,
    );
    ctx.drawImage(this.snapshot, creaseX, 0, flapW, this.H, 0, 0, flapW, this.H);

    // Subtle warm shading across the angled flap
    ctx.fillStyle = `rgba(20, 20, 20, ${0.14 * foldE})`;
    ctx.fillRect(0, 0, flapW, this.H);

    // Paper thickness edge along outer edge of folded sheet (§3.8.1)
    ctx.fillStyle = PALETTE.paperShade;
    ctx.fillRect(flapW - 7, 0, 7, this.H);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, flapW, this.H);
    ctx.restore();

    paperFoldGuide(ctx, [
      { x: creaseX, y: 0 }, { x: creaseX, y: this.H },
      { x: this.W - 1, y: this.H }, { x: this.W - 1, y: 0 },
    ], foldE > 0.55);

    // Step 1: Pencil crease line drawing top -> bottom
    ctx.save();
    ctx.strokeStyle = PALETTE.ink;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.moveTo(creaseX, 22);
    ctx.lineTo(creaseX, 22 + (this.H - 46) * creaseP);
    ctx.stroke();
    ctx.restore();

    // Step 3: Pop-up origami pyramids rising from the folded crease (§3.8.1)
    if (popE > 0.01) {
      const faces = this.game.collectedFaces.length > 0
        ? this.game.collectedFaces.slice(0, 5)
        : [{ elementColor: 'vermilion' }, { elementColor: 'ink' }, { elementColor: 'ochre' }];

      faces.forEach((f, idx) => {
        const baseY = 170 + idx * 105;
        const baseX = creaseX - 24 + (idx % 2) * 32;
        const h = (55 + (idx % 3) * 18) * popE;
        const w = 36;
        const col = getElementHex(f.elementColor || 'vermilion');

        ctx.save();
        // Pop-up shadow
        ctx.fillStyle = 'rgba(20, 20, 20, 0.16)';
        ctx.beginPath();
        ctx.moveTo(baseX, baseY);
        ctx.lineTo(baseX + w + h * 0.4, baseY + 12);
        ctx.lineTo(baseX + w * 0.5, baseY + 26);
        ctx.closePath();
        ctx.fill();

        // Front left origami facet
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(baseX, baseY);
        ctx.lineTo(baseX + w * 0.45, baseY - h);
        ctx.lineTo(baseX + w * 0.55, baseY + 16);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Front right origami facet (slightly shaded)
        ctx.fillStyle = PALETTE.paper;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.moveTo(baseX + w * 0.45, baseY - h);
        ctx.lineTo(baseX + w, baseY + 4);
        ctx.lineTo(baseX + w * 0.55, baseY + 16);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
    }

    ctx.restore();
  }
}
