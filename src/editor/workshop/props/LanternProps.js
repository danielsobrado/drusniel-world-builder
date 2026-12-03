import { beveledBox, cylinder } from '../ProceduralWorkshopGeometry.js';
import { beamBetween } from '../village/HouseFacade.js';
import { clamp } from '../village/HouseDesign.js';
import { lantern, ring } from './PropParts.js';

/**
 * A Nordic / Skyrim-style street lantern: tiered dressed-stone plinth with
 * iron base-shoe straps, chamfered timber post with iron banding and pyramidal
 * cap finial, braced cantilever arm with wrought-iron scroll support, chain
 * links, and a tapered medieval wrought-iron hanging lantern.
 */
export function buildLanternPost(kit, recipe) {
  const height = clamp(recipe.height, 1.8, 4.5);

  // Tiered dressed-stone plinth (wide base, recessed pedestal, molded coping cap).
  kit.stone({ width: 0.58, height: 0.22, depth: 0.58, position: [0, 0.05, 0] }, { category: 'ashlar', heightRatio: 0.05 });
  kit.stone({ width: 0.44, height: 0.24, depth: 0.44, position: [0, 0.26, 0] }, { category: 'ashlar', heightRatio: 0.14 });
  kit.stone({ width: 0.5, height: 0.1, depth: 0.5, position: [0, 0.42, 0] }, { category: 'coping', heightRatio: 0.22 });

  // Forged iron base-shoe & vertical anchor straps bolting post to stone plinth.
  kit.add('metal', beveledBox({ width: 0.22, height: 0.06, depth: 0.22, position: [0, 0.49, 0], detail: 1, bevelRatio: 0.15 }));
  for (const [sx, sz] of [[-0.088, 0], [0.088, 0], [0, -0.088], [0, 0.088]]) {
    kit.add('metal', beamBetween([sx, 0.48, sz], [sx, 0.78, sz], 0.026));
  }

  // Heavy timber post with forged iron collar bands.
  kit.add('wood', beamBetween([0, 0.45, 0], [0, height, 0], 0.165));
  for (const bandY of [0.76, height - 0.62, height - 0.06]) {
    kit.add('metal', beveledBox({ width: 0.195, height: 0.048, depth: 0.195, position: [0, bandY, 0], detail: 1, bevelRatio: 0.15 }));
  }

  // Carved overhanging post-head cap + pyramidal weather-cap + iron finial spike.
  kit.add('wood', beveledBox({ width: 0.25, height: 0.075, depth: 0.25, position: [0, height + 0.035, 0], detail: 1, bevelRatio: 0.2 }));
  kit.add('metal', cylinder({
    radius: 0.001,
    radiusTop: 0.015,
    radiusBottom: 0.18,
    height: 0.14,
    position: [0, height + 0.14, 0],
    sides: 4,
    rotation: [0, Math.PI / 4, 0],
  }));
  kit.add('metal', beamBetween([0, height + 0.2, 0], [0, height + 0.34, 0], 0.02));

  // Projecting carved timber cantilever arm with iron tip cap & heavy timber knee-brace.
  const armY = height - 0.16;
  const reach = 0.72;
  kit.add('wood', beamBetween([-0.14, armY, 0], [reach, armY, 0], 0.115));
  kit.add('metal', beveledBox({ width: 0.055, height: 0.135, depth: 0.135, position: [reach - 0.02, armY, 0], detail: 1, bevelRatio: 0.15 }));
  // Timber knee-brace + curved wrought-iron scroll under the arm.
  kit.add('wood', beamBetween([0.04, armY - 0.54, 0], [reach * 0.56, armY - 0.04, 0], 0.075));
  kit.add('metal', beamBetween([0.07, armY - 0.32, 0], [reach * 0.32, armY - 0.16, 0], 0.022));
  kit.add('metal', beamBetween([reach * 0.32, armY - 0.16, 0], [reach * 0.68, armY - 0.04, 0], 0.022));

  // Forged iron hanging hook + 2-link chain down to the lantern suspension ring.
  const hookX = reach - 0.1;
  kit.add('metal', beamBetween([hookX, armY - 0.05, 0], [hookX, armY - 0.15, 0], 0.024));
  kit.add('metal', ring({ inner: 0.018, outer: 0.036, height: 0.016, position: [hookX, armY - 0.17, 0], rotation: [Math.PI / 2, 0, 0], sides: 10 }));
  kit.add('metal', ring({ inner: 0.018, outer: 0.036, height: 0.016, position: [hookX, armY - 0.22, 0], rotation: [Math.PI / 2, Math.PI / 2, 0], sides: 10 }));
  lantern(kit, { x: hookX, top: armY - 0.23, z: 0, size: 0.29, height: 0.44 });
}

/**
 * A Nordic lantern on an ornate wrought-iron wall bracket. The back plate is
 * the object's −z face and the bracket projects toward +z.
 */
export function buildWallLantern(kit, recipe) {
  const height = clamp(recipe.height, 1.8, 3.2);
  kit.add('wood', beveledBox({ width: 0.24, height: 0.44, depth: 0.055, position: [0, height, 0.028], detail: 1, bevelRatio: 0.2 }));
  kit.add('metal', beveledBox({ width: 0.14, height: 0.36, depth: 0.025, position: [0, height, 0.06], detail: 1, bevelRatio: 0.15 }));
  kit.add('metal', beamBetween([0, height + 0.1, 0.06], [0, height + 0.1, 0.54], 0.034));
  kit.add('metal', beamBetween([0, height - 0.16, 0.06], [0, height - 0.02, 0.22], 0.024));
  kit.add('metal', beamBetween([0, height - 0.02, 0.22], [0, height + 0.09, 0.4], 0.024));
  kit.add('metal', beamBetween([0, height + 0.09, 0.46], [0, height - 0.02, 0.46], 0.02));
  lantern(kit, { x: 0, top: height - 0.01, z: 0.46, size: 0.23, height: 0.36 });
}
