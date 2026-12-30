import {
  If, abs, clamp, dot, exp, float, max, mix, normalize, oneMinus, smoothstep, texture, vec2, vec3,
} from 'three/tsl';
import { skyLightUniforms as light, snowLightUniforms as snowLight } from '../../stylized/sky/skyLight.js';
import { aerialFactorNode } from '../../stylized/sky/sunHaze.js';
import { cloudShadowUniforms, cloudSunlightNode } from '../../stylized/CloudShadow.js';
import { sharedCloudMotionRequested } from '../../stylized/AtmosphereMotion.js';
import { noise } from '../../stylized/sky/cloudNoise.js';
import { stormRainUniform, stormSandCoverUniform, stormSnowCoverUniform } from '../../weather/storm/stormGroundUniforms.js';

const DEG = Math.PI / 180;
const saturate = x => clamp(x, 0, 1);

function cloudLight(ctx, layer, hit) {
  const { config, sky, sun } = ctx;
  const shade = float(1).toVar();
  if (config.quality === 'high' && layer < 2 && sky.sky.cloudShadows?.enabled && (config.cloudShade || config.mist)) {
    If(sun.y.greaterThan(0).and(cloudShadowUniforms.strength.greaterThan(0))
      .and(cloudShadowUniforms.sunBand.greaterThan(0)), () => {
      shade.assign(cloudSunlightNode(sky.sky, false, false, sharedCloudMotionRequested(), hit, noise));
    });
  }
  return shade;
}

function surface(ctx, sample, shade) {
  const { config, sun, rock, snow, sky, relief } = ctx;
  const { data, detail, radial, height, y, edge, u } = sample;
  const flank = (detail ? data.b : data.g).mul(2).sub(1);
  const q = detail ? detail.r.mul(2).sub(1) : float(0.45);
  const tangent = vec2(radial.y.negate(), radial.x);
  const breakup = vec2(0).toVar();
  if (relief) {
    If(height.greaterThan(edge.mul(7)), () => {
      const coord = vec2(u.mul(48).add(flank.mul(y).div(1800)), y.div(2400));
      breakup.assign(texture(relief, coord).level(0).rg.mul(2).sub(1)
        .mul(smoothstep(7, 16, height.div(edge))));
    });
  }
  const horizontal = radial.mul(q).add(tangent.mul(flank.add(breakup.x.mul(0.12)))).negate();
  const normal = normalize(vec3(horizontal.x, 1, horizontal.y));
  const peak = smoothstep(0, max(height, 1), y);
  const retention = detail ? saturate(data.a.sub(0.2).div(0.8)) : data.b;
  const dry = detail ? oneMinus(smoothstep(0, 0.2, data.a)) : float(0);
  const snowMask = saturate(max(retention, stormSnowCoverUniform)
    .add(breakup.y.mul(ctx.snowVariation).mul(smoothstep(0, 0.25, retention))))
    .mul(smoothstep(0.35, 0.8, normal.y)).mul(smoothstep(0.25, 0.93, peak));
  let visibility = config.cloudShade ? shade : float(1);
  if (detail) {
    const side = dot(sun.xz, tangent);
    const blocker = mix(detail.b, detail.a, smoothstep(-0.1, 0.1, side)).mul(Math.PI / 2);
    const occlusion = smoothstep(blocker.sub(1.5 * DEG), blocker.add(1.5 * DEG), ctx.elevation);
    visibility = visibility.mul(mix(1, occlusion, smoothstep(0, 0.7, abs(side))));
  }
  const direct = saturate(dot(normal, sun)).mul(visibility);
  const glow = smoothstep(-2 * DEG, 2 * DEG, ctx.elevation)
    .mul(oneMinus(smoothstep(2 * DEG, 9 * DEG, ctx.elevation)))
    .mul(smoothstep(0.75, 1, peak)).mul(snowMask).mul(sky.presence).mul(config.alpenglow);
  const stone = mix(mix(rock, ctx.scree, dry), snow.mul(snowLight.brightness), snowMask);
  const ambient = light.reflectionTint.mul(light.brightness).mul(0.48)
    .mul(mix(vec3(1), snowLight.shadeTint, snowMask.mul(oneMinus(direct)).mul(snowLight.shade)));
  const ao = detail ? oneMinus(detail.g.mul(ctx.cavityStrength)) : data.a;
  const lit = stone.mul(ambient.add(light.sunColor.mul(direct).mul(glow.add(1)))).mul(ao);
  return { lit, normal, snowMask, direct, dry };
}

export function shadeHorizon(ctx, sample) {
  const { sky, config, air, depthScale, slope, distanceScale, debug } = ctx;
  const { distance, y, hit, layer, detail } = sample;
  const shade = cloudLight(ctx, layer, hit);
  const { lit, normal, snowMask, direct, dry } = surface(ctx, sample, shade);
  const path = distance.mul(distanceScale);
  const valley = oneMinus(smoothstep(0, config.valleyMeters, y));
  let pool = valley.mul(config.valleyDepth).mul(saturate(path.div(ctx.radius * config.radii[0])));
  if (detail && config.mist && layer < 2) {
    const damp = saturate(stormRainUniform.add(detail.g.mul(0.5))).mul(oneMinus(stormSandCoverUniform));
    const variation = oneMinus(shade).mul(0.4).sub(cloudShadowUniforms.strength.mul(0.2)
      .mul(cloudShadowUniforms.sunBand).mul(smoothstep(0, 0.08, ctx.sun.y)));
    pool = pool.mul(variation.mul(damp).mul(oneMinus(dry)).mul(oneMinus(snowMask)).add(1));
  }
  const aerial = aerialFactorNode({ distance: path, rise: distance.mul(slope),
    settings: sky.settings, densityScale: sky.aerialScale });
  // Reduce only the clear baseline above the valley. Preserve excess weather density.
  const baseline = sky.density.min(ctx.baseDensity);
  const density = sky.density.sub(baseline.mul(1 - config.clearDensityScale).mul(oneMinus(valley)));
  const optical = density.mul(distance).mul(depthScale);
  const transmission = exp(optical.mul(optical).add(pool).negate()).mul(oneMinus(aerial));
  switch (debug) {
    case 'coverage': return vec3(1);
    case 'layer': return vec3((layer + 1) / config.radii.length, layer % 2, 1 - layer / config.radii.length);
    case 'distance': return vec3(saturate(path.div(ctx.radius * config.radii.at(-1))));
    case 'air': return vec3(transmission);
    case 'normal': return normal.mul(0.5).add(0.5);
    case 'snow': return vec3(snowMask);
    case 'direct': return vec3(direct);
    default: return mix(air, lit, transmission);
  }
}
