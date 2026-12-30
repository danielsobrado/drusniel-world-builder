import {
  BackSide, MeshBasicNodeMaterial,
} from 'three/webgpu';
import {
  Fn, If, abs, atan, cameraFar, cameraPosition, cameraProjectionMatrix, clamp, dot, float, fwidth,
  length, max, min, mix, modelWorldMatrix, normalize, oneMinus, positionGeometry, positionWorld,
  smoothstep, sqrt, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { skyLightUniforms, snowLightUniforms } from '../../stylized/sky/skyLight.js';
import { stormSnowCoverUniform } from '../../weather/storm/stormGroundUniforms.js';

const TAU = Math.PI * 2;
const FAR_FRACTION = 0.95;

export function originalHorizonMaterial(view, atlas, sun, sea, summit) {
  const { radii, columns, ceilingMeters, haze, valleyMeters, bandSlope } = view.vistaConfig.horizon;
  const rock = uniform(view.rockColor);
  const snow = uniform(view.snowColor);
  const material = new MeshBasicNodeMaterial({
    side: BackSide, transparent: true, depthWrite: false, depthTest: true, fog: true,
  });
  // Follow the current pass camera, including the mirrored one. The parent
  // translates with the published terrain, the virtual shells stay anchored to it.
  const center = modelWorldMatrix.element(3).xyz;
  const extent = cameraFar.mul(FAR_FRACTION).mul(oneMinus(cameraProjectionMatrix.element(3).w));
  const offset = cameraPosition.sub(center);
  const nearest = max(float(view.radius * radii[0]).sub(length(offset.xz)), 1);
  const rise = cameraPosition.y.sub(sea);
  const bottom = min(rise.negate().div(nearest), 0).sub(0.002);
  const top = max(summit.sub(rise).div(nearest), 0).add(0.002);
  const pitch = clamp(mix(bottom, top, positionGeometry.y.add(0.5)), -bandSlope, bandSlope);
  material.positionNode = offset.add(vec3(positionGeometry.x, pitch, positionGeometry.z).mul(extent));
  material.colorNode = Fn(() => {
    const ray = positionWorld.sub(cameraPosition);
    const horizontal = max(length(ray.xz), 0.001);
    const dir = ray.xz.div(horizontal).toVar();
    const slope = ray.y.div(horizontal);
    const footprint = max(fwidth(slope), 0.000001).toVar();
    const eye = cameraPosition.xz.sub(center.xz).div(view.radius).toVar();
    const along = dot(eye, dir).toVar();
    const perpendicular2 = max(dot(eye, eye).sub(along.mul(along)), 0).toVar();
    const result = vec4(0).toVar();
    const light = skyLightUniforms;
    for (const [layer, radius] of radii.entries()) {
      If(result.a.lessThan(0.999), () => {
        const t = sqrt(max(float(radius * radius).sub(perpendicular2), 0)).sub(along);
        const hit = eye.add(dir.mul(t));
        const distance = t.mul(view.radius);
        const y = cameraPosition.y.sub(sea).add(slope.mul(distance));
        const u = atan(hit.y, hit.x).div(TAU).add(0.5 / columns);
        // Explicit LOD avoids differentiating a wrapped longitude at the seam.
        const data = texture(atlas, vec2(u, (layer + 0.5) / radii.length)).level(0);
        const height = data.r.mul(ceilingMeters);
        const edge = max(footprint.mul(distance).mul(0.6), 1);
        const coverage = smoothstep(edge.negate(), edge, height.sub(y))
          .mul(smoothstep(0, edge, height)).mul(smoothstep(edge.negate(), 0, y));
        const flank = data.g.mul(2).sub(1);
        const normal = normalize(vec3(dir.y.mul(flank).sub(dir.x.mul(0.45)), 0.65,
          dir.x.mul(flank).negate().sub(dir.y.mul(0.45))));
        const direct = clamp(dot(normal, sun), 0, 1);
        const peak = smoothstep(0, max(height, 1), y);
        const frost = max(data.b, stormSnowCoverUniform).mul(oneMinus(abs(flank).mul(0.65)))
          .mul(smoothstep(0.25, 0.93, peak));
        const stone = mix(rock, snow.mul(snowLightUniforms.brightness), frost);
        const ambient = light.reflectionTint.mul(light.brightness).mul(0.48);
        const lit = stone.mul(ambient.add(light.sunColor.mul(direct))).mul(data.a);
        const valley = oneMinus(smoothstep(0, valleyMeters, y)).mul(view.vistaConfig.valleyHaze);
        const air = mix(valley, 1, haze[layer]);
        const rgb = mix(lit, view.horizonColor, air);
        const weight = coverage.mul(oneMinus(result.a));
        result.addAssign(vec4(rgb, 1).mul(weight));
      });
    }
    // NodeMaterial applies scene fog and standard alpha blending after colorNode.
    const fade = oneMinus(smoothstep(bandSlope * 0.9, bandSlope, abs(slope)))
      .mul(oneMinus(smoothstep(radii[0] * 0.75, radii[0], length(eye))));
    return vec4(result.rgb.div(max(result.a, 0.00001)), result.a.mul(fade));
  })();
  return material;
}
