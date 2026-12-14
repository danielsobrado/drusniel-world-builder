/** Derived clips are immutable templates; each resident still owns its mixer/actions. */
export function createResidentClipCache({ calibrate, standing, enabled = true }) {
  const cache = new WeakMap();
  return {
    get(template, model) {
      let result = enabled ? cache.get(template) : null;
      if (result) return result;
      const { gltf, definition } = template;
      const clips = gltf.animations.map(clip => clip.name === definition.clips.walk || clip.name === definition.clips.run
        ? calibrate(clip, definition.rootMotion) : clip);
      const walk = clips.find(clip => clip.name === definition.clips.walk);
      const idle = definition.clips.idle ? clips.find(clip => clip.name === definition.clips.idle) : walk && standing(model, walk);
      result = { clips, idle };
      if (enabled) cache.set(template, result);
      return result;
    },
  };
}
