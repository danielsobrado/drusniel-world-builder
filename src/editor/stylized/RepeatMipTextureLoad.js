import { Fn, floor, fract, int, length, max, mix, texture, textureSize, vec2, wgslFn } from 'three/tsl';

const repeatMipSampleWgsl = wgslFn(`
fn repeatMipTextureLoad(tex: texture_2d<f32>, p: vec2<f32>, ddx: vec2<f32>, ddy: vec2<f32>) -> vec4<f32> {
  let baseSize = vec2<f32>(textureDimensions(tex, 0));
  let maxLevel = floor(log2(max(baseSize.x, baseSize.y)));
  let level = clamp(log2(max(max(length(ddx * baseSize), length(ddy * baseSize)), 1.0)), 0.0, maxLevel);
  let low = u32(floor(level));
  let high = u32(min(floor(level) + 1.0, maxLevel));
  let wrapped = fract(p);

  let s0 = vec2<f32>(textureDimensions(tex, i32(low)));
  let t0 = wrapped * s0 - vec2<f32>(0.5);
  let b0 = floor(t0);
  let w0 = fract(t0);
  let i0 = vec2<i32>(s0);
  let c00 = ((vec2<i32>(b0) % i0) + i0) % i0;
  let c10 = (c00 + vec2<i32>(1, 0)) % i0;
  let c01 = (c00 + vec2<i32>(0, 1)) % i0;
  let c11 = (c00 + vec2<i32>(1, 1)) % i0;
  let v0 = mix(
    mix(textureLoad(tex, c00, low), textureLoad(tex, c10, low), w0.x),
    mix(textureLoad(tex, c01, low), textureLoad(tex, c11, low), w0.x),
    w0.y
  );

  let s1 = vec2<f32>(textureDimensions(tex, i32(high)));
  let t1 = wrapped * s1 - vec2<f32>(0.5);
  let b1 = floor(t1);
  let w1 = fract(t1);
  let i1 = vec2<i32>(s1);
  let d00 = ((vec2<i32>(b1) % i1) + i1) % i1;
  let d10 = (d00 + vec2<i32>(1, 0)) % i1;
  let d01 = (d00 + vec2<i32>(0, 1)) % i1;
  let d11 = (d00 + vec2<i32>(1, 1)) % i1;
  let v1 = mix(
    mix(textureLoad(tex, d00, high), textureLoad(tex, d10, high), w1.x),
    mix(textureLoad(tex, d01, high), textureLoad(tex, d11, high), w1.x),
    w1.y
  );

  return mix(v0, v1, clamp(level - floor(level), 0.0, 1.0));
}
`);

const sample = Fn(([handle, point, dx, dy], builder) => {
  if (builder.renderer.backend.isWebGPUBackend) return repeatMipSampleWgsl(handle, point, dx, dy);

  const baseSize = vec2(textureSize(handle));
  const maxLevel = max(baseSize.x, baseSize.y).log2().floor();
  const level = max(length(dx.mul(baseSize)), length(dy.mul(baseSize))).max(1).log2().clamp(0, maxLevel);
  const bilinear = (lod) => {
    const size = vec2(textureSize(handle, int(lod)));
    const texel = fract(point).mul(size).sub(0.5);
    const base = floor(texel);
    const weight = fract(texel);
    const load = (x, y) => handle.load(base.add(vec2(x, y)).mod(size)).level(lod);
    return mix(mix(load(0, 0), load(1, 0), weight.x), mix(load(0, 1), load(1, 1), weight.x), weight.y);
  };
  const low = floor(level);
  return mix(bilinear(low), bilinear(low.add(1).min(maxLevel)), fract(level));
});

/** Repeat-wrapped trilinear filtering without consuming a WebGPU sampler binding. */
export function repeatMipTextureLoad(map, point, dx, dy) {
  return sample(texture(map).setSampler(false), point, dx, dy);
}
