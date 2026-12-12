// v2.0: the three.js layer of the VIEWPORT window (GDD v2.0 §11.3). It draws the Meshy GLBs (boss, gizmo)
// where the code-drawn sprites would be, through a camera that lands every board point on the same pixel
// as BoardCamera.project(). Rules never look at this file: when WebGL is missing, the context is lost, or
// a model did not load, the renderer draws the code-drawn sprite instead and the run is the same.
//
// One small WebGL canvas (a TILE, not the whole screen), never added to the page: each model is rendered
// alone into the tile around where it stands and stamped onto the 2D canvas at its turn in the painter's
// order, so 2D sprites in front of and behind it keep their place. The tile is small because copying a
// WebGL canvas into a 2D canvas can be a synchronous read-back: its cost follows the pixels copied.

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

/** The tile every model is rendered into, in canvas pixels. A boss at the front of the board is ~190 px wide. */
export const TILE = { w: 448, h: 352 };

/**
 * Which part of the full W×H view to render so that the tile is centred on screen point (sx, sy), and where
 * to stamp it. `view` is in the 3D camera's own full-canvas pixels (for PerspectiveCamera.setViewOffset);
 * `at` is on the 2D canvas, on whole pixels so the stamp is not blurred.
 */
export function tileAround(sx, sy, shift, tile = TILE) {
  const at = { x: Math.round(sx - tile.w / 2), y: Math.round(sy - tile.h / 2) };
  return { at, view: { x: at.x - shift.x, y: at.y - shift.y, w: tile.w, h: tile.h } };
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

// Fold Studio companions (static GLBs: all motion is code). Kept apart from MODEL_FIT, which is the list of
// board entities. `width` is board units along the longest side on the floor, `lift` the hover height, `turn`
// the yaw that points the model along +x (0 keeps it facing the viewer), `pitch` leans it toward the camera, and `tint` colours the three
// models that ship uncoloured so they match their 2D silhouettes.
export const PROP_FIT = {
  // Every model faces the viewer (+z) as exported, so a quarter turn points it along its heading.
  crane: { width: 84, lift: 24, turn: Math.PI / 2 },
  fox: { width: 56, lift: 0, turn: Math.PI / 2 },
  butterfly: { width: 70, lift: 30, turn: 0, pitch: -0.62, tint: 0x86d9b4 }, // always front-on, leaned to the camera
  dragon: { width: 112, lift: 40, turn: Math.PI / 2, tint: 0xd9452b },
  stairs: { width: 74, lift: 0, turn: 0 },
};

export class ModelLayer {
  constructor(W, H) {
    this.W = W;
    this.H = H;
    this.ok = false;
    this.items = new Map(); // kind → { root, fit, mats }
    this.props = new Map(); // fold companion → the same, drawn by drawProp()
    this.propFrames = {};
    this.propsOff = null; // why the companions were dropped, once they have been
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
      canvas.width = TILE.w;
      canvas.height = TILE.h;
      // Ask for the context ourselves: three.js logs a console error before it throws when there is none,
      // and a machine without WebGL is a normal case here, not an error.
      const attrs = { alpha: true, antialias: true, premultipliedAlpha: true, depth: true, stencil: false };
      let context = null;
      try { context = canvas.getContext('webgl2', attrs); } catch { /* no WebGL */ }
      if (!context) {
        this.reason = 'WebGL2 is not available';
        console.warn('[DOTGEVO v2] 3D layer is off (no WebGL2), keeping code-drawn art');
        return false;
      }
      canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); this.ok = false; this.reason = 'context lost'; });
      canvas.addEventListener('webglcontextrestored', () => { this.ok = true; this.reason = ''; });
      const gl = new THREE.WebGLRenderer({ canvas, context, ...attrs });
      gl.setPixelRatio(1);
      gl.setSize(TILE.w, TILE.h, false);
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
        this.items.set(kind, { root, fit, mats, longest: Math.max(size.x, size.z), tall: size.y });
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

  /** Browser only, after init(). Adds the fold companions. Never throws: without them the WebP art stands in. */
  addProps(models, fits = PROP_FIT) {
    if (!this.THREE || !models || this.propsOff) return false;
    try {
      const THREE = this.THREE;
      for (const key of models.keys().filter((k) => fits[k] && !this.props.has(k))) {
        const fit = fits[key],
          model = models.get(key).scene,
          mats = [];
        model.traverse((o) => {
          if (!o.isMesh) return;
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
            m.metalness = 0;
            m.metalnessMap = null;
            m.roughness = 0.85;
            if (fit.tint) m.color.setHex(fit.tint);
            m.transparent = false;
            m.needsUpdate = true;
            mats.push(m);
          }
        });
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3()),
          mid = box.getCenter(new THREE.Vector3());
        model.position.set(model.position.x - mid.x, model.position.y - box.min.y, model.position.z - mid.z);
        const lean = new THREE.Group(); // pitch about the model's own middle, inside the yaw
        lean.add(model);
        const root = new THREE.Group();
        root.add(lean);
        root.visible = false;
        this.scene.add(root);
        this.props.set(key, { root, lean, fit, mats, longest: Math.max(size.x, size.z), tall: size.y });
        this.propFrames[key] = 0;
      }
      return this.props.size > 0;
    } catch (err) {
      console.warn('[DOTGEVO v2] fold companions stay 2D:', err?.message || err);
      this._dropProps(String(err?.message || err));
      return false;
    }
  }

  propReady(key) { return this.ok && !!this.cam && this.props.has(key); }

  /**
   * Render one fold companion at board point (x, y) and stamp it. pose: { x, y, z, yaw, press (0 standing …
   * 1 flat on the board), size (multiplier), alpha, flash }. False when nothing was drawn.
   */
  drawProp(ctx, key, pose) {
    const it = this.props.get(key);
    if (!this.ok || !it || !this.cam) return false;
    let saved = false;
    try {
      const s = (it.fit.width / it.longest) * (pose.size ?? 1);
      const lift = (pose.z || 0) + it.fit.lift * (1 - (pose.press || 0));
      const [x, y, z] = boardToWorld(this.cam, pose.x, pose.y, lift);
      for (const other of this.items.values()) other.root.visible = false;
      for (const other of this.props.values()) other.root.visible = other === it;
      it.root.position.set(x, y, z);
      const height = s * Math.max(0.03, 1 - (pose.press || 0));
      it.root.scale.set(s, height, s);
      it.root.rotation.y = it.fit.turn - (pose.yaw || 0); // board angle θ heads (cos θ, sin θ): yaw π/2 − θ
      it.lean.rotation.x = (it.fit.pitch || 0) * (1 - (pose.press || 0));
      for (const m of it.mats) m.emissive.setScalar(pose.flash ? 0.4 : 0);
      const mid = this.cam.project(pose.x, pose.y, lift + (it.tall * height) / 2);
      const { at, view } = tileAround(mid.x, mid.y, this.shift);
      this.camera.setViewOffset(this.W, this.H, view.x, view.y, view.w, view.h);
      this.gl.render(this.scene, this.camera);
      ctx.save();
      saved = true;
      ctx.globalAlpha *= pose.alpha ?? 1;
      ctx.drawImage(this.canvas, at.x, at.y);
      this.propFrames[key]++;
      return true;
    } catch (err) {
      console.warn('[DOTGEVO v2] fold companions stay 2D:', err?.message || err);
      this._dropProps(String(err?.message || err));
      return false;
    } finally {
      // Whatever happened, the 2D canvas gets its state back and this model is not left in the next render.
      if (saved) ctx.restore();
      it.root.visible = false;
    }
  }

  /** A companion failed to draw: take every companion out of the scene, so the boss and gizmo render alone. */
  _dropProps(reason) {
    for (const prop of this.props.values()) {
      prop.root.visible = false;
      this.scene?.remove(prop.root);
    }
    this.props.clear();
    this.propsOff = reason || 'stopped'; // stays 2D (WebP) for the rest of the session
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
      for (const prop of this.props.values()) prop.root.visible = false;
      it.root.position.set(x, y, z);
      const height = s * (1 - (pose.press || 0));
      it.root.scale.set(s, height, s);
      it.root.rotation.y = it.fit.turn + (pose.yaw || 0);
      for (const m of it.mats) m.emissive.setScalar(pose.flash ? 0.55 : 0);
      // Render only the tile round the model's middle (half its height above where it stands).
      const mid = this.cam.project(e.x, e.y, (e.z || 0) + it.fit.lift + it.tall * height / 2);
      const { at, view } = tileAround(mid.x, mid.y, this.shift);
      this.camera.setViewOffset(this.W, this.H, view.x, view.y, view.w, view.h); // also updates the projection
      this.gl.render(this.scene, this.camera);
      ctx.drawImage(this.canvas, at.x, at.y);
      this.frames[e.kind]++;
      return true;
    } catch (err) {
      console.warn('[DOTGEVO v2] 3D layer stopped, keeping code-drawn art:', err?.message || err);
      this.ok = false;
      this.reason = String(err?.message || err);
      return false;
    }
  }

  /** QA: is the layer drawing, which kinds, how many frames of each so far, and each model's height per unit of width. */
  state() {
    const tallPerWide = {};
    for (const [kind, it] of this.items) tallPerWide[kind] = it.tall / it.longest;
    return {
      ok: this.ok, reason: this.reason, kinds: [...this.items.keys()].sort(), frames: { ...this.frames }, tallPerWide,
      props: [...this.props.keys()].sort(), propFrames: { ...this.propFrames }, propsOff: this.propsOff || null,
    };
  }
}
