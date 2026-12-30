import { HttpSimulatorBackend } from './HttpSimulatorBackend.js';
import { LocalSimulatorBackend } from './LocalSimulatorBackend.js';

const BACKENDS = Object.freeze({ local: LocalSimulatorBackend, http: HttpSimulatorBackend });

/**
 * @param {object} config `simulator` of config/sleep.yaml
 * @param {{ maps: string }} places
 * @returns {import('./WorldSimulatorClient.js').SimulatorBackend}
 */
export function createSimulatorBackend(config, { maps }) {
  const Backend = BACKENDS[config.backend];
  if (!Backend) throw new Error(`simulator.backend must be one of ${Object.keys(BACKENDS).join(', ')}.`);
  return new Backend({ config, maps });
}
