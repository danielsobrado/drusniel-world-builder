# Critical-path review, tranche 4 — 2026-12-14

Continuation of [tranche 3](critical-path-review-tranche-3-2026-12-14.md).

Baseline: `e20144cfc922ca4a990ef61986f166fa2f783c82`.
Code and test candidate: `8b220fb819b08efb0f6109a3fc227ca1a68b4bfa`.

## Terrain array feasibility

The installed dependency is pinned to Three 0.187.0. Read the upstream r187 [DataArrayTexture](https://github.com/mrdoob/three.js/blob/r187/src/textures/DataArrayTexture.js), [WebGPUTextureUtils](https://github.com/mrdoob/three.js/blob/r187/src/renderers/webgpu/utils/WebGPUTextureUtils.js), [Textures](https://github.com/mrdoob/three.js/blob/r187/src/renderers/common/Textures.js) and [Renderer](https://github.com/mrdoob/three.js/blob/r187/src/renderers/common/Renderer.js) implementations.

- `addLayerUpdate` deduplicates dirty layers. Marked layer indices are used by the WebGPU backend for source offsets and destination z coordinates; the backend clears the dirty set after upload. An empty set instead triggers a full array upload.
- The backend submits one-layer `queue.writeTexture` calls with the format's bytes per texel and row layout.
- `renderer.initTexture` delegates to the existing texture manager; updates are versioned. Initial allocation, reallocation and placeholder states must not be mistaken for completed partial updates.

The new experimental `TerrainArrayTexture` owner is deliberately **not connected to the gameplay renderer**. It preserves template format, type, color space, filters, wrapping and mask metadata. It validates layer data, admits updates within a byte budget, deduplicates repeated updates and retains dirtiness after an error. Initial allocation and eviction recovery require a full upload. Renderer/device replacement requires a fresh owner; canonical data must repopulate it. Do not bind a candidate texture for terrain publication until the relevant layers are ready.

### Source-level proof and workload sizes

| Format / sample grid | Bytes/layer | Full 5 layers | Two changed layers |
| --- | ---: | ---: | ---: |
| sRGB RGBA8 tile, 64 x 64 | 16,384 | 81,920 | 32,768 |
| Linear RGBA8 padded mask, 66 x 66 | 17,424 | 87,120 | 34,848 |
| R32F height, 65 x 65 | 16,900 | 84,500 | 33,800 |
| Total | 50,708 | 253,540 | 101,416 |

The actual retrieved backend methods were exercised in an isolated JS harness with real upstream descriptor definitions and a mock queue. Two marked layers produced two writes, duplicate marks were ignored, unmarked layers remained unchanged, and the final data matched byte-for-byte, including negative fractional heights. This is a 60% reduction in logical upload bytes in that five-layer fixture versus updating every layer. It is not a GPU transfer or FPS benchmark. For 49 slots the same three arrays occupy 2,484,692 payload bytes (~2.37 MiB) in each CPU/GPU copy, excluding forest-floor, material bake, GPU padding and other textures. Coexisting candidate and fallback resources would add memory. Forest-floor and bake arrays have not been implemented.

## Runtime fixes

- Reflection GPU backpressure is scoped to the current GPU queue. A superseded queue cannot indefinitely block a replacement device, clear its fence or contaminate current latency/error telemetry. Current queue failures still release the fence and are counted. No cadence or quality change.
- Early overdue reflection reservations are skipped when the next capture is not due or land streaming is suspended underwater. Normal capture eligibility remains in the existing owner.
- Cascade preparation compares the existing projection elements against a fixed 16-element buffer rather than constructing a signature array/string per frame. Camera UUID, near/far and projection changes retain their original invalidation semantics. The near/far cascade quality settings remain unchanged.

No new dependencies, GitHub Actions, production instanced terrain path, enabled GPU flags or graphical quality changes. The terrain binding optimization that replaced dynamic texture size with template dimensions was previously reverted after native measurements (see [performance QA](../../guides/qa/perf-qa-2026-12-22.md)); do not repeat it blindly.

## Validation

15 distinct new regression checks passed in isolated JavaScript execution:
- 5 terrain array ownership/admission/recovery checks;
- 4 backend feasibility checks, including the version pin and three array formats;
- 4 reflection GPU queue lifecycle checks;
- 1 cascade projection cache check;
- 1 early reflection reservation check.

The isolated execution uses retrieved source and minimal fixtures rather than an installed Three/Node checkout. The actual upstream upload methods are extracted and tested with mocked GPU writes, not a live WebGPU device. Full repository integration, lint, build and native acceptance remain unrun.

## TODO: CPU integration

```sh
node --test test/terrain-array-texture.test.js test/terrain-array-upload-feasibility.test.js test/reflection-gpu-pressure.test.js test/cascade-projection-cache.test.js test/reflection-capture-schedule.test.js test/auxiliary-pass-admission.test.js
npm run lint
npm test
npm run build
```

## TODO: native acceptance

Follow the [long-run queue](../../queue/long-run-queue-2026-12-25.md), [performance QA](../../guides/qa/perf-qa-2026-12-22.md) and existing water/environment GPU gates. Do not start a browser or timed run without the user's explicit PC availability approval.

Serve the candidate pinned above using the existing snapshot server, or use a clean checkout at the candidate with Vite:

```sh
npm run dev
```

After the app settles on the native NVIDIA WebGPU adapter, invoke this explicit diagnostic in the browser developer console (outside measurement):

```js
const { terrainArrayNativeProbe } = await import('/src/editor/performance/qa/TerrainArrayNativeProbe.js');
await terrainArrayNativeProbe(window.__editor.terrainView.renderer);
```

Require the exact expected GPU texture formats, successful full initialization, byte-for-byte initial, intermediate and final GPU readbacks, unchanged deferred layers and no texture reallocation during partial updates. Record JSON, adapter identity and browser errors. Reject fallback or software adapters. The probe creates small temporary arrays and staging buffers and disposes them; it does not change terrain rendering.

Then compare A/B/A/B on identical settings and the existing deterministic routes for reflection GPU queue deferral, shadow preparation cost, hitch percentiles and visual recovery after underwater exit or camera cuts. In particular check that reflection deadlines still make progress and no stale GPU callbacks interfere with device recovery. No claims of native improvements until measured.

## Next implementation gate

Only after the native readback probe passes:
1. Add forest-floor and baked layer formats, test layer updates and memory limits. Verify texture arrays and their sampler types in the actual TSL shader, including float height reads and sRGB conversion.
2. Build an opt-in far/medium terrain instancing candidate with stable slot-to-layer identity, exact displaced bounds, per-pass visibility, atomic publication and existing slot fallback. Do not reuse the candidate layer until its ownership/token is current.
3. Budget full initialization explicitly during loading; a full allocation may exceed normal gameplay upload allowance. Avoid doubling all resident resources without measured memory accounting.
4. Compare the candidate against the existing terrain batching census, and require matching images, no missing terrain or collisions, no sync pipeline misses and actual submission savings before broadening it to near terrain.
