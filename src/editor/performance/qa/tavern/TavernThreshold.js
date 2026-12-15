import { dot, float, mix, modelViewMatrix, positionLocal, positionViewDirection, smoothstep, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import { HOUSE_SHELL } from '../../../world/settlements/view/SettlementInteriorGeometry.js';
import { litMaterial } from '../../../world/settlements/view/interior/InteriorMeshes.js';
import { openingFill } from '../../../world/settlements/view/interior/OpeningLight.js';

export function thresholdMaterial({ building, shell, settings }, stone, film) {
  if (!film.pools.length || film.pools.some(pool => pool.length !== 4 || !pool.every(Number.isFinite)
    || pool[2] <= 0 || pool[3] <= 0)) throw new Error('Invalid water film footprint');
  const material = litMaterial(stone);
  const { wet } = settings;
  const c = Math.cos(building.yaw), s = Math.sin(building.yaw);
  const right = vec2(c, s), front = vec2(s, -c);
  const local = positionLocal.xz.sub(vec2(building.x, -building.z));
  const point = vec2(dot(local, right), dot(local, front));
  const relief = texture(stone.normal, uv()).xy.mul(2).sub(1);
  const grain = texture(stone.arm, uv());
  const offset = point.sub(vec2(wet.x, wet.z)).div(wet.radius).add(relief.mul(film.grainBreakup));
  const distance = film.pools.map(([x, z, a, b]) => {
    const delta = offset.sub(vec2(x, z)).mul(vec2(1 / a, 1 / b));
    return dot(delta, delta);
  }).reduce((a, b) => a.min(b));
  const edge = distance.add(grain.r.oneMinus().mul(film.grainBreakup));
  const feather = edge.fwidth().mul(0.5).clamp(film.edgeWidth, 1);
  const wetness = smoothstep(feather.oneMinus(), feather.add(1), edge).oneMinus();

  // Intersect the reflected view with the finite opening, rejecting rays behind the door.
  const view = vec4(positionViewDirection, 0).mul(modelViewMatrix).xyz.normalize();
  const eye = vec3(dot(view.xz, right), view.y, dot(view.xz, front));
  const normal = vec3(relief.x.mul(film.normalStrength), 1, relief.y.mul(film.normalStrength)).normalize();
  const ray = eye.negate().reflect(normal);
  const travel = float(shell.front).sub(point.y).div(ray.z.max(0.001));
  const hit = point.x.add(ray.x.mul(travel));
  const height = ray.y.mul(travel);
  const top = building.door.height - HOUSE_SHELL.floorOffset;
  const clearance = hit.sub(shell.doorLeft).min(float(shell.doorRight).sub(hit)).min(height).min(float(top).sub(height));
  const width = grain.g.mul(wet.roughness).max(0.001);
  const visible = smoothstep(width.negate(), width, clearance).mul(smoothstep(0, wet.roughness, ray.z));
  const fresnel = mix(film.f0, 1, dot(normal, eye).clamp().oneMinus().pow(5));
  const sky = openingFill.mul(film.skyGain).mul(visible).mul(grain.r);
  const damp = material.colorNode.mul(film.dampAlbedo);
  material.colorNode = mix(material.colorNode, mix(damp, sky, fresnel), wetness);
  return material;
}
