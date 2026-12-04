# Architecture-aware settlement skyline geometry

Status: implemented on main for grammar-bearing plans. Native acceptance pending.

## Changes

- Generated house grammar is now a pure shared module used by the existing detailed workshop generator and the skyline worker. Seeded roof orientation, hip/shed choices and pitch scale are shared without building full workshop geometry. A comparison against the pre-refactor source over 100 recipes preserved grammar values and the next random value.
- Authored trade and residential variants use low-cost silhouette descriptors based on their workshop roof direction and pitch. Generated timber upper storeys receive a separate timber colour band. Simple chimneys and a chapel bellcote provide recognizable skyline features.
- Fortification proxies use bounded octagonal towers, crenellated wall/keep tops, and a gatehouse with two towers and an unblocked central passage. Tower proportions reuse the workshop's pure tower dimensions. Geometry is still settlement-local and uses the existing worker normals, bounding spheres, district range and publication path.
- No textures, draw groups, new render passes or additional worker requests are introduced. Existing geometry-only plans without architecture grammar retain their previous massing.

## Evidence

Six isolated source-level test groups passed (841 assertions), including the five new committed test groups and comparison against the old grammar for 100 recipes. Eleven source modules/test files passed isolated syntax checks after removing imports/exports. The tests cover gable/hip/shed/steep pitch, finite nondegenerate outward-facing house surfaces, chimney and chapel features, fortification triangle limits and gate passage, and mixed district determinism/index locality.

Run the committed test locally:

```sh
node --test test/settlement-skyline-architecture.test.js
```

Then run the full tests, lint and production build.

## Native acceptance

Use the existing settlement visual laboratory and capture matched near/far camera poses, including large fortified cities, steep-gabled northern houses, sheds, timber houses and chapel skylines. Include camera approach, retreat, rotation and floating-origin rebases. Check roof peaks and gate silhouettes against actual workshop meshes, proxy overlap during publication, district ranges, draw calls, triangles, GPU memory and worker generation cost.

The proxy is deliberately approximate: wings, asymmetric recentring, upper-storey jetties, dormers, curved roof profiles, exact chimney positions and manor tower massing are not fully represented. Timber colour is an artistic approximation. Fortification merlons and tower facets are reduced. Extra triangles compared with the original simple box/gable massing must be measured in large cities; no frame-time improvement is claimed. This is geometric skyline LOD, not a baked texture impostor. The existing district HLOD flag is still opt-in; architecture-aware skyline geometry itself is active for grammar-bearing plans.

No GitHub Actions used.
