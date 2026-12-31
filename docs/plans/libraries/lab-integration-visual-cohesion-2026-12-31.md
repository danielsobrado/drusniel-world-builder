# Visual cohesion across Houses, Valleys and World Builder

[Integration plan](lab-integration-plan-2026-12-31.md) · [Gauntlet loop and critic prompts](lab-integration-visual-gauntlet-2026-12-30.md) · [Project status](../../status.md)

**The first scene is a walk from a meadow to a lit workshop.** At a distance the workshop needs a readable roof and
a break in the trees where the road enters town. At the wall the grass should thin into worn soil. From the street,
a side step should show depth behind the leading. At the door the real room should agree with the light outside.
If one of those changes fails, we need to know which one and in which region.

Keep **Realistic** and **Drusniel** selectable on the same world. Treat grass performance, crowns, focus and editor
appearance as independent decisions. A player can prefer the current houses and still benefit from better trees.
A shared default must win on appearance and speed. The [comparison protocol](lab-integration-visual-gauntlet-2026-12-30.md) defines a win.

## 32 · Establish the control and the regional contract

Audit snapshot on 30 December 2026, World Builder `3c03e95`. The [game settings](../../../config/labs.yaml) use
library houses, baked town surfaces, rock packs and Valleys variants on terrain ID 6. The current visual control
keeps all of that. The older generator comparisons in [queue](../../queue/long-run-queue-2026-12-31.md) items
93, 95 and 97 answer different questions. Capture them separately. If a failed check changes the control, freeze it again.

| Owner | Reusable output | Where it meets the game |
|---|---|---|
| Houses | Building recipes, silhouettes, trim, openings, relief tags and room references | [House adapter](../../../src/labs/houses.js), settlement mesh workers and prototype pool |
| Valleys | Species, growth, foliage masses, sprigs, blade and understory profiles | [Offline tree bake](../../../scripts/lib/valleys-trees.mjs), meadow and ground-detail pipelines |
| Textures | Neutral albedo, normals, roughness and packed wear masks | Existing surface bake and game PBR materials |
| World Builder | Placement, style selection, light, weather, WSC ground, wind, visibility, LOD, caches and UI | Existing renderer, post graph and editor. No Lab stage, second weather clock or extra scene loop |

