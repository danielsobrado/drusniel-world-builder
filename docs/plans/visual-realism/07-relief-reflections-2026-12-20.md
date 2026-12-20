# P6 and P7 · Relief and reflected surroundings

[Execution index](00-start-2026-12-20.md) · 20 December 2026 · Implementation specification · [Next](08-optics-vegetation-2026-12-20.md)

## P6 · Adaptive height intersection

Implement as a TSL node inside the host, based on the [Promontis reference](https://github.com/promontis/threejs-pom/blob/main/src/pomMaterial.ts). Keep host PBR packing, weather, local lighting and texture ownership. One receiver has exactly one UV displacement.

| Family | Maximum D in mm | Eligibility |
|---|---:|---|
| cobble, dungeon flags | 24 | Flat sheet with independent height |
| wall stone, brick | 12 | Flat construction surface, no second set of joints on shaped blocks |
| roof | 9 | Stable tiled UV on continuous sheet |
| cave rock | 15 | One dominant stable projection with tangent frame |
| oldTimber, bark | 6 | Directional frame without a seam in the displaced footprint |
| other | 0 | Existing normal or simple parallax |

Use min(source relief,row maximum). Require positive D, height range above 2/255, positive metres per UV unit, front-facing opaque surface, supported derivatives and explicit gradients, normal camera colour pass and desktop or reduced WebGPU. No silhouette, shadow, depth, collision, picking, water, alpha-cutout, distant proxy, full landscape or multi-axis displacement. Repeat-wrapped tiles may cross integer UVs. On WebGL keep the host path.

Let d be eye distance in metres, `F=max(length(dFdx(P)),length(dFdy(P)),1e-6)` metres/pixel, Vt normalized tangent-space surface-to-eye vector, z=Vt.z, D now in metres, M the 2-vector of metres per UV unit. Evaluate gradients before branching.

```text
offset = (Vt.xy/max(z,.20))*D/M
px = D*length(Vt.xy)/(max(z,.20)*F)
guard = S(.12,.25,z)*S(.65,1.5,px)
high = (1-S(2.5,3.5,d))*guard
march = (1-S(7,8,d))*guard
simple = (1-S(18,20,d))*S(.12,.25,z)
normalDetail = 1-S(50,60,d)
```

For finite charts multiply guard and simple by `S(1,2,min(edgeUV/(abs(offset)+2*texelUV)))` using distance to closer boundary per axis, then recompute high and march. Set near layers mix(12,24,1-sat(z)), middle mix(6,12,1-sat(z)). Blend middle to near with high and round half up. Reduced caps at 12. Desktop refines three times, reduced twice. A zero march weight must actually skip the loop via control flow. A shader mix evaluating both paths does not save work.

```text
depth(t) = 1-sat(sampleHeightGrad(uv-t*offset, gx, gy))
if simple == 0 and march == 0 return uv
uvSimple = uv-offset*depth(0)
if march == 0 return mix(uv,uvSimple,simple)
if depth(0) <= 0 then tHit = 0
else
  lo = 0
  hi = 1
  for i = 1 through layers
    t = i/layers
    if t >= depth(t) then hi = t and break
    lo = t
  repeat refinement count
    t = (lo+hi)/2
    if t >= depth(t) then hi = t else lo = t
  tHit = (lo+hi)/2
uvFinal = mix(mix(uv,uvSimple,simple),uv-offset*tHit,march)
```

Cache depth(0). Use legacy simple offset in place of uvSimple where present, remapped to the same top convention. Preserve legacy UVs under off switch. Worst case 1+24+3=28 height taps. The bisection error bound on a bracketed unique crossing is `1/(2*layers*2^refinements)` in depth fraction. Thin structures can be missed before bracketing.

For two-frame paving use both independently offset heights at each step only if a real normalized height exists for both. Freeze existing paving blend weight at undisplaced position, reuse through traversal and final map sampling, cap layers at 10 and refinements at 2 so traversal costs at most 26 height taps. Keep existing AO-based untile weight. Do not treat AO as height. Missing heights retain old shader. For other two-frame cases bake mixed height first or skip POM. Keep gradients those of original laid UV for every tap including normal and ARM. Skip when tangent determinant magnitude <1e-6.

In `test/visual-realism/relief.test.js` test heights 0,.25,1, analytic line, inverted handedness, tiled origin, chart edges, constant-alpha metadata, z near zero, both U directions and mip choice. Sweep d from 0 to 65 m at .05 m intervals and z=.1,.2,.4,.8,1. Require flat-height bound in appendix and no extra bindings in disabled, shadow or fallback passes.

## P7 · Local specular environment

| Receiver | Reflection source in priority order |
|---|---|
| Ocean, river and lake | Existing water owner only |
| Wet outdoor paving | Existing valid selective SSR, then regional prefiltered environment |
| Town and forest | Current regional environment modulated by P4 exposure and canopy |
| Indoor metal, glazed ceramic, waxed timber, polished stone | Valid room capture, archetype map, existing room approximation |
| Matte fabric and unpolished soil | Existing broad response |

Extend InteriorMeshes.litMaterial and RoomSurface. Replace approximate specular. Never add a second scene.environment. In closed rooms fallback to current indoor approximation.

### Reusable library

Use one canonical resolved room per tavern, chapel, noble residence, forge, timber dwelling, stone room and underground hall. Choose first complete asset-valid room sorted by stable room key for each role in frozen P12 fixtures. Fallback underground if subterranean, then timber if >50% surface area is timber, otherwise stone, then existing response.

Bake six linear HDR cube faces at 128² offline with standard geometry, neutral daylight and average fire, room-local +Y up, camera on floor centre at min(1.5 m,.55×height). If occupied select nearest unobstructed .25 m grid centre, tie by x then z. If none exists retain old response. Remove moving actors, particles, UI, sky behind closed walls, self-reflections, exposure, fog and postprocessing. Preserve opening light and opaque materials. Use current HDR loader and prefilter with pinned Three PMREM once per resident handle. Validate orientation with six labelled faces. Store source room ID, local bounds, capture centre, linear mean luminance, schema and geometry, lighting, material and filter digests.

Admit a live capture only for occupied visible room with reflective projected area ≥4096 pixels at 1440p scaled by viewport area/(2560×1440), held for .5 s. On reduced use archetypes only. Release below half that area for 2 s or on eviction. Capture one face per admitted spare frame, then prepare prefilter under P11. Publish complete set atomically. Use a single static scene revision and average fire across faces. Invalidate on structural edits or changed emitter layout, never flicker, clock tick or camera rotation. If no bounded prefilter is available, retain archetype. At most one staging cube and one occupied cube on desktop. A 128² RGBA16F raw cube without mips is 786,432 bytes. Count actual PMREM and temporary buffers separately.

### Projection

Transform world point P, reflected direction R=reflect(-V,N) and capture origin C into same orthonormal room-local frame. Bounds are resolved local box expanded .02 m. Use [r187 box projection](https://github.com/mrdoob/three.js/blob/r187/src/nodes/functions/material/getParallaxCorrectNormal.js) only for centred boxes. For offset probes implement this slab oracle.

```text
tNear = -infinity
tFar = +infinity
for each axis
  if abs(R[i]) < 1e-6
    reject if P[i] outside [min[i],max[i]]
    otherwise continue
  a = (min[i]-P[i])/R[i]
  b = (max[i]-P[i])/R[i]
  tNear = max(tNear,min(a,b))
  tFar  = min(tFar,max(a,b))
reject when tFar < max(0,tNear), or P outside the room for local reflection
direction = normalize(P+tFar*R-C)
```

For shared archetype remap normalized room position to source bounds and scale ray by sourceExtent/roomExtent before normalization. Fall back to R for zero-length projected vectors. Multiply roughness-filtered PMREM by `clamp(Y(localAverageLight)/max(.001,Y(bakeAverageLight)),.25,2)`. Measure both as mean unexposed direct plus ambient at floor centre and four quarter points at capture height. Smooth ratio with time constant .35 s. Missing averages keep existing response.

For an open portal use `w=visibleApertureFraction*(1-S(.1,1.5,distanceToPortal))`, where fraction is proportion of a 3×3 centre-sampled aperture grid unoccluded along receiver-to-sample segments. Suppress w on closed doors or if the reflected ray's first outward hit falls outside the aperture. Blend local and adjoining radiance with w then apply Fresnel once. SSR replaces only its trusted share via mix(env,ssr,confidence). Use host confidence and zero on invalid hit, edge, depth mismatch or disocclusion. No new viewport reads.

`test/visual-realism/reflections.test.js` covers axial, parallel and rotated rays, off-centre capture, doorway behind a solid, boundary, max resident maps, stale sixth face, GPU loss and 10 unload cycles. Require zero sky contribution in sealed rooms, no leak and no adjacent map before complete publication.
