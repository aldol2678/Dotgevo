// Pixel sprites for v2 (Duri's assets). The code-drawn SPRITES in render.js stay as the fallback: a kind
// switches to its PNG only when the file is listed in assets/v2/sprites/index.json and has loaded.
// Listing the files (instead of probing for them) keeps a missing sprite from logging a 404.

export const SPRITE_DIR = 'assets/v2/sprites/';

/**
 * Which sprite to draw for an entity: a brush tries its colour variant first (`brush_cobalt`), then `brush`.
 * `has(key)` says whether that sprite is loaded. Returns null when the code-drawn one should be used.
 */
export function spriteKey(e, has) {
  if (e.color) {
    const tinted = `${e.kind}_${e.color}`;
    if (has(tinted)) return tinted;
  }
  return has(e.kind) ? e.kind : null;
}

/** Browser only. Resolves once the list is read; images keep arriving after that. */
export class SpriteSet {
  constructor() { this.images = new Map(); }

  has = (key) => this.images.has(key);
  get(key) { return this.images.get(key); }
  keys() { return [...this.images.keys()].sort(); }

  async load(dir = SPRITE_DIR) {
    let list = [];
    try {
      const res = await fetch(`${dir}index.json`);
      if (res.ok) list = (await res.json()).sprites || [];
    } catch { /* no list: every kind keeps its code-drawn sprite */ }
    await Promise.all(list.filter(k => /^[a-z0-9_]+$/.test(k)).map(key => new Promise((done) => {
      const img = new Image();
      img.onload = () => { this.images.set(key, img); done(); };
      img.onerror = () => { console.warn(`[DOTGEVO v2] sprite ${key}.png is listed but did not load`); done(); };
      img.src = `${dir}${key}.png`;
    })));
    return this.keys();
  }
}
