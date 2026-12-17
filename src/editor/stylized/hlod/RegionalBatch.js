import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Sphere, Vector3 } from 'three/webgpu';
import { cameraPosition, distance, mix, modelWorldMatrix, positionLocal, smoothstep, uv, vec3, vec4 } from 'three/tsl';
import { proxyMaterial } from './BakedProxyMaterial.js';
import { projectedScreenErrorPixelsAt } from '../lod/projectedLod.js';
import { stagedDrawPublication } from '../../../render/preparation/StagedDrawPublication.js';
import { DRAW_PRIORITY } from '../../../render/preparation/DrawPreparationPriority.js';
import { disposeRenderableObject } from '../../../render/disposeRenderableObject.js';

export function regionalMaterial({ outerMeters, horizonFadeMeters }) {
  const material = proxyMaterial();
  const world = modelWorldMatrix.mul(vec4(positionLocal, 1));
  const fade = smoothstep(outerMeters - horizonFadeMeters, outerMeters, distance(world.xz, cameraPosition.xz));
  const y = mix(positionLocal.y, uv().x.sub(uv().y), fade);
  material.positionNode = vec3(positionLocal.x, y, positionLocal.z);
  material.name = 'hlod-regional';
  return material;
}

export function* stageRegion(region, root, material, preparation) {
  const data = region.payload;
  const geometry = new BufferGeometry();
  const mesh = new Mesh(geometry, material);
  let complete = false;
  try {
    for (const [name, array, size] of [['position', data.positions, 3], ['normal', data.normals, 3],
      ['color', data.colors, 3], ['uv', data.uvs, 2]]) {
      geometry.setAttribute(name, new BufferAttribute(array, size));
    }
    geometry.setIndex(new BufferAttribute(data.indices.slice(), 1).setUsage(DynamicDrawUsage));
    geometry.boundingSphere = new Sphere(new Vector3().fromArray(data.sphere.center), data.sphere.radius);
    mesh.name = region.clusterId;
    mesh.raycast = () => {};
    mesh.userData.skipWarmup = true;
    yield* stagedDrawPublication(root, [mesh], preparation, { priority: DRAW_PRIORITY.SPECULATIVE });
    mesh.visible = false;
    region.visible = new Uint8Array(region.samples.length);
    geometry.setDrawRange(0, 0);
    region.mesh = mesh;
    root.add(mesh);
    region.state = 'ready';
    complete = true;
  } finally {
    if (!complete) disposeRenderableObject(mesh, { drawPreparation: preparation });
  }
}

const center = new Vector3();

// Compact only the index buffer on membership changes. Cached arrays stay immutable.
export function selectRegion(region, focus, camera, height, options, scale, sources) {
  const { samples, mesh, payload, origin, visible } = region;
  let changed = false;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i], x = origin.x + s.x, z = origin.z + s.z;
    const d = Math.hypot(x - focus.x, z - focus.z);
    const town = s.kind === 'town';
    const layer = s.kind === 'forest' ? sources.canopy : sources.rocks;
    let show = d <= options.outerMeters;
    if (town) {
      show &&= sources.towns.enabled && !sources.towns.skyline.towns.has(s.id)
        && !sources.towns.skyline.isDrawn?.(s.id)
        && d > s.radius * 2;
    } else {
      const key = d <= layer.maxRadiusMeters + layer.clusterMeters
        ? `${Math.floor(x / layer.clusterMeters)}:${Math.floor(-z / layer.clusterMeters)}` : null;
      show &&= layer.enabled && d > layer.maxRadiusMeters * 0.85
        && (!key || layer.clusters.get(key)?.state !== 'ready');
    }
    if (show) {
      center.set(mesh.position.x + s.x, s.y, mesh.position.z + s.z);
      const pixels = projectedScreenErrorPixelsAt(camera, center, s.radius, s.radius * 2, height);
      show = pixels >= options.minPixels * scale * (visible[i] ? 1 - sources.hysteresis : 1 + sources.hysteresis);
    }
    if (Boolean(visible[i]) !== show) {
      visible[i] = Number(show);
      changed = true;
    }
  }
  if (changed) {
    const index = mesh.geometry.index;
    let write = 0, start = 0;
    for (let i = 0; i < samples.length; i++) {
      const end = payload.ends[i];
      if (visible[i]) {
        index.array.set(payload.indices.subarray(start, end), write);
        write += end - start;
      }
      start = end;
    }
    index.clearUpdateRanges();
    if (write) {
      index.addUpdateRange(0, write);
      index.needsUpdate = true;
    }
    mesh.geometry.setDrawRange(0, write);
    mesh.visible = write > 0;
  }
}
