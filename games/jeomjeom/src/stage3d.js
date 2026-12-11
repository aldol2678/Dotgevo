import * as THREE from 'three';
import { PALETTE, clamp } from './rng.js';
import { AUGMENT } from './augments.js';
import { KEY, legendKey, drawKeyTag } from './keys.js';
import { LegacySupport } from './legacy-support.js';
import { LegacySupportView, LEGACY_PAPER_HEX } from './legacy-support3d.js';
import { FoldParts } from './fold-parts.js';
import { paperAim, paperFoldGuide } from './paper-assets.js';
import { drawPurifiedStamp, placePlatform, terrainFaces, validLegacy, PLATFORM_LIMIT, PLATFORM_RISE } from './legacy.js';
import {
  paperHex,
  pyramidGeo,
  tetraGeo,
  starGeo,
  gliderGeo,
  shieldGeo,
  diamondGeo,
  goalGeo,
  buildCrane,
  addCreaseLines,
  makeGrainTexture,
  makeGridPaperTexture,
} from './origami3d.js';
import { buildDeskSketch, buildDeskProps } from './desk3d.js';

/**
 * 3D stage — "the sheet you drew on folds up into a pop-up book" (GDD v1.2.2 §2.4.4, §3.8.1, §3.9.3, §7).
 *
 *  - Accepts `jeomjeom.handoff/v2` and owns the 2.6s fold (crease → fold-up → pop-up → handoff).
 *    The last 2D frame is the paper texture; nothing is cut or faded.
 *  - The right third of the sheet folds into a cliff + plateau. The vermilion dot you touched in 2D
 *    turns out to hover above the paper, and the pop-up flings you back down to the floor.
 *  - Parts come only from the faces closed in 2D: shield (auto guard), glider (click or F), block (Space in mid-air).
 *    Fixed vermilion diamonds appear one after another; each gives +2 gliders and folds one stair out of
 *    the paper (three up the cliff, three up the tower under the dot), so the stage is clearable with
 *    zero inherited parts and no kills.
 *  - Tool slots 1/2/3 play back pre-made effects (summon / retexture / voice wave); no network calls.
 *  - Reports through `JeomJeom.complete3D()`; `{ ok:false, reason:"ink" }` when ink runs out.
 */

