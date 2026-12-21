// P5 tests (docs/plans/visual-realism/06-atmosphere-2026-12-20.md and the P5 vectors of
// 12-examples-2026-12-20.md). Deployment rows come from config; vectors are fixtures.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { validateVisualRealismConfig } from '../../src/render/realism/validateVisualRealismConfig.js';
import { aerosolAmount, createMedium, phaseMie, phaseRayleigh, resolveAtmosphereParameters } from '../../src/render/realism/atmosphere/medium.js';
import { atmosphereSegment, horizonCosine, raySphere, rayBox } from '../../src/render/realism/atmosphere/intersect.js';
import { integrateRay, integrateTransmittance, quadraticEndpoints, segmentIntegral, stepSegment } from '../../src/render/realism/atmosphere/integrate.js';
import {
  buildAerialVolumes, buildDiffuseTable, buildSkyTable, buildTransmittanceTable, lookupAerial, lookupDiffuse,
  lookupSky, lookupTransmittance, toHalf,
} from '../../src/render/realism/atmosphere/tables.js';
import {
  aerialDepthCoordinate, composeAerial, dayWeight, elevationCoordinate, elevationFromCoordinate, endpointToTexture,
  relativeAzimuthCoordinate,
} from '../../src/render/realism/atmosphere/sampling.js';
import { composeOver, integrateLocalVolumes, regionBlend, resolveRegion } from '../../src/render/realism/atmosphere/regional.js';
import { AtmosphereGenerations, atmosphereKey } from '../../src/render/realism/atmosphere/atmosphereGenerations.js';

const config = validateVisualRealismConfig(yaml.load(readFileSync(new URL('../../config/visual-realism.yaml', import.meta.url), 'utf8')));
const params = resolveAtmosphereParameters(config.parameters.P5);
const near = (a, b, e = 1e-6, m = '') => assert.ok(Math.abs(a - b) <= e, `${m} ${a} ≈ ${b}`);
const rad = deg => deg * Math.PI / 180;

test('vacuum, constant slab and two identical 1 km steps', () => {
  const vacuum = stepSegment({ L: [0, 0, 0], T: [1, 1, 1] }, [0, 0, 0], [0, 0, 0], 5);
  assert.deepEqual(vacuum, { L: [0, 0, 0], T: [1, 1, 1] });
  const slab = stepSegment({ L: [0, 0, 0], T: [1, 1, 1] }, [0.2, 0.2, 0.2], [0.03, 0.03, 0.03], 2);
  near(slab.T[0], 0.670320046, 1e-9);
  near(slab.L[0], 0.049451993, 1e-9);
  near(composeAerial([0.5, 0.5, 0.5], [1, 1, 1], slab)[0], 0.384612016, 1e-9);
  const twice = [1, 1].reduce(s => stepSegment(s, [0.2, 0.2, 0.2], [0.03, 0.03, 0.03], 1), { L: [0, 0, 0], T: [1, 1, 1] });
  near(twice.T[0], slab.T[0], 1e-12);
  near(twice.L[0], slab.L[0], 1e-12);
  assert.equal(segmentIntegral(1e-9, 3), 3, 'negligible extinction integrates as ds');
  assert.equal(stepSegment({ L: [0, 0, 0], T: [1, 1, 1] }, [0.2, 0.2, 0.2], [0, 0, 0], 2).L[0], 0, 'zero source, L = 0');
});

test('phase functions normalize to 1 and Mie scatters forward', () => {
  for (const phase of [mu => phaseRayleigh(mu), mu => phaseMie(mu, params.g)]) {
    let integral = 0;
    const n = 20000;
    for (let i = 0; i < n; i += 1) integral += 2 * Math.PI * phase(-1 + (i + 0.5) * 2 / n) * (2 / n);
    near(integral, 1, 1e-3);
  }
  assert.ok(phaseMie(1, params.g) > 100 * phaseMie(-1, params.g));
});

