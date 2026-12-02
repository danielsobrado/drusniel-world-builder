import {
  Fn,
  abs,
  clamp,
  cos,
  dot,
  floor,
  fract,
  max,
  mix,
  pow,
  sin,
  smoothstep,
  vec2,
} from 'three/tsl';

/**
 * Period (metres) to which chunk centres are wrapped before world-space noise.
 * Imported Azgaar worlds put towns millions of metres out, where a float32
 * resolves only ~0.25 m, so trail contours and patch noise came out as squares.
 * Centred on zero, so coordinates within ±32 km are untouched; seams fall on odd
 * multiples of 32 768 m, which chunk edges (128 m) never straddle. The CPU mirror
 * (naturalTrailMath) wraps whole coordinates the same way.
 */
export const NOISE_WRAP_METRES = 65536;

/** Chunk centre wrapped to NOISE_WRAP_METRES, for building noise coordinates. */
export function wrapNoiseOrigin(center) {
  return center.sub(floor(center.div(NOISE_WRAP_METRES).add(0.5)).mul(NOISE_WRAP_METRES));
}

const hash2Fn = Fn(([position]) => {
  const value = fract(position.mul(vec2(127.1, 311.7))).toVar();
  const mixed = value.add(dot(value, value.add(19.19))).toVar();
  return fract(mixed.x.mul(mixed.y));
}).setLayout({
  name: 'stylizedHash2',
  type: 'float',
  inputs: [{ name: 'position', type: 'vec2' }],
});

const noise2Fn = Fn(([position]) => {
  const integer = floor(position).toVar();
  const fraction = fract(position).toVar();
  const curve = fraction.mul(fraction).mul(vec2(3).sub(fraction.mul(2))).toVar();
  const north = mix(
    hash2Fn(integer),
    hash2Fn(integer.add(vec2(1, 0))),
    curve.x,
  );
  const south = mix(
    hash2Fn(integer.add(vec2(0, 1))),
    hash2Fn(integer.add(vec2(1, 1))),
    curve.x,
  );
  return mix(north, south, curve.y);
}).setLayout({
  name: 'stylizedNoise2',
  type: 'float',
  inputs: [{ name: 'position', type: 'vec2' }],
});

const stylizedFbm2Fn = Fn(([position]) => {
  const octave0 = noise2Fn(position).mul(0.5);
  const octave1 = noise2Fn(position.mul(2.03).add(vec2(3.1, 7.7))).mul(0.25);
  return octave0.add(octave1).div(0.75);
}).setLayout({
  name: 'stylizedFbm2',
  type: 'float',
  inputs: [{ name: 'position', type: 'vec2' }],
});

const stylizedFbmFn = Fn(([position]) => {
  const octave0 = noise2Fn(position).mul(0.5);
  const octave1 = noise2Fn(position.mul(2.03).add(vec2(3.1, 7.7))).mul(0.25);
  const octave2 = noise2Fn(position.mul(4.1209).add(vec2(9.393, 23.331))).mul(0.125);
  const octave3 = noise2Fn(position.mul(8.365427).add(vec2(22.168, 55.062))).mul(0.0625);
  return octave0.add(octave1).add(octave2).add(octave3).div(0.9375);
}).setLayout({
  name: 'stylizedFbm',
  type: 'float',
  inputs: [{ name: 'position', type: 'vec2' }],
});

export function stylizedFbm2(position) {
  return stylizedFbm2Fn(position);
}

export function stylizedFbm(position) {
  return stylizedFbmFn(position);
}

export function stylizedDirtMask(worldXZ, settings) {
  const position = worldXZ.mul(settings.scale);
  const warp = vec2(
    stylizedFbm(position.add(vec2(11.3, 2.7))),
    stylizedFbm(position.add(vec2(5.9, 17.1))),
  ).sub(0.5).mul(settings.warp);
  const value = stylizedFbm(position.add(warp));
  const threshold = settings.coverage.oneMinus();
  return smoothstep(
    threshold.sub(settings.softness),
    threshold.add(settings.softness),
    value,
  );
}

export function stylizedPatchMask(worldXZ, settings) {
  return pow(
    clamp(stylizedFbm(worldXZ.mul(settings.scale)), 0, 1),
    settings.bias,
  );
}

/**
 * Long, winding world-space trails defined as an iso-contour of a smooth field.
 * Keep this expression in sync with `naturalTrailMath.js`, which is its CPU
 * counterpart for tree, bush and rock clearance.
 */
export function stylizedNaturalTrailMask(worldXZ, settings) {
  const position = worldXZ.mul(settings.scale);
  const warpedX = position.x.add(
    sin(position.y.mul(0.73).add(1.7)).mul(settings.warp),
  );
  const warpedY = position.y.add(
    sin(position.x.mul(0.61).sub(2.3)).mul(settings.warp),
  );
  const field = sin(warpedX).mul(0.52)
    .add(sin(warpedY.mul(0.83).add(1.1)).mul(0.33))
    .add(sin(warpedX.add(warpedY).mul(0.47).sub(0.6)).mul(0.15));
  const shared = cos(warpedX.add(warpedY).mul(.47).sub(.6)).mul(.0705);
  const du = cos(warpedX).mul(.52).add(shared);
  const dv = cos(warpedY.mul(.83).add(1.1)).mul(.2739).add(shared);
  const gradient = vec2(
    du.add(dv.mul(cos(position.x.mul(.61).sub(2.3))).mul(settings.warp).mul(.61)),
    dv.add(du.mul(cos(position.y.mul(.73).add(1.7))).mul(settings.warp).mul(.73)),
  );
  const contourDistance = abs(field.sub(settings.level)).div(gradient.length().max(.08));
  return smoothstep(
    settings.width,
    settings.width.add(settings.softness),
    contourDistance,
  ).oneMinus();
}

/**
 * Organic road shoulder shared by terrain, grass and flowers.
 *
 * `pathMask` is the chunk distance field (0 outside a path, 1 on its centre).
 * Warping only the fractional edge preserves the authored tread while breaking
 * up the perfectly smooth distance-field contour. The returned `wear` value is
 * the vegetation suppression mask; using it everywhere is what makes blades
 * shorten into the same verge the terrain paints.
 */
export function stylizedPathWearMask(pathMask, worldXZ, settings) {
  const fractionalEdge = pathMask.mul(pathMask.oneMinus()).mul(4);
  const edgeNoise = stylizedFbm(worldXZ.mul(settings.edgeScale)).sub(0.5);
  const organicMask = clamp(
    pathMask.add(edgeNoise.mul(settings.edgeWarp).mul(fractionalEdge)),
    0,
    1,
  );
  const tread = smoothstep(settings.vergeWidth, 1, organicMask);
  const verge = max(organicMask.sub(tread), 0);
  const wear = clamp(tread.add(verge.mul(settings.vergeCut)), 0, 1);
  return { mask: organicMask, tread, verge, wear };
}
