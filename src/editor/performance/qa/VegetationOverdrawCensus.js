import * as THREE from 'three';
import { summarizeTerrainBatchCandidates } from './TerrainBatchCensus.js';
import { isPreparingDraws } from '../../../render/preparation/DrawPreparation.js';

// Diagnostic only: wraps the renderer's per-draw hook for a short window after measurement.
const TIER_RULES = Object.freeze({
  trees: [[/impostor/, 'impostor'], [/canopy-cluster/, 'canopy'], [/understory/, 'understory'],
    [/-near(?:-|$)/, 'near'], [/-proxy(?:-|$)/, 'proxy']],
  bushes: [[/-near(?:-|$)/, 'near'], [/-proxy(?:-|$)/, 'proxy']],
});

/** `names`: object, ancestors and material names; `root`: the view root's family, when under one. */
export function classifyVegetationDraw(names, root = null) {
  if (names.some(name => name.startsWith('meadow-grass'))) {
    return { family: 'meadow', tier: names.some(name => name.startsWith('meadow-grass-cards')) ? 'cards' : 'blades' };
  }
  if (!root) return null;
  if (root.tier) return root;
  const rule = TIER_RULES[root.family]?.find(([pattern]) => names.some(name => pattern.test(name)));
  return { family: root.family, tier: rule?.[1] ?? 'other' };
}

/** A projected disc's screen pixels, clipped to the viewport through its bounding square. */
export function projectedDiscPixels(x, y, radius, width, height) {
  if (!(radius > 0)) return 0;
  const w = Math.min(x + radius, width) - Math.max(x - radius, 0);
  const h = Math.min(y + radius, height) - Math.max(y - radius, 0);
  return w > 0 && h > 0 ? Math.PI / 4 * w * h : 0;
}

const localSpheres = new WeakMap();
function localSphere(geometry) {
  const position = geometry.attributes.position;
  if (!position) return null;
  let sphere = localSpheres.get(position);
  if (!sphere) {
    const box = new THREE.Box3().setFromBufferAttribute(position);
    sphere = box.getBoundingSphere(new THREE.Sphere());
    localSpheres.set(position, sphere);
  }
  return sphere;
}

function instanceCount(object) {
  const geometry = object.geometry;
  if (object.isInstancedMesh) return object.count;
  if (geometry?.isInstancedBufferGeometry) return Number.isFinite(geometry.instanceCount) ? geometry.instanceCount : 0;
  return 1;
}

/** World-space centre/radius of every candidate instance; `null` when the layout is unknown. */
function forEachInstanceSphere(object, visit) {
  const geometry = object.geometry;
  const local = localSphere(geometry);
  if (!local) return false;
  const matrix = new THREE.Matrix4();
  const center = new THREE.Vector3();
  if (object.isInstancedMesh) {
    for (let i = 0; i < object.count; i++) {
      object.getMatrixAt(i, matrix);
      matrix.premultiply(object.matrixWorld);
      visit(center.copy(local.center).applyMatrix4(matrix), local.radius * matrix.getMaxScaleOnAxis());
    }
    return true;
  }
  const scale = object.matrixWorld.getMaxScaleOnAxis();
  const positions = geometry.attributes.instancePosition;
  if (positions) { // meadow: tile-local x, ground height, z (+ instanceTile.xy), as meadowInstance() reads them
    const tiles = geometry.attributes.instanceTile;
    const count = Math.min(positions.count, instanceCount(object));
    for (let i = 0; i < count; i++) {
      center.set(positions.getX(i) + (tiles?.getX(i) ?? 0), positions.getY(i), positions.getZ(i) + (tiles?.getY(i) ?? 0))
        .add(local.center).applyMatrix4(object.matrixWorld);
      visit(center, local.radius * scale);
    }
    return true;
  }
  // Tree impostors: xyz canonical position, w scale; GPU batches cull on the GPU, so these are candidates.
  const batch = Object.values(object.userData).find(value => value?.transformBuffer);
  const transforms = geometry.attributes.instanceTransform ?? batch?.transformBuffer;
  if (transforms) {
    const origin = batch?.originValue ?? { x: 0, y: 0, z: 0 };
    const count = geometry.indirect ? transforms.count : Math.min(transforms.count, instanceCount(object));
    for (let i = 0; i < count; i++) {
      const w = transforms.getW(i);
      if (!(w > 0)) continue;
      center.set(transforms.getX(i) - origin.x, transforms.getY(i) - origin.y, transforms.getZ(i) - origin.z)
        .addScaledVector(local.center, w).applyMatrix4(object.matrixWorld);
      visit(center, local.radius * w * scale);
    }
    return true;
  }
  if (geometry.isInstancedBufferGeometry) return false;
  visit(center.copy(local.center).applyMatrix4(object.matrixWorld), local.radius * scale);
  return true;
}

