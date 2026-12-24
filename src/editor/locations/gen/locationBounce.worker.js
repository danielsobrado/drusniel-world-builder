import { AirReach } from './AirReach.js';
import { gatherBounceLight } from './IndirectBounce.js';

const fields = new Map();

self.addEventListener('message', ({ data: { id, field, input } }) => {
  if (field) {
    fields.set(id, { ...field, air: new AirReach(field.grid, field.air.cells) });
    return;
  }
  try {
    gatherBounceLight(fields.get(id), input);
    const { light, dir } = input;
    self.postMessage({ light, dir }, [light.buffer, dir.buffer]);
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
});
