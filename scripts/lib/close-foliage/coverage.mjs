import { Box3, Vector3 } from 'three';

function raster(mesh, u, v, center, scale, size, texture, cutoff) {
  const points = mesh.attributes.position.values, uv = mesh.attributes.uv?.values;
  const pixels = new Uint8Array(size * size), xy = new Float64Array(points.length / 3 * 2);
  for (let i = 0; i < points.length / 3; i++) {
    const p = new Vector3().fromArray(points, i * 3).sub(center);
    xy[2*i] = p.dot(u) * scale + size / 2;
    xy[2*i+1] = p.dot(v) * scale + size / 2;
  }
  const indices = mesh.indices ?? mesh.index;
  for (let i = 0; i < indices.length; i += 3) {
    const a = 2*indices[i], b = 2*indices[i+1], c = 2*indices[i+2];
    const ax = xy[a], ay = xy[a+1], bx = xy[b], by = xy[b+1], cx = xy[c], cy = xy[c+1];
    const det = (by-cy)*(ax-cx) + (cx-bx)*(ay-cy);
    if (Math.abs(det) < 1e-8) continue;
    const minX = Math.max(0, Math.floor(Math.min(ax,bx,cx))), maxX = Math.min(size, Math.ceil(Math.max(ax,bx,cx)));
    const minY = Math.max(0, Math.floor(Math.min(ay,by,cy))), maxY = Math.min(size, Math.ceil(Math.max(ay,by,cy)));
    for (let y = minY; y < maxY; ++y) for (let x = minX; x < maxX; ++x) {
      if (pixels[y*size+x]) continue;
      const s = ((by-cy)*(x+0.5-cx)+(cx-bx)*(y+0.5-cy))/det;
      const t = ((cy-ay)*(x+0.5-cx)+(ax-cx)*(y+0.5-cy))/det;
      if (s < 0 || t < 0 || s+t > 1) continue;
      if (texture && uv) {
        const sample = j => s*uv[a+j]+t*uv[b+j]+(1-s-t)*uv[c+j];
        const coord = (value, n) => Math.min(n-1, Math.max(0, Math.floor(value*n)));
        const tx = coord(sample(0), texture.width);
        const ty = coord(texture.flipY ? 1-sample(1) : sample(1), texture.height);
        if (texture.data[ty*texture.width+tx] < cutoff * 255) continue;
      }
      pixels[y*size+x] = 1;
    }
  }
  const quadrants = [0,0,0,0];
  pixels.forEach((value,i) => { if (value) quadrants[Number(i%size >= size/2)+2*Number(i >= pixels.length/2)]++; });
  return quadrants;
}

export function coverage(source, mesh, config, texture) {
  const box = new Box3().setFromArray(source.attributes.position.values);
  const center = box.getCenter(new Vector3()), scale = (config.size-2)/box.getSize(new Vector3()).length();
  const changes = [];
  for (const elevation of config.elevations) for (let i = 0; i < config.views; ++i) {
    const angle = 2*Math.PI*i/config.views, pitch = elevation*Math.PI/180;
    const u = new Vector3(Math.cos(angle),0,-Math.sin(angle));
    const v = new Vector3(-Math.sin(angle)*Math.sin(pitch),Math.cos(pitch),-Math.cos(angle)*Math.sin(pitch));
    const project = item => raster(item,u,v,center,scale,config.size,texture,source.cut);
    const a = project(source), b = project(mesh);
    const sum = q => q.reduce((x,y) => x+y,0);
    if (a.some((n,k) => n && !b[k])) return null;
    const drift = Math.abs(sum(b)-sum(a))/Math.max(1,sum(a));
    if (drift > config.viewTolerance) return null;
    changes.push(drift);
  }
  changes.sort((a,b) => a-b);
  const median = changes[Math.floor(changes.length/2)];
  return median <= config.medianTolerance ? { median, max: changes.at(-1) } : null;
}
