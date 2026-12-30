import { SimulatorSaves } from '../editor/sleep/SimulatorSaves.js';
import { SimulatorScenario } from './simulatorScenario.js';

/** The thread behind `connectSimulator`: one question after another, in the order they come. */
const scenario = new SimulatorScenario({ saves: new SimulatorSaves() });
let last = Promise.resolve();

async function answer({ id, method, argument }) {
  try {
    self.postMessage({ id, result: await scenario[method](argument) });
  } catch (error) {
    self.postMessage({ id, error: error?.message ?? String(error) });
  }
}

self.onmessage = ({ data }) => { last = last.then(() => answer(data)); };
