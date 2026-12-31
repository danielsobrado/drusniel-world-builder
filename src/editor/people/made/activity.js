/** What people do where they stand, by the gesture of their trade. There is no anvil in the street. */
const AT_WORK = Object.freeze({ hammer: 'inspect', tend: 'tend', pray: 'pray', watch: 'guard' });

/**
 * What somebody does where they stand, as an intent of the library's `TownActivities`.
 * @param {object} record of a person @param {?string} gesture of their outfit @param {Record<string, string>} [jobs] from the settings
 */
export function activityOf({ profession, trade, sector, role, seed, hostile }, gesture, jobs = {}) {
  const job = [profession, trade, sector, role].find((key) => Object.hasOwn(jobs, key));
  return (job && jobs[job]) ?? AT_WORK[gesture] ?? (hostile ? 'guard' : seed % 2 ? 'buy' : 'greet');
}
