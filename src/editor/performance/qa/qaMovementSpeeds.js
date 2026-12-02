/**
 * Speeds every keyed QA route (perf harness, visual walk-sprint-turn) runs at,
 * whatever the gameplay pace in editor.config.yaml. Routes are timed key
 * presses, so a slower gameplay walk would shorten them, stream less ground and
 * make every A/B against an older commit look faster than it is.
 */
export const QA_MOVEMENT_SPEEDS = Object.freeze({ walkSpeed: 9, runMultiplier: 1.8 });
