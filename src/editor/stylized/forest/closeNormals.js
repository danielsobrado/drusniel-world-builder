import { Vector4 } from 'three';
import { attribute, float, mix, select, smoothstep, vec3 } from 'three/tsl';
import { frameUniform } from '../../../render/FrameUniforms.js';

const fields = new WeakMap();
const EPSILON = 1e-5;

function rows(config) {
  let result = fields.get(config);
  if (!result) {
    result = [...config.rows, config.atlas].map(values => frameUniform(new Vector4(...values)));
    fields.set(config, result);
  }
  return result;
}

const safe = (v, fallback) => {
  const length = v.length();
  return select(length.greaterThan(EPSILON), v.div(length.max(EPSILON)), fallback);
};

export function alignedDirection(n, parent) {
  const alignment = n.dot(parent).mul(3).clamp(-1, 1);
  return safe(n.mul(alignment).add(parent.mul(alignment.abs().oneMinus())), parent);
}

function decode(xy) {
  const z = float(1).sub(xy.x.abs()).sub(xy.y.abs());
  const folded = xy.yx.abs().oneMinus().mul(xy.sign().add(xy.abs().sign().oneMinus()));
  return safe(vec3(select(z.lessThan(0), folded, xy), z), vec3(0, 1, 0));
}

export function hierarchyNormal(config, material, object, leaf, distance) {
  const knots = rows(config);
  let weights = knots[0];
  for (let i = 1; i < config.metres.length; ++i) {
    weights = mix(weights, knots[i], smoothstep(config.metres[i - 1], config.metres[i], distance));
  }
  if (material.foliageHandoffNode) weights = mix(weights, knots[4], material.foliageHandoffNode);
  const crown = safe(material.foliageCrownNormalNode, vec3(0, 1, 0));
  const packed = object?.geometry?.hasAttribute('foliageAnchors') ? attribute('foliageAnchors', 'vec4') : null;
  const branch = alignedDirection(packed ? decode(packed.zw) : material.foliageShapeNormalNode, crown);
  const spray = packed ? alignedDirection(decode(packed.xy), branch) : branch;
  const softness = material.foliageNormalBlendNode?.clamp(0, 1) ?? float(1);
  const maxLeaf = packed ? 1 : material.map ? config.flatLeafCap : 0;
  const local = weights.x.mul(softness).min(maxLeaf);
  return safe(alignedDirection(leaf, spray).mul(local)
    .add(spray.mul(weights.y.add(weights.x).sub(local)))
    .add(branch.mul(weights.z)).add(crown.mul(weights.w)), crown);
}
