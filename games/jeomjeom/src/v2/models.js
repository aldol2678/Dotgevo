// GLB models for the v2 three.js layer (Meshy boss / gizmo). The code-drawn SPRITES in
// render.js stay as the fallback: a kind switches to its GLB only when the file is listed
// in assets/v2/models/index.json and has loaded. Listing the files (instead of probing
// for them) keeps a missing model from logging a 404.
//
// Nothing is fetched until the list is non-empty: three.js itself (~1.4 MB) is imported
// lazily inside load(), so a v2 boot with no models costs one small index.json fetch and
// nothing else.
//
// Camera: the later three.js layer must use the same values as BoardCamera (camera.js).
// PerspectiveCamera(fovDeg = 40); eye at (0, dist·sin a, dist·cos a) looking at the board
// centre, up (0, cos a, −sin a), where a = (90 − (90 − pitchDeg) · tilt)° with
// pitchDeg = 52 and dist = (rect.h / 2) / tan(fovDeg / 2); board point (x, y, h) is world
// (x − cx, h, y − cy). renderer.cam already owns these values — reuse them, do not re-derive.
// The v1 Meshy GLBs are Draco-compressed, so the loader always wires a DRACOLoader.

export const MODEL_DIR = 'assets/v2/models/';
export const DRACO_DECODER_PATH = './vendor/three/0.187.0/examples/jsm/libs/draco/';

/**
 * Which model to draw for an entity. Returns the key when that GLB loaded, else null
 * (the code-drawn sprite is used). Mirrors spriteKey() in sprites.js.
 */
export function modelKey(e, has) {
  return has(e.kind) ? e.kind : null;
}

/** Browser only. Loads listed GLBs; a missing/unparsable file falls back silently. */
export class ModelSet {
  constructor() { this.models = new Map(); this.status = new Map(); this.errors = new Map(); }

  has = (key) => this.models.has(key);
  get(key) { return this.models.get(key); }
  keys() { return [...this.models.keys()].sort(); }
  statusOf(key) { return this.status.get(key) || 'missing'; }

  /** `only`: load just these listed keys (the rest stay unloaded and are never fetched). */
  async load(dir = MODEL_DIR, only = null) {
    let list = [];
    try {
      const res = await fetch(`${dir}index.json`);
      if (res.ok) list = (await res.json()).models || [];
    } catch { /* no list: every kind keeps its code-drawn sprite */ }
    list = list.filter(k => /^[a-z0-9_]+$/.test(k) && (!only || only.includes(k)) && !this.models.has(k));
    if (!list.length) return this.keys();
    // Lazy: three.js + loaders only load when at least one model is listed.
    const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/loaders/DRACOLoader.js'),
    ]);
    const draco = new DRACOLoader();
    draco.setDecoderPath(DRACO_DECODER_PATH);
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    await Promise.all(list.map(key => loader.loadAsync(`${dir}${key}.glb`).then(
      (gltf) => { this.models.set(key, gltf); this.status.set(key, 'loaded'); },
      (err) => {
        console.warn(`[DOTGEVO v2] model ${key}.glb did not load, keeping code-drawn art:`, err?.message || err);
        this.status.set(key, 'fallback');
        this.errors.set(key, err);
      },
    )));
    try { draco.dispose(); } catch { /* ignore */ }
    return this.keys();
  }
}
