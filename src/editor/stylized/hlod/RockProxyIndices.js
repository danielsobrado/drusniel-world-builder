import { MeshoptSimplifier } from 'meshoptimizer';

// Two ranges in one buffer keep the staged draw and vertex bindings stable.
export function rockProxyIndices({ positions, indices, geometricError }, ratio) {
  const count = indices.length;
  const target = 3 * Math.floor(count * ratio / 3);
  if (target < 12 || target >= count) return null;
  const [coarse, error] = MeshoptSimplifier.simplify(indices, positions, 3, target, 0.08, ['Permissive']);
  if (!coarse.length || coarse.length >= count || !Number.isFinite(error)) return null;
  const combined = new indices.constructor(count + coarse.length);
  combined.set(indices);
  combined.set(coarse, count);
  return { combined, count, reduced: coarse.length,
    error: geometricError + error * MeshoptSimplifier.getScale(positions, 3) };
}
