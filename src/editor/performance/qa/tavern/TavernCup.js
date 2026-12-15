import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  BRDF_GGX, float, modelViewMatrix, normalView, positionView, roughness, specularColorBlended, specularF90, vec3, vec4,
} from 'three/tsl';
import { HOUSE_SHELL } from '../../../world/settlements/view/SettlementInteriorGeometry.js';
import { flicker } from '../../../world/settlements/view/interior/FireMaterials.js';
import { roomFireGain } from '../../../world/settlements/view/interior/OpeningLight.js';

const WHITE = [1, 1, 1];

export function drawCup(builder, { x, z }, floor, { profile, sides, tableHeight }) {
  if (!Number.isInteger(sides) || sides < 3 || profile.length < 3
    || profile.some(([r, h]) => !Number.isFinite(r + h) || r <= 0 || h < 0)) throw new Error('Invalid cup profile');
  const y = floor + tableHeight;
  builder.use('polished');
  const base = builder.reserveVertices(profile.length * sides + sides + 1);
  const indices = builder.group.indices;
  const circle = Array.from({ length: sides }, (_, j) => {
    const angle = 2 * Math.PI * j / sides;
    return [Math.cos(angle), Math.sin(angle)];
  });
  const point = ([r, h], [c, s]) => [x + c * r / 1000, y + h / 1000, z + s * r / 1000];
  for (const [i, ring] of profile.entries()) {
    const [r0, h0] = profile[Math.max(i - 1, 0)];
    const [r1, h1] = profile[Math.min(i + 1, profile.length - 1)];
    const length = Math.hypot(h1 - h0, r1 - r0);
    if (length === 0) throw new Error('Degenerate cup profile');
    const start = base + i * sides;
    for (const [j, radial] of circle.entries()) {
      const [c, s] = radial;
      const normal = [c * (h1 - h0) / length, (r0 - r1) / length, s * (h1 - h0) / length];
      builder.vertex(point(ring, radial), normal, WHITE, c, s);
      if (i === 0) continue;
      const a = start + j, b = start + (j + 1) % sides;
      indices.push(a - sides, b - sides, b);
      indices.push(a - sides, b, a);
    }
  }
  // Split the flat inside base from the curved wall at its hard edge.
  const inside = profile.at(-1), centre = base + profile.length * sides;
  const up = [0, 1, 0];
  builder.vertex([x, y + inside[1] / 1000, z], up, WHITE, 0, 0);
  for (const [j, radial] of circle.entries()) {
    builder.vertex(point(inside, radial), up, WHITE, ...radial);
    indices.push(centre, centre + 1 + j, centre + 1 + (j + 1) % sides);
  }
}

// The room bake stores light energy but loses the incident direction needed by a glossy surface.
export function tableCandle({ building, lights, pieces }) {
  const candle = pieces.find(p => p.type === 'candle' && p.set?.startsWith('table '));
  if (!candle) return null;
  const light = lights.find(l => !l.sky && l.at[0] === candle.x && l.at[2] === candle.z);
  if (!light) return null;
  const [x, y, z] = light.at;
  const c = Math.cos(building.yaw), s = Math.sin(building.yaw);
  return { ...light, at: [building.x + c * x + s * z, building.pad + HOUSE_SHELL.floorOffset + y, -building.z + s * x - c * z] };
}

export function cupMaterial(room, cup) {
  const { metal } = room.settings;
  const material = new MeshStandardNodeMaterial({ color: cup.alloy, metalness: metal.metalness, roughness: metal.roughness });
  const source = tableCandle(room);
  if (!source || cup.candleGain === 0) return material;
  const offset = modelViewMatrix.mul(vec4(...source.at, 1)).xyz.sub(positionView);
  const direction = offset.normalize();
  const incidence = normalView.dot(direction).clamp();
  const attenuation = float(source.strength * cup.candleGain).div(offset.dot(offset).div(source.radius ** 2).add(1));
  const specular = BRDF_GGX({
    lightDirection: direction, f0: specularColorBlended, f90: specularF90,
    roughness: roughness.pow2().add(cup.sourceSpread ** 2).sqrt().min(1),
  });
  material.emissiveNode = specular.mul(vec3(...source.color)).mul(incidence).mul(attenuation).mul(flicker()).mul(roomFireGain);
  return material;
}