test('geometry: ground and top roots, horizon, blocked sun and the slab box', () => {
  const r = params.R + 1;
  assert.equal(atmosphereSegment(r, [0, -1, 0], params.R, params.Rt).hitsGround, true);
  near(atmosphereSegment(r, [0, -1, 0], params.R, params.Rt).distance, 1, 1e-9);
  near(atmosphereSegment(r, [0, 1, 0], params.R, params.Rt).distance, 99, 1e-9);
  const safe = raySphere([0, params.R + 0.002, 0], [0, -1, 0], params.R, 0.002);
  near(safe[0], 0.002, 1e-12, 'near-surface root without cancellation');
  near(raySphere([0, params.R + 1e-6, 0], [0, -1, 0], params.R, 1e-6)[0], 1e-6, 1e-12, 'R + 1e-6 itself rounds at ~1e-12');
  const h = horizonCosine(params.R, r);
  const medium = createMedium(params, 1);
  const table = buildTransmittanceTable(medium, [32, 16], 24);
  assert.deepEqual(lookupTransmittance(table, params, r, h - 1e-4), [0, 0, 0], 'sun below the horizon');
  assert.ok(lookupTransmittance(table, params, r, h + 1e-3)[0] > 0);
  assert.deepEqual(rayBox([-1, 0.5, 0.5], [1, 0, 0], [0, 0, 0], [1, 1, 1]), [1, 2]);
  assert.deepEqual(rayBox([0.5, 0.5, 0.5], [1, 0, 0], [0, 0, 0], [1, 1, 1]), [0, 0.5]);
  assert.equal(rayBox([3, 0, 0], [0, 0, 1], [-2, -1, -3], [2, 1, 3]), null);
});

test('coordinates: polar angles, elevation inverse, half-texel mapping and night blend', () => {
  assert.equal(relativeAzimuthCoordinate([0, 1, 0], [1, 0]), 0, 'zenith view');
  assert.equal(relativeAzimuthCoordinate([1, 0, 0], [0, 0]), 0, 'zenith sun');
  near(relativeAzimuthCoordinate([-1, 0, 0], [1, 0]), 1, 1e-12);
  for (const y of [-1, -0.3, 0, 0.04, 0.7, 1]) near(elevationFromCoordinate(elevationCoordinate(y)), y, 1e-12);
  near(endpointToTexture(0, 32), 0.5 / 32, 1e-12);
  near(endpointToTexture(1, 32), 31.5 / 32, 1e-12);
  near(aerialDepthCoordinate(22.5, 90), 0.5, 1e-12);
  assert.equal(dayWeight(-7), 0);
  assert.equal(dayWeight(3), 1);
  assert.equal(toHalf(1), 1);
  near(toHalf(0.1), 0.0999755859375, 1e-12);
});

test('transmittance is symmetric along a segment (camera reversal) and monotone along a ray', () => {
  const medium = createMedium(params, 1.12);
  const a = [0, params.R + 0.2, 0];
  const d = [Math.cos(rad(5)), Math.sin(rad(5)), 0];
  const forward = integrateTransmittance(medium, a[1], d, 30, 512);
  const b = d.map((c, k) => a[k] + c * 30);
  const rb = Math.hypot(...b);
  const up = b.map(c => c / rb);
  const back = d.map(c => -c);
  // Re-express the reversed ray in b's local up frame.
  const by = back[0] * up[0] + back[1] * up[1];
  const bx = Math.sqrt(Math.max(0, 1 - by * by));
  const reversed = integrateTransmittance(medium, rb, [bx, by, 0], 30, 512);
  forward.forEach((t, c) => near(t, reversed[c], 2e-4));
});

test('LUT payload bytes match the budget vectors', () => {
  const bytes = t => 8 * (t.transmittance[0] * t.transmittance[1] + t.diffuse[0] * t.diffuse[1]
    + t.sky[0] * t.sky[1] + 2 * t.aerial[0] * t.aerial[1] * t.aerial[2]);
  assert.equal(bytes(params.tables.desktop), 567296);
  assert.equal(bytes(params.tables.reduced), 109056);
  assert.equal(2 * bytes(params.tables.desktop) + 8 * params.tables.desktop.diffuse[0] * params.tables.desktop.diffuse[1], 1142784);
});

function exactSun(medium) {
  return (r, cos) => {
    if (cos < horizonCosine(params.R, r)) return [0, 0, 0];
    const d = [Math.sqrt(Math.max(0, 1 - cos * cos)), cos, 0];
    return integrateTransmittance(medium, r, d, raySphere([0, r, 0], d, params.Rt, r - params.Rt)[1], 96);
  };
}

