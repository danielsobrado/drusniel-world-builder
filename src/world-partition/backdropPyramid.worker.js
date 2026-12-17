import { backdropPyramid } from './BackdropPyramid.js';

self.onmessage = ({ data }) => {
  const start = performance.now();
  const pyramid = backdropPyramid(data);
  self.postMessage({ pyramid, ms: performance.now() - start }, pyramid.levels.map(level => level.data.buffer));
};
