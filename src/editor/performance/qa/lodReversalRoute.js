import { QA_MOVEMENT_SPEEDS } from './qaMovementSpeeds.js';

/** World chunk edge in metres: `world.chunkSize` times `map.tileSize` in editor.config.yaml. */
export const QA_CHUNK_METRES = 128;
/** Share of an approach walked before the chunk border, so the turn comes while its fades are young. */
const BORDER_SHARE = 5 / 6;

/**
 * Where `lod-reversal` starts, walking toward -z. LOD pairs on that route start when the
 * focus chunk changes. From z = 0 an approach (48.6 m at the defaults) stopped short of the
 * border at -128 and the retreat ended on the one at 0, so a run started pairs only when
 * frame timing drifted a metre past it. From here every approach and retreat crosses -128.
 */
export function lodReversalSpawnZ(durationSeconds, running) {
  const speed = QA_MOVEMENT_SPEEDS.walkSpeed * (running ? QA_MOVEMENT_SPEEDS.runMultiplier : 1);
  return BORDER_SHARE * speed * durationSeconds / 4 - QA_CHUNK_METRES;
}