const DEG = Math.PI / 180;
/** Concatenates indexed geometries that share position / normal / uv attributes. */
function mergeIndexed(geos) {
  let vc = 0;
  let ic = 0;
  for (const g of geos) {
    vc += g.attributes.position.count;
    ic += g.index.count;
  }
  const pos = new Float32Array(vc * 3);
  const nor = new Float32Array(vc * 3);
  const uv = new Float32Array(vc * 2);
  const idx = new Uint16Array(ic);
  let vo = 0;
  let io = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    uv.set(g.attributes.uv.array, vo * 2);
    const src = g.index.array;
    for (let i = 0; i < src.length; i++) idx[io + i] = src[i] + vo;
    vo += g.attributes.position.count;
    io += src.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

const ease = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutBack = (x) => {
  const t = clamp(x, 0, 1) - 1;
  return 1 + t * t * (2.7 * t + 1.7);
};
const approach = (v, target, maxDelta) => (v < target ? Math.min(target, v + maxDelta) : Math.max(target, v - maxDelta));

function isOnRaisedStep(step, x, z) {
  return step.up > 0.9 && x >= step.x0 && x <= step.x1 && z >= step.z0 && z <= step.z1;
}

// These paper pieces share geometry and lighting. Keep each original transform for gameplay and its
// crease-line children, and submit the visible faces together (including the lamp's shadow pass).
function instancePaperFaces(scene, sources) {
  const first = sources[0];
  const material = first.material.clone();
  material.color.set(0xffffff);
  const batch = new THREE.InstancedMesh(first.geometry, material, sources.length);
  batch.castShadow = first.castShadow;
  batch.receiveShadow = first.receiveShadow;
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  batch.setColorAt(0, first.material.color);
  batch.instanceColor.setUsage(THREE.DynamicDrawUsage);
  batch.frustumCulled = false; // the pieces move independently across the small diorama
  batch.count = 0;
  batch.visible = false;
  scene.add(batch);
  for (const source of sources) source.layers.disableAll(); // children keep their own render layers

  return () => {
    let count = 0;
    for (const source of sources) {
      if (!source.visible) continue;
      source.updateMatrix(); // all sources are direct children of the scene
      batch.setMatrixAt(count, source.matrix);
      batch.setColorAt(count, source.material.color);
      count++;
    }
    batch.count = count;
    batch.visible = count > 0;
    if (count) {
      batch.instanceMatrix.needsUpdate = true;
      batch.instanceColor.needsUpdate = true;
    }
  };
}

// Creases use the same ink across pieces of different shapes. Copy the visible line segments into one
// buffer per ink, keeping the individual pieces' pose (including the articulated crane wings).
function batchCreaseLines(scene, material, pieces) {
  const lines = pieces.flatMap(piece => piece.children.filter(child => child.isLineSegments));
  const batch = new THREE.LineSegments(new THREE.BufferGeometry(), material);
  batch.frustumCulled = false;
  batch.visible = false;
  scene.add(batch);
  const vertex = new THREE.Vector3();
  const capacity = lines.reduce((sum, line) => sum + line.geometry.attributes.position.count, 0);
  const position = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  batch.geometry.setAttribute('position', position);
  for (const line of lines) line.layers.disableAll();

  return () => {
    let count = 0;
    for (const line of lines) {
      let object = line;
      while (object && object.visible) object = object.parent;
      if (object) continue;
      line.updateWorldMatrix(true, false);
      const points = line.geometry.attributes.position;
      for (let i = 0; i < points.count; i++) {
        vertex.fromBufferAttribute(points, i).applyMatrix4(line.matrixWorld);
        position.setXYZ(count++, vertex.x, vertex.y, vertex.z);
      }
    }
    batch.geometry.setDrawRange(0, count);
    batch.visible = count > 0;
    if (count) position.needsUpdate = true;
  };
}

// The sheet lies on a warm paper desk (GDD §2.4.4), a shade deeper than the sheet so the sheet's edge still reads.
const DESK_HEX = '#E2D6BC';
// Light bounced up from the desk: what the faces turned away from the lamp are lit by.
const BOUNCE_HEX = '#D8C4A0';
// Half-width of the ink lines along stair edges, in world units (the 2D ink line is 2px = 0.02).
const EDGE_HW = 0.008;
const ENEMY_PAPER_HEX = '#D9CEB6';
const COLOR_LABEL = { ink: 'Ink Black', vermilion: 'Vermilion', cobalt: 'Cobalt', ochre: 'Ochre', none: 'Pencil Outline' };

export class Stage3D {
  static isSupported() {
    try {
      const c = document.createElement('canvas');
      return !!c.getContext('webgl2');
    } catch {
      return false;
    }
  }

  constructor(game) {
    this.game = game;
    this.isWebGL = true;
    this.b = game.balance.d3;
    this.fx = game.balance.effects;
    this.W = game.balance.common.WORLD_W;
    this.H = game.balance.common.WORLD_H;

    const U = this.b.P3_UNIT_PER_PX;
    this.U = U;
    this.T = this.b.P3_PAPER_T;
    this.halfW = (this.W * U) / 2; // 6.4
    this.halfD = (this.H * U) / 2; // 3.6
    this.creaseL = this.W * U * this.b.P3_CREASE_FRAC; // paper length to the first crease
    this.Xc = this.creaseL - this.halfW; // world x of the crease
    this.cliffH = this.b.P3_CLIFF_H;
    this.plateauW = this.W * U - this.creaseL - this.cliffH;
    this.xMax = this.Xc + this.plateauW;

    this.canvas = document.getElementById('gl-canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this._sizeKey = '';

    // A lost context (GPU reset, driver crash, tab eviction) must not leave a blank stage: the engine pauses the
    // run until the browser restores it, and falls back to the Canvas2D stage if it does not.
    this.contextLost = false;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // required, or the browser never restores it
      this.contextLost = true;
      this.game.onGLContextLost(this);
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this._sizeKey = '';
      this.game.onGLContextRestored(this);
    });

    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();

    this._buildMaterials();
    this._buildScene();
    this._buildActors();
    this._resetState();
    this._resize();
    // Compile every shader now so the fold starts without a hitch (§7.3-8).
    this.renderer.compile(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------------------------------------------------------- build

  _buildMaterials() {
    this.grainTex = makeGrainTexture();
    this.gridTex = makeGridPaperTexture();

    this.snapCanvas = document.createElement('canvas');
    this.snapCanvas.width = this.W;
    this.snapCanvas.height = this.H;
    const sctx = this.snapCanvas.getContext('2d');
    sctx.fillStyle = PALETTE.paper;
    sctx.fillRect(0, 0, this.W, this.H);
    this.paperTex = new THREE.CanvasTexture(this.snapCanvas);
    this.paperTex.colorSpace = THREE.SRGBColorSpace;
    this.paperTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    this.matEdge = new THREE.MeshBasicMaterial({ color: '#CFC5AD' });
    this.matBack = new THREE.MeshBasicMaterial({ color: '#BDB39B' });
    this.matLineLight = new THREE.LineBasicMaterial({ color: PALETTE.paper, transparent: true, opacity: 0.6 });
    this.matLineDark = new THREE.LineBasicMaterial({ color: PALETTE.ink, transparent: true, opacity: 0.55 });
    this.matPencil = new THREE.MeshBasicMaterial({ color: PALETTE.pencil, transparent: true, opacity: 0.85 });

    this.paperMats = {};
    for (const key of ['ink', 'vermilion', 'cobalt', 'ochre', 'none']) {
      this.paperMats[key] = new THREE.MeshLambertMaterial({
        color: paperHex(key),
        map: this.grainTex,
        side: THREE.DoubleSide,
      });
    }
    this.matEnemy = new THREE.MeshLambertMaterial({ color: ENEMY_PAPER_HEX, map: this.grainTex, side: THREE.DoubleSide });
    this.matEnemyHot = new THREE.MeshLambertMaterial({ color: PALETTE.pencil, map: this.grainTex, side: THREE.DoubleSide });
    // Legacy support troops: your side's dark paper, but light enough that the lamp still reads its folds
    // (pure ink shades to a flat black blob, and they have no crease lines to spare a draw call on).
    this.matLegacy = new THREE.MeshLambertMaterial({ color: LEGACY_PAPER_HEX, map: this.grainTex, side: THREE.DoubleSide });
    this.matStep = new THREE.MeshLambertMaterial({ color: '#FFFFFF', map: this.gridTex });
    this.matInk = new THREE.MeshBasicMaterial({ color: PALETTE.ink });
    this.matInkLine = new THREE.LineBasicMaterial({ color: PALETTE.ink, transparent: true, opacity: 0.75 });
    this.matEyeInk = new THREE.MeshBasicMaterial({ color: PALETTE.ink, depthTest: false });
    this.matEyeEmber = new THREE.MeshBasicMaterial({ color: PALETTE.vermilion, depthTest: false });
    // The last dot is folded paper too, but it glows a little so its shaded facets never go dull.
    this.matGoal = new THREE.MeshLambertMaterial({
      color: PALETTE.vermilion,
      emissive: PALETTE.vermilion,
      emissiveIntensity: 0.42,
      map: this.grainTex,
    });
  }

  _makePanel(width, u0, u1, castShadow = true) {
    const geo = new THREE.BoxGeometry(width, this.T, this.halfD * 2);
    const uv = geo.attributes.uv;
    for (let i = 8; i < 12; i++) uv.setX(i, u0 + uv.getX(i) * (u1 - u0)); // +Y face = printed side
    // Two draw groups instead of six: the printed top, then edges + underside.
    const idx = Array.from(geo.index.array);
    geo.setIndex([...idx.slice(12, 18), ...idx.slice(0, 12), ...idx.slice(18)]);
    geo.clearGroups();
    geo.addGroup(0, 6, 0);
    geo.addGroup(6, 30, 1);
    const top = new THREE.MeshBasicMaterial({ map: this.paperTex });
    const mesh = new THREE.Mesh(geo, [top, this.matEdge]);
    mesh.position.set(width / 2, -this.T / 2, 0);
    mesh.castShadow = castShadow;
    // Shadows are laid over the unlit print so the first 3D frame matches the last 2D frame exactly.
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(width, this.halfD * 2),
      new THREE.ShadowMaterial({ opacity: 0.3 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = this.T / 2 + 0.004;
    shadow.receiveShadow = true;
    mesh.add(shadow);
    return { mesh, top };
  }

  _buildScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(DESK_HEX);

    this.camera = new THREE.PerspectiveCamera(this.b.P3_CAM_FOV, 16 / 9, 0.5, 80);
    const h0 = this.halfD / Math.tan((this.b.P3_CAM_FOV * DEG) / 2);
    this.camTopPos = new THREE.Vector3(0, h0, 0);
    this.camera.position.copy(this.camTopPos);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(0, 0, 0);
    this.camTopQuat = this.camera.quaternion.clone();
    this.camPlayPos = new THREE.Vector3(...this.b.P3_CAM_POS);
    this.camPlayTarget = new THREE.Vector3(...this.b.P3_CAM_TARGET);
    this.camera.up.set(0, 1, 0);
    this.camera.position.copy(this.camPlayPos);
    this.camera.lookAt(this.camPlayTarget);
    this.camPlayQuat = this.camera.quaternion.clone();

    // One warm lamp + soft fill (§2.3: light comes from a single lamp and paper thickness). The lamp is low and
    // slanted so every change of height throws a shadow: a stair onto the tread below it, the bridge onto the floor.
    this.ambient = new THREE.HemisphereLight('#FFF8EE', BOUNCE_HEX, this.b.P3_AMBIENT);
    this.lamp = new THREE.DirectionalLight('#FFEFD8', this.b.P3_LAMP);
    this.lamp.position.set(...this.b.P3_LAMP_POS);
    this.lamp.target.position.set(...this.b.P3_LAMP_TARGET);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(2048, 2048);
    const sc = this.lamp.shadow.camera;
    sc.left = -11;
    sc.right = 11;
    sc.top = 9;
    sc.bottom = -9;
    sc.near = 1;
    sc.far = 40;
    this.lamp.shadow.bias = -0.0015;
    this.lamp.shadow.normalBias = 0.02;
    this.scene.add(this.ambient, this.lamp, this.lamp.target);

    // The desk is one flat colour on purpose: it fills more than half the screen, and a grain texture there cost
    // more than every other part of the desk put together in software WebGL. The sketch gives it its paper look.
    this.deskY = -this.T - 0.01;
    const desk = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 140),
      new THREE.MeshLambertMaterial({ color: DESK_HEX }),
    );
    desk.rotation.x = -Math.PI / 2;
    desk.position.y = this.deskY;
    desk.receiveShadow = true;
    this.scene.add(desk);

    // Unfolding diagram sketched on the desk, and the paper props standing on it (they pop up with the fold).
    const deskGeo = {
      halfW: this.halfW, halfD: this.halfD, Xc: this.Xc, cliffH: this.cliffH, xMax: this.xMax,
      grid: 40 * this.U, paperT: this.T, deskY: this.deskY,
    };
    this.deskSketch = buildDeskSketch(deskGeo, this.deskY + 0.006);
    this.scene.add(this.deskSketch);
    this.deskProps = buildDeskProps(deskGeo, this.paperMats.none, this.matInkLine);
    this.deskProps.visible = false;
    this.scene.add(this.deskProps);

    // The sheet: floor | riser | plateau, hinged on two creases.
    const totalL = this.W * this.U;
    const uC = this.creaseL / totalL;
    const uR = (this.creaseL + this.cliffH) / totalL;
    this.paperRoot = new THREE.Group();
    this.scene.add(this.paperRoot);

    this.floorPanel = this._makePanel(this.creaseL, 0, uC, false);
    this.floorPanel.mesh.position.x = -this.halfW + this.creaseL / 2;
    this.paperRoot.add(this.floorPanel.mesh);

    this.riserPivot = new THREE.Group();
    this.riserPivot.position.set(this.Xc, 0, 0);
    this.paperRoot.add(this.riserPivot);
    this.riserPanel = this._makePanel(this.cliffH, uC, uR);
    this.riserPivot.add(this.riserPanel.mesh);

    this.plateauPivot = new THREE.Group();
    this.plateauPivot.position.set(this.cliffH, 0, 0);
    this.riserPivot.add(this.plateauPivot);
    this.plateauPanel = this._makePanel(this.plateauW, uR, 1);
    this.plateauPivot.add(this.plateauPanel.mesh);

    // Pencil crease lines, drawn top → bottom during step 1.
    const creaseGeo = new THREE.BoxGeometry(0.035, 0.004, this.halfD * 2 - 0.5);
    creaseGeo.translate(0, 0, (this.halfD * 2 - 0.5) / 2);
    this.creaseLines = [0, 1].map((i) => {
      const m = new THREE.Mesh(creaseGeo, this.matPencil);
      m.position.set(i === 0 ? this.Xc : 0, 0.006, -this.halfD + 0.25);
      if (i === 0) this.paperRoot.add(m);
      else this.plateauPivot.add(m);
      return m;
    });

    // Retexture wash laid over the floor by tool 6.
    this.washCanvas = document.createElement('canvas');
    this.washCanvas.width = 512;
    this.washCanvas.height = 432;
    this.washTex = new THREE.CanvasTexture(this.washCanvas);
    this.washTex.colorSpace = THREE.SRGBColorSpace;
    this.washMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.creaseL, this.halfD * 2),
      new THREE.MeshBasicMaterial({ map: this.washTex, transparent: true, depthWrite: false }),
    );
    this.washMesh.rotation.x = -Math.PI / 2;
    this.washMesh.position.set(-this.halfW + this.creaseL / 2, 0.008, 0);
    this.washMesh.visible = false;
    this.scene.add(this.washMesh);

    // Stairs that fold out of the floor, one per diamond (or per retexture).
    this.steps = [];
    for (const box of this.b.P3_STEP_BOXES) {
      const xLen = box.x1 - box.x0;
      const zLen = box.z1 - box.z0;
      const h = box.top - box.base;
      const geo = new THREE.BoxGeometry(xLen, 1, zLen);
      geo.translate(0, 0.5, 0);
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) {
        const face = Math.floor(k / 4);
        const su = face < 2 ? zLen / 0.8 : xLen / 0.8;
        const sv = face === 2 || face === 3 ? zLen / 0.8 : h / 0.8;
        uv.setXY(k, uv.getX(k) * su, uv.getY(k) * sv);
      }
      const mesh = new THREE.Mesh(geo, this.matStep);
      mesh.position.set((box.x0 + box.x1) / 2, box.base, (box.z0 + box.z1) / 2);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.steps.push({ mesh, ...box, h, up: 0, target: 0 });
    }
    // The highest floor stair that ends at the crease below the cliff top: the jump onto the shelf starts there.
    this.shelfStair = this.steps
      .filter((s) => s.base === 0 && Math.abs(s.x1 - this.Xc) < 0.05 && s.top < this.cliffH)
      .reduce((best, s) => (!best || s.top > best.top ? s : best), null);
    // Stairs unfold in order. Draw all settled ones from a single geometry; the rising step keeps its own scale.
    const settledBoxes = this.steps.map((s) => {
      const geometry = s.mesh.geometry.clone();
      geometry.applyMatrix4(this._m4.makeScale(1, s.h, 1).setPosition(s.mesh.position));
      return geometry;
    });
    this.settledSteps = new THREE.Mesh(mergeIndexed(settledBoxes), this.matStep);
    settledBoxes.forEach(geometry => geometry.dispose());
    this.settledSteps.castShadow = true;
    this.settledSteps.receiveShadow = true;
    this.settledSteps.visible = false;
    this.scene.add(this.settledSteps);
    // Ink along every stair edge, in one buffer (one draw call for all of them). Each edge is a thin beam rather
    // than a GL line so it keeps the weight of the 2D ink line on any display: 12 edges × 8 corners per stair.
    this.stepLinePos = new Float32Array(this.steps.length * 12 * 8 * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.stepLinePos, 3));
    const box = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5];
    const idx = new Uint16Array(this.steps.length * 12 * 36);
    for (let e = 0; e < this.steps.length * 12; e++) {
      for (let k = 0; k < 36; k++) idx[e * 36 + k] = e * 8 + box[k];
    }
    lineGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.stepLines = new THREE.Mesh(lineGeo, this.matInk);
    this.stepLines.frustumCulled = false;
    this.scene.add(this.stepLines);
    this.stepLineKey = -1;
  }

  _syncStepLines() {
    let key = 0;
    for (const s of this.steps) key += s.up;
    if (key === this.stepLineKey) return;
    this.stepLineKey = key;
    const a = this.stepLinePos;
    let o = 0;
    // Every edge is axis-aligned, so its beam is the edge's bounding box grown by the half-width.
    const seg = (x0, y0, z0, x1, y1, z1) => {
      const lx = Math.min(x0, x1) - EDGE_HW;
      const hx = Math.max(x0, x1) + EDGE_HW;
      const ly = Math.min(y0, y1) - EDGE_HW;
      const hy = Math.max(y0, y1) + EDGE_HW;
      const lz = Math.min(z0, z1) - EDGE_HW;
      const hz = Math.max(z0, z1) + EDGE_HW;
      for (const z of [lz, hz]) {
        a[o++] = lx; a[o++] = ly; a[o++] = z;
        a[o++] = hx; a[o++] = ly; a[o++] = z;
        a[o++] = hx; a[o++] = hy; a[o++] = z;
        a[o++] = lx; a[o++] = hy; a[o++] = z;
      }
    };
    let raised = 0;
    for (const s of this.steps) {
      if (s.up <= 0.001) continue;
      raised++;
      const y0 = s.base;
      const y1 = s.base + Math.max(0.001, s.h * easeOutBack(s.up));
      for (const y of [y0, y1]) {
        seg(s.x0, y, s.z0, s.x1, y, s.z0);
        seg(s.x1, y, s.z0, s.x1, y, s.z1);
        seg(s.x1, y, s.z1, s.x0, y, s.z1);
        seg(s.x0, y, s.z1, s.x0, y, s.z0);
      }
      seg(s.x0, y0, s.z0, s.x0, y1, s.z0);
      seg(s.x1, y0, s.z0, s.x1, y1, s.z0);
      seg(s.x1, y0, s.z1, s.x1, y1, s.z1);
      seg(s.x0, y0, s.z1, s.x0, y1, s.z1);
    }
    this.stepLines.visible = raised > 0;
    this.stepLines.geometry.setDrawRange(0, raised * 12 * 36);
    this.stepLines.geometry.attributes.position.needsUpdate = true;
  }

  _buildActors() {
    // Player: black origami solid, eye fixed at its centre (same language as the 2D eye).
    this.playerGroup = new THREE.Group();
    this.bodyTetra = new THREE.Mesh(tetraGeo(0.5), this.paperMats.ink);
    this.bodyCube = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.58, 0.58), this.paperMats.ink);
    for (const m of [this.bodyTetra, this.bodyCube]) {
      m.castShadow = true;
      m.userData.crease = addCreaseLines(m, this.matLineLight.clone(), 12);
      this.playerGroup.add(m);
    }
    this.body = this.bodyTetra;
    this.eye = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), this.matEyeInk);
    this.eye.renderOrder = 10;
    this.ember = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), this.matEyeEmber);
    this.ember.renderOrder = 11;
    this.playerGroup.add(this.eye, this.ember);
    this.scene.add(this.playerGroup);

    // Shield plates orbiting the player + the next glider riding on its shoulder.
    this.shieldRing = new THREE.InstancedMesh(shieldGeo(), new THREE.MeshLambertMaterial({
      color: '#FFFFFF', map: this.grainTex, side: THREE.DoubleSide,
    }), 6);
    this.shieldRing.frustumCulled = false;
    this.shieldRing.count = 0;
    this.shieldRing.visible = false;
    this.scene.add(this.shieldRing);
    this.gliderGeo = gliderGeo();
    this.nextGliderMesh = new THREE.Mesh(this.gliderGeo, this.paperMats.ink);
    this.nextGliderMesh.scale.setScalar(0.55);
    this.nextGliderMesh.visible = false;
    this.scene.add(this.nextGliderMesh);

    // Thrown gliders.
    this.shots = [];
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(this.gliderGeo, this.paperMats.ink);
      mesh.visible = false;
      this.scene.add(mesh);
      this.shots.push({ mesh, active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, color: 'ink', pierce: 0 });
    }

    // Pop-up blocks (temporary pillars).
    this.blockPool = [];
    const bs = this.b.P3_BLOCK_SIZE;
    const bGeo = new THREE.BoxGeometry(bs, 1, bs);
    bGeo.translate(0, 0.5, 0);
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(bGeo, this.paperMats.ink);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      addCreaseLines(mesh, this.matLineLight, 30);
      mesh.visible = false;
      this.scene.add(mesh);
      this.blockPool.push({ mesh, life: 0, x: 0, z: 0, top: 0, pop: 0 });
    }

    // Enemies: unpainted paper. Pyramids fold paper wads at you, stars roll after you.
    this.enemies = [];
    const tGeo = pyramidGeo(4, 0.44, 0.88);
    const stGeo = starGeo(4, 0.46, 0.17, 0.13);
    // Ids are fixed per type in balance order (turret_0…, star_0…) so a QA hit record names the same enemy every run.
    const addEnemy = (type, def, index) => {
      const mesh = new THREE.Mesh(type === 'turret' ? tGeo : stGeo, this.matEnemy);
      mesh.castShadow = true;
      addCreaseLines(mesh, this.matLineDark, 12);
      this.scene.add(mesh);
      this.enemies.push({ type, id: `${type}_${index}`, mesh, home: def, x: 0, y: 0, z: 0, alive: false, pop: 0, deathT: 0, stun: 0, timer: 0, pause: 0, spin: 0 });
    };
    this.b.P3_TURRETS.forEach((d, i) => addEnemy('turret', d, i));
    this.b.P3_STARS.forEach((d, i) => addEnemy('star', d, i));

    this.bullets = [];
    const wadGeo = new THREE.IcosahedronGeometry(0.13, 0);
    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(wadGeo, this.matEnemyHot);
      mesh.visible = false;
      this.scene.add(mesh);
      this.bullets.push({ mesh, active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, src: '' });
    }

    // Vermilion supply diamonds (+2 parts each, fixed spawns — §3.9.3).
    this.diamonds = [];
    const dGeo = diamondGeo(0.2);
    for (const d of this.b.P3_DIAMONDS) {
      const mesh = new THREE.Mesh(dGeo, this.paperMats.vermilion);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.diamonds.push({ mesh, x: d.x, z: d.z, y: d.x > this.Xc ? this.cliffH : 0, taken: false, pop: 0 });
    }

    // The last vermilion dot: a paper diamond turning in the air (a dot only when seen from straight above).
    this.goalMesh = new THREE.Mesh(goalGeo(this.b.P3_GOAL_SIZE), this.matGoal);
    this.goalMesh.castShadow = true;
    this.scene.add(this.goalMesh);

    // Summoned crane (tool 5).
    this.craneMat = this.paperMats.ink;
    this.crane = buildCrane(this.paperMats.ink, this.matLineLight);
    this.crane.group.visible = false;
    this.scene.add(this.crane.group);

    // Voice wave ring (tool 7).
    this.waveMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.93, 1, 56),
      new THREE.MeshBasicMaterial({ color: PALETTE.ink, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true }),
    );
    this.waveMesh.rotation.x = -Math.PI / 2;
    this.waveMesh.visible = false;
    this.scene.add(this.waveMesh);

    this.faceLifts = [];
    const tile = new THREE.BoxGeometry(1, 1, 1);
    tile.translate(0, 0.5, 0);
    this.platformBatch = new THREE.InstancedMesh(tile,
      new THREE.MeshLambertMaterial({ color: '#FFFFFF', map: this.grainTex }), PLATFORM_LIMIT);
    this.platformBatch.frustumCulled = false;
    this.platformBatch.receiveShadow = true;
    this.scene.add(this.platformBatch);

    // Legacy support troops as folded paper (§3.11.4): one mesh each, shown from the rules' state in legacy-support.js.
    this.supportView = new LegacySupportView(this.scene, this.matLegacy, {
      shadows: this.game.balance.legacy?.L3_SUPPORT_SHADOWS === true,
    });
    this._buildGuides();

    const faceGroups = [
      this.enemies.filter(e => e.type === 'turret').map(e => e.mesh),
      this.enemies.filter(e => e.type === 'star').map(e => e.mesh),
      [this.nextGliderMesh, ...this.shots.map(s => s.mesh)],
      this.blockPool.map(b => b.mesh),
      this.bullets.map(b => b.mesh),
    ];
    this.syncBatches = faceGroups.filter(group => group.length).map(group => instancePaperFaces(this.scene, group));
    this.syncBatches.push(
      batchCreaseLines(this.scene, this.matLineDark, this.enemies.map(e => e.mesh)),
      batchCreaseLines(this.scene, this.matLineLight, [...this.blockPool.map(b => b.mesh), ...this.crane.meshes]),
    );
  }

  /**
   * First-minute guides laid on the paper (GDD §9.1-14): an outline where the current diamond is, and a folded
   * arrow on the low side of the first stair. Their key labels are drawn by renderOverlay().
   */
  _buildGuides() {
    const mat = () => new THREE.MeshBasicMaterial({
      color: PALETTE.vermilion,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true, // each mark consists of flat, two-sided strips
    });

    // Outline ring: 16 dashes first, then the 16 gaps between them. Drawing only the first half gives the dashed
    // "about to unfold here" outline; drawing everything gives the solid "stand here" one.
    const r0 = this.b.P3_DIAMOND_R - 0.045;
    const r1 = this.b.P3_DIAMOND_R;
    const pieces = 32;
    const sub = 3;
    const pos = [];
    const arc = (a0, a1) => {
      for (let k = 0; k < sub; k++) {
        const a = a0 + ((a1 - a0) * k) / sub;
        const c = a0 + ((a1 - a0) * (k + 1)) / sub;
        const ax = Math.cos(a);
        const az = Math.sin(a);
        const cx = Math.cos(c);
        const cz = Math.sin(c);
        pos.push(ax * r0, 0, az * r0, ax * r1, 0, az * r1, cx * r1, 0, cz * r1);
        pos.push(ax * r0, 0, az * r0, cx * r1, 0, cz * r1, cx * r0, 0, cz * r0);
      }
    };
    for (const odd of [0, 1]) {
      for (let i = odd; i < pieces; i += 2) arc((i / pieces) * Math.PI * 2, ((i + 1) / pieces) * Math.PI * 2);
    }
    const ringGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.ringDashed = pos.length / 6;
    this.ringFull = pos.length / 3;
    this.ringMesh = new THREE.Mesh(ringGeo, mat());
    this.ringMesh.visible = false;
    this.ringMesh.frustumCulled = false;
    this.scene.add(this.ringMesh);

    // Under the last dot: a dashed ring with a diamond mark lying on whatever is below it (floor, stair, bridge),
    // and a dashed plumb line up to the dot. The line is built one unit tall and stretched to the real height,
    // which leaves the flat ring untouched.
    const g = [];
    const quad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz) => {
      g.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
    };
    const gr0 = this.b.P3_GOAL_RING_R - 0.05;
    const gr1 = this.b.P3_GOAL_RING_R;
    const dashes = 14;
    for (let i = 0; i < dashes; i++) {
      const a0 = (i / dashes) * Math.PI * 2;
      const a1 = ((i + 0.55) / dashes) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      for (const [p, q] of [[a0, am], [am, a1]]) {
        quad(
          Math.cos(p) * gr0, 0, Math.sin(p) * gr0, Math.cos(p) * gr1, 0, Math.sin(p) * gr1,
          Math.cos(q) * gr1, 0, Math.sin(q) * gr1, Math.cos(q) * gr0, 0, Math.sin(q) * gr0,
        );
      }
    }
    const mark = 0.15;
    quad(mark, 0, 0, 0, 0, mark, -mark, 0, 0, 0, 0, -mark);
    const hw = 0.016;
    const lineDashes = 9;
    for (let i = 0; i < lineDashes; i++) {
      const y0 = (i + 0.3) / lineDashes;
      const y1 = (i + 0.8) / lineDashes;
      quad(-hw, y0, 0, hw, y0, 0, hw, y1, 0, -hw, y1, 0);
      quad(0, y0, -hw, 0, y0, hw, 0, y1, hw, 0, y1, -hw);
    }
    const guideGeo = new THREE.BufferGeometry();
    guideGeo.setAttribute('position', new THREE.Float32BufferAttribute(g, 3));
    this.goalGuide = new THREE.Mesh(guideGeo, mat());
    this.goalGuide.visible = false;
    this.goalGuide.frustumCulled = false;
    this.scene.add(this.goalGuide);

    // Folded arrow: the shaft lies on the low side of an edge (x = edge), the head lies on the higher tread past it.
    const lift = 0.014;
    const foldedArrow = (tail, low, edge, high, zc) => {
      const a = [];
      const ly = low + lift;
      a.push(tail, ly, zc - 0.09, edge - 0.03, ly, zc - 0.09, edge - 0.03, ly, zc + 0.09);
      a.push(tail, ly, zc - 0.09, edge - 0.03, ly, zc + 0.09, tail, ly, zc + 0.09);
      const hy = high + lift;
      a.push(edge + 0.03, hy, zc - 0.09, edge + 0.2, hy, zc - 0.09, edge + 0.2, hy, zc + 0.09);
      a.push(edge + 0.03, hy, zc - 0.09, edge + 0.2, hy, zc + 0.09, edge + 0.03, hy, zc + 0.09);
      a.push(edge + 0.2, hy, zc - 0.27, edge + 0.56, hy, zc, edge + 0.2, hy, zc + 0.27);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
      const mesh = new THREE.Mesh(geo, mat());
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return mesh;
    };

    // First stair: from the floor west of it onto its tread.
    const s0 = this.steps[0];
    this.jumpArrow = null;
    this.shelfArrow = null;
    if (!s0) return;
    const zc = (s0.z0 + s0.z1) / 2;
    this.jumpArrow = foldedArrow(s0.x0 - 0.95, 0, s0.x0, s0.top, zc);
    this.jumpTagAt = { x: s0.x0 - 0.5, y: 1.25, z: zc };

    // The shelf (3/9): from the top floor stair, which ends at the crease, up onto the cliff.
    const top = this.shelfStair;
    if (!top) return;
    const tz = (top.z0 + top.z1) / 2;
    this.shelfArrow = foldedArrow(top.x0 + 0.08, top.top, this.Xc, this.cliffH, tz);
    this.shelfTagAt = { x: top.x1 - 0.3, y: this.cliffH + 0.6, z: tz };
  }

  _resetState() {
    this.phase = 'idle';
    this.t = 0;
    this.playT = 0;
    this.clearT = 0;
    this.done = false;
    this.handoff = null;
    this.foldAngle = 0;
    this.camBlend = 0;
    this.foldStepFired = 0;
    this.kills = 0;
    // First-use guides start over every run: F waits for a real glider, the jump arrow for the first landing,
    // the shelf route for the first landing on the cliff.
    this.cue = { f: 'wait', fT: 0, firstThrowMs: null, jump: 'wait', jumpK: 0, shelf: 'wait', climb: false, shelfK: 0 };
    this.guards = 0;
    this.hits = 0;
    this.stepsUp = 0;
    this.diamondsTaken = 0;
    this.unfoldK = -1;
    this.flee = null;
    this.fled = false;
    this.dcMax = 0;
    this.bodyColor = 'ink';
    this.gliders = [];
    this.shields = [];
    this.blocks = [];
    this.airBlocks = 0;
    this.toolUses = 0;
    this.fireCd = 0;
    this.shieldFlash = 0;
    this.tool = null;
    this.toolCd = [0, 0, 0];
    this.promptHold = 0;
    this.promptNote = '';
    this.washStage = 0;
    this.wash = null;
    this.wave = null;
    this.craneState = null;
    this.goal = { x: this.Xc + 1.4, y: this.b.P3_GOAL_Y, z: -2.6 };
    this.player = {
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      onGround: true, coyote: 0, faceX: 1, faceZ: 0, rollX: 0, rollZ: 0,
      visible: false, scale: 1,
    };
    this.imprint = { px: this.W / 2, py: this.H / 2 };
    for (const s of this.steps) {
      s.up = 0;
      s.target = 0;
      s.mesh.visible = false;
    }
    for (const bl of this.blockPool) {
      bl.life = 0;
      bl.mesh.visible = false;
    }
    for (const s of this.shots) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const bu of this.bullets) {
      bu.active = false;
      bu.mesh.visible = false;
    }
    for (const e of this.enemies) {
      e.alive = false;
      e.refold = 0;
      e.mesh.visible = false;
    }
    for (const d of this.diamonds) {
      d.taken = false;
      d.unfold = 0;
      d.spin = 0;
      d.pop = 0;
      d.popDelay = undefined;
      d.mesh.visible = false;
    }
    this.foldParts?.dispose();
    this.foldParts = null;
    this.faceLifts = [];
    this.platforms = [];
    this.support = null;
    this.supportView.hide();
    this.platformFaces = [];
    this.platformBatch.visible = false;
    this.platformsUp = 0;
    this.platformLanded = new Set();
    this.stamped = false;
    this.wideFirstStep = false;
    this._setFirstStepWidth(1);
    this.washMesh.visible = false;
    this.waveMesh.visible = false;
    this.crane.group.visible = false;
    this.goalMesh.visible = false;
    this.goalGuide.visible = false;
    this.deskProps.visible = false;
    this.playerGroup.visible = false;
    this.nextGliderMesh.visible = false;
    this.shieldRing.visible = false;
    this.shieldRing.count = 0;
    this.lamp.color.set('#FFEFD8');
    this._applyFold(0);
  }

  // ---------------------------------------------------------------- contract

  /** `state` is a jeomjeom.handoff/v2 snapshot; `snapshotCanvas` is the last 2D frame. */
  enter(state, snapshotCanvas) {
    this._resetState();
    this.handoff = state;

    const sctx = this.snapCanvas.getContext('2d');
    sctx.fillStyle = PALETTE.paper;
    sctx.fillRect(0, 0, this.W, this.H);
    if (snapshotCanvas) sctx.drawImage(snapshotCanvas, 0, 0, this.W, this.H);
    this.paperTex.needsUpdate = true;

    this.bodyColor = state?.body?.elementColor || 'ink';
    this.body = state?.body?.shape === 'square' ? this.bodyCube : this.bodyTetra;
    this.bodyTetra.visible = this.body === this.bodyTetra;
    this.bodyCube.visible = this.body === this.bodyCube;
    this.body.userData.crease.material.color.set(this.bodyColor === 'ink' ? PALETTE.paper : paperHex(this.bodyColor));

    // Parts pool = exactly the faces 2D handed over (§7.3-9). `none` faces keep their tier, no colour effect.
    for (const f of state?.collectedFaces || []) {
      const part = { id: f.id, color: f.elementColor || 'none' };
      if (f.tier === 'block') this.blocks.push(part);
      else if (f.tier === 'glider') this.gliders.push(part);
      else this.shields.push(part);
    }
    if (validLegacy(state?.legacy)) {
      this.support = new LegacySupport(state.legacy.dominantShape);
    } else {
      this.gliders.push({ id: 'legacy-1', color: 'none' }, { id: 'legacy-2', color: 'none' });
    }
    this._buildFaceLifts(state?.collectedFaces || []);
    this.platformFaces = terrainFaces(state);
    this.platforms = this.platformFaces.map(face => placePlatform(face, this));
    this.platformBatch.count = this.platforms.length;
    this.platforms.forEach((p, i) => {
      this.platformBatch.setColorAt(i, new THREE.Color(paperHex(p.color)).lerp(new THREE.Color('#F9F2DE'), 0.44));
    });
    if (this.platformBatch.instanceColor) this.platformBatch.instanceColor.needsUpdate = true;
    this.wideFirstStep = !this.platforms.length && !!this.game.hasAugment?.('architect');

    this.imprint = { px: state?.eye?.x ?? this.W / 2, py: state?.eye?.y ?? this.H / 2 };

    // The dot stays where 2D left it on the sheet — which is now on top of the fold.
    const ax = state?.accent?.x ?? this.W * 0.92;
    const ay = state?.accent?.y ?? this.H * 0.14;
    const d = clamp(ax * this.U - this.creaseL, this.cliffH + 0.6, this.cliffH + this.plateauW - 0.5);
    this.goal = {
      x: this.Xc + (d - this.cliffH),
      y: this.b.P3_GOAL_Y,
      z: clamp((ay - this.H / 2) * this.U, -this.halfD + 0.5, this.halfD - 0.5),
    };
    this.goalPaper = { px: (this.creaseL + d) / this.U, py: ay };

    // Ink carries over; becoming solid restores one cell (cap unchanged).
    this.game.ink = Math.min(this.game.balance.common.INK_MAX, this.game.ink + 1);

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      e.x = e.home.x;
      e.z = e.home.z;
      e.y = e.home.x > this.Xc ? this.cliffH : 0;
      e.alive = true;
      e.pop = 0;
      e.deathT = 0;
      e.refold = 0;
      e.stun = 0;
      e.pause = 0;
      e.aggro = 0;
      e.chasing = false;
      e.spin = i;
      e.timer = this.b.P3_TURRET_PERIOD * (0.55 + 0.3 * i);
      e.mesh.material = this.matEnemy;
      e.mesh.visible = false;
    }

    this.phase = 'intro';
    this.t = 0;
    this.canvas.parentElement.closest('#app').dataset.gl = 'on';
    this.game.audio.playFold(1);
    this.foldStepFired = 1;
    this.game.track('3d_enter', { timeMs: Math.round(this.game.timeMs), parts: this.partsCount });
    this._applyIntro(0);
    this._syncVisuals(0);
  }

  exit() {
    const app = document.getElementById('app');
    if (app) delete app.dataset.gl;
    this.phase = 'idle';
  }

  get partsCount() {
    return this.gliders.length + this.shields.length + this.blocks.length;
  }

  /** Kept for the engine HUD and the zero-resource QA helper. */
  get parts() {
    return [...this.gliders, ...this.shields, ...this.blocks];
  }

  set parts(list) {
    if (!list || list.length === 0) {
      this.gliders = [];
      this.shields = [];
      this.blocks = [];
    }
  }

  // ---------------------------------------------------------------- geometry helpers

  /** Position on the folded sheet for a 2D point (1280×720 logical px) at the current fold angle. */
  _paperToWorld(px, py, out, lift = 0) {
    const L = px * this.U;
    const z = (py - this.H / 2) * this.U;
    if (L <= this.creaseL) return out.set(L - this.halfW, lift, z);
    const d = L - this.creaseL;
    const c = Math.cos(this.foldAngle);
    const s = Math.sin(this.foldAngle);
    if (d <= this.cliffH) return out.set(this.Xc + d * c - lift * s, d * s + lift * c, z);
    return out.set(this.Xc + this.cliffH * c + (d - this.cliffH), this.cliffH * s + lift, z);
  }

  _setFirstStepWidth(multiplier) {
    const first = this.steps[0], box = this.b.P3_STEP_BOXES[0];
    if (!first) return;
    const z = (box.z0 + box.z1) / 2;
    const base = (box.z1 - box.z0) / 2;
    const half = Math.min(base * multiplier, this.halfD - Math.abs(z));
    first.z0 = z - half;
    first.z1 = z + half;
    first.mesh.scale.z = half / base;
    this.stepLineKey = -1;
  }

  _raisePlatforms(progress) {
    this.platformsUp = progress;
    this.platformBatch.visible = progress > 0 && this.platforms.length > 0;
    if (!this.platformBatch.visible) return;
    if (!this.stamped) {
      const ctx = this.snapCanvas.getContext('2d');
      this.platformFaces.forEach((f, i) => {
        if (f.outline?.length) {
          ctx.save();
          ctx.strokeStyle = 'rgba(68,60,50,0.35)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          f.outline.forEach(([x, y], n) => n ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }
        drawPurifiedStamp(ctx, f, i === 0 && this.game.hasAugment?.('purification'));
      });
      this.paperTex.needsUpdate = true;
      this.stamped = true;
    }
    for (const [i, p] of this.platforms.entries()) {
      this._m4.makeScale(p.x1 - p.x0, Math.max(0.001, progress * PLATFORM_RISE), p.z1 - p.z0)
        .setPosition(p.x, p.base, p.z);
      this.platformBatch.setMatrixAt(i, this._m4);
    }
    this.platformBatch.instanceMatrix.needsUpdate = true;
  }

  _groundAt(x, z) {
    let h = x > this.Xc ? this.cliffH : 0;
    for (const s of this.steps) {
      if (isOnRaisedStep(s, x, z)) h = Math.max(h, s.top);
    }
    if (this.phase === 'play' && this.platformsUp === 1) {
      for (const s of this.platforms) {
        if (x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) h = Math.max(h, s.top);
      }
    }
    const half = this.b.P3_BLOCK_SIZE / 2;
    for (const bl of this.blockPool) {
      if (bl.life > 0 && Math.abs(x - bl.x) <= half && Math.abs(z - bl.z) <= half) h = Math.max(h, bl.top);
    }
    return h;
  }

  /** World → 1280×720 logical screen coordinates (for the shared 2D particle layer). */
  toScreen(x, y, z) {
    this._v.set(x, y, z).project(this.camera);
    return { x: (this._v.x * 0.5 + 0.5) * this.W, y: (0.5 - this._v.y * 0.5) * this.H };
  }

  _applyFold(angle) {
    this.foldAngle = angle;
    this.riserPivot.rotation.z = angle;
    this.plateauPivot.rotation.z = -angle;
    const shade = 1 - 0.2 * Math.sin(angle);
    this.riserPanel.top.color.setScalar(shade);
  }

  // ---------------------------------------------------------------- intro (fold)

  _buildFaceLifts(faces) {
    if (!faces.length) return;
    this.foldParts = new FoldParts(faces, this);
    this.faceLifts = this.foldParts.pieces;
  }

  _applyIntro(t) {
    const tC = this.fx.FOLD_CREASE_S;
    const tF = tC + this.fx.FOLD_UP_S;
    const tP = tF + this.fx.FOLD_POPUP_S;
    const tT = tP + this.fx.FOLD_HANDOFF_S;

    // Step 1 crease → step 2 fold-up.
    const lift = 4 * DEG;
    const angle = t < tC ? lift * ease(t / tC) : lift + (Math.PI / 2 - lift) * ease((t - tC) / this.fx.FOLD_UP_S);
    this._applyFold(angle);
    const cp = clamp(t / tC, 0, 1);
    for (const c of this.creaseLines) c.scale.z = Math.max(0.001, cp);

    // Camera leaves the top-down page view as the fold rises, settles by the handoff.
    this.camBlend = t < tC ? 0 : t < tF ? 0.32 * ease((t - tC) / this.fx.FOLD_UP_S) : 0.32 + 0.68 * ease((t - tF) / (tT - tF));

    // Step 3 pop-up.
    const pt = t - tF;
    this.enemies.forEach((e, i) => {
      e.pop = easeOutBack((pt - i * 0.07) / 0.35);
      if (pt - i * 0.07 <= 0) e.pop = 0;
    });
    this.diamonds[0].pop = pt - 0.3 > 0 ? easeOutBack((pt - 0.3) / 0.3) : 0;
    // The desk props stand up once the sheet is out of their way.
    this.deskProps.visible = pt > 0;
    this.deskProps.scale.y = Math.max(0.001, easeOutBack(pt / 0.4));

    // The dot peels off the sheet and hovers — it was never on the paper.
    const gp = this._paperToWorld(this.goalPaper.px, this.goalPaper.py, this._v2, 0.03);
    const rise = ease(pt / this.fx.FOLD_POPUP_S);
    this.goalMesh.visible = pt > 0;
    this.goalMesh.position.set(gp.x, gp.y + (this.goal.y - this.cliffH - 0.03) * rise * Math.sin(this.foldAngle), gp.z);
    this.goalMesh.scale.setScalar(0.3 + 0.7 * rise);

    // The player pops out of its own imprint and is flung down to the floor.
    const p = this.player;
    const start = this._paperToWorld(this.imprint.px, this.imprint.py, this._v2, 0);
    const sx = start.x;
    const sy = start.y;
    const sz = start.z;
    const fly = clamp((pt - 0.12) / (this.fx.FOLD_POPUP_S - 0.12), 0, 1);
    const st = this.b.P3_START;
    p.visible = pt > 0;
    p.scale = pt > 0 ? easeOutBack(pt / 0.22) : 0;
    p.x = sx + (st.x - sx) * fly;
    p.z = sz + (st.z - sz) * fly;
    p.y = sy + (0 - sy) * fly + Math.sin(fly * Math.PI) * 2.4;
    p.rollX = fly * Math.PI * 4;
    p.rollZ = -fly * Math.PI * 3;

    // Closed faces lift off the page, fold, and fly to you as parts.
    for (const f of this.faceLifts) {
      const ft = pt - f.start;
      if (ft <= 0) {
        f.mesh.visible = false;
        continue;
      }
      if (ft >= 0.95) {
        if (!f.done) {
          f.done = true;
          const s = this.toScreen(p.x, p.y + 0.4, p.z);
          this.game.particles.burst(s.x, s.y, 4, f.color === 'none' ? 'pencil' : f.color, 70, 'scrap', 0.3);
        }
        f.mesh.visible = false;
        continue;
      }
      f.mesh.visible = true;
      const base = this._paperToWorld(f.px, f.py, this._v2, 0.03);
      const up = ease(ft / 0.32);
      const go = ease((ft - 0.4) / 0.55);
      const fold = 1 - 0.82 * ease((ft - 0.2) / 0.3);
      f.mesh.position.set(
        base.x + (p.x - base.x) * go,
        base.y + 0.8 * up + (p.y + 0.4 - base.y - 0.8) * go,
        base.z + (p.z - base.z) * go,
      );
      f.mesh.rotation.set(up * 0.9, up * f.spin, 0);
      f.mesh.scale.set(fold, 1, Math.max(0.12, fold * fold));
    }

    this.foldParts?.update();
    this._raisePlatforms(rise);

    if (this.foldStepFired < 2 && t >= tC) {
      this.foldStepFired = 2;
      this.game.audio.playFold(2);
    }
    if (this.foldStepFired < 3 && t >= tF) {
      this.foldStepFired = 3;
      this.game.audio.playFold(3);
      this.game.audio.setMusicLayer(4);
    }
    if (this.foldStepFired < 4 && t >= tP) {
      this.foldStepFired = 4;
      this.game.hud.setFrame('blender', 'VIEWPORT_3D.BLEND');
      const s = this.toScreen(st.x, 0, st.z);
      this.game.particles.burst(s.x, s.y, 10, 'pencil', 110, 'scrap', 0.4);
      this.game.audio.playRollBeat();
    }
    return t >= tT;
  }

  // ---------------------------------------------------------------- update

  update(dt, input) {
    if (this.phase === 'idle' || this.done) return;
    this.t += dt;

    if (this.phase === 'intro') {
      if (this._applyIntro(this.t)) {
        this.phase = 'play';
        this._applyFold(Math.PI / 2);
        this.camBlend = 1;
        const p = this.player;
        p.x = this.b.P3_START.x;
        p.z = this.b.P3_START.z;
        if (this.wideFirstStep) this._setFirstStepWidth(AUGMENT.architect.width);
        else if (this.platformFaces.length && this.game.hasAugment?.('architect')) {
          this.platforms[0] = placePlatform(this.platformFaces[0], this, AUGMENT.architect.width);
          this._raisePlatforms(1);
        }
        if (this.game.hasAugment?.('reverberation')) {
          const distance = e => Math.hypot(e.x - p.x, e.z - p.z);
          const near = this.enemies.filter(e => e.alive && distance(e) <= this.b.P3_TURRET_RANGE)
            .sort((a, b) => distance(a) - distance(b)).slice(0, AUGMENT.reverberation.maxEnemies);
          for (const e of near) e.stun = AUGMENT.reverberation.stun;
        }
        p.y = 0;
        p.vx = p.vy = p.vz = 0;
        p.onGround = true;
        p.scale = 1;
        for (const e of this.enemies) e.pop = 1;
        this.diamonds[0].pop = 1;
        this.deskProps.visible = true;
        this.deskProps.scale.y = 1;
        for (const f of this.faceLifts) f.mesh.visible = false;
        const now = this.game.timeMs / 1000;
        this.game.hud.queueToast('parts3d', 'Parts ready · Click or F throws a glider · Space in midair places a block · Shields block hits by themselves', now, this.game.audio);
        this.game.hud.queueToast('aitools', 'AI tools — 1 Generate · 2 Texture · 3 Sound Wave', now, this.game.audio);
      }
      this._syncVisuals(dt);
      return;
    }

    if (this.phase === 'clear') {
      this.clearT += dt;
      const k = ease(this.clearT / 0.7);
      const p = this.player;
      this.goalMesh.position.lerp(this._v.set(p.x, p.y + 0.36, p.z), 0.18);
      this.goalMesh.scale.setScalar(1 - 0.75 * k);
      if (this.clearT >= 0.8) this._finish(true);
      this._syncVisuals(dt);
      return;
    }

    // phase === 'play'
    this.playT += dt;
    if (this.fireCd > 0) this.fireCd -= dt;
    if (this.shieldFlash > 0) this.shieldFlash -= dt;
    if (this.promptHold > 0) this.promptHold -= dt;
    for (let i = 0; i < 3; i++) if (this.toolCd[i] > 0) this.toolCd[i] = Math.max(0, this.toolCd[i] - dt);

    this._updatePlayer(dt, input);
    if (input.fPressed || input.mousePressed) this._throwGlider();
    if (input.toolPressed) this._startTool(input.toolPressed);
    this._updateTool(dt);
    this._updateBlocks(dt);
    this._updateSteps(dt);
    this._updateShots(dt);
    this._updateEnemies(dt);
    this.support?.update(this, dt);
    this._updateBullets(dt);
    // A fatal hit always ends this run, including on the frame the dot is reached.
    if (this.game.mode !== '3d') {
      this._syncVisuals(dt);
      return;
    }
    this._updateCrane(dt);
    this._updateWave(dt);
    this._updateWash(dt);
    this._updateDiamonds(dt);
    this._updateFlee(dt);
    this._updateCues(dt);

    const p = this.player;
    const dx = p.x - this.goal.x;
    const dy = p.y + 0.36 - this.goal.y;
    const dz = p.z - this.goal.z;
    const inReach = dx * dx + dy * dy + dz * dz <= this.b.P3_GOAL_R * this.b.P3_GOAL_R;
    // On the three-act map the dot can only be caught where it comes to rest after fleeing.
    // Reaching it early (a tower jump, stacked blocks) just makes it flee now.
    const mustFlee = this.steps.length > this.b.P3_FLEE_AT_STEP;
    if (inReach && mustFlee && !this.fled) this._startFlee();
    if (inReach && !this.flee && (!mustFlee || this.fled)) {
      this.phase = 'clear';
      this.clearT = 0;
      this.game.audio.playEvolve('C6');
      this.game.eyeExpression = 'sparkle';
      this.game.eyeExprTimer = 1;
      const s = this.toScreen(this.goal.x, this.goal.y, this.goal.z);
      this.game.particles.ring(s.x, s.y, 150, 'vermilion', 0.6);
      this.game.particles.burst(s.x, s.y, 20, 'vermilion', 170, 'scrap', 0.6);
    }
    this._syncVisuals(dt);
  }

  _updatePlayer(dt, input) {
    const p = this.player;
    const b = this.b;
    let ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let iz = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    const len = Math.hypot(ix, iz);
    if (len > 0) {
      ix /= len;
      iz /= len;
      p.faceX = ix;
      p.faceZ = iz;
    }
    const wings = this.game.hasAugment?.('paper_wings');
    const speed = b.P3_SPEED * (wings && !p.onGround ? AUGMENT.paper_wings.airSpeed : 1);
    p.vx = approach(p.vx, ix * speed, b.P3_ACCEL * dt);
    p.vz = approach(p.vz, iz * speed, b.P3_ACCEL * dt);

    const r = b.P3_BODY_R;
    const minX = -this.halfW + 0.3;
    const maxX = this.xMax - 0.3;
    const maxZ = this.halfD - 0.3;
    if (p.vx !== 0) {
      const nx = clamp(p.x + p.vx * dt, minX, maxX);
      if (this._groundAt(nx + Math.sign(p.vx) * r, p.z) > p.y + b.P3_STEP_UP) p.vx = 0;
      else p.x = nx;
    }
    if (p.vz !== 0) {
      const nz = clamp(p.z + p.vz * dt, -maxZ, maxZ);
      if (this._groundAt(p.x, nz + Math.sign(p.vz) * r) > p.y + b.P3_STEP_UP) p.vz = 0;
      else p.z = nz;
    }

    const g = this._groundAt(p.x, p.z);
    if (p.onGround) {
      if (g < p.y - 0.01) {
        p.onGround = false;
        p.coyote = 0.09;
      } else {
        p.y = g;
      }
    }
    if (input.spacePressed) {
      if (p.onGround || p.coyote > 0) {
        p.vy = b.P3_JUMP_V * (wings ? AUGMENT.paper_wings.jumpSpeed : 1);
        p.onGround = false;
        p.coyote = 0;
        this.game.audio.playDash();
      } else if (this.canAirBlock) {
        this._popBlock();
        this.airBlocks++;
      }
    }
    if (!p.onGround) {
      p.coyote -= dt;
      p.vy -= b.P3_GRAVITY * dt;
      p.y += p.vy * dt;
      const landingHeight = this._groundAt(p.x, p.z);
      if (p.y <= landingHeight && p.vy <= 0) {
        p.y = landingHeight;
        p.vy = 0;
        p.onGround = true;
        const firstStep = this.steps[0];
        if (firstStep && landingHeight === firstStep.top && isOnRaisedStep(firstStep, p.x, p.z)) {
          this.cue.jump = 'done';
        }
        const platform = this.platforms.find(s => landingHeight === s.top &&
          p.x >= s.x0 && p.x <= s.x1 && p.z >= s.z0 && p.z <= s.z1);
        if (platform && !this.platformLanded.has(platform.id)) {
          this.platformLanded.add(platform.id);
          this.game.track('purified_landing', { faceId: platform.id, x: p.x, y: p.y, z: p.z });
        }
        this.game.audio.playLand();
      }
    }
    p.rollX += (p.vz * dt) / 0.36;
    p.rollZ -= (p.vx * dt) / 0.36;
  }

  /** Midair with a block in hand: Space places it underfoot instead of jumping. */
  get canAirBlock() {
    const p = this.player;
    return this.phase === 'play' && !p.onGround && p.coyote <= 0 && this.blocks.length > 0 &&
      p.y - this._groundAt(p.x, p.z) > 0.25 && this.blockPool.some(bl => bl.life <= 0);
  }

  _popBlock() {
    const p = this.player;
    const slot = this.blockPool.find((bl) => bl.life <= 0);
    if (!slot) return;
    const part = this.blocks.shift();
    slot.x = p.x;
    slot.z = p.z;
    slot.top = clamp(p.y, 0.3, 3.2);
    slot.life = this.b.P3_BLOCK_S;
    slot.pop = 0;
    slot.mesh.material = this.paperMats[part.color] || this.paperMats.none;
    p.y = slot.top;
    p.vy = 0;
    p.onGround = true;
    this.game.audio.playFaceClose(false);
    const s = this.toScreen(slot.x, slot.top, slot.z);
    this.game.particles.burst(s.x, s.y, 8, part.color === 'none' ? 'pencil' : part.color, 100, 'scrap', 0.35);
  }

  _updateBlocks(dt) {
    for (const bl of this.blockPool) {
      if (bl.life <= 0) continue;
      bl.life -= dt;
      bl.pop = Math.min(1, bl.pop + dt * 9);
      if (bl.life <= 0) bl.mesh.visible = false;
    }
  }

  _raiseNextStep() {
    const s = this.steps[this.stepsUp];
    if (!s) return false;
    s.target = 1;
    this.stepsUp += 1;
    this.game.audio.playFold(2);
    if ((this.b.P3_REFOLD_AT_STEPS || []).includes(this.stepsUp)) this._refoldEnemies();
    if (!this.fled && this.stepsUp >= this.b.P3_FLEE_AT_STEP && this.steps.length > this.b.P3_FLEE_AT_STEP) this._startFlee();
    return true;
  }

  /** A new act: every paper enemy you flattened folds itself back up at its post. */
  _refoldEnemies() {
    let k = 0;
    for (const e of this.enemies) {
      if (e.alive) continue;
      e.refold = this.b.P3_REFOLD_DELAY_S + 0.25 * k;
      k += 1;
    }
  }

  /** The tower is done — and the dot was never where it seemed. It drifts out over the floor. */
  _startFlee() {
    this.fled = true;
    const to = this.b.P3_GOAL_FLEE;
    this.flee = { t: 0, fx: this.goal.x, fz: this.goal.z, tx: to.x, tz: to.z };
    const s = this.toScreen(this.goal.x, this.goal.y, this.goal.z);
    this.game.particles.ring(s.x, s.y, 70, 'vermilion', 0.5);
    this.game.particles.floatText(s.x, Math.max(70, s.y + 44), 'The vermilion dot is getting away!', 'vermilion', 1.6);
    this.game.audio.playMagnet();
  }

  _updateFlee(dt) {
    const f = this.flee;
    if (!f) return;
    f.t += dt;
    const k = ease(clamp(f.t / this.b.P3_FLEE_S, 0, 1));
    this.goal.x = f.fx + (f.tx - f.fx) * k;
    this.goal.z = f.fz + (f.tz - f.fz) * k;
    if (f.t >= this.b.P3_FLEE_S) this.flee = null;
  }

  _updateSteps(dt) {
    const p = this.player;
    for (const s of this.steps) {
      if (s.up >= s.target) continue;
      s.up = Math.min(1, s.up + dt * 2.6);
      // A stair rising under you lifts you instead of swallowing you.
      if (isOnRaisedStep(s, p.x, p.z) && p.y < s.top) {
        p.y = s.top;
        p.vy = 0;
        p.onGround = true;
      }
      if (s.up > 0.9 && s.base < 0.1) {
        for (const e of this.enemies) {
          if (e.type !== 'star' || e.x < s.x0 - 0.3 || e.x > s.x1 + 0.3 || e.z < s.z0 - 0.3 || e.z > s.z1 + 0.3) continue;
          e.z = s.z1 + 0.5; // rolled off as the paper pillar rises
        }
      }
    }
  }

  _nearestEnemy(x, y, z, maxDist) {
    let best = null;
    let bestD = maxDist;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - x, e.y + 0.35 - y, e.z - z);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  _throwGlider() {
    if (this.fireCd > 0) return;
    const p = this.player;
    if (this.gliders.length === 0) {
      this.promptNote = 'Out of gliders. Stand on a vermilion diamond.';
      this.promptHold = 1.2;
      return;
    }
    const shot = this.shots.find((s) => !s.active);
    if (!shot) return;
    const part = this.gliders.shift();
    // Only a real throw (a glider spent, a shot in the air) counts as having learned F.
    if (this.cue.firstThrowMs === null) this.cue.firstThrowMs = Math.round(this.playT * 1000);
    this.cue.f = 'done';
    this.fireCd = this.b.P3_GLIDER_CD;
    const oy = p.y + 0.45;
    const target = this._nearestEnemy(p.x, oy, p.z, 10);
    let dx = p.faceX;
    let dy = 0;
    let dz = p.faceZ;
    if (target) {
      dx = target.x - p.x;
      dy = target.y + 0.35 - oy;
      dz = target.z - p.z;
    }
    const d = Math.hypot(dx, dy, dz) || 1;
    shot.active = true;
    shot.x = p.x;
    shot.y = oy;
    shot.z = p.z;
    shot.vx = (dx / d) * this.b.P3_GLIDER_SPEED;
    shot.vy = (dy / d) * this.b.P3_GLIDER_SPEED;
    shot.vz = (dz / d) * this.b.P3_GLIDER_SPEED;
    shot.life = this.b.P3_GLIDER_LIFE;
    shot.color = part.color;
    shot.pierce = part.color === 'ink' ? this.b.P3_INK_PIERCE : 1;
    shot.mesh.material = this.paperMats[part.color] || this.paperMats.none;
    this.game.audio.playShot(part.color);
  }

  _killEnemy(e, colorKey) {
    if (!e.alive) return;
    e.alive = false;
    e.deathT = 0.35;
    this.kills += 1;
    const s = this.toScreen(e.x, e.y + 0.4, e.z);
    this.game.addEnemyScore(s.x, s.y);
    this.game.particles.burst(s.x, s.y, 12, colorKey === 'none' ? 'pencil' : colorKey, 150, 'scrap', 0.45);
    this.game.audio.playCut();
  }

  _blast(x, y, z, colorKey) {
    const r = this.b.P3_VERMILION_BLAST_R;
    for (const e of this.enemies) {
      if (e.alive && Math.hypot(e.x - x, e.y + 0.35 - y, e.z - z) <= r) this._killEnemy(e, colorKey);
    }
    const s = this.toScreen(x, y, z);
    this.game.particles.ring(s.x, s.y, 90, 'vermilion', 0.4);
    this.game.particles.burst(s.x, s.y, 14, 'vermilion', 190, 'scrap', 0.4);
    this.game.audio.playHit();
  }

  _updateShots(dt) {
    for (const s of this.shots) {
      if (!s.active) continue;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.life -= dt;
      let spent = s.life <= 0;
      for (const e of this.enemies) {
        if (spent || !e.alive) continue;
        if (Math.hypot(e.x - s.x, e.y + 0.35 - s.y, e.z - s.z) <= this.b.P3_GLIDER_HIT_R) {
          if (s.color === 'vermilion') {
            this._blast(s.x, s.y, s.z, 'vermilion');
            spent = true;
          } else {
            this._killEnemy(e, s.color);
            s.pierce -= 1;
            if (s.pierce <= 0) spent = true;
          }
        }
      }
      if (spent) {
        s.active = false;
        s.mesh.visible = false;
      }
    }
  }

  /**
   * One valid hit: a shield plate or an ink cell. Contacts ignored by invulnerability are not hits.
   * @param {'star_contact'|'turret_bullet'} cause
   * @param {string} sourceId the star that touched you, or the turret that folded the wad
   */
  _hurtPlayer(cause, sourceId) {
    if (this.game.invulnTimer > 0 || this.phase !== 'play') return;
    const p = this.player;
    const s = this.toScreen(p.x, p.y + 0.36, p.z);
    // Unfolding asks you to stand still for P3_DIAMOND_UNFOLD_S, so nothing lands while it opens (GDD v1.5 §9.1-46).
    // The touch is still spent (the wad is gone, the star bounces off) and no invulnerability is granted:
    // the moment the diamond opens or you step off, the usual rule is back.
    if (this._standingOnUnfolding()) {
      this.guards += 1;
      this.game.track('3d_guard', {
        cause,
        sourceId,
        stageMs: Math.round(this.playT * 1000),
        diamondsTaken: this.diamondsTaken,
        unfold: Number(this._unfoldProgress(this.diamonds[this.diamondsTaken]).toFixed(2)),
      });
      this.game.particles.ring(s.x, s.y, 40, 'pencil', 0.3);
      return;
    }
    const shielded = this.shields.length > 0;
    const ink = this.game.ink;
    const defense = shielded ? 'shield' : this.game.nextAugmentDefense?.();
    const restores = !defense && ink > 1 && this.game.canRestoreInk?.();
    this.hits += 1;
    // Recorded before the damage lands: the last ink cell ends the run inside damageEye().
    this.game.track('3d_hit', {
      cause,
      sourceId,
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      z: Number(p.z.toFixed(2)),
      stageMs: Math.round(this.playT * 1000),
      timeMs: Math.round(this.game.timeMs),
      outcome: defense || 'ink',
      inkBefore: ink,
      inkAfter: defense || restores ? ink : Math.max(0, ink - 1),
      shieldsBefore: this.shields.length,
      shieldsAfter: this.shields.length - (shielded ? 1 : 0),
      diamondsTaken: this.diamondsTaken,
      stepsUp: this.stepsUp,
    });
    if (shielded) {
      const part = this.shields.shift();
      this.game.grantInvuln(0.5);
      this.shieldFlash = 0.25;
      this.game.particles.burst(s.x, s.y, 10, part.color === 'none' ? 'pencil' : part.color, 140, 'scrap', 0.4);
      this.game.particles.ring(s.x, s.y, 46, part.color === 'none' ? 'pencil' : part.color, 0.3);
      this.game.audio.playCut();
      return;
    }
    this.game.damageEye(s.x, s.y);
  }

  _updateEnemies(dt) {
    const p = this.player;
    const b = this.b;
    for (const e of this.enemies) {
      e.chasing = false;
      if (!e.alive) {
        if (e.deathT > 0) e.deathT = Math.max(0, e.deathT - dt);
        if (e.refold > 0) {
          e.refold -= dt;
          if (e.refold <= 0) {
            const hy = e.home.x > this.Xc ? this.cliffH : 0;
            const tooClose = Math.hypot(p.x - e.home.x, p.z - e.home.z) < 1.8 && Math.abs(p.y - hy) < 1.2;
            if (tooClose || e.deathT > 0) e.refold = 0.3; // never fold up on top of you
            else {
              e.refold = 0;
              e.x = e.home.x;
              e.z = e.home.z;
              e.y = hy;
              e.alive = true;
              e.pop = 0.001;
              e.stun = 0;
              e.pause = 1.2;
              e.aggro = 0;
              e.timer = b.P3_TURRET_PERIOD;
              e.mesh.material = this.matEnemy;
              const s = this.toScreen(e.x, e.y + 0.4, e.z);
              this.game.particles.burst(s.x, s.y, 6, 'pencil', 80, 'scrap', 0.35);
            }
          }
        }
        continue;
      }
      if (e.pop < 1) {
        e.pop = Math.min(1, e.pop + dt * 3);
        continue;
      }
      // Arrival protection already freezes enemies. Preserve the full echo stun once they can act.
      if (this.playT < b.P3_GRACE_S) continue;
      if (e.stun > 0) {
        e.stun -= dt;
        continue;
      }
      if (e.type === 'turret') {
        e.timer -= dt;
        const far = Math.hypot(p.x - e.x, p.z - e.z) > b.P3_TURRET_RANGE;
        if (e.timer <= 0) {
          e.timer = b.P3_TURRET_PERIOD;
          if (!far) this._fireBullet(e);
        }
        e.mesh.material = !far && e.timer <= b.P3_TURRET_TELEGRAPH ? this.matEnemyHot : this.matEnemy;
      } else {
        e.spin += dt * 5;
        if (e.pause > 0) {
          e.pause -= dt;
          continue;
        }
        // Stars live on the floor sheet: they chase you there and drift home when you climb.
        const near = Math.hypot(p.x - e.x, p.z - e.z) <= b.P3_STAR_AGGRO_R;
        if (near) e.aggro = b.P3_STAR_LEASH_S;
        else if (e.aggro > 0) e.aggro -= dt;
        const chase = e.aggro > 0 && p.y < 0.7 && p.x < this.Xc;
        e.chasing = chase;
        const tx = chase ? p.x : e.home.x;
        const tz = chase ? p.z : e.home.z;
        const dx = tx - e.x;
        const dz = tz - e.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.05) {
          const nx = clamp(e.x + (dx / d) * b.P3_STAR_SPEED * dt, -this.halfW + 0.4, this.Xc - 0.45);
          const nz = clamp(e.z + (dz / d) * b.P3_STAR_SPEED * dt, -this.halfD + 0.4, this.halfD - 0.4);
          if (this._groundAt(nx, e.z) < 0.2) e.x = nx;
          if (this._groundAt(e.x, nz) < 0.2) e.z = nz;
        }
        if (p.y < 0.6 && Math.hypot(p.x - e.x, p.z - e.z) < b.P3_HURT_R + 0.3) {
          this._hurtPlayer('star_contact', e.id);
          e.pause = 1.4;
          e.chasing = false;
          e.x = clamp(e.x - (dx / (d || 1)) * 0.6, -this.halfW + 0.4, this.Xc - 0.45);
          e.z = clamp(e.z - (dz / (d || 1)) * 0.6, -this.halfD + 0.4, this.halfD - 0.4);
        }
      }
    }
  }

  _fireBullet(e) {
    const bu = this.bullets.find((x) => !x.active);
    if (!bu) return;
    const p = this.player;
    const oy = e.y + 0.8;
    const dx = p.x - e.x;
    const dy = p.y + 0.36 - oy;
    const dz = p.z - e.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    bu.active = true;
    bu.src = e.id; // pooled: rewritten on every shot
    bu.x = e.x;
    bu.y = oy;
    bu.z = e.z;
    bu.vx = (dx / d) * this.b.P3_BULLET_SPEED;
    bu.vy = (dy / d) * this.b.P3_BULLET_SPEED;
    bu.vz = (dz / d) * this.b.P3_BULLET_SPEED;
    bu.life = this.b.P3_BULLET_LIFE;
    this.game.audio.playShot('ink');
  }

  _updateBullets(dt) {
    const p = this.player;
    for (const bu of this.bullets) {
      if (!bu.active) continue;
      bu.x += bu.vx * dt;
      bu.y += bu.vy * dt;
      bu.z += bu.vz * dt;
      bu.life -= dt;
      let dead = bu.life <= 0 || bu.y < this._groundAt(bu.x, bu.z) - 0.02;
      if (!dead && this.support?.blockBullet(bu)) dead = true;
      if (!dead && Math.hypot(bu.x - p.x, bu.y - (p.y + 0.36), bu.z - p.z) <= this.b.P3_HURT_R) {
        this._hurtPlayer('turret_bullet', bu.src);
        dead = true;
      }
      if (dead) {
        bu.active = false;
        bu.mesh.visible = false;
      }
    }
  }

  _updateDiamonds(dt) {
    // One diamond at a time: the next one folds out of the paper after the previous is taken.
    const d = this.diamonds[this.diamondsTaken];
    if (!d) return;
    if (d.pop < 1) {
      d.popDelay = (d.popDelay ?? this.b.P3_DIAMOND_POP_DELAY_S) - dt;
      if (d.popDelay <= 0) d.pop = Math.min(1, d.pop + dt * 4);
      if (d.pop < 0.6) return;
    }
    this.unfoldK = -1;
    {
      if (this._standingOnUnfolding()) {
        // Stand on it and it unfolds; stepping off keeps what is already unfolded.
        const before = this._unfoldProgress(d);
        d.unfold += dt;
        const now = this._unfoldProgress(d);
        this.unfoldK = clamp(now, 0, 1);
        if (Math.floor(before * 3) !== Math.floor(now * 3) && now < 1) this.game.audio.playPickup(Math.floor(now * 3) * 2);
        if (now < 1) return;
        this.unfoldK = -1;
        d.taken = true;
        d.mesh.visible = false;
        this.diamondsTaken += 1;
        for (let i = 0; i < this.b.P3_DIAMOND_PARTS; i++) {
          this.gliders.push({ id: `dm${this.diamondsTaken}_${i}`, color: this.bodyColor });
        }
        const raised = this._raiseNextStep();
        this.game.audio.playPickup(6);
        const s = this.toScreen(d.x, d.y + 0.4, d.z);
        this.game.particles.burst(s.x, s.y, 10, 'vermilion', 120, 'scrap', 0.4);
        const count = this.b.P3_DIAMOND_PARTS;
        const pickup = `+${count} ${count === 1 ? 'glider' : 'gliders'}`;
        this.game.particles.floatText(
          s.x,
          s.y - 18,
          raised ? `${pickup} · Steps ${this.stepsUp}/${this.steps.length}` : pickup,
          'vermilion',
          1.1,
        );
      }
    }
  }

  /** Standing on the current diamond while it opens (taking it ends this the same step). */
  _standingOnUnfolding() {
    const d = this.diamonds[this.diamondsTaken];
    if (!d || d.taken || d.pop < 0.6) return false;
    const p = this.player;
    return Math.abs(p.y - d.y) < 0.9 && Math.hypot(p.x - d.x, p.z - d.z) <= this.b.P3_DIAMOND_R;
  }

  _unfoldProgress(d) {
    const need = this.b.P3_DIAMOND_UNFOLD_S || 0;
    return need > 0 ? d.unfold / need : 1;
  }

  // ---------------------------------------------------------------- first-use guides

  /** Runs only while playing, so the timers do not drain during the fold, a pause or hitstop. */
  _updateCues(dt) {
    const c = this.cue;
    const p = this.player;
    // F: shown from the moment a glider is really in hand, until the first real throw or P3_CUE_F_S of visible play.
    if (c.f === 'wait' && this.gliders.length > 0) c.f = 'on';
    if (c.f === 'on' && this.gliders.length > 0) {
      c.fT += dt;
      if (c.fT >= this.b.P3_CUE_F_S) c.f = 'done';
    }
    // Jump: only on the low side of the first stair, once it can be stood on, until the first landing on it.
    const s0 = this.steps[0];
    let show = false;
    if (s0 && c.jump !== 'done') {
      const inZ = p.z >= s0.z0 && p.z <= s0.z1;
      show = s0.up > 0.9 && inZ && p.x <= s0.x0 && p.x >= s0.x0 - this.b.P3_CUE_JUMP_RANGE && p.y < s0.top + 0.2;
    }
    // Shelf (3/9): the next diamond waits up on the cliff. Until the first landing up there, the floor shows
    // the way into the stairs from anywhere, and the stairs show the jump from the top stair onto the shelf.
    const top = this.shelfStair;
    if (c.shelf !== 'done' && p.onGround && p.x > this.Xc && p.y >= this.cliffH - 0.01) c.shelf = 'done';
    const next = this.diamonds[this.diamondsTaken];
    c.climb = c.shelf !== 'done' && !!top && top.up > 0.9 && !!next && next.y >= this.cliffH - 0.01 &&
      p.y < this.cliffH - 0.05;
    const onFloor = !s0 || p.y < s0.top - 0.05;
    if (c.climb && onFloor && s0?.up > 0.9) show = true;
    c.jumpK = approach(c.jumpK, show ? 1 : 0, dt * 6);
    c.shelfK = approach(c.shelfK, c.climb && !onFloor ? 1 : 0, dt * 6);
  }

  get fCueOn() {
    return this.phase === 'play' && this.cue.f === 'on' && this.gliders.length > 0;
  }

  /** A small paper tag with optional key caps, centred on (cx, cy) in logical screen px. */
  _drawTag(ctx, cx, cy, keys, text, alpha) {
    drawKeyTag(ctx, cx, cy, keys, text, alpha, this.t, this.W, this.H);
  }

  /**
   * Screen-space labels and threat outlines on the shared 2D layer above the GL canvas (logical 1280×720).
   * Everything here is readable with the sound off: a key cap plus a shape, never a sound cue alone.
   */
  renderOverlay(ctx) {
    if (this.phase === 'intro' && this.platformsUp < 1 && this.foldAngle > Math.PI / 3) {
      for (const p of this.platforms) {
        const corners = [[p.x0, p.z0], [p.x0, p.z1], [p.x1, p.z1], [p.x1, p.z0]]
          .map(([x, z]) => this.toScreen(x, p.top + 0.02, z));
        paperFoldGuide(ctx, corners, this.platformsUp > 0.65);
      }
    }
    if (this.phase !== 'play') return;
    const p = this.player;
    const t = this.t;

    // A star that is rolling at you, and a wad about to arrive, get a vermilion outline.
    ctx.save();
    ctx.strokeStyle = PALETTE.vermilion;
    ctx.lineWidth = 2;
    const outline = (x, y, z, worldR, dashed) => {
      const c = this.toScreen(x, y, z);
      const cx = c.x;
      const cy = c.y;
      const r = Math.max(7, Math.abs(this.toScreen(x + worldR, y, z).x - cx));
      ctx.setLineDash(dashed ? [7, 5] : []);
      ctx.lineDashOffset = -t * 30;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    };
    const near = this.b.P3_CUE_THREAT_R;
    for (const e of this.enemies) {
      if (!e.alive || e.type !== 'star' || !e.chasing || e.pop < 1) continue;
      if (Math.hypot(e.x - p.x, e.z - p.z) > near) continue;
      outline(e.x, e.y + 0.32, e.z, 0.56, true);
    }
    for (const bu of this.bullets) {
      if (!bu.active || Math.hypot(bu.x - p.x, bu.y - (p.y + 0.36), bu.z - p.z) > near) continue;
      outline(bu.x, bu.y, bu.z, 0.2, false);
    }
    ctx.restore();

    // A turret about to fold a wad shows where it is aiming; the glow alone is easy to miss with the sound off.
    const tele = this.b.P3_TURRET_TELEGRAPH;
    if (this.playT >= this.b.P3_GRACE_S) {
      for (const e of this.enemies) {
        if (!e.alive || e.type !== 'turret' || e.pop < 1 || e.stun > 0 || e.timer > tele) continue;
        if (Math.hypot(p.x - e.x, p.z - e.z) > this.b.P3_TURRET_RANGE) continue;
        const k = 1 - clamp(e.timer / tele, 0, 1);
        const from = this.toScreen(e.x, e.y + 0.8, e.z);
        const to = this.toScreen(p.x, p.y + 0.36, p.z);
        ctx.save();
        ctx.strokeStyle = PALETTE.vermilion;
        ctx.globalAlpha = 0.35 + 0.6 * k;
        ctx.lineWidth = 1.5;
        if (!paperAim(ctx, from, to, k, 0.55)) {
          ctx.setLineDash([3, 6]);
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(to.x, to.y, 38 - 14 * k, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    const d0 = this.diamonds[0];
    if (d0 && !d0.taken && this.diamondsTaken === 0) {
      const s = this.toScreen(d0.x, d0.y + 1.2, d0.z);
      this._drawTag(ctx, s.x, s.y + Math.sin(t * 3) * 2, null, 'Stand here to unfold', 1);
    }
    if (this.cue.jumpK > 0.01 && this.jumpTagAt) {
      const j = this.jumpTagAt;
      const s = this.toScreen(j.x, j.y, j.z);
      this._drawTag(ctx, s.x, s.y, KEY.burst, 'Jump', this.cue.jumpK);
    }
    if (this.cue.shelfK > 0.01 && this.shelfTagAt) {
      const j = this.shelfTagAt;
      const s = this.toScreen(j.x, j.y, j.z);
      this._drawTag(ctx, s.x, s.y, KEY.burst, 'Jump', this.cue.shelfK);
    }

    // Midair with a block in hand: the outline of where it would unfold, under the cube.
    if (this.canAirBlock) {
      const size = this.b.P3_BLOCK_SIZE / 2;
      const top = clamp(p.y, 0.3, 3.2);
      const corners = [[-size, -size], [size, -size], [size, size], [-size, size]]
        .map(([dx, dz]) => this.toScreen(p.x + dx, top, p.z + dz));
      ctx.save();
      ctx.strokeStyle = PALETTE.ink;
      ctx.fillStyle = 'rgba(244, 239, 228, 0.35)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.lineDashOffset = -t * 24;
      ctx.beginPath();
      corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      if (this.airBlocks === 0) {
        const s = this.toScreen(p.x, p.y + 1.1, p.z);
        this._drawTag(ctx, s.x, s.y, KEY.burst, 'Air block', 1);
      }
    }
  }

  // ---------------------------------------------------------------- tool slots 1 / 2 / 3

  _startTool(slot) {
    const idx = slot - 1;
    if (idx < 0 || idx > 2 || this.tool || this.toolCd[idx] > 0) return;
    let text = '';
    let part = null;
    if (idx === 0) {
      // Summon costs one part (§8.8 AI_MESHY_COST); spend the most plentiful tier first.
      const pool = [this.shields, this.blocks, this.gliders].sort((a, c) => c.length - a.length)[0];
      if (!pool || pool.length === 0) {
        this.promptNote = 'Need 1 part to summon a paper crane';
        this.promptHold = 1.4;
        return;
      }
      part = pool.shift();
      // Prompt bar copy is player-facing only: no tool prefixes, model names or parameters (GDD §5.4, §9.1-29).
      text = 'origami summon';
    } else if (idx === 1) {
      text = ['watercolor wash', 'warm lamp paper'][this.washStage % 2];
    } else {
      text = 'Once folded, paper never lies flat again.';
    }
    this.toolUses++;
    this.tool = { idx, t: 0, typing: this.b.AI_UI_TYPING_S, progress: this.b.AI_UI_PROGRESS_S[idx], text, part };
    this.game.audio.playToast();
  }

  _updateTool(dt) {
    const tool = this.tool;
    if (!tool) return;
    tool.t += dt;
    if (tool.t < tool.typing + tool.progress) return;
    this.tool = null;
    this.promptNote = tool.text;
    this.promptHold = 1.0;
    const p = this.player;
    if (tool.idx === 0) {
      this.toolCd[0] = this.b.AI_MESHY_CD;
      this.craneState = { t: this.b.AI_MESHY_SUMMON_S, x: p.x, y: p.y + 1.0, z: p.z, color: tool.part.color, yaw: 0, flap: 0 };
      const mat = this.paperMats[tool.part.color] || this.paperMats.none;
      for (const m of this.crane.meshes) m.material = mat;
      const s = this.toScreen(p.x, p.y + 1, p.z);
      this.game.particles.burst(s.x, s.y, 14, tool.part.color === 'none' ? 'pencil' : tool.part.color, 130, 'scrap', 0.5);
      this.game.audio.playFaceClose(true);
    } else if (tool.idx === 1) {
      this.toolCd[1] = this.b.AI_FAL_CD;
      this.wash = { t: 0, stage: this.washStage % 2, drawn: 0 };
      this.washStage += 1;
      const ctx = this.washCanvas.getContext('2d');
      ctx.clearRect(0, 0, this.washCanvas.width, this.washCanvas.height);
      this.washTex.needsUpdate = true;
      this.washMesh.visible = true;
      // Each of the two textures folds one stair for free; later washes are only paint.
      if (this.washStage <= (this.b.AI_FAL_STEP_BONUS_MAX ?? 2)) this._raiseNextStep();
      this.game.audio.playMagnet();
    } else {
      this.toolCd[2] = this.b.AI_ELEVEN_CD;
      this.wave = { t: 0, x: p.x, y: p.y + 0.05, z: p.z };
      const R = this.b.AI_ELEVEN_R;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const dx = e.x - p.x;
        const dz = e.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d > R) continue;
        e.stun = this.b.AI_ELEVEN_STUN_S;
        if (e.type === 'star') {
          e.x = clamp(e.x + (dx / (d || 1)) * 1.0, -this.halfW + 0.4, this.Xc - 0.45);
          e.z = clamp(e.z + (dz / (d || 1)) * 1.0, -this.halfD + 0.4, this.halfD - 0.4);
        } else {
          e.timer = Math.max(e.timer, this.b.P3_TURRET_PERIOD * 0.6);
        }
      }
      for (const bu of this.bullets) {
        if (bu.active && Math.hypot(bu.x - p.x, bu.z - p.z) <= R) {
          bu.active = false;
          bu.mesh.visible = false;
        }
      }
      this.game.audio.playVoiceWave();
    }
  }

  _updateCrane(dt) {
    const c = this.craneState;
    if (!c) return;
    c.t -= dt;
    c.flap += dt * 14;
    const p = this.player;
    const target = this._nearestEnemy(c.x, c.y, c.z, 30);
    const tx = target ? target.x : p.x + Math.cos(this.t * 2) * 1.1;
    const ty = target ? target.y + 0.45 : p.y + 1.1;
    const tz = target ? target.z : p.z + Math.sin(this.t * 2) * 1.1;
    const dx = tx - c.x;
    const dy = ty - c.y;
    const dz = tz - c.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const step = Math.min(d, this.b.P3_CRANE_SPEED * dt);
    c.x += (dx / d) * step;
    c.y += (dy / d) * step;
    c.z += (dz / d) * step;
    if (d > 0.05) c.yaw = Math.atan2(dx, dz);
    if (target && d <= 0.5) {
      if (c.color === 'vermilion') this._blast(target.x, target.y + 0.35, target.z, 'vermilion');
      else this._killEnemy(target, c.color);
    }
    if (c.t <= 0) {
      const s = this.toScreen(c.x, c.y, c.z);
      this.game.particles.burst(s.x, s.y, 8, c.color === 'none' ? 'pencil' : c.color, 90, 'scrap', 0.35);
      this.craneState = null;
      this.crane.group.visible = false;
    }
  }

  _updateWave(dt) {
    if (!this.wave) return;
    this.wave.t += dt;
    if (this.wave.t >= 0.55) {
      this.wave = null;
      this.waveMesh.visible = false;
    }
  }

  /** Tool 6: the floor is repainted stroke by stroke over AI_FAL_RETEXTURE_S, then the lamp warms. */
  _updateWash(dt) {
    const w = this.wash;
    if (!w) return;
    w.t += dt;
    const dur = this.b.AI_FAL_RETEXTURE_S;
    const total = 90;
    const want = Math.min(total, Math.floor((w.t / dur) * total));
    if (want > w.drawn) {
      const ctx = this.washCanvas.getContext('2d');
      const cw = this.washCanvas.width;
      const ch = this.washCanvas.height;
      const tint = w.stage === 0 ? '42, 93, 176' : '200, 145, 43';
      for (let i = w.drawn; i < want; i++) {
        // deterministic brush strokes sweeping left → right
        const u = i / total;
        const jitter = ((i * 73) % 17) / 17;
        const x = u * cw;
        const y = ((i * 131) % 100) / 100 * ch;
        ctx.strokeStyle = `rgba(${tint}, ${0.05 + 0.04 * jitter})`;
        ctx.lineWidth = 34 + 40 * jitter;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x - 60, y - 30 + 60 * jitter);
        ctx.quadraticCurveTo(x, y + 40 * (jitter - 0.5), x + 80, y + 30 - 60 * jitter);
        ctx.stroke();
      }
      w.drawn = want;
      this.washTex.needsUpdate = true;
    }
    if (w.stage === 1) this.lamp.color.lerp(this._lampWarm || (this._lampWarm = new THREE.Color('#FFD9A8')), 0.03);
    else this.lamp.color.lerp(this._lampCool || (this._lampCool = new THREE.Color('#FFEFD8')), 0.03);
    if (w.t >= dur) this.wash = null;
  }

  // ---------------------------------------------------------------- finish

  _silhouette() {
    // Outline of the folded sheet as the camera sees it at the clear moment (§3.10, 3D layer).
    const pts = [];
    const add = (x, y, z) => {
      const s = this.toScreen(x, y, z);
      pts.push({ x: Math.round(s.x), y: Math.round(s.y) });
    };
    const D = this.halfD;
    for (const z of [-D, D]) {
      add(-this.halfW, 0, z);
      add(this.Xc, 0, z);
      add(this.Xc, this.cliffH, z);
      add(this.xMax, this.cliffH, z);
    }
    const p = this.player;
    for (const [ox, oy, oz] of [[0.4, 0, 0], [-0.4, 0, 0], [0, 0.8, 0], [0, 0, 0.4], [0, 0, -0.4]]) add(p.x + ox, p.y + oy, p.z + oz);
    // convex hull (monotone chain)
    pts.sort((a, c) => a.x - c.x || a.y - c.y);
    const cross = (o, a, c) => (a.x - o.x) * (c.y - o.y) - (a.y - o.y) * (c.x - o.x);
    const lower = [];
    for (const q of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
      lower.push(q);
    }
    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const q = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
      upper.push(q);
    }
    return lower.slice(0, -1).concat(upper.slice(0, -1));
  }

  _finish(ok) {
    if (this.done) return;
    this.done = true;
    const b = this.b;
    const scoreBonus = Math.round(
      b.P3_CLEAR_BONUS +
      Math.max(0, b.P3_PAR_S - this.playT) * b.P3_TIME_BONUS_PER_S +
      this.partsCount * b.P3_PART_LEFT_BONUS,
    );
    this.game.track('3d_clear', { timeMs: Math.round(this.game.timeMs), stageMs: Math.round(this.playT * 1000), kills: this.kills });
    window.JeomJeom.complete3D({
      ok,
      clearanceMs: Math.round(this.game.timeMs),
      scoreBonus,
      origamiSilhouette: this._silhouette(),
    });
  }

  // ---------------------------------------------------------------- HUD / debug

  getHudInfo() {
    let promptText = this.stepsUp < this.steps.length ? 'Stand on a vermilion diamond' : 'Cross the bridge to the vermilion dot';
    let promptProgress = -1;
    if (this.tool) {
      const tl = this.tool;
      const typed = Math.ceil(tl.text.length * clamp(tl.t / tl.typing, 0, 1));
      promptText = tl.text.slice(0, typed) + (typed < tl.text.length ? '▌' : '');
      promptProgress = clamp((tl.t - tl.typing) / tl.progress, 0, 1);
    } else if (this.phase === 'play' && this.unfoldK >= 0) {
      promptText = 'Unfolding diamond…';
      promptProgress = this.unfoldK;
    } else if (this.promptHold > 0) {
      promptText = this.promptNote;
    } else if (this.phase === 'play' && this.cue.climb) {
      promptText = 'Climb the steps to the shelf';
    } else if (this.phase === 'intro') {
      promptText = 'The paper folds…';
    }
    const cds = [this.b.AI_MESHY_CD, this.b.AI_FAL_CD, this.b.AI_ELEVEN_CD];
    return {
      gaugeText: `Gliders ${this.gliders.length} · Shields ${this.shields.length} · Blocks ${this.blocks.length}`,
      dimLabel: `3D · Steps ${this.stepsUp}/${this.steps.length}`,
      hint: this.stepsUp < this.steps.length ? 'Unfold diamonds to raise the steps' : 'Climb to the vermilion dot',
      keys: this._legend(),
      keyCue: this.fCueOn ? { key: 'F', label: 'Throw glider' } : null,
      promptText,
      promptProgress,
      tools: this.toolCd.map((cd, i) => ({
        cd: cd / cds[i],
        busy: !!this.tool && this.tool.idx === i,
        locked: this.phase !== 'play',
      })),
    };
  }

  /** Only what the cube can do right now: Space reads "Air block" while that is what it would do. */
  _legend() {
    const keys = [legendKey(KEY.move, 'Move')];
    if (this.phase !== 'play') return keys;
    keys.push(this.canAirBlock
      ? legendKey(KEY.burst, 'Air block', { fresh: this.airBlocks === 0 })
      : legendKey(KEY.burst, 'Jump'));
    if (this.gliders.length > 0) keys.push(legendKey(KEY.ink, 'Throw glider'));
    keys.push(legendKey(KEY.tools, 'AI tools', { fresh: this.toolUses === 0 }));
    return keys;
  }

  getDebug() {
    const p = this.player;
    return {
      phase: this.phase,
      support: this.support ? { shape: this.support.shape, active: !!this.support.active, showing: this.supportView.showing } : null,
      purifiedPlatforms: this.platforms.map(p => ({ ...p, solid: this.phase === 'play' && this.platformsUp === 1 })),
      px: Number(p.x.toFixed(2)),
      py: Number(p.y.toFixed(2)),
      pz: Number(p.z.toFixed(2)),
      onGround: p.onGround,
      goal: { ...this.goal },
      distToGoal: Number(Math.hypot(p.x - this.goal.x, p.y + 0.36 - this.goal.y, p.z - this.goal.z).toFixed(2)),
      partsRemaining: this.partsCount,
      gliders: this.gliders.length,
      shields: this.shields.length,
      blocks: this.blocks.length,
      airBlocks: this.airBlocks,
      toolUses: this.toolUses,
      canAirBlock: this.canAirBlock,
      stepsUp: this.stepsUp,
      diamondsTaken: this.diamondsTaken,
      enemiesAlive: this.enemies.filter((e) => e.alive).length,
      kills: this.kills,
      hits: this.hits,
      cue: {
        stand: this.phase === 'play' && this.diamondsTaken === 0,
        f: this.fCueOn,
        jump: this.cue.jumpK > 0.5,
        climb: this.phase === 'play' && this.cue.climb,
        shelf: this.cue.shelfK > 0.5,
        firstThrowMs: this.cue.firstThrowMs,
      },
      guards: this.guards,
      toolCd: this.toolCd.map((v) => Number(v.toFixed(2))),
      stageS: Number(this.playT.toFixed(2)),
      geometries: this.renderer.info.memory.geometries,
      contextLost: this.contextLost,
      unfold: Number(this.unfoldK.toFixed(2)),
      fled: this.fled,
      drawCalls: this.renderer.info.render.calls,
      drawCallsMax: this.dcMax,
      triangles: this.renderer.info.render.triangles,
    };
  }

  getEntities() {
    const p = this.player;
    return {
      player: { x: p.x, y: p.y, z: p.z },
      goal: { ...this.goal },
      diamonds: this.diamonds.filter((d, i) => !d.taken && i === this.diamondsTaken && d.pop >= 0.6).map((d) => ({ x: d.x, y: d.y, z: d.z })),
      enemies: this.enemies.filter((e) => e.alive).map((e) => ({ id: e.id, x: e.x, y: e.y, z: e.z, type: e.type, telegraph: e.type === 'turret' && e.timer <= this.b.P3_TURRET_TELEGRAPH })),
      bullets: this.bullets.filter((bu) => bu.active).map((bu) => ({ sourceId: bu.src, x: bu.x, y: bu.y, z: bu.z, vx: bu.vx, vy: bu.vy, vz: bu.vz })),
      steps: this.steps.map((s) => ({ x0: s.x0, x1: s.x1, z0: s.z0, z1: s.z1, top: s.top, base: s.base, up: s.up > 0.9 })),
      cliff: { x: this.Xc, top: this.cliffH },
    };
  }

  // ---------------------------------------------------------------- render

  _resize() {
    const shell = this.canvas.parentElement;
    const w = Math.max(2, shell.clientWidth || this.W);
    const h = Math.max(2, shell.clientHeight || this.H);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const key = `${w}x${h}@${dpr}`;
    if (key === this._sizeKey) return;
    this._sizeKey = key;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    // The 2D canvas fills the CSS box, whose height can be fractional (390 × 219.375, for example).
    // Using the rounded drawing-buffer ratio here exposes a strip of desk along the first fold frame.
    const bounds = shell.getBoundingClientRect();
    this.camera.aspect = bounds.width && bounds.height ? bounds.width / bounds.height : w / h;
    this.camera.updateProjectionMatrix();
  }

  _syncVisuals(dt) {
    const p = this.player;
    const t = this.t;

    // Camera: page view → diorama, then a gentle follow.
    const followX = this.phase === 'intro' ? 0 : (p.x + 0.4) * 0.1;
    const followY = this.phase === 'intro' ? 0 : p.y * 0.12;
    this._v.copy(this.camPlayPos);
    this._v.x += followX;
    this._v.y += followY;
    this.camera.position.lerpVectors(this.camTopPos, this._v, this.camBlend);
    this.camera.quaternion.slerpQuaternions(this.camTopQuat, this.camPlayQuat, this.camBlend);
    if (this.game.shakeTimer > 0) {
      const k = (this.game.shakeTimer / 0.22) * 0.08;
      this.camera.position.x += (Math.random() - 0.5) * k;
      this.camera.position.y += (Math.random() - 0.5) * k;
    }

    // Player
    this.playerGroup.visible = p.visible;
    const blink = this.game.invulnTimer > 0 && Math.floor(this.game.invulnTimer * 12) % 2 === 0 && this.phase === 'play';
    this.body.visible = !blink;
    const cy = 0.36 + 0.06 * Math.abs(Math.sin(p.rollX)) + 0.06 * Math.abs(Math.sin(p.rollZ));
    this.playerGroup.position.set(p.x, p.y + cy, p.z);
    this.playerGroup.scale.setScalar(Math.max(0.001, p.scale));
    this.body.rotation.set(p.rollX, 0, p.rollZ);
    const sparkle = this.game.eyeExpression === 'sparkle' ? 1.35 : this.game.eyeExpression === 'hit' ? 0.8 : 1;
    this.eye.scale.setScalar(sparkle);
    this.ember.scale.setScalar(sparkle);

    // Parts riding with the player
    const showParts = this.phase === 'play' || this.phase === 'clear';
    const plates = showParts ? Math.min(this.shields.length, this.shieldRing.instanceMatrix.count) : 0;
    this.shieldRing.count = plates;
    this.shieldRing.visible = plates > 0;
    for (let i = 0; i < plates; i++) {
      const a = t * 1.7 + (i / plates) * Math.PI * 2;
      this._m4.makeRotationY(-a + Math.PI / 2);
      this._m4.setPosition(p.x + Math.cos(a) * 0.68, p.y + 0.42 + Math.sin(t * 3 + i) * 0.04, p.z + Math.sin(a) * 0.68);
      this.shieldRing.setMatrixAt(i, this._m4);
      this.shieldRing.setColorAt(i, (this.paperMats[this.shields[i].color] || this.paperMats.none).color);
    }
    if (plates > 0) {
      this.shieldRing.instanceMatrix.needsUpdate = true;
      this.shieldRing.instanceColor.needsUpdate = true;
    }
    const ng = this.gliders[0];
    this.nextGliderMesh.visible = showParts && !!ng;
    if (ng) {
      this.nextGliderMesh.material = this.paperMats[ng.color] || this.paperMats.none;
      this.nextGliderMesh.position.set(p.x, p.y + 0.86 + Math.sin(t * 4) * 0.04, p.z);
      this.nextGliderMesh.rotation.y = Math.atan2(p.faceX, p.faceZ);
    }

    for (const s of this.shots) {
      if (!s.active) continue;
      s.mesh.visible = true;
      s.mesh.position.set(s.x, s.y, s.z);
      s.mesh.rotation.set(-Math.atan2(s.vy, Math.hypot(s.vx, s.vz)), Math.atan2(s.vx, s.vz), 0, 'YXZ');
    }

    for (const bl of this.blockPool) {
      if (bl.life <= 0) continue;
      bl.mesh.visible = true;
      const fade = Math.min(1, bl.life / 0.3);
      bl.mesh.position.set(bl.x, 0, bl.z);
      bl.mesh.scale.set(fade, Math.max(0.01, bl.top * easeOutBack(bl.pop) * fade), fade);
    }

    let settled = 0;
    while (settled < this.steps.length && this.steps[settled].up >= 1) settled++;
    // The Architect card widens the first step. Draw its scaled mesh separately.
    const firstBatched = this.wideFirstStep && settled > 0 ? 1 : 0;
    this.settledSteps.visible = settled > firstBatched;
    this.settledSteps.geometry.setDrawRange(firstBatched * 36, (settled - firstBatched) * 36);
    for (let i = 0; i < this.steps.length; i++) {
      const s = this.steps[i];
      s.mesh.visible = (i >= settled || i < firstBatched) && s.up > 0.001;
      s.mesh.scale.y = Math.max(0.001, s.h * easeOutBack(s.up));
    }

    this._syncStepLines();

    for (const e of this.enemies) {
      if (!e.alive) {
        e.mesh.visible = e.deathT > 0;
        if (e.mesh.visible) {
          const k = e.deathT / 0.35;
          e.mesh.scale.set(1 + (1 - k) * 0.5, Math.max(0.02, k), 1 + (1 - k) * 0.5);
        }
        continue;
      }
      e.mesh.visible = e.pop > 0.001;
      const wob = e.stun > 0 ? Math.sin(t * 40) * 0.08 : 0;
      if (e.type === 'turret') {
        const tele = e.mesh.material === this.matEnemyHot ? 1 + 0.12 * Math.sin(t * 30) : 1;
        e.mesh.position.set(e.x + wob, e.y, e.z);
        e.mesh.scale.set(e.pop, Math.max(0.001, e.pop * tele), e.pop);
      } else {
        e.mesh.position.set(e.x + wob, e.y + 0.32, e.z);
        e.mesh.rotation.set(0.5, e.spin, 0);
        e.mesh.scale.setScalar(Math.max(0.001, e.pop));
      }
    }

    for (const bu of this.bullets) {
      if (!bu.active) continue;
      bu.mesh.visible = true;
      bu.mesh.position.set(bu.x, bu.y, bu.z);
      bu.mesh.rotation.set(t * 6, t * 4, 0);
    }

    for (const d of this.diamonds) {
      if (d.taken) continue;
      d.mesh.visible = d.pop > 0.001;
      // Folded flat until you stand on it; it opens and spins up as it unfolds.
      const need = this.b.P3_DIAMOND_UNFOLD_S || 0;
      const u = need > 0 ? clamp(d.unfold / need, 0, 1) : 1;
      d.spin += dt * (0.9 + 7 * u);
      d.mesh.position.set(d.x, d.y + 0.24 + 0.2 * u + Math.sin(t * 3 + d.x) * 0.05, d.z);
      d.mesh.rotation.y = d.spin;
      const sc = Math.max(0.001, d.pop);
      d.mesh.scale.set(sc * (0.85 + 0.15 * u), sc * (0.4 + 0.6 * u), sc * (0.85 + 0.15 * u));
    }

    // Outline where the current diamond is: dashed while it is still folding out, solid once it can be stood on.
    const cur = this.phase === 'play' ? this.diamonds[this.diamondsTaken] : null;
    this.ringMesh.visible = !!cur;
    if (cur) {
      const ready = cur.pop >= 0.6;
      this.ringMesh.geometry.setDrawRange(0, ready ? this.ringFull : this.ringDashed);
      this.ringMesh.position.set(cur.x, cur.y + 0.014, cur.z);
      this.ringMesh.rotation.y = ready ? 0 : t * 0.8;
      this.ringMesh.scale.setScalar(ready ? 1 + 0.03 * Math.sin(t * 4) : 1);
    }
    if (this.jumpArrow) {
      const k = this.phase === 'play' ? this.cue.jumpK : 0;
      this.jumpArrow.visible = k > 0.01;
      this.jumpArrow.material.opacity = k * (0.78 + 0.18 * Math.sin(t * 6));
    }
    if (this.shelfArrow) {
      const k = this.phase === 'play' ? this.cue.shelfK : 0;
      this.shelfArrow.visible = k > 0.01;
      this.shelfArrow.material.opacity = k * (0.78 + 0.18 * Math.sin(t * 6));
    }

    this.goalMesh.rotation.y = t * this.b.P3_GOAL_SPIN;
    if (this.phase === 'play') {
      this.goalMesh.visible = true;
      this.goalMesh.position.set(this.goal.x, this.goal.y + Math.sin(t * 3.2) * 0.06, this.goal.z);
      this.goalMesh.scale.setScalar(1 + 0.08 * Math.sin(t * 5));
    }
    // Where the dot is, read off the ground: the ring sits on the surface under it, the plumb line shows how high.
    this.goalGuide.visible = this.phase === 'play';
    if (this.goalGuide.visible) {
      const ground = this._groundAt(this.goal.x, this.goal.z);
      this.goalGuide.position.set(this.goal.x, ground + 0.016, this.goal.z);
      this.goalGuide.scale.y = Math.max(0.001, this.goal.y - this.b.P3_GOAL_SIZE * 1.25 - 0.1 - ground);
      this.goalGuide.rotation.y = t * 0.5;
      this.goalGuide.material.opacity = 0.72 + 0.16 * Math.sin(t * 4);
    }

    if (this.craneState) {
      const c = this.craneState;
      this.crane.group.visible = true;
      this.crane.group.position.set(c.x, c.y, c.z);
      this.crane.group.rotation.y = c.yaw;
      const flap = Math.sin(c.flap) * 0.6;
      this.crane.wingR.rotation.z = flap;
      this.crane.wingL.rotation.z = -flap;
      this.crane.group.scale.setScalar(Math.min(1, (this.b.AI_MESHY_SUMMON_S - c.t) * 5, c.t * 4 + 0.2) * 1.5);
    }

    if (this.phase === 'play') this.supportView.sync(this.support, dt, t);
    else this.supportView.hide();

    if (this.wave) {
      const k = this.wave.t / 0.55;
      this.waveMesh.visible = true;
      this.waveMesh.position.set(this.wave.x, this.wave.y + 0.05, this.wave.z);
      this.waveMesh.scale.setScalar(Math.max(0.01, this.b.AI_ELEVEN_R * ease(k)));
      this.waveMesh.material.opacity = 0.8 * (1 - k);
    }
  }

  render() {
    if (this.phase === 'idle' || this.contextLost) return;
    this._resize();
    for (const sync of this.syncBatches) sync();
    this.renderer.render(this.scene, this.camera);
    this.dcMax = Math.max(this.dcMax, this.renderer.info.render.calls);
  }
}
