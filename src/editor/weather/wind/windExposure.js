import { float, max, mix, select, smoothstep, vec2 } from 'three/tsl';
import { markVegetationResponseConsumer, vegetationResponseEnabled, vegetationResponseUniform } from '../../stylized/forest/vegetationResponse.js';
import { sampleWorldSurfaceContactAt, sampleWorldSurfaceContextAt } from '../../stylized/worldSurfaceContext/WorldSurfaceContextState.js';

/**
 * Vegetation response V06: shelter and exposure (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-30.md).
 *
 * A factor on a plant's dynamic wind amplitude, after its stiffness, never on the clock
 * or the root anchor, so zero wind still moves nothing. Direction, gust phase, origin and
 * clock stay with `worldWindState.js`; this reads the World Surface Context only.
 *
 *   ground(c) = 1 → edge → floor at canopy 0, 0.5, 1 (smoothstep segments)
 *   e = mix(ground(c), crown, smoothstep(0.35, 1, h))
 *     · mix(1, lee, upwindContact · (1 - h))
 *     · mix(1, exposed, windwardSlope · (1 - c))
 *   factor = clamp(e, min, max), and 1 where the local context is invalid.
 *
 * `h` is normalized plant height for trees and 0 for low plants. The lee is the ecological
 * contact one `leeMetres` upwind (zero where that point is invalid). The windward slope is
 * the saturated dot of the terrain normal's horizontal part with the negative wind direction.
 *
 * The ground factor (h = 0) is worked out once per wind texel (`groundShelterNode`, drawn by
 * `WorldWindPass` into the wind map's alpha), so a plant vertex reads it with the wind it already
 * samples. A tree blends from it to `crown` with height.
 */
let gusts = null;

export function configureForestGusts(living) {
  gusts = living?.enabled && living.gusts?.enabled ? living.gusts : null;
  if (gusts && ![gusts.floor, gusts.shrub, gusts.crown].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) {
    throw new Error('Invalid living forest gust response');
  }
}

export function forestGusts() {
  return vegetationResponseEnabled('V06') ? null : gusts;
}

const unit = value => Math.min(1, Math.max(0, value));
const smooth = (edge0, edge1, x) => {
  const t = unit((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

/** CPU reference. `normal` is the unit terrain normal; `direction` the unit wind direction (x, z). */
export function windExposureCpu(wind, { canopy = 0, h = 0, upwindContact = 0, normal = [0, 1, 0], direction = [1, 0], validity = 1 }) {
  const c = unit(canopy);
  const ground = c <= 0.5 ? lerp(1, wind.edge, smooth(0, 0.5, c)) : lerp(wind.edge, wind.floor, smooth(0.5, 1, c));
  const height = unit(h);
  const slope = unit(-(normal[0] * direction[0] + normal[2] * direction[1]));
  const exposure = lerp(ground, wind.crown, smooth(0.35, 1, height))
    * lerp(1, wind.lee, unit(upwindContact) * (1 - height))
    * lerp(1, wind.exposed, slope * (1 - c));
  return lerp(1, Math.min(wind.max, Math.max(wind.min, exposure)), unit(validity));
}

/**
 * The factor as a node, or null while V06 is off (callers then keep their amplitude as is).
 *
 * @param {{ h?: object|number, family: string, field: { shelter: object } }} options `field`: the wind sampled at the plant
 */
export function windExposure({ h = null, family, field }) {
  const settings = forestGusts();
  if (settings) {
    const minimum = family === 'treeSway' ? mix(float(settings.shrub), float(settings.crown), smoothstep(0, 1, float(h ?? 0)))
      : float(family === 'plant' ? settings.shrub : settings.floor);
    return mix(minimum, float(1), field.shelter);
  }
  if (!vegetationResponseEnabled('V06')) return null;
  markVegetationResponseConsumer('V06', family);
  if (h === null) return field.shelter;
  return mix(field.shelter, vegetationResponseUniform('wind.crown'), smoothstep(0.35, 1, float(h).clamp(0, 1)))
    .clamp(vegetationResponseUniform('wind.min'), vegetationResponseUniform('wind.max'));
}

/** The factor at ground level for one texel of the wind map. `canonicalXZ` and the unit `direction` are TSL vec2. */
export function groundShelterNode(canonicalXZ, direction) {
  const root = sampleWorldSurfaceContextAt(canonicalXZ, { canonical: true, includeBase: false });
  const upwindContact = sampleWorldSurfaceContactAt(
    canonicalXZ.sub(direction.mul(vegetationResponseUniform('wind.leeMetres'))), { canonical: true });
  return windExposureNode({ canopy: root.canopy, upwindContact, normal: root.normal, validity: root.validity, direction });
}

/** The formula on already sampled context (TSL nodes), with the live `wind.*` rows. */
export function windExposureNode({ canopy, upwindContact, normal, validity, direction, h = 0 }) {
  const u = key => vegetationResponseUniform(`wind.${key}`);
  const c = float(canopy).clamp(0, 1);
  const height = float(h).clamp(0, 1);
  const ground = select(c.greaterThan(0.5), mix(u('edge'), u('floor'), smoothstep(0.5, 1, c)),
    mix(float(1), u('edge'), smoothstep(0, 0.5, c)));
  const slope = max(vec2(normal.x, normal.z).dot(direction).negate(), 0).min(1);
  const exposure = mix(ground, u('crown'), smoothstep(0.35, 1, height))
    .mul(mix(float(1), u('lee'), float(upwindContact).clamp(0, 1).mul(height.oneMinus())))
    .mul(mix(float(1), u('exposed'), slope.mul(c.oneMinus())));
  return mix(float(1), exposure.clamp(u('min'), u('max')), float(validity).clamp(0, 1));
}
