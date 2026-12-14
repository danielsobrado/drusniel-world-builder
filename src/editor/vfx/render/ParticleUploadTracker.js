const COMPONENTS = 4;
const WORD_BYTES = Uint32Array.BYTES_PER_ELEMENT;

/** Compare packed float bits and retain outstanding dirty ranges until the backend consumes them. */
export function createParticleUploadTracker(attributes) {
  const streams = attributes.map(attribute => {
    const { array } = attribute;
    if (!(array instanceof Float32Array) || attribute.itemSize !== COMPONENTS) {
      throw new Error('Particle uploads require packed float32 vec4 streams.');
    }
    const words = new Uint32Array(array.buffer, array.byteOffset, array.length);
    return { attribute, words, previous: new Uint32Array(words.length), initialized: 0 };
  });

  function publish(instances) {
    const end = instances * COMPONENTS;
    if (!Number.isSafeInteger(instances) || instances < 0 || streams.some(stream => end > stream.words.length)) {
      throw new RangeError('Particle upload exceeds stream capacity.');
    }
    if (!end) return 0;
    let bytes = 0;
    for (const stream of streams) {
      const { attribute, words, previous } = stream;
      let first = end;
      let last = 0;
      for (let offset = 0; offset < end; offset++) {
        const word = words[offset];
        if (offset >= stream.initialized || previous[offset] !== word) {
          first = Math.min(first, offset);
          last = offset + 1;
          previous[offset] = word;
        }
      }
      stream.initialized = Math.max(stream.initialized, end);
      if (last > first) {
        // A hidden mesh may miss several uploads. Never discard an unconsumed range.
        for (const range of attribute.updateRanges) {
          first = Math.min(first, range.start);
          last = Math.max(last, range.start + range.count);
        }
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(first, last - first);
        attribute.needsUpdate = true;
      }
      for (const range of attribute.updateRanges) bytes += range.count * WORD_BYTES;
    }
    return bytes;
  }

  return { publish };
}
