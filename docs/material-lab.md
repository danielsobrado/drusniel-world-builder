# Material Lab

Open **View → Visual Lab** for a full-size rock preview, or open **Environment → Surface → Edit Graph** to edit an existing biome or area graph. Choose **Load basalt demo** to start with a color texture feeding a tint and a data texture feeding roughness. The wetness control blends to the glossy end of that roughness graph.

- Drag between matching ports, or pick a source from an input's menu. **Parameters** shows the editable values from the same draft.
- Switch between the rock and sphere under Studio, Sun, or Night light. **Compare baseline** shows the original rock material under the same light and wetness.
- Import a PNG, JPEG, or WebP as a color or data map. Color samples use sRGB. Data samples read an individual channel as a linear value. The first texture nodes use local X/Z projection with repeat tiling.
- A lab graph can sample up to four textures. Imported images belong to the open session. Texture-free graphs can preview in the world and apply to the selected biome or area with one undo entry. Textured graphs run in the lab fixture.

The rock fixture uses the production rock material factory and graph operations with its own scene and wetness input. The preview inherits the game's graphics backend and tone mapping. Parameter edits and compatible image swaps update the preview material's bindings. Changed connections compile a candidate material and keep the previous preview visible when validation fails.

With the dev server running, `npm run qa:look -- --material-lab --url http://localhost:5173 --out tmp/material-lab-qa` captures dry basalt, wet basalt, and the wet baseline through the existing visual QA harness. The run checks the WebGPU backend, shader compilation, and whether the fixture responds to wetness and baseline comparison.
