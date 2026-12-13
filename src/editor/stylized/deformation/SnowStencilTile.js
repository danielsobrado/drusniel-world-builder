import { If, int, ivec2, localId, textureLoad, workgroupArray, workgroupBarrier, workgroupId } from 'three/tsl';

/** One complete tile per group. Every lane reaches the barrier before stencil reads. */
export function createSnowStencilTile(source, plan) {
  const { size, width, halo, stride, lanes, entries, tilesPerAxis } = plan;
  const shared = workgroupArray('vec4', entries);

  return () => {
    const lane = int(localId.x).toVar();
    const group = int(workgroupId.x).toVar();
    const tileX = group.mod(tilesPerAxis).mul(width).toVar();
    const tileZ = group.div(tilesPerAxis).mul(width).toVar();
    const x = lane.mod(width).toVar();
    const z = lane.div(width).toVar();

    for (let offset = 0; offset < entries; offset += lanes) {
      const index = lane.add(offset).toVar();
      const load = () => {
        const sx = tileX.add(index.mod(stride)).sub(halo).add(size).mod(size);
        const sz = tileZ.add(index.div(stride)).sub(halo).add(size).mod(size);
        shared.element(index).assign(textureLoad(source, ivec2(sx, sz)));
      };
      if (offset + lanes <= entries) load();
      else If(index.lessThan(entries), load);
    }
    workgroupBarrier();

    return {
      ix: tileX.add(x),
      iz: tileZ.add(z),
      at: (dx, dz) => shared.element(z.add(halo).add(dz).mul(stride).add(x.add(halo).add(dx))),
    };
  };
}
