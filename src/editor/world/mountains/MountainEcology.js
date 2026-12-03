function unit(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

export function createMountainClimateScratch() {
  return { temperature: 0, moisture: 0.5, fertility: 0.5, valid: false,
    includeMorphology: true, morphologyWeight: 0 };
}

/** Positive baked curvature means a convex crest, unlike the local terrain Laplacian. */
export function mountainEcologyModifiers(sample, config, out) {
  out.moistureGain = 0;
  out.soilLoss = 0;
  out.geologyGain = 0;
  if (!sample?.valid || !config) return out;
  const weight = unit(sample.morphologyWeight);
  if (weight === 0) return out;
  const crest = unit(sample.morphologyCurvature);
  const valley = unit(-sample.morphologyCurvature);
  const drainage = unit(sample.morphologyDrainage);
  const scree = unit(sample.morphologyTalus);
  const slope = unit((sample.morphologySlope - config.rockSlopeStart)
    / (config.rockSlopeFull - config.rockSlopeStart));
  const rock = slope * slope * (3 - 2 * slope);
  out.moistureGain = weight * (drainage * config.drainageMoistureGain
    + valley * config.valleyMoistureGain) * (1 - rock);
  out.soilLoss = weight * (crest * config.crestSoilLoss
    + scree * config.screeSoilLoss + rock * config.rockSoilLoss);
  out.geologyGain = weight * Math.max(rock, scree) * config.geologyGain;
  return out;
}
