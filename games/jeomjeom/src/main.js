import { GameEngine } from './engine.js';
import { Stage1D } from './stage1d.js';
import { Stage2D } from './stage2d.js';
import { FoldTransition } from './fold3d.js';
import { Stage3DPlaceholder } from './stage3d_fallback.js';
import { showResultScreen, downloadArchivePng } from './result.js';

async function boot() {
  const res = await fetch('./balance.json');
  const balance = await res.json();
  const engine = new GameEngine(balance, {
    create1D: (game) => new Stage1D(game),
    create2D: (game) => new Stage2D(game),
    createFold3D: (game) => new FoldTransition(game),
    create3D: (game) => new Stage3DPlaceholder(game),
    showResult: (game, won) => showResultScreen(game, won),
    downloadArchivePng: (game) => downloadArchivePng(game),
  });
  engine.start();

  // The WebGL stage (three.js, ~1.4MB) loads after the first frame so 0D boots instantly.
  // If it fails for any reason the Canvas2D fold + placeholder above stay in charge.
  import('./stage3d.js')
    .then((mod) => engine.install3D(mod.Stage3D))
    .catch((err) => console.warn('[JeomJeom] 3D stage module failed to load, using fallback:', err));
}

boot().catch((err) => {
  console.error('Failed to boot JeomJeom:', err);
});