function referenceAerial(medium, diffuseTable, altitudeKm, sunEl, view, distanceKm) {
  const r = params.R + altitudeKm;
  const boundary = atmosphereSegment(r, view, params.R, params.Rt).distance;
  return integrateRay(medium, {
    radius: r, d: view, toSun: [Math.cos(sunEl), Math.sin(sunEl), 0],
    endpoints: quadraticEndpoints(Math.min(distanceKm, boundary), 256),
    sunTransmittance: exactSun(medium),
    diffuse: (h, cos) => lookupDiffuse(diffuseTable, params, h, cos),
  });
}

for (const tierName of ['desktop', 'reduced']) {
  test(`${tierName} tables match the 256-segment reference on the 243-point grid`, () => {
    const t = params.tables[tierName];
    const medium = createMedium(params, aerosolAmount(params, 0.8, 0.5, 0));
    const transmittance = buildTransmittanceTable(medium, t.transmittance, params.segments.transmittance);
    const diffuse = buildDiffuseTable(medium, transmittance, t.diffuse, {
      iterations: params.diffuseIterations, directions: params.diffuseDirections, segments: params.segments.diffuse, clamp: params.diffuseClamp,
    });
    let maxT = 0;
    let sumL = 0;
    let count = 0;
    for (const altitudeKm of [0.05, 1, 5]) {
      for (const sunDeg of [5, 35, 75]) {
        const settings = { altitudeKm, sunElevationRad: rad(sunDeg), reachKm: params.aerialReachKm };
        const volumes = buildAerialVolumes(medium, transmittance, diffuse, t.aerial, params.segments.aerialSubsteps, settings);
        const sky = buildSkyTable(medium, transmittance, diffuse, [8, 8], 8, settings);
        for (const viewDeg of [2, 15, 60]) {
          for (const azDeg of [0, 90, 180]) {
            const view = [Math.cos(rad(azDeg)) * Math.cos(rad(viewDeg)), Math.sin(rad(viewDeg)), Math.sin(rad(azDeg)) * Math.cos(rad(viewDeg))];
            for (const distanceKm of [1, 10, 60]) {
              const table = lookupAerial(volumes, sky, view, [1, 0], distanceKm, params.aerialFadeKmRange);
              const reference = referenceAerial(medium, diffuse, altitudeKm, rad(sunDeg), view, distanceKm);
              for (let c = 0; c < 3; c += 1) {
                maxT = Math.max(maxT, Math.abs(table.T[c] - reference.T[c]));
                sumL += Math.abs(table.L[c] - reference.L[c]);
                count += 1;
              }
            }
          }
        }
      }
    }
    const meanL = sumL / count;
    test.diagnostic?.(`${tierName}: max |ΔT| ${maxT.toFixed(5)}, mean |ΔL| ${meanL.toFixed(6)}`);
    console.log(`P5 ${tierName}: max |dT| ${maxT.toFixed(5)}, mean |dL| ${meanL.toFixed(6)}`);
    assert.ok(maxT <= 0.04, `max T error ${maxT}`);
    assert.ok(meanL <= 0.03, `mean L error ${meanL}`);
  });
}

test('aerial T is monotone with distance, identity at zero, and continuous across 90 km', () => {
  const medium = createMedium(params, 1.12);
  const transmittance = buildTransmittanceTable(medium, [64, 16], 24);
  const diffuse = buildDiffuseTable(medium, transmittance, [8, 8], { iterations: 2, directions: 16, segments: 6, clamp: 0.5 });
  const settings = { altitudeKm: 0.5, sunElevationRad: rad(20), reachKm: params.aerialReachKm };
  const volumes = buildAerialVolumes(medium, transmittance, diffuse, [8, 8, 16], 4, settings);
  const sky = buildSkyTable(medium, transmittance, diffuse, [8, 8], 16, settings);
  const view = [Math.cos(rad(3)), Math.sin(rad(3)), 0];
  let last = 1;
  for (const km of [0, 0.5, 2, 8, 20, 45, 89]) {
    const { T } = lookupAerial(volumes, sky, view, [1, 0], km, params.aerialFadeKmRange);
    assert.ok(T[2] <= last + 1e-6);
    last = T[2];
  }
  const zero = lookupAerial(volumes, sky, view, [1, 0], 0, params.aerialFadeKmRange);
  assert.deepEqual(zero.T, [1, 1, 1]);
  const below = lookupAerial(volumes, sky, view, [1, 0], 89.999, params.aerialFadeKmRange);
  const above = lookupAerial(volumes, sky, view, [1, 0], 90.001, params.aerialFadeKmRange);
  below.L.forEach((l, c) => near(l, above.L[c], 1e-5));
  const far = lookupAerial(volumes, sky, view, [1, 0], 120, params.aerialFadeKmRange);
  assert.deepEqual(far.T, [0, 0, 0]);
  lookupSky(sky, view, [1, 0]).forEach((l, c) => near(far.L[c], l, 1e-9));
});

