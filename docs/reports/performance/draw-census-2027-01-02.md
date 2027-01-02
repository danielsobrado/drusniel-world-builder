# Draw census in a town · 2 January 2027

Which materials cost the processor most to send, and what merging their draws could save. Made with the
[draw census](../../guides/qa/draw-census-2027-01-02.md) on `a8c7d345`. No draw was merged.

**Short answer:** no merge reaches 1 ms alone. The fronts of near houses come first, at most about 0.9 ms of the 6.3 ms the RTX 4080 spends
on sending draws in Hatleham. Together with the districts of the distant town, which the same technique would merge, it is at most about 1.2 ms.

## What is measured and what is estimated

- **Measured here:** how many draws, of what, and which of them share a material, its textures and a pipeline. The game ran `settlement-approach --burg 21`, 1280 x 720,
  with a WebGPU device that draws nothing, in the order clean, counted, counted, clean. All settled, none had browser errors.
- **Measured here, but only good as shares:** times. This machine is slower than the PC, and its times lack the browser's cost of passing commands on.
- **Estimated:** milliseconds on the RTX 4080. They are the share here times the 6.3 ms measured there on 31 December
  ([frame architecture](frame-architecture-2026-12-31.md)). [Queue item 123](../../queue/long-run-queue-2027-01-02.md) measures them.

## Draws

The median frame sends 386 and 388 draws in the clean runs, against 414 on 31 December, and three refreshes every one in full.
About 337 are in the main picture, 42 in shadow maps and small targets, the rest in post-processing.

| What one change could merge | Draws | After | Share of draw time, two runs | At most on the RTX 4080 |
|---|---:|---:|---:|---:|
| Fronts of near houses (doors, door frames, ironwork) | 83 | 6 | 14.4%, 14.1% | 0.9 ms |
| Distant forest and rock | 56 | 2 | 7.5%, 7.1% | 0.5 ms |
| Distant town districts | 40 | 1 | 4.5%, 4.0% | 0.3 ms |
| Grass | 15 | 2 | 3.5%, 3.9% | 0.2 ms |
| Distant regions | 13 | 1 | 1.8%, 1.7% | 0.1 ms |
| Everything that shares material and textures | | | 37.8%, 37.9% | 2.4 ms |

"At most" counts a removed draw as free. Merged draws keep one command for each geometry, which leaves about nine tenths of it here; on the PC commands cost more.

A single counted run in a larger town, burg 18, sends 438 draws in the median frame. The fronts lead there too: 77 draws and 10.1%, then the distant districts with 59 draws and 4.9%.

The shaders are not what keeps these apart. Each group already has one material, one set of textures and one pipeline; only the geometry differs.
Terrain and trees together cost more than the fronts, 19%, but most of their draws bind textures of their own.

## First merge, if any

1. **House fronts.** `InteriorMeshes` makes one mesh for each material, 256 m cell and part of a town: five materials, 14 meshes each. They never move and
   share the town's frame, so one mesh a material with a list of ranges, as `SettlementDrawGroup` already draws houses, would do.
2. **Distant districts** with the same code: `SettlementSkyline` already holds the whole town as one mesh, and draws its districts one by one as soon as one of them is near.
3. **Distant forest and rock** last: each cell has a position of its own, which would have to move into a table.

The first alone stays just under the plan's limit of 1 ms (G3a), the first two together just over it. Confirm with item 123 before building.

## Slow frames

In the slowest 5% of frames the steady draws cost 14 to 17 ms and draws sent for the first time 17 to 23 ms (times of this machine), nearly all of them new house
variants coming into the street. Merging would not change that. It was seen only without a graphics card, where pipelines are ready at once, so check "first use" in item 123.
