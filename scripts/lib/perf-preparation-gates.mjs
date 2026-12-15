/** A saved diagnostic may contain useful data after timeout, but must fail QA. */
export function perfPreparationFailures(report, settleRequired = false) {
  const failures = [];
  for (const [label, capture] of [['initial', report], ['revisit', report.revisit]]) {
    if (!capture) continue;
    if ((settleRequired || capture.scenario?.settle != null) && capture.scenario?.settle?.settled !== true) {
      failures.push(`${label}: preparation did not settle before measurement`);
    }
    if (capture.preparation?.start?.ready === false) failures.push(`${label}: incomplete scenery at measurement start`);
  }
  return failures;
}


/** Measurement validity is separate from scenario-specific performance targets. */
export function perfMeasurementFailures(report, expectedTavern = null) {
  const failures = [];
  for (const [label, capture] of [['initial', report], ['revisit', report.revisit]]) {
    if (!capture) continue;
    if (!(capture.summary?.frameCount > 0) || capture.summary?.frameBufferComplete !== true) {
      failures.push(label + ': missing or incomplete frame history');
    }
    if (expectedTavern && (capture.scenario?.id !== 'marlne-tavern' || capture.tavern?.variant !== expectedTavern)) {
      failures.push(label + ': wrong Marlne scene or variant');
    }
    if (capture.scenario?.id === 'marlne-tavern') {
      const walk = capture.tavern;
      const fixture = capture.scenario.settlementFixture;
      if (!walk?.complete || walk.expectedVisits !== 2 * fixture?.path?.length - 1
        || walk.visits?.length !== walk.expectedVisits || walk.variant !== fixture?.variant
        || !(walk.worstErrorMetres <= fixture?.walk?.arrivalMetres)) {
        failures.push(label + ': incomplete tavern walk: ' + (walk?.failure ?? 'missing route evidence'));
      }
      if (!capture.collision?.enabled) failures.push(label + ': missing tavern collision');
      for (const section of ['entry', 'inward', 'stationary', 'outward', 'exit']) {
        if (!(walk?.sections?.[section]?.frames > 0)) failures.push(label + ': missing tavern ' + section);
      }
    }
    if (capture.collision?.enabled && capture.collision.gate?.readinessPassed !== true) {
      failures.push(label + ': collision readiness failed');
    }
  }
  return failures;
}
