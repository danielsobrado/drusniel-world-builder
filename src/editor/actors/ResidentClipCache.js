/** Derived clips are immutable templates; each resident still owns its mixer/actions. */
export function createResidentClipCache({ calibrate, standing }) {
  const cache = new WeakMap();
  return {
    get(template, model) {
      let result = cache.get(template);
      if (result) return result;
      const { gltf, definition } = template;
      const clips = gltf.animations.map(clip => clip.name === definition.clips.walk || clip.name === definition.clips.run
        ? calibrate(clip, definition.rootMotion) : clip);
      const walk = clips.find(clip => clip.name === definition.clips.walk);
      const idle = definition.clips.idle ? clips.find(clip => clip.name === definition.clips.idle) : walk && standing(model, walk);
      result = { clips, idle };
      cache.set(template, result);
      return result;
    },
  };
}
