export const streetGridShader = /* wgsl */ `
struct Grid {
  view: mat4x4f,
  lens: vec4f,
  size: vec4f,
  slack: vec4f,
  values: array<f32>,
}
@group(0) @binding(0) var<storage, read_write> grid: Grid;

fn point(at: u32) -> vec2f {
  return vec2f(grid.values[at], grid.values[at+1u]);
}

@compute @workgroup_size(8,8)
fn raster(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2u(grid.size.xy);
  if (any(id.xy >= size)) { return; }
  let center = (vec2f(id.xy) + vec2f(0.5)) * 2.0 / grid.size.xy - vec2f(1.0);
  let extent = vec2f(1.0) / grid.size.xy + vec2f(grid.slack.w);
  var best = 0.0;
  for (var i = 0u; i < u32(grid.slack.z); i++) {
    let at = size.x * size.y + i * 16u;
    let plane = point(at);
    let bias = grid.values[at+2u];
    let signedCount = grid.values[at+3u];
    let n = u32(abs(signedCount));
    var inside = true;
    for (var k = 0u; k < n; k++) {
      let p = point(at+4u+k*2u);
      let q = point(at+4u+((k+1u)%n)*2u);
      let normal = vec2f(p.y-q.y,q.x-p.x) * sign(signedCount);
      if (!(dot(normal,center-p) > dot(abs(normal),extent))) {
        inside = false;
        break;
      }
    }
    if (inside) {
      let far = dot(plane,center) + bias - dot(abs(plane),extent);
      best = max(best, far);
    }
  }
  grid.values[id.y*size.x+id.x] = best;
}
`;
