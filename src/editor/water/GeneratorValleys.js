import { RiverChannel } from './RiverChannel.js';
import { RiverValley } from './RiverValley.js';

/**
 * Tells a base generator how the water will shape the ground of its towns: the valleys its rivers open and the
 * slopes round its lakes. The water model cuts those into ground that already carries the towns, so a town planned
 * without them would hang over a valley wall. It tells it where those rivers run too (`runsRiver`), as they are drawn. Comes after `learnLakes`, before anything asks for a town.
 *
 * The valleys are measured on the ground without towns, on first use: about 0.1 s for a map of 600 reaches.
 *
 * @param {object} generator
 * @param {object} config the resolved water domain
 */
export function learnValleys(generator, config) {
  if (generator.shapeTownGround !== undefined || typeof generator.sampleGroundHeight !== 'function') return;
  const { source, seaLevel, lakeBodies } = generator;
  const lakes = lakeBodies?.size ? lakeBodies : null;
  const sampleBaseHeight = (x, z) => generator.sampleGroundHeight(x, z);
  let valley, channel = null;
  const measure = () => {
    if (!source?.rivers?.length) return null;
    channel = new RiverChannel({ source, sampleBaseHeight, seaLevel, config,
      lakeLevelAt: lakes ? (x, z) => lakes.levelAt(x, z) : null });
    const { segments } = channel;
    return segments.length ? new RiverValley({ segments, config, seaLevel, sampleBaseHeight }) : null;
  };
  const learn = () => { if (valley === undefined) valley = measure(); };
  Object.defineProperty(generator, 'runsRiver', { value(x, z) {
    learn();
    return (channel?.sample(x, z) ?? null) !== null;
  } });
  Object.defineProperty(generator, 'shapeTownGround', { value(x, z, height) {
    learn();
    const walls = valley ? valley.shapeHeight(x, z, height) : height;
    return lakes ? lakes.shapeHeight(x, z, walls) : walls;
  } });
}
