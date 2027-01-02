export const streetShader = /* wgsl */ `
struct Grid {
  view: mat4x4f,
  lens: vec4f,
  size: vec4f,
  slack: vec4f,
  depth: array<f32>,
}
struct Bounds { low: vec4f, high: vec4f }
@group(0) @binding(0) var<storage, read> grid: Grid;
@group(0) @binding(1) var<storage, read> boxes: array<Bounds>;
@group(0) @binding(2) var<storage, read> models: array<mat4x4f>;
@group(0) @binding(3) var<storage, read_write> args: array<u32>;

fn hidden(box: Bounds, model: mat4x4f) -> bool {
  let mv = grid.view * model;
  var lo = vec2f(1e20);
  var hi = vec2f(-1e20);
  var nearest = 1e20f;
  var behind = true;
  var crosses = false;
  var below = vec2<bool>(true);
  var above = vec2<bool>(true);
  for (var i = 0u; i < 8u; i++) {
    let corner = select(box.low.xyz, box.high.xyz, (vec3u(i) & vec3u(1,2,4)) != vec3u(0));
    let p = mv * vec4f(corner,1.0);
    let depth = -p.z;
    let offset = p.xy * grid.lens.xy - grid.lens.zw * depth;
    let edge = vec2f((1.0 + grid.slack.x) * depth);
    behind = behind && depth < 0.0;
    below = below & (-offset > edge);
    above = above & (offset > edge);
    if (!(depth > grid.size.z)) { crosses = true; continue; }
    nearest = min(nearest, depth);
    let uv = offset / depth;
    lo = min(lo,uv);
    hi = max(hi,uv);
  }
  // A box wholly beyond one side of the view is out of it, even where it crosses the near plane.
  if (behind || any(below) || any(above)) { return true; }
  if (crosses) { return false; }
  let first = vec2i(floor((lo + vec2f(1.0 - grid.slack.x)) * 0.5 * grid.size.xy));
  let last = vec2i(floor((hi + vec2f(1.0 + grid.slack.x)) * 0.5 * grid.size.xy));
  let start = max(first, vec2i(0));
  let end = min(last, vec2i(grid.size.xy) - vec2i(1));
  let needed = 1.0 / (nearest - grid.slack.y);
  for (var y = start.y; y <= end.y; y++) {
    for (var x = start.x; x <= end.x; x++) {
      if (!(grid.depth[u32(y)*u32(grid.size.x)+u32(x)] > needed)) { return false; }
    }
  }
  return true;
}

var<workgroup> firstRow: atomic<u32>;
var<workgroup> endRow: atomic<u32>;

@compute @workgroup_size(64)
fn filterRows(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let slots = arrayLength(&boxes);
  let stride = arrayLength(&args) / (2u * slots);
  let src = group.x * stride;
  let dst = src + slots * stride;
  let box = boxes[group.x];
  let count = args[src+1u];
  let base = args[src+stride-1u];
  // Every design is tested, however small: its record is drawn either way, so a shorter one is free.
  let eligible = box.low.w > 0.0;
  if (lane == 0u) {
    atomicStore(&firstRow, count);
    atomicStore(&endRow, 0u);
  }
  workgroupBarrier();
  if (eligible) {
    for (var i = lane; i < count; i += 64u) {
      if (!hidden(box, models[base+i])) {
        atomicMin(&firstRow, i);
        atomicMax(&endRow, i+1u);
      }
    }
  }
  workgroupBarrier();
  if (lane == 0u) {
    for (var k = 0u; k < stride; k++) { args[dst+k] = args[src+k]; }
    if (eligible) {
      let end = atomicLoad(&endRow);
      let first = min(end, atomicLoad(&firstRow));
      args[dst+1u] = end-first;
      args[dst+stride-1u] = base+first;
    }
  }
}
`;
