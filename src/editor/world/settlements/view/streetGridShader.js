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

fn row4(at: u32) -> vec4f {
  return vec4f(point(at), point(at+2u));
}

// One lane owns one blocker. A zero signed count disables its coverage.
@compute @workgroup_size(64)
fn clipWalls(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(grid.slack.z)) { return; }
  let at = u32(grid.size.x * grid.size.y) + id.x * 32u;
  let count = u32(grid.values[at]);
  let side = grid.values[at+1u];
  grid.values[at+3u] = 0.0;
  let mv = grid.view * mat4x4f(row4(at+16u), row4(at+20u), row4(at+24u), row4(at+28u));
  var corners: array<vec3f,4>;
  for (var i = 0u; i < count; i++) {
    let k = at+4u+i*3u;
    corners[i] = (mv * vec4f(point(k),grid.values[k+2u],1.0)).xyz * vec3f(1,1,-1);
  }
  let normal = cross(corners[1]-corners[0], corners[2]-corners[0]);
  let plane = dot(normal,corners[0]);
  if (abs(plane) <= 0.001 * length(normal) || side * plane < 0.0) { return; }
  let slope = normal.xy / (grid.lens.xy * plane);
  let bias = dot(slope,grid.lens.zw) + normal.z/plane;
  let nearZ = grid.size.z - grid.slack.y * 0.5;
  var poly: array<vec3f,6>;
  var n = 0u;
  for (var i = 0u; i < count; i++) {
    let a = corners[i];
    let b = corners[(i+1u)%count];
    if (a.z >= nearZ) { poly[n] = a; n++; }
    if ((a.z >= nearZ) != (b.z >= nearZ)) {
      poly[n] = mix(a,b,(nearZ-a.z)/(b.z-a.z));
      n++;
    }
  }
  if (n < 3u || n > 6u) { return; }
  var area = 0.0;
  var prev = poly[n-1u].xy * grid.lens.xy / poly[n-1u].z - grid.lens.zw;
  for (var i = 0u; i < n; i++) {
    let p = poly[i].xy * grid.lens.xy / poly[i].z - grid.lens.zw;
    if (!all(abs(p) < vec2f(128.0))) { return; }
    area += prev.x*p.y-prev.y*p.x;
    prev = p;
    grid.values[at+4u+i*2u] = p.x;
    grid.values[at+5u+i*2u] = p.y;
  }
  if (!(abs(area) > 0.000001)) { return; }
  grid.values[at] = slope.x;
  grid.values[at+1u] = slope.y;
  grid.values[at+2u] = bias;
  grid.values[at+3u] = sign(area) * f32(n);
}

@compute @workgroup_size(8,8)
fn raster(@builtin(global_invocation_id) id: vec3u) {
  let size = vec2u(grid.size.xy);
  if (any(id.xy >= size)) { return; }
  let center = (vec2f(id.xy) + vec2f(0.5)) * 2.0 / grid.size.xy - vec2f(1.0);
  let extent = vec2f(1.0) / grid.size.xy + vec2f(grid.slack.w);
  var best = 0.0;
  for (var i = 0u; i < u32(grid.slack.z); i++) {
    let at = size.x * size.y + i * 32u;
    let plane = point(at);
    let bias = grid.values[at+2u];
    let signedCount = grid.values[at+3u];
    let n = u32(abs(signedCount));
    if (n < 3u || n > 6u) { continue; }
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
