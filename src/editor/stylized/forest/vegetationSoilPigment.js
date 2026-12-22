import { float, mix } from 'three/tsl';
import { markVegetationResponseConsumer, vegetationResponseEnabled, vegetationResponseSettings, vegetationResponseUniform } from './vegetationResponse.js';

/**
 * Vegetation response V05: vegetation cover tints the soil it grows from, and wet shade
 * grows moss on the existing coats (docs/plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md).
 *
 * One linear, low-frequency pigment step on the dry base, before final albedo, root coupling,
 * wetness and snow, from raw cover only (never the finished WSC albedo):
 *
 *   free   = (1 - path) · (1 - rock) · (1 - snow) · (1 - max(water, shoreline))
 *   base  -> body   by plantShare  · coverage · free
 *         -> litter by litterShare · canopy · litter · free
 *
 * It replaces the floor's earlier litter step where V05 is on, so no second litter tint is
 * laid. Rock and snow keep the soil untouched because their own layers are laid over this
 * result downstream, once, on both the GPU and the WSC CPU reference. The CPU twin here is
 * the reference the terrain shader is tested against.
 */
const unit = (value) => Math.min(1, Math.max(0, value));
const lerp = (a, b, t) => a + (b - a) * t;

/** Shared, allocation-free mask for the evaluator and reference. */
export function vegetatedSoilShare(path, rock = 0, snow = 0, water = 0) {
  return (1 - unit(path)) * (1 - unit(rock)) * (1 - unit(snow)) * (1 - unit(water));
}

/** CPU twin. Colours are linear RGB arrays; returns a new array. */
export function vegetationSoilPigmentCpu(base, { coverage = 0, canopy = 0, litter = 0, path = 0, rock, snow, water, body, litterColor }, ground) {
  const free = vegetatedSoilShare(path, rock, snow, water);
  const plant = unit(ground.plantShare * unit(coverage) * free);
  const duff = unit(ground.litterShare * unit(canopy) * unit(litter) * free);
  return base.map((value, i) => lerp(lerp(value, body[i], plant), litterColor[i], duff));
}

/** Shader twin, or null while V05 is off (the caller then keeps its original litter step). */
export function vegetationSoilPigment(base, { coverage, canopy, litter, free, rock, snow, water, body, litterColor }, family) {
  if (!vegetationResponseEnabled('V05')) return null;
  markVegetationResponseConsumer('V05', family);
  if (rock) free = free.mul(rock.clamp(0, 1).oneMinus());
  if (snow) free = free.mul(snow.clamp(0, 1).oneMinus());
  if (water) free = free.mul(water.clamp(0, 1).oneMinus());
  const plant = vegetationResponseUniform('ground.plantShare').mul(coverage.clamp(0, 1)).mul(free).clamp(0, 1);
  const duff = vegetationResponseUniform('ground.litterShare').mul(canopy.clamp(0, 1)).mul(litter.clamp(0, 1)).mul(free).clamp(0, 1);
  return mix(mix(base, body, plant), litterColor, duff);
}

/** The ground controls for a CPU consumer while V05 is on, else null. */
export function vegetationSoilSettings() {
  return vegetationResponseEnabled('V05') ? vegetationResponseSettings().ground : null;
}

/** CPU twin of the moss coverage gain. */
export function mossCoverageCpu(coverage, { canopy = 0, wetness = 0 }, ground) {
  return unit(coverage * (1 + ground.mossGain * unit(canopy) * unit(wetness)));
}

/**
 * Moss coverage under wet shade: `saturate(coverage · (1 + mossGain · canopy · wetness))`,
 * before the existing coat. Returns the coverage unchanged while V05 is off.
 */
export function mossCoverageGain(coverage, { canopy, wetness }, family) {
  if (!vegetationResponseEnabled('V05') || !canopy || !wetness) return coverage;
  markVegetationResponseConsumer('V05', family);
  return coverage.mul(float(1).add(vegetationResponseUniform('ground.mossGain').mul(canopy.clamp(0, 1)).mul(wetness.clamp(0, 1)))).clamp(0, 1);
}
