export const detailShader = /* wgsl */ `
// All streams use word offsets. Rows retain source order inside each level.
struct View {
  planes: array<vec4f, 6>,
  eye: vec4f,
  lens: vec4f,
}
@group(0) @binding(0) var<uniform> camera: View;
@group(0) @binding(1) var<storage, read> src: array<u32>;
@group(0) @binding(2) var<storage, read_write> dst: array<u32>;

var<workgroup> ranks: array<vec4u, 64>;

@compute @workgroup_size(64)
fn classify(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) lane: u32) {
  let i = id.x;
  let n = src[0];
  var level = 4u;
  if (i < n) {
    let p = src[4] + i * 5u;
    let center = vec3f(bitcast<f32>(src[p]), bitcast<f32>(src[p+1u]), bitcast<f32>(src[p+2u]));
    let radius = bitcast<f32>(src[p+3u]);
    var visible = true;
    for (var k = 0u; k < 6u; k++) {
      visible = visible && dot(camera.planes[k], vec4f(center, 1.0)) >= -radius - camera.lens.z;
    }
    if (visible && src[7] != 0u) {
      let reach = bitcast<f32>(src[src[7] + i]);
      let delta = center - camera.eye.xyz;
      visible = reach <= 0.0 || dot(delta, delta) <= reach * reach;
    }
    if (visible) {
      let distanceToEdge = length(center - camera.eye.xyz) - radius;
      level = 0u;
      if (distanceToEdge > 0.0) {
        let pixels = camera.eye.w * bitcast<f32>(src[p+4u]) / select(1.0, distanceToEdge, camera.lens.x > 0.0);
        for (var l = 1u; l < src[1]; l++) {
          let h = select(camera.lens.w, 1.0, l <= dst[i]);
          if (bitcast<f32>(src[8u+l]) * pixels <= camera.lens.y * h) { level = l; }
        }
      }
      dst[i] = level;
    }
    dst[n+i] = level;
  }
  var v = vec4u(0u);
  if (level < 4u) { v[level] = 1u; }
  ranks[lane] = v;
  workgroupBarrier();
  for (var step = 1u; step < 64u; step *= 2u) {
    if (lane >= step) { v += ranks[lane-step]; }
    workgroupBarrier();
    ranks[lane] = v;
    workgroupBarrier();
  }
  if (level < 4u) { dst[2u*n+i] = v[level]-1u; }
  if (lane == 63u) {
    for (var l = 0u; l < 4u; l++) { dst[3u*n + id.x/64u*4u + l] = v[l]; }
  }
}

@compute @workgroup_size(1)
fn prefix() {
  let n = src[0];
  var base = 0u;
  for (var l = 0u; l < src[1]; l++) {
    let first = base;
    for (var b = 0u; b < src[2]; b++) {
      let j = 3u*n + b*4u + l;
      let count = dst[j];
      dst[j] = base;
      base += count;
    }
    for (var part = 0u; part < src[5]; part++) {
      let arg = src[6] + (part * src[1] + l) * 5u;
      dst[arg] = src[arg];
      dst[arg+1u] = base-first;
      dst[arg+2u] = src[arg+2u];
      dst[arg+3u] = 0u;
      dst[arg+4u] = first;
    }
  }
}

@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) id: vec3u) {
  let n = src[0];
  let i = id.x;
  if (i >= n) { return; }
  let l = dst[n+i];
  if (l >= src[1]) { return; }
  let row = dst[3u*n + i/64u*4u + l] + dst[2u*n+i];
  for (var a = 0u; a < src[3]; a++) {
    let off = src[12u+a*2u];
    let stride = src[13u+a*2u];
    for (var j = 0u; j < stride; j++) {
      dst[off+row*stride+j] = src[off+i*stride+j];
    }
  }
}
`;
