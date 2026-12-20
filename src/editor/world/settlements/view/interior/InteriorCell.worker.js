import { craftStats } from '../../../../craft/RoomCraft.js';
import { drainJob } from '../../SettlementArrayJobs.js';
import { interiorCellJob } from './InteriorCellBake.js';
import { batchBuffers } from './InteriorTransfer.js';

let props = null;
self.onmessage = ({ data }) => {
  const { token, buildings, cellMetres, lighting } = data;
  try {
    if ('props' in data) props = data.props;
    const start = performance.now();
    const baked = drainJob(interiorCellJob(buildings, props, cellMetres, lighting, data.refine, data.worktops));
    self.postMessage({ token, baked, craft: craftStats(), ms: performance.now() - start }, batchBuffers(baked.groups));
  } catch (error) {
    self.postMessage({ token, error: String(error) });
  }
};
