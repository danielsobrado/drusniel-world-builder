function assertPositive(value, path) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid world-scale configuration: ${path} must be a positive number.`);
  }
  return value;
}

function assertObject(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Invalid world-scale configuration: ${path} must be an object.`);
  }
  return value;
}

/**
 * Validates and freezes `config/world-scale.yaml`.
 *
 * Separate factors keep real-world object scale (metres) decoupled from
 * geographic compression (`geography.targetCellKm`) and elevation scaling
 * (`elevation.scale`).
 */
export function resolveWorldScaleConfig(source) {
  const root = assertObject(source, 'worldScale');
  if (root.schemaVersion !== 1) {
    throw new Error('Invalid world-scale configuration: schemaVersion must be 1.');
  }

  const geography = assertObject(root.geography, 'worldScale.geography');
  const targetCellKm = assertPositive(geography.targetCellKm, 'worldScale.geography.targetCellKm');

  const elevation = assertObject(root.elevation, 'worldScale.elevation');
  const scale = assertPositive(elevation.scale, 'worldScale.elevation.scale');
  const maxMacroSlope = elevation.maxMacroSlope === undefined
    ? 0.75
    : assertPositive(elevation.maxMacroSlope, 'worldScale.elevation.maxMacroSlope');

  const movement = assertObject(root.movement, 'worldScale.movement');
  const walk = assertPositive(movement.walk, 'worldScale.movement.walk');
  const run = assertPositive(movement.run, 'worldScale.movement.run');
  const sprint = assertPositive(movement.sprint, 'worldScale.movement.sprint');
  if (run < walk) {
    throw new Error('Invalid world-scale configuration: worldScale.movement.run must be at least walk.');
  }
  if (sprint < run) {
    throw new Error('Invalid world-scale configuration: worldScale.movement.sprint must be at least run.');
  }
  const horse = assertObject(movement.horse, 'worldScale.movement.horse');
  const trot = assertPositive(horse.trot, 'worldScale.movement.horse.trot');
  const canter = assertPositive(horse.canter, 'worldScale.movement.horse.canter');
  const gallop = assertPositive(horse.gallop, 'worldScale.movement.horse.gallop');
  if (canter < trot || gallop < canter) {
    throw new Error('Invalid world-scale configuration: worldScale.movement.horse speeds must be non-decreasing.');
  }

  const ecology = assertObject(root.ecology, 'worldScale.ecology');
  const variationMeters = assertPositive(ecology.variationMeters, 'worldScale.ecology.variationMeters');
  if (!Array.isArray(ecology.ecotoneMeters) || ecology.ecotoneMeters.length !== 2) {
    throw new Error('Invalid world-scale configuration: worldScale.ecology.ecotoneMeters must be a [min, max] pair.');
  }
  const ecotoneMin = assertPositive(ecology.ecotoneMeters[0], 'worldScale.ecology.ecotoneMeters[0]');
  const ecotoneMax = assertPositive(ecology.ecotoneMeters[1], 'worldScale.ecology.ecotoneMeters[1]');
  if (ecotoneMax < ecotoneMin) {
    throw new Error('Invalid world-scale configuration: worldScale.ecology.ecotoneMeters[1] must be at least [0].');
  }

  return Object.freeze({
    schemaVersion: 1,
    geography: Object.freeze({ targetCellKm }),
    elevation: Object.freeze({ scale, maxMacroSlope }),
    movement: Object.freeze({
      walk,
      run,
      sprint,
      horse: Object.freeze({ trot, canter, gallop }),
    }),
    ecology: Object.freeze({
      variationMeters,
      ecotoneMeters: Object.freeze([ecotoneMin, ecotoneMax]),
    }),
  });
}

/**
 * Applies resolved world-scale settings onto the runtime editor config.
 * Movement speeds feed `config.player` so runtime physics and UI read one source.
 */
export function applyWorldScaleConfig(config, worldScale) {
  const resolved = resolveWorldScaleConfig(worldScale);
  config.worldScale = resolved;
  config.player ??= {};
  config.player.walkSpeed = resolved.movement.walk;
  config.player.runMultiplier = resolved.movement.run / resolved.movement.walk;
  config.player.sprintSpeed = resolved.movement.sprint;
  return resolved;
}
