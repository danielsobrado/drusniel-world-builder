import { FIXTURE_REGIONS, REQUIRED_REGIONS } from './fixturePixels.mjs';

/**
 * Region scores of labelled fixture captures (plan V10 "Visual noise"). Images are 8-bit
 * `{ data, width, height, channels }`; `labels` holds a FIXTURE_REGIONS code (1-based) per
 * pixel, 0 excluded. Pure.
 */
function sameSize(a, b, labels) {
  if (a.width !== b.width || a.height !== b.height || labels.length !== a.width * a.height) {
    throw new Error('Fixture images and labels must share one size.');
  }
}

function perRegion(labels, image, add) {
  const sums = FIXTURE_REGIONS.map(() => 0), counts = FIXTURE_REGIONS.map(() => 0);
  for (let i = 0; i < labels.length; i++) {
    const code = labels[i];
    if (!code) continue;
    sums[code - 1] += add(i * image.channels);
    counts[code - 1]++;
  }
  return Object.fromEntries(FIXTURE_REGIONS.map((key, i) => [key, counts[i] ? sums[i] / counts[i] : null]));
}

/** Mean per-pixel absolute RGB difference (code values) of each region. */
export function regionDifference(a, b, labels) {
  sameSize(a, b, labels);
  return perRegion(labels, a, o => (Math.abs(a.data[o] - b.data[o]) + Math.abs(a.data[o + 1] - b.data[o + 1])
    + Math.abs(a.data[o + 2] - b.data[o + 2])) / 3);
}

/** Mean green excess G − (R + B)/2 of each region (code values). */
export function regionGreenExcess(image, labels) {
  return perRegion(labels, image, o => image.data[o + 1] - (image.data[o] + image.data[o + 2]) / 2);
}

export function regionCounts(labels) {
  const counts = Object.fromEntries(FIXTURE_REGIONS.map(key => [key, 0]));
  for (const code of labels) if (code) counts[FIXTURE_REGIONS[code - 1]]++;
  return counts;
}

/** Largest pairwise region difference among identical control repeats; null with fewer than two. */
export function repeatNoise(repeats, labels) {
  if (repeats.length < 2) return null;
  const noise = Object.fromEntries(FIXTURE_REGIONS.map(key => [key, 0]));
  for (let i = 0; i < repeats.length; i++) for (let j = i + 1; j < repeats.length; j++) {
    for (const [key, value] of Object.entries(regionDifference(repeats[i], repeats[j], labels))) {
      if (value !== null) noise[key] = Math.max(noise[key], value);
    }
  }
  return noise;
}

/**
 * Control repeats against a candidate capture of the same scene and camera. A region is valid
 * with ≥ minRegionPixels labelled pixels; a required region that is empty or short makes the
 * comparison invalid, as does missing repeat noise. `changed` means the difference exceeds
 * max(minChangeCodeValues, noiseMultiple × noise); `greenShift` is the candidate's green
 * excess minus the control's (V01: positive under the canopy, within tolerance in the open).
 */
export function scoreFixtureComparison({ scene, control, candidate, labels, thresholds }) {
  const { minRegionPixels, noiseMultiple, minChangeCodeValues } = thresholds;
  const counts = regionCounts(labels);
  const noise = repeatNoise(control, labels);
  const change = regionDifference(control[0], candidate[0], labels);
  const before = regionGreenExcess(control[0], labels), after = regionGreenExcess(candidate[0], labels);
  const regions = {};
  for (const key of FIXTURE_REGIONS) {
    const valid = counts[key] >= minRegionPixels;
    const tolerance = noise ? Math.max(minChangeCodeValues, noiseMultiple * noise[key]) : null;
    regions[key] = {
      pixels: counts[key], valid, noise: noise?.[key] ?? null, tolerance,
      change: valid ? change[key] : null,
      greenShift: valid ? after[key] - before[key] : null,
      changed: valid && tolerance !== null ? change[key] > tolerance : null,
    };
  }
  const problems = [];
  if (!noise) problems.push('fewer than two control repeats');
  for (const key of REQUIRED_REGIONS[scene] ?? []) {
    if (!regions[key].valid) problems.push(`${key} has ${counts[key]} of ${minRegionPixels} pixels`);
  }
  return { scene, valid: problems.length === 0, problems, regions, readings: fixtureReadings(scene, regions) };
}

/** The plan's observations for each scene, read off the regions (null where unmeasurable). */
export function fixtureReadings(scene, regions) {
  const r = key => (regions[key]?.valid && regions[key].tolerance !== null ? regions[key] : null);
  if (scene === 'occlusion') {
    const covered = r('ground:covered'), stone = r('stone:covered'), clear = r('ground:clear'), opaque = r('ground:opaque');
    const greener = region => (region && clear ? region.greenShift > region.tolerance && Math.abs(clear.greenShift) <= clear.tolerance : null);
    return {
      // V01: a shift toward green above noise under the canopy, none in open ground.
      // Terrain and neutral stone are separate receivers: one passing never stands for the other.
      canopyGreenShift: greener(covered),
      stoneGreenShift: greener(stone),
      // V02: the solid-shadowed ground stays as it was (no light through the roof or wall).
      opaqueUnchanged: opaque ? !opaque.changed : null,
    };
  }
  if (scene === 'open-doorway') {
    const beyond = r('doorway:beyond');
    return { beyondOpeningUnchanged: beyond ? !beyond.changed : null };
  }
  return {};
}
