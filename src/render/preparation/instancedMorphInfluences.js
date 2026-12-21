// three r187's morph node picks its weight source when the draw is built:
// an InstancedMesh with a morphTexture and count > 1 reads per-instance weights
// from the texture; any other draw reads a uniform array built from
// `morphTargetInfluences`, which InstancedMesh never creates. Without that
// array a count-1 build dereferences null. With it, a count > 1 build still
// creates the uniform array but never sets it up, and its per-object update
// then writes into a null buffer on every frame ("Cannot set properties of
// null (setting '0')" from UniformArrayNode.updateBuffer).
//
// So a preparation build gives the array to an instanced mesh only when that
// build reads the uniform, and only to a mesh it actually builds.

export function readsUniformMorphInfluences(object) {
  return !(object.count > 1 && object.morphTexture);
}

export function prepareInstancedMorphInfluences(object) {
  if (!object.isInstancedMesh || object.morphTargetInfluences) return false;
  if (!readsUniformMorphInfluences(object)) return false;
  const morphCount = Math.max(0, ...Object.values(object.geometry?.morphAttributes ?? {})
    .map(values => values.length));
  if (!morphCount) return false;
  object.morphTargetInfluences = new Array(morphCount).fill(0);
  return true;
}
