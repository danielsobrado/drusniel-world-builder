/**
 * Acceptance machines (config/qa/vegetation-response.yaml `acceptance.machines`). The game ships
 * to more than one spec, so a row is accepted only when its gates pass on every machine listed,
 * each run proving by its own recorded WebGPU adapter that it measured that machine's GPU.
 */
const fail = message => { throw new Error(`Invalid vegetation response manifest: ${message}.`); };
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function validateAcceptanceMachines(acceptance) {
  const machines = acceptance?.machines;
  if (!Array.isArray(machines) || machines.length === 0) fail('acceptance.machines is missing');
  const ids = new Set();
  for (const machine of machines) {
    if (!ID.test(machine?.id ?? '')) fail(`acceptance machine id ${machine?.id} must be kebab-case`);
    if (ids.has(machine.id)) fail(`duplicate acceptance machine ${machine.id}`);
    ids.add(machine.id);
    if (typeof machine.gpu !== 'string' || !machine.gpu) fail(`acceptance machine ${machine.id} needs gpu`);
    for (const key of ['vendor', 'architecture']) {
      if (typeof machine.adapter?.[key] !== 'string' || !machine.adapter[key]) fail(`acceptance machine ${machine.id} needs adapter.${key}`);
    }
    if (machine.browserChannel !== undefined && !['chrome', 'msedge'].includes(machine.browserChannel)) {
      fail(`acceptance machine ${machine.id} browserChannel must be chrome or msedge`);
    }
  }
  return machines;
}

export function findAcceptanceMachine(manifest, id) {
  const machine = manifest.acceptance.machines.find(item => item.id === id);
  if (!machine) throw new Error(`--machine ${id} is not an acceptance machine (${manifest.acceptance.machines.map(item => item.id).join(', ')}).`);
  return machine;
}

/** A problem string when the recorded adapter is not the machine's GPU (or is software), else null. */
export function adapterProblem(machine, adapter) {
  if (!adapter) return 'records no WebGPU adapter';
  if (adapter.fallback) return 'ran on a fallback (software) adapter';
  const vendor = String(adapter.vendor ?? '').toLowerCase(), architecture = String(adapter.architecture ?? '').toLowerCase();
  if (vendor !== machine.adapter.vendor || architecture !== machine.adapter.architecture) {
    return `ran on ${vendor || '?'} ${architecture || '?'}, not ${machine.id} (${machine.adapter.vendor} ${machine.adapter.architecture})`;
  }
  return null;
}
