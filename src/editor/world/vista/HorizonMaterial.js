import { BackSide, MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn, If, abs, asin, atan, cameraFar, cameraPosition, cameraProjectionMatrix, clamp, dot,
  float, fwidth, length, max, min, mix, modelWorldMatrix, normalize, oneMinus, positionGeometry,
  positionView, positionWorld, smoothstep, sqrt, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { sunHazeColor } from '../../stylized/sky/sunHaze.js';
import { getUnderwaterBlend } from '../../water/underwaterState.js';
import { shadeHorizon } from './HorizonLighting.js';

const TAU = Math.PI * 2;

function trace(ctx, buffers, center) {
  const { config, radius, ray, slope, footprint, azimuthWidth, sea } = ctx;
  const { radii, columns, ceilingMeters } = config;
  const eye = cameraPosition.xz.sub(center).div(radius).toVar();
  const along = dot(eye, ray).toVar();
  const cross2 = max(dot(eye, eye).sub(along.mul(along)), 0).toVar();
  const result = vec4(0).toVar();
  for (const [layer, ring] of radii.entries()) {
    If(result.a.lessThan(0.999), () => {
      const t = sqrt(max(float(ring * ring).sub(cross2), 0)).sub(along);
      const local = eye.add(ray.mul(t));
      const distance = t.mul(radius);
      const y = cameraPosition.y.sub(sea).add(slope.mul(distance));
      const u = atan(local.y, local.x).div(TAU).add(0.5 / columns);
      const uv = vec2(u, (layer + 0.5) / radii.length);
      const data = texture(buffers.atlas, uv).level(0).toVar();
      if (buffers.detail) {
        If(azimuthWidth.greaterThan(1.5 / columns), () => {
          const shift = vec2(azimuthWidth.mul(0.25), 0);
          data.assign(texture(buffers.atlas, uv.sub(shift)).level(0)
            .add(texture(buffers.atlas, uv.add(shift)).level(0)).mul(0.5));
        });
      }
      const height = (buffers.detail ? data.r.mul(256).add(data.g).div(257) : data.r).mul(ceilingMeters);
      const flank = (buffers.detail ? data.b : data.g).mul(2).sub(1);
      const edge = max(footprint.add(abs(flank).mul(azimuthWidth).mul(TAU)).mul(distance).mul(0.6), 1);
      const coverage = smoothstep(edge.negate(), edge, height.sub(y))
        .mul(smoothstep(0, edge, height)).mul(smoothstep(edge.negate(), 0, y));
      If(coverage.greaterThan(0), () => {
        const rgb = shadeHorizon(ctx, {
          layer, distance, height, data, edge, y, u, radial: local.div(ring),
          hit: center.add(local.mul(radius)),
          detail: buffers.detail ? texture(buffers.detail, uv).level(0) : null,
        });
        result.addAssign(vec4(rgb, 1).mul(coverage.mul(oneMinus(result.a))));
      });
    });
  }
  return result.mul(oneMinus(smoothstep(radii[0] * 0.75, radii[0], length(eye))));
}

export function enhancedMaterial(view, state, sun, sky, baseDensity) {
  const { config, sea, summit, previous, blend, shift, relief } = state;
  const { bandSlope, radii } = config;
  const { radius } = view;
  const rock = uniform(view.rockColor);
  const snow = uniform(view.snowColor);
  const scree = uniform(view.screeColor ?? view.rockColor);
  const material = new MeshBasicNodeMaterial({
    side: BackSide, transparent: true, depthWrite: false, depthTest: true, fog: false,
  });
  const center = modelWorldMatrix.element(3).xyz;
  const offset = cameraPosition.sub(center);
  const surface = uniform(1).onFrameUpdate(() => 1 - getUnderwaterBlend());
  const extent = cameraFar.mul(0.95).mul(oneMinus(cameraProjectionMatrix.element(3).w)).mul(sky.exterior);
  const farthest = previous ? max(length(offset.xz), length(offset.xz.sub(shift))) : length(offset.xz);
  const nearest = max(float(radius * radii[0]).sub(farthest), 1);
  const rise = cameraPosition.y.sub(sea);
  const bottom = min(rise.negate().div(nearest), 0).sub(0.002);
  const top = max(summit.sub(rise).div(nearest), 0).add(0.002);
  const pitch = clamp(mix(bottom, top, positionGeometry.y.add(0.5)), -bandSlope, bandSlope);
  material.positionNode = offset.add(vec3(positionGeometry.x, pitch, positionGeometry.z).mul(extent));
  const debug = import.meta.env?.DEV && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('horizonDebug') : null;
  material.colorNode = Fn(() => {
    const delta = positionWorld.sub(cameraPosition);
    const horizontal = max(length(delta.xz), 0.001);
    const ray = delta.xz.div(horizontal).toVar();
    const slope = delta.y.div(horizontal).toVar();
    // Derivatives must dominate all divergent coverage and history branches.
    const footprint = max(fwidth(slope), 0.000001).toVar();
    const azimuthWidth = length(fwidth(ray)).div(TAU).toVar();
    const air = sunHazeColor({ ...sky, direction: normalize(delta), sunDirection: sun }).toVar();
    const ctx = {
      config, sun, sky, air, rock, scree, snow, relief, radius, ray, slope, footprint, azimuthWidth, sea, debug,
      baseDensity, elevation: asin(clamp(sun.y, -1, 1)).toVar(),
      distanceScale: length(delta).div(horizontal).toVar(),
      depthScale: abs(positionView.z).div(horizontal).toVar(),
      cavityStrength: view.vistaConfig.cavityStrength, snowVariation: Math.min(1, 60 / view.snowFade),
    };
    const result = trace(ctx, state.current, center.xz).toVar();
    if (previous) {
      If(blend.lessThan(1), () => {
        const old = trace(ctx, previous, center.xz.add(shift));
        result.assign(mix(old, result, smoothstep(0, 1, blend)));
      });
    }
    const fade = oneMinus(smoothstep(bandSlope * 0.9, bandSlope, abs(slope)));
    return vec4(result.rgb.div(max(result.a, 0.00001)), result.a.mul(fade).mul(surface));
  })();
  return material;
}