The [Houses pin](https://github.com/danielsobrado/drusniel-procedural-houses/tree/d621c0393f4d235e8d599d82f10006b98e09436c) already contains the interior mapping
source and mesh relief field. The [newer Grove and UI reference](https://github.com/danielsobrado/drusniel-procedural-houses/tree/554f0cbd1d41bf4d86f8103d0b428f8347496006)
includes changes outside the pinned library. A package bump alone would leave out the standalone scene and CSS.
Review any required generator changes independently against all exported house recipes before moving a pin.

### One mapping and two finishes

Use [visual identity](../../../config/visual-identity.yaml) for realm and local culture, [region peoples](../../../config/region-peoples.yaml)
for settlement setting, and the [look bible](../../guides/world/look-bible-2026-12-02.md) for biome colour and haze.
The [House configuration](https://github.com/danielsobrado/drusniel-procedural-houses/blob/d621c0393f4d235e8d599d82f10006b98e09436c/config/lab.yaml) has **nine named
realms and one village palette**. Grukmar's two building kits share a realm. Preserve both.

| Realm or control | Palette | Scene to judge at the combined milestone | What must survive |
|---|---|---|---|
| Lumeshire | `sun` | Meadow, cottage and shop at dusk | Golden grass tips, quiet plaster, legible trades |
| Zuraldi | `cider` | Sloping lane and landing | Worn paving, exposed shrubs, warm roofs |
| Stonehold | `forge` | Granite gate and skylit hold | Dressed stone, sparse planting, daylight at depth |
| Contia | `gilt` | Tall street backlit at noon | Upright masonry, readable trim, no loss of regional dressing |
| Frostgard | `torch` | Snow line, firs and log inn | Conifer tiers, cold shade, restrained amber windows |
| Elenoria | `leaf` | Canopy walk into a grown house | Overlapping crowns, light shafts and traversable openings |
| Grukmar | `bog` | Wet bank, piled dwelling and fort | Separate goblin and orc profiles, damp feet and hanging growth |
| Umbra'kor | `nightshade` | Surface gate into a cavern | Fungi, basalt and local light. No surface meadow in the cave |
| Wyrmreach | `cinder` | Storm coast and dark rock | Sparse wind-shaped growth, readable silhouettes in spray |
| Generic village fixture | `hearth` | Same unassigned house on two soils | Stable fallback, local earth and light. Unknown custom realms retain their own overrides |

1. **Proposed configuration.** Add a validated finish choice to the existing settings and a versioned YAML mapping
   of realm to palette in World Builder. Export a small data table from the pinned Houses configuration for reuse in
   Valleys previews. Validate keys and colour space against the source on regeneration. Avoid a runtime dependency
   between the two Labs. The table carries plaster, timber, stone, roof, grass, flowers, woods and air.
2. **Resolve once.** Retain the game's seven architectural styles and their dressings. Resolve the finish and regional
   accents per placement. Use biome ramps for living plants and soil, climate and exposure for suitability, and existing
   border weights for transitions. Convert sRGB inputs to linear once. Use the air swatch to bias the common horizon
   and complementary sky fill within the existing grade. Keep a single haze for roofs, impostors, water and terrain.
   Preserve authored accents, wetness and snow. Valleys can preview realistic, painted, storybook and grim with this table.
3. **Keep settings independent.** Realistic reproduces the frozen control. Drusniel selects accepted finish features.
   Preserve explicit user choices and saves. Expose separate QA overrides for each experiment. Keep post focus and UI
   out of both presets. Respect the project's candidate-on policy and existing measured exclusions.
4. **Preserve reuse.** Reuse geometry for colour changes. Pass palette indices through existing instance data where
   possible. Key derived data only by inputs affecting its bytes. Version the record for new attributes. Test cold
   generation, cache reload, region crossing, finish A→B→A, eviction and device restore. Check no new per-house
   materials, persistent duplicate buffers or shader compilation on the walk.

## 33 · Keep the workmanship at street distance

[HouseMesh.ts](https://github.com/danielsobrado/drusniel-procedural-houses/blob/d621c0393f4d235e8d599d82f10006b98e09436c/src/library/HouseMesh.ts) can identify tile and log relief.
`partOf` currently keeps position, normal, UV, optional colour and baked AO. `partsOf` then merges by slot and
attribute names. Once merged, different relief treatments cannot reliably be recovered from a roof or wood slot.

- Count actual tags on `street` and `middle` across `npm run export:house-style-recipes`. If absent in a tier,
  emit them at generation. Carry a compact neutral/tiles/logs selector through packing, transfer, cache and joining.
  Fill missing values with neutral before merging. Test a mixed wood part containing both log and flat trim.
  Preserve the existing instancing layout and check draw counts on both backends.
- Spend geometry on irregular eave outlines, ridge ends, carved beams, worn corners, gables, flower boxes and
  occupation details readable in silhouette. Derive them from the design, trade, exposure and stable seed. Keep
  clearance at doors, shutters, signs and steps. Never instantiate every roof tile as a scene object.
- Compare silhouette-only detail against it plus baked tile/log relief. Align UVs with courses and grain, filter
  relief with mip distance and match the mean colour across tiers. Apply modest variation per material family and
  cool recesses through [townGrade](../../../src/render/materials/townGrade.js). Avoid multiplying cavity shade twice.
  Use [existing coatings](../../guides/rendering/surface-coatings-2026-12-23.md) for dirt, moss, rain and snow.
- Check sloping roofs in grazing light, a wet street and snow. Compare recipes, entrances, bounds, collision,
  near/far colour, bytes and batch count. Keep `street → middle` as the control through the 70–84 m transition.

## 34 · Give closed windows depth and keep the real room authoritative

1. Freeze [townGlass](../../../src/render/materials/townGlass.js) as the control. It already reflects sky and
   gives panes an uneven night glow. Compare it with [House ray-box mapping](https://github.com/danielsobrado/drusniel-procedural-houses/blob/d621c0393f4d235e8d599d82f10006b98e09436c/src/kernel/materials/interiorMapping.js)
   only on eligible closed panes. Exclude horizontal well and fountain faces, frames, door panels and open portals.
2. Use stable opening-local coordinates and a room type selected from building use and seed. Transform the view ray
   into the pane frame, intersect the back and side planes, choose the nearest forward hit and sample a padded
   shared atlas. Test grazing angles, mirrored facades, origin rebases and adjacent panes of one opening.
   Preserve leading, sky reflection, occupancy and dusk. At tiny projected sizes fade to the existing cheap glow.
3. Share a draw with the existing glass. Measure fragment time and atlas memory even if draws are unchanged.
   Verify the cheap path actually skips atlas work. No room mesh or point light per distant window.
4. In a separate comparison use the [interior programme](../interior-hybrid-gi/README.md) for baked room bounce,
   directional daylight, shafts and exposure. Match lamp schedules. Respect `SettlementSite.cullInteriors` and
   doorway readiness. A closed pane can remain opaque while the door opens. Never draw a false room over a real
   opening. Walk ten doors both ways at dusk and revisit at noon. Reject seams, leaks, double glow or a blank frame.

## 35 · Connect walls, plants and paths

**31 December:** shrubs, climbing vines and flowers are in and on, planted by [spawn rules](../../guides/settlements/town-plants-2026-12-31.md).
The apron, damp and moss across wall feet are open.

Start at [townGroundContact](../../../src/render/materials/townGroundContact.js). Extend the existing World Surface
Context foundation mask and worn apron into the path tread. Sample local soil and shade once. Blend stone feet and
soil with shared damp and moss coverage. Check the WSC edge on a slope.

Then add pinnate shrubs, irregular clumps, flowers and climbing vines through Valleys profiles. Sample deterministic
anchors along sheltered wall runs. Exclude entrances, path centres, steps, gameplay sight lines and unsuitable
substrates. Attach climbers to valid supports. Thin growth with exposure, snow and traffic. Reuse
[ground-detail visibility](../../guides/vegetation/ground-detail-drawing-2026-12-25.md) and run
`npm run bake:detail-levels` after geometry changes. Check the bare-ground control before adding planting.

## 36 · Grass performance and appearance

**31 December:** the House meadow's tips, glow and calmer normals are in and on (`grass.lab`), queue item 104. G1, G2 and G4 are open.

The [House meadow](https://github.com/danielsobrado/drusniel-procedural-houses/blob/554f0cbd1d41bf4d86f8103d0b428f8347496006/src/engine/Grass.ts) uses 20/7/3 blades per tuft with 3/2/1 segments.
Those numbers describe the reference. Copying the closest tuft across open country could increase both overdraw
and vertex work. Keep the game's meadow renderer, profile pool, wind, trampling, growth, snow and floating origin.

| Comparison | Change one thing | Hold fixed |
|---|---|---|
| G1 | Group 1, 4, 8 or 16 blades per instance using queue item 47 | Blade count, projected coverage, silhouette and segment budget |
| G2 | Reduce segments by projected size on the best viable grouping | Grouping, ground density and wind |
| G3 | Curved tips and warm backlit transmission on the same geometry | Sun, exposure, species profile and shadows |
| G4 | Complementary near/mid fades and distant card transition | Placement IDs, total coverage, lighting and gust phase |

Rebuild the comparisons on the frozen SHA. Item 47's historical arms also capped detail, so repeat with the cap
removed. Check 0–6 m, 12–30 m, the 50 m handoff and slopes. Preserve rooted blades, individual phase variation
and the player fold. Reject bald bands, sparkling tips and missing grass after camera cuts. Require the existing
**20% meadow GPU saving** for carpet replacement plus the whole-frame and visual checks. A visual-only win
belongs in the optional finish if it stays within budget.

## 37 · Compare the House grove with Valleys crowns

The [standalone grove](https://github.com/danielsobrado/drusniel-procedural-houses/blob/554f0cbd1d41bf4d86f8103d0b428f8347496006/src/engine/Groves.ts) groups 720 sprig quads into six overlapping boughs
and uses four atlas cells, soft outward normals and coherent motion. [Valleys foliage](https://github.com/danielsobrado/drusniel-procedural-valleys/blob/d13698fce3bbcbef838fba404b19616e59214e98/src/trees/foliageMesh.ts)
already builds masses from each species and bakes canopy light. The [game bake](../../../scripts/lib/valleys-trees.mjs)
retains normals but uses the game's canopy light, tint and wind. Compare the contributions separately with focus off.

- **C1, shape.** Retain Valleys skeletons, seeds, rotation and bounds. Try the grove's grouped silhouette on broadleaf
  trees versus current masses. Preserve conifer tiers, tropical sprays, hanging wetland foliage and bare snags.
- **C2, leaf edges.** Hold shape fixed. Compare sprig coverage and alpha-preserving mips, then filtering. Test
  alpha-to-coverage only on a multisampled target. Keep alpha testing as the fallback. Count shaded pixels and
  shadow work as well as triangles. Check backlit pans for crawling edges and repeated silhouettes.
- **C3, light.** Bake a bough-normal bias into the existing normal stream. Compare against unmodified normals.
  Avoid applying a second dome bias or canopy darkening. Keep runtime V04 off. Its previous GPU p50 regression
  was 0.8 ms ([status](../../status.md)). Test gust coherence separately using the existing wind field.
- **C4, distance.** Match crown area, mean luminance, hue and wind at mesh/card transitions. Compare a softer
  woodland grade on existing impostors with the current distance look. Keep actual gaps and landmarks visible.
  Never add a second tree line over playable terrain.

Keep the [current bake cap](../../../config/valleys-trees.yaml) of 6,500 triangles per grown tree. Follow the
[Valleys rebuild sequence](lab-integration-valleys-2026-12-30.md) including impostors and production validation.
Expand one biome at a time under PR 21. Keep authored trees wherever they win.

## 38 · Make distance pay for detail

Compare current instancing with projected LOD alone, then with incremental hierarchical proxies. Use the existing
settlement visibility and World Partition ownership. For perspective cameras project the measured geometric
deviation in metres as `errorPx = deviation * physicalHeight / (2 * depth * tan(verticalFov / 2))`, with FOV in
radians and positive view depth in metres. For orthographic views use pixels per world unit. Retain detail when
the bounds intersect the near plane. Calibrate thresholds against silhouettes, use hysteresis and test reversals.

Merge compatible closed buildings by visible cell. Keep roof pitches, chimneys, negative space, night occupancy
and weather. Publish only complete replacements, release the superseded draws and shadows together and remove
any visited or edited house before showing it separately. Bound preparation and uploads per frame, cancel stale
work and fall back to the existing tier on a cache miss. Never stack two proxy owners.

The [Lab's 40-house check](https://github.com/danielsobrado/drusniel-procedural-houses/blob/76ce67ae92a0898032763593684da4b9e465a064/docs/House-Character-Visual-QA.md) at 400 m reports
1,072,328 → 204,544 triangles and 30 → 1 building colour draws. It also added 4,442,624 bytes and measured
40.5 ms versus 0.9 ms in one synchronous build. These figures exclude scenery and shadows. Reproduce the
fixture for diagnosis, then time actual town approaches, the worst merge, turnarounds, visits and returns.
Reject a draw reduction that increases frame stalls or retained memory beyond budget.

## 39 · Separate depth of field from distant detail

Use [CinematicDofNode](../../../src/render/postprocessing/nodes/CinematicDofNode.js) in the existing post graph.
Compare four combinations on exactly the same route. Keep the active user preset as a separate reference if needed.

| | Current distance detail | Reduced distance detail from 37/38 |
|---|---|---|
| Focus off | D0, sharp control | D2, reveals the actual LOD cost and defects |
| Mild far blur | D1, isolates blur cost | D3, measures total cost and readability |

D1−D0 and D3−D2 isolate the cost of blur. D2−D0 measures the saving without it. Compare D3 against D0 **and D2**.
If D2 wins alone, bank the saving. DoF can stay an optional storybook or photo preference. Reject D3 if D2 reveals
missing geometry, gaps or broken transitions that blur conceals. Keep interaction targets, signs, nearby enemies and HUD
sharp, test pans, focus changes and door crossings. Check target allocation on resize and disable. Never claim a
speedup for blur from the saving made by LOD.

## 40 · Judge the editor separately

Use the [House dock and button states](https://github.com/danielsobrado/drusniel-procedural-houses/blob/279fb450dfb8b2210ff0427d7c2660e4ace450f7/src/styles/tome.css) as the visual reference. Compare the
current [editor chrome](../../../src/editor/ui/NaturalGladeChrome.css) with a restrained carved-wood dock,
ash-blue selection, fine metal separators and clear icon silhouettes. First change tokens and states only. Then
try a shared sprite sheet and scalable frame edges. Keep the current action mapping and native controls. Use
`config/editor-natural-ui.yaml`, `npm run generate:natural-ui` and `npm run check:natural-ui` for action changes.
Scope the trial to the editor so shared HUD tokens cannot silently restyle combat.

Test the build toolbar, wall context actions, finish chooser and an open dropdown on bright snow, dark caves and
a busy village. Check keyboard focus, disabled/selected distinctions without colour, pointer, touch, narrow layout,
zoom, localisation, tooltip clipping and Escape. Compare task mistakes, time to selection, covered view area, paint
and input latency. Keep the existing UI if decoration obscures a tool or the view. Judge UI over the same frozen
frame, then test live input. World comparisons have UI hidden. Never add editor art to gameplay startup.
