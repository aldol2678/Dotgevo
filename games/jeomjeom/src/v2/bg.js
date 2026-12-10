// Window background photos for v2 (Fal assets). Same load contract as SpriteSet in sprites.js:
// only the windows listed in assets/v2/bg/index.json are fetched, a missing/failed image warns
// once and the page keeps its THEME.page solid colour (never stalls the boot).
// The photos are 1200x604, the arena size, so they draw 1:1 under the code overlays.

export const BG_DIR = 'assets/v2/bg/';

/** Browser only. Resolves once the list is read; images keep arriving after that. */
export class BgSet {
  constructor() { this.images = new Map(); }

  has = (key) => this.images.has(key);
  get(key) { return this.images.get(key); }
  keys() { return [...this.images.keys()].sort(); }

  async load(dir = BG_DIR) {
    let list = [];
    try {
      const res = await fetch(`${dir}index.json`);
      if (res.ok) list = await res.json();
    } catch { /* no list: every window keeps its solid page colour */ }
    if (!Array.isArray(list)) list = [];
    await Promise.all(list.filter(k => /^[a-z0-9_]+$/.test(k)).map(key => new Promise((done) => {
      const img = new Image();
      img.onload = () => { this.images.set(key, img); done(); };
      img.onerror = () => { console.warn(`[DOTGEVO v2] bg ${key}.jpg is listed but did not load`); done(); };
      img.src = `${dir}${key}.jpg`;
    })));
    return this.keys();
  }
}
