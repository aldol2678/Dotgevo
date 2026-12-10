// v2.0: the three.js layer of the VIEWPORT window (GDD v2.0 §11.3). It draws the Meshy GLBs (boss, gizmo)
// where the code-drawn sprites would be, through a camera that lands every board point on the same pixel
// as BoardCamera.project(). Rules never look at this file: when WebGL is missing, the context is lost, or
// a model did not load, the renderer draws the code-drawn sprite instead and the run is the same.
//
// One small WebGL canvas, never added to the page: each model is rendered alone and stamped onto the 2D
// canvas at its turn in the painter's order, so 2D sprites in front of and behind it keep their place.

const DEG = Math.PI / 180;

/**
 * The perspective camera that matches a BoardCamera on a W×H canvas. Pure (no three.js): used by the layer
 * and by tests. three.js puts the optical centre in the middle of its canvas, BoardCamera puts it at
 * (ox, oy), so the rendered image is drawn shifted by `shift`.
 */
export function matchBoardCamera(cam, W, H) {
  const r = cam.rect;
  const a = (90 - (90 - cam.pitchDeg) * cam.tilt) * DEG;
  const dist = (r.h / 2) / Math.tan(cam.fovDeg * DEG / 2);
  return {
    fovDeg: 2 * Math.atan(H / (2 * dist * cam.scale)) / DEG, // vertical; focal length dist·scale pixels
    eye: [0, dist * Math.sin(a), dist * Math.cos(a)],
    up: [0, Math.cos(a), -Math.sin(a)],
    shift: { x: cam.ox - W / 2, y: cam.oy - H / 2 },
    dist,
  };
}

/** Board point (x, y) at height h → world, the same axes BoardCamera uses: X right, Y up, Z toward the viewer. */
export function boardToWorld(cam, x, y, h = 0) {
  const r = cam.rect;
  return [x - (r.x + r.w / 2), h, y - (r.y + r.h / 2)];
}

// How each model sits on the board. `width` is in board units along the model's longest side, as a multiple
// of the kind's radius where `perR` is set (the boss then grows with BOSS_R). `lift` raises a floating thing.
export const MODEL_FIT = {
  boss: { width: 2.2, perR: true, lift: 0, turn: 0 }, // the code-drawn eraser is r·2.2 wide
  gizmo: { width: 104, perR: false, lift: 40, turn: 0 }, // larger than the 64 px icon: it has to read as a thing to loop
};

export class ModelLayer {
  constructor(W, H) {
    this.W = W;
    this.H = H;
    this.ok = false;
    this.items = new Map(); // kind → { root, fit, mats }
    this.frames = {}; // kind → frames drawn (QA)
    this.reason = 'not started';
  }

  /** Browser only. Builds the scene from the loaded GLBs. Never throws: on any failure the layer stays off. */
  async init(models) {
    try {
      const keys = models.keys().filter(k => MODEL_FIT[k]);
      if (!keys.length) { this.reason = 'no models loaded'; return false; }
      const THREE = await import('three');
      const canvas = document.createElement('canvas');
      canvas.width = this.W;
      canvas.height = this.H;
      canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); this.ok = false; this.reason = 'context lost'; });
      canvas.addEventListener('webglcontextrestored', () => { this.ok = true; this.reason = ''; });
      const gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
      gl.setPixelRatio(1);
      gl.setSize(this.W, this.H, false);
      gl.setClearColor(0x000000, 0);
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x55514a, 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, 2.2);
      sun.position.set(-260, 620, 420);
      scene.add(sun);
      const camera = new THREE.PerspectiveCamera(40, this.W / this.H, 40, 6000);
      for (const kind of keys) {
        const fit = MODEL_FIT[kind];
        const model = models.get(kind).scene;
        const mats = [];
        model.traverse((o) => {
          if (!o.isMesh) return;
          // Meshy exports a metalness map; with no environment to reflect, metal renders black. These are
          // paper and rubber: matte.
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            m.metalness = 0;
            m.metalnessMap = null;
            m.roughness = 0.85;
            m.needsUpdate = true;
            mats.push(m);
          }
        });
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
        // Centre it on its footprint with its base on the floor, then one more group to place and turn it.
        model.position.set(model.position.x - mid.x, model.position.y - box.min.y, model.position.z - mid.z);
        const root = new THREE.Group();
        root.add(model);
        root.visible = false;
        scene.add(root);
        this.items.set(kind, { root, fit, mats, longest: Math.max(size.x, size.z) });
        this.frames[kind] = 0;
      }
      Object.assign(this, { THREE, gl, scene, camera, canvas });
      this.ok = true;
      this.reason = '';
      return true;
    } catch (err) {
      console.warn('[DOTGEVO v2] 3D layer is off, keeping code-drawn art:', err?.message || err);
      this.ok = false;
      this.reason = String(err?.message || err);
      return false;
    }
  }

  /** True when this kind would be drawn in 3D right now. */
  ready(kind) { return this.ok && this.items.has(kind); }

  /** Once per frame, before any draw(): line the camera up with the board camera. */
  frame(cam) {
    if (!this.ok) return;
    const m = matchBoardCamera(cam, this.W, this.H);
    const c = this.camera;
    c.fov = m.fovDeg;
    c.position.set(...m.eye);
    c.up.set(...m.up);
    c.lookAt(0, 0, 0);
    c.updateProjectionMatrix();
    this.shift = m.shift;
    this.cam = cam;
  }

  /**
   * Render one entity's model and stamp it onto the 2D canvas. Returns false (nothing drawn) when the layer
   * cannot draw, so the caller falls back to the code-drawn sprite for this frame.
   * @param pose { r, yaw, wobble, flash }: the kind's radius, a turn in radians, a sideways shake in board
   *   units, and whether to flash white (the boss just took a hit).
   */
  draw(ctx, e, pose) {
    const it = this.items.get(e.kind);
    if (!this.ok || !it || !this.cam) return false;
    try {
      const s = (it.fit.perR ? it.fit.width * pose.r : it.fit.width) / it.longest;
      const [x, y, z] = boardToWorld(this.cam, e.x + (pose.wobble || 0), e.y, (e.z || 0) + it.fit.lift);
      for (const other of this.items.values()) other.root.visible = other === it;
      it.root.position.set(x, y, z);
      it.root.scale.setScalar(s);
      it.root.rotation.y = it.fit.turn + (pose.yaw || 0);
      for (const m of it.mats) m.emissive.setScalar(pose.flash ? 0.55 : 0);
      this.gl.render(this.scene, this.camera);
      ctx.drawImage(this.canvas, this.shift.x, this.shift.y);
      this.frames[e.kind]++;
      return true;
    } catch (err) {
      console.warn('[DOTGEVO v2] 3D layer stopped, keeping code-drawn art:', err?.message || err);
      this.ok = false;
      this.reason = String(err?.message || err);
      return false;
    }
  }

  /** QA: is the layer drawing, which kinds, and how many frames of each so far. */
  state() { return { ok: this.ok, reason: this.reason, kinds: [...this.items.keys()].sort(), frames: { ...this.frames } }; }
}