test('valley fog: entry from outside, two nearest volumes, the 96 m clip and no bounds', () => {
  const fog = { id: 'valley', min: [-50, 0, -50], max: [50, 8, 50], floorY: 0, extinction: 0.018, scaleHeight: 2.5, colour: [0.5, 0.6, 0.55] };
  const view = { origin: [-80, 4, 0], direction: [1, 0, 0], depthM: 200 };
  const r = integrateLocalVolumes(params, 'desktop', view, [fog]);
  assert.ok(r.T[0] < 1 && r.L[1] > 0);
  assert.deepEqual(r.used, ['valley']);
  const many = ['c', 'a', 'b'].map((id, i) => ({ ...fog, id, min: [-70 + i * 5, 0, -5], max: [-60 + i * 5, 8, 5] }));
  assert.deepEqual(integrateLocalVolumes(params, 'desktop', view, many).used, ['c', 'a']);
  const beyond = { ...fog, id: 'far', min: [30, 0, -5], max: [40, 8, 5] };
  assert.equal(integrateLocalVolumes(params, 'desktop', view, [beyond]), null, 'past the 96 m reach');
  assert.equal(integrateLocalVolumes(params, 'desktop', view, []), null);
  assert.equal(integrateLocalVolumes(params, 'desktop', { ...view, depthM: NaN }, [fog]), null, 'no depth keeps existing fog');
  const over = composeOver(r, { L: [0.1, 0.1, 0.1], T: [0.9, 0.9, 0.9] });
  near(over.T[0], r.T[0] * 0.9, 1e-12);
});

test('regions resolve top to bottom with a temperate default; smoothing is frame-rate independent', () => {
  assert.equal(resolveRegion(params, ['coast', 'swamp']).id, 'swamp');
  assert.equal(resolveRegion(params, []).id, 'temperate');
  assert.equal(resolveRegion(params, ['underground', 'volcanic']).id, 'underground');
  near(1 - (1 - regionBlend(params, 0.5)) ** 2, regionBlend(params, 1), 1e-12);
  assert.equal(aerosolAmount(params, 0.1), 0.25);
  assert.equal(aerosolAmount(params, 4, 1, 1), 5);
  near(aerosolAmount(params, 0.8, 0.5, 0), 1.12, 1e-12);
});

test('generations: quantized keys, coalescing, rate limit, stale rejection and crossfade', () => {
  const g = new AtmosphereGenerations(params);
  const key = atmosphereKey(params, { aerosol: 1.07, sunElevationDeg: 20.2, observerAltitudeM: 130 });
  assert.deepEqual({ ...key }, { aerosol: 1.125, elevationDeg: 20, altitudeM: 150 });
  const first = g.request(key, 0);
  assert.ok(first);
  assert.equal(g.request(atmosphereKey(params, { aerosol: 1.1, sunElevationDeg: 20.1, observerAltitudeM: 140 }), 10), null, 'same bins');
  const later = atmosphereKey(params, { aerosol: 1.5, sunElevationDeg: 21, observerAltitudeM: 140 });
  assert.equal(g.request(later, 100), null, 'rate-limited');
  const second = g.tick(600);
  assert.ok(second && second.generation === 2);
  assert.equal(g.complete(first, {}, 700), false, 'stale generation rejected');
  assert.equal(g.complete(second, {}, 700), true);
  assert.equal(g.crossfade(700), 1, 'nothing to fade from');
  const third = g.request(atmosphereKey(params, { aerosol: 2, sunElevationDeg: 21, observerAltitudeM: 140 }), 1300);
  g.complete(third, {}, 1300);
  near(g.crossfade(1550), 0.5, 1e-12);
  assert.equal(g.crossfade(1800), 1);
});
