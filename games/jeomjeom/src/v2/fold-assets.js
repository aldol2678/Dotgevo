// Fold Studio art (Ark, 2026-12-12): four 512 px finishes, the folded silhouettes that stand in for a GLB,
// two black alpha masks and the card tape. Browser only and lazy: under node, or before a file has loaded,
// every getter answers null and the caller keeps its code-drawn art.
export const FOLD_ART_DIR = 'assets/v2/fold/art/';
export const FOLD_MESH_DIR = 'assets/v2/fold/mesh/';
export const FOLD_ART = [
  'gold', 'wash', 'hanji', 'prism', // finishes
  'plane', 'wall', 'crane', 'fox', 'butterfly', 'dragon', 'stairs', // silhouettes
  'torn', 'splash', // masks: shield break and exit / a kill
  'tape', // card decoration only
];

const art = new Map(); // name → { img, ok }
const made = new Map(); // derived canvases

export function foldImage(name) {
  let a = art.get(name);
  if (!a) {
    if (typeof Image === 'undefined' || !FOLD_ART.includes(name)) return null;
    a = { img: new Image(), ok: false };
    a.img.onload = () => { a.ok = true; };
    a.img.onerror = () => console.warn(`[DOTGEVO v2] fold art ${name}.webp did not load, keeping code-drawn art`);
    a.img.src = `${FOLD_ART_DIR}${name}.webp`;
    art.set(name, a);
  }
  return a.ok ? a.img : null;
}

export function preloadFoldArt() {
  for (const name of FOLD_ART) foldImage(name);
}

/** QA: the names that are ready to draw. */
export function foldArtState() {
  return FOLD_ART.filter((name) => art.get(name)?.ok);
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** A black alpha mask (torn, splash) filled with one colour. Cached per colour. */
export function tinted(name, color) {
  const img = foldImage(name);
  if (!img) return null;
  const key = `${name}/${color}`;
  if (!made.has(key)) {
    const c = canvas(img.width, img.height),
      x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    made.set(key, c);
  }
  return made.get(key);
}

/**
 * The watercolor sheet is opaque with a near-white ground. This turns its darkness into alpha, so the stain
 * can sit on the dark VIEWPORT page as well as on paper (a multiply blend would vanish there).
 */
export function washStain() {
  const img = foldImage('wash');
  if (!img) return null;
  if (!made.has('wash')) {
    const c = canvas(256, 256),
      x = c.getContext('2d');
    x.drawImage(img, 0, 0, 256, 256);
    try {
      const px = x.getImageData(0, 0, 256, 256),
        d = px.data;
      for (let i = 0; i < d.length; i += 4) {
        const light = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
        d[i + 3] = Math.round(255 * Math.min(1, (1 - light) * 3.4));
        d[i] = 60;
        d[i + 1] = 140;
        d[i + 2] = 226;
      }
      x.putImageData(px, 0, 0);
    } catch {
      /* a tainted canvas: keep the sheet as it is */
    }
    made.set('wash', c);
  }
  return made.get('wash');
}
