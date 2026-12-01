# Material Lab

Open **View → Visual Lab** for a full-size preview, or open **Environment → Surface → Edit Graph** to edit an existing biome or area graph. Choose **Load basalt demo** or pick a shader from the **Presets** menu to start with CC0 PBR textures, normal maps, triplanar projection, and noise masks.

## Workspace Modes

- **Graph**: Drag between matching typed ports (`float`, `color`, `normal`), or pick a source from an input's menu. Includes math (`Add`, `Subtract`, `Multiply`, `Divide`, `Power`, `Clamp`, `Invert`, `Ramp`, `Mix`), color (`Tint`, `Mix colors`, `Saturation`, `Contrast`), environment (`Height`, `Slope`, `Snow`, `Moss`, `Wetness`), and texture (`Texture color`, `Texture channel`, `Normal map`) nodes. Validation errors highlight the affected node inline.
- **Parameters**: Compact slider, color, and texture controls generated from the same draft graph without exposing shader wiring.
- **CC0 Assets**: Browse and search the built-in CC0 texture library (Rock & Stone, Masonry & Roads, Wood & Bark, Ground & Snow, and packed CC0 Noise masks from `assets/source-library/noise/`), or batch-import local PNG, JPEG, or WebP maps with automatic map-type detection (`albedo`, `orm`, `normal`, `height`).
- **Experiments**: Capture named snapshots (with preview thumbnails, lighting, wetness, and compile stats) to A/B compare variations or restore an earlier draft.
- **Developer**: Inspect live shader compilation metrics, estimated GPU texture memory, compiled TSL register instructions, channel debug views (`Final PBR`, `Base Color`, `Roughness`, `Normals`), and export/import shader graphs as JSON.

## Preview & World Integration

- Switch between **Rock**, **Sphere**, and **Terrain patch** under Studio, Sun, or Night lighting. Drag on the preview canvas to orbit; double-click to reset the camera.
- **Compare baseline** shows the game's original material under the same light and wetness.
- Texture nodes support **Planar XZ** and **Triplanar** mapping, repeat tiling (`0.1–32`), channel selection (`R/G/B/A`), and normal strength (`0–3`).
- A lab graph can sample up to four textures. Parameter edits, compatible image swaps, normal strength tweaks, and debug-view switches update uniforms/bindings without recompiling the shader. Changed connections compile a candidate material asynchronously and keep the previous valid preview visible if validation fails.
- Texture-free graphs (using `color` and `roughness` outputs) can preview live in the WebGPU world viewport and apply to the selected biome or area with one undo entry.

## QA Harness

With the dev server running, `npm run qa:look -- --material-lab --url http://localhost:5173 --out tmp/material-lab-qa` captures dry basalt, wet basalt, and the wet baseline through the existing visual QA harness. The run checks the WebGPU backend, shader compilation, and whether the fixture responds to wetness and baseline comparison.
