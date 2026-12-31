import { buildLivingForest } from './LivingForest.js';

self.onmessage = ({ data }) => {
  const tile = buildLivingForest(data);
  self.postMessage(tile, [tile.data.buffer]);
};
