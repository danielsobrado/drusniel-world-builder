import { recordDrawFirstUse } from './DrawFamily.js';

const preparations = new WeakMap();
const drawPreparations = new WeakMap();
const meshRenderers = new WeakMap();
const computeDraws = new WeakMap();

export function isDirectInstanceMesh(mesh) {
  return mesh?.isInstancedMesh === true && mesh.instanceMatrix?.isStorageInstancedBufferAttribute === true;
}

export function bindDrawPreparation(renderer, preparation) {
  if (!renderer || !preparation) return () => {};
  drawPreparations.set(renderer, preparation);
  return () => { if (drawPreparations.get(renderer) === preparation) drawPreparations.delete(renderer); };
}

export function registerDeferredDraw(mesh) {
  const preparation = drawPreparations.get(meshRenderers.get(mesh));
  recordDrawFirstUse(preparation, mesh);
  preparation?.register(mesh);
}

export function bindInitialInstancePreparation(renderer, preparation) {
  preparations.set(renderer, preparation);
  return () => { if (preparations.get(renderer) === preparation) preparations.delete(renderer); };
}

export function trackInitialInstanceMesh(mesh, renderer) {
  if (renderer && mesh?.isInstancedMesh === true) meshRenderers.set(mesh, renderer);
}

export function trackInitialComputeDraw(mesh, renderer, draw) {
  if (renderer && mesh && draw) {
    meshRenderers.set(mesh, renderer);
    computeDraws.set(mesh, draw);
  }
}

export function initialComputeDraw(mesh) {
  return computeDraws.get(mesh);
}

export function isDormantInitialDraw(mesh) {
  return isDirectInstanceMesh(mesh) ? mesh.count === 0 : initialComputeDraw(mesh)?.isDormant() === true;
}

export function registerInitialInstanceDraw(mesh) {
  preparations.get(meshRenderers.get(mesh))?.registerInitialInstance(mesh);
}

export function acquireInitialInstanceHandoff(mesh, priority = undefined) {
  return preparations.get(meshRenderers.get(mesh))?.acquireInitialInstanceHandoff(mesh, priority) ?? null;
}

export function cancelInitialInstanceDraw(mesh) {
  const renderer = meshRenderers.get(mesh);
  const initialPreparation = preparations.get(renderer);
  const drawPreparation = drawPreparations.get(renderer);
  initialPreparation?.cancel(mesh);
  if (drawPreparation && drawPreparation !== initialPreparation) drawPreparation.cancel(mesh);
  meshRenderers.delete(mesh);
  computeDraws.delete(mesh);
}
