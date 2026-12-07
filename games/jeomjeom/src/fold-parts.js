import * as THREE from 'three';
import { paperHex } from './origami3d.js';

// All twelve pieces move independently. Their small dynamic vertex buffers share
// one colored surface and one crease layer, including on GPUs without multi-draw.
export class FoldParts {
  constructor(faces, stage) {
    this.pieces = [];
    const solid = [], edges = [], colors = [], borderColors = [];
    for (const [index, face] of faces.slice(0, 12).entries()) {
      const x = face.pos?.x ?? stage.W / 2;
      const y = face.pos?.y ?? stage.H / 2;
      const r = Math.sqrt((face.areaPx2 || 9000) / Math.PI);
      const points = face.outline?.length >= 3 ? face.outline :
        face.points?.length >= 3 ? face.points.map(p => [p.x, p.y]) :
        [[x, y - r], [x + r, y], [x, y + r], [x - r, y]];
      const polygon = points.map(([px, py]) => new THREE.Vector2((px-x) * stage.U, (py-y) * stage.U));
      const color = face.elementColor || 'none';
      const paint = new THREE.Color(paperHex(color));
      const pencil = new THREE.Color(color === 'none' ? '#55514A' : '#F2EDDD');
      const surfaceOffset = solid.length, edgeOffset = edges.length;
      for (const triangle of THREE.ShapeUtils.triangulateShape(polygon, [])) {
        for (const k of triangle) {
          solid.push(polygon[k].x, 0, polygon[k].y);
          colors.push(paint.r, paint.g, paint.b);
        }
      }
      for (let k = 0; k < polygon.length; k++) {
        const a = polygon[k], b = polygon[(k+1) % polygon.length];
        edges.push(a.x, 0, a.y, b.x, 0, b.y);
        borderColors.push(pencil.r, pencil.g, pencil.b, pencil.r, pencil.g, pencil.b);
      }
      const mesh = new THREE.Object3D();
      mesh.visible = false;
      this.pieces.push({ mesh, px: x, py: y, color, start: index * 0.04, done: false,
        spin: (index % 2 ? 1 : -1) * (1.6 + index % 3 * 0.5),
        surfaceOffset, surfaceEnd: solid.length, edgeOffset, edgeEnd: edges.length });
    }
    this.solid = new Float32Array(solid);
    this.edges = new Float32Array(edges);
    const makeLayer = (data, tint) => {
      const g = new THREE.BufferGeometry();
      const dynamic = new THREE.BufferAttribute(new Float32Array(data.length), 3);
      dynamic.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', dynamic);
      g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
      return g;
    };
    this.surface = new THREE.Mesh(makeLayer(solid, colors),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    this.creases = new THREE.LineSegments(makeLayer(edges, borderColors),
      new THREE.LineBasicMaterial({ vertexColors: true }));
    this.surface.castShadow = true;
    for (const layer of [this.surface, this.creases]) {
      layer.frustumCulled = false;
      layer.visible = false;
      stage.scene.add(layer);
    }
    this.vertex = new THREE.Vector3();
  }

  update() {
    const visible = this.pieces.some(p => p.mesh.visible);
    this.surface.visible = this.creases.visible = visible;
    if (!visible) return;
    const positions = this.surface.geometry.attributes.position;
    const lines = this.creases.geometry.attributes.position;
    for (const p of this.pieces) {
      p.mesh.updateMatrix();
      this.transformRange(this.solid, positions.array, p.surfaceOffset, p.surfaceEnd, p.mesh);
      this.transformRange(this.edges, lines.array, p.edgeOffset, p.edgeEnd, p.mesh);
    }
    positions.needsUpdate = lines.needsUpdate = true;
  }

  transformRange(source, dest, start, end, object) {
    if (!object.visible) { dest.fill(0, start, end); return; }
    for (let i = start; i < end; i += 3) {
      this.vertex.fromArray(source, i).applyMatrix4(object.matrix).toArray(dest, i);
    }
  }

  dispose() {
    for (const layer of [this.surface, this.creases]) {
      layer.removeFromParent();
      layer.geometry.dispose();
      layer.material.dispose();
    }
  }
}