function alphaTested(material) {
  return material?.alphaTest > 0 || material?.alphaTestNode != null;
}

function screenArea(objects, camera, width, height) {
  camera.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const sphere = new THREE.Sphere();
  const view = new THREE.Vector3();
  const fx = camera.projectionMatrix.elements[0] * width / 2;
  const fy = camera.projectionMatrix.elements[5] * height / 2;
  const area = {};
  for (const [object, { key, material }] of objects) {
    if (!alphaTested(material)) continue;
    const row = area[key] ??= { alphaTestedPx: 0, projectedInstances: 0, unknownLayoutDraws: 0, gpuCulledCandidates: false };
    row.gpuCulledCandidates ||= Boolean(object.geometry.indirect);
    const known = forEachInstanceSphere(object, (center, radius) => {
      if (!frustum.intersectsSphere(sphere.set(center, radius))) return;
      view.copy(center).applyMatrix4(camera.matrixWorldInverse);
      const depth = Math.max(-view.z, camera.near);
      row.alphaTestedPx += projectedDiscPixels(width / 2 + view.x * fx / depth, height / 2 - view.y * fy / depth,
        radius * fy / depth, width, height);
      row.projectedInstances++;
    });
    if (!known) row.unknownLayoutDraws++;
  }
  return area;
}

function viewRoots(surface) {
  const roots = new Map();
  const add = (view, family, tier = null) => { if (view?.root) roots.set(view.root, { family, tier }); };
  add(surface.treeView, 'trees');
  add(surface.bushView, 'bushes');
  add(surface.rockView, 'rocks', 'all');
  for (const view of surface.detailViews ?? []) add(view, 'groundDetail', view.layerName ?? 'detail');
  return roots;
}

/**
 * Per-family draws and instances over `frames` frames, and an alpha-tested screen-area
 * estimate for the last one. Runs after measurement; never inside timed frames.
 */
export async function vegetationOverdrawCensus(editor, { frames = 30 } = {}) {
  const renderer = editor.terrainView.renderer;
  const mainCamera = editor.viewModeController.camera;
  const roots = viewRoots(editor.stylizedSurface);
  const classified = new WeakMap();
  const passes = { main: {}, shadow: {}, other: {} };
  let current = new Map();
  let last = current;
  let terrainDraws = [], lastTerrainDraws = terrainDraws;
  const classify = (object, material) => {
    if (classified.has(object)) return classified.get(object);
    const names = [];
    let root = null;
    for (let node = object; node; node = node.parent) {
      if (node.name) names.push(node.name);
      root ??= roots.get(node) ?? null;
    }
    if (material?.name) names.push(material.name);
    const result = classifyVegetationDraw(names, root);
    const key = result ? `${result.family}/${result.tier}` : null;
    classified.set(object, key);
    return key;
  };
  const original = renderer._renderObjectDirect;
  renderer._renderObjectDirect = function (object, material, scene, camera, ...rest) {
    if (camera === mainCamera && object.name?.startsWith('terrain-slot-') && !isPreparingDraws()
        && object.geometry?.drawRange?.count !== 0) {
      terrainDraws.push({ object, material, target: renderer.getRenderTarget() });
    }
    const key = classify(object, material);
    if (key) {
      const target = renderer.getRenderTarget();
      const pass = camera === mainCamera ? 'main'
        : camera?.isOrthographicCamera || /shadow/i.test(target?.texture?.name ?? '') ? 'shadow' : 'other';
      const row = passes[pass][key] ??= { draws: 0, instances: 0, alphaTestedDraws: 0, gpuCulledDraws: 0 };
      row.draws++;
      row.instances += instanceCount(object);
      if (alphaTested(material)) row.alphaTestedDraws++;
      if (object.geometry?.indirect) row.gpuCulledDraws++;
      if (pass === 'main' && !current.has(object)) current.set(object, { key, material });
    }
    return original.call(this, object, material, scene, camera, ...rest);
  };
  try {
    for (let frame = 0; frame < frames; frame++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      last = current;
      current = new Map();
      lastTerrainDraws = terrainDraws;
      terrainDraws = [];
    }
  } finally {
    renderer._renderObjectDirect = original;
  }
  const canvas = renderer.domElement;
  const position = mainCamera.position;
  return {
    frames,
    viewport: { width: canvas.width, height: canvas.height },
    camera: { x: position.x, y: position.y, z: position.z, fov: mainCamera.fov },
    passes,
    area: screenArea(last, mainCamera, canvas.width, canvas.height),
    terrainBatching: summarizeTerrainBatchCandidates(lastTerrainDraws),
  };
}
