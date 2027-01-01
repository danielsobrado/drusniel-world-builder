# Map library

Add checked-in map documents to this folder and register loadable JSON entries
in `manifest.json`. The Settings panel discovers them at `/maps/manifest.json`.
Azgaar Full JSON is converted through the normal worker-backed import path, so
standard biome IDs remain canonical and large maps receive the same
deterministic meadow, forest, scrub and rocky detail fields as generated worlds.

Local files and CORS-enabled map URLs can be loaded from the same panel. A named
world-look preset keeps URL maps as references. A locally imported map is
recorded by label only in world saves and browser presets — the world document
already carries the converted terrain, and a full Azgaar export is several
megabytes. **Export JSON** is the one action that inlines the source again, so
the exported settings file stands alone on another machine.

Vite serves this whole folder during development. Production builds emit only
`manifest.json` and the files it reaches, so `.map`, PNG and CSV companions may
remain here for authoring without being deployed. Manifest URLs resolve against
`manifest.json` itself, so plain relative filenames are preferred over
root-absolute paths.

## The land of Ilondar by its lore

The climate, heights and biomes of Ilondar are not Azgaar's own: `npm run map:lore` lays the rules of
`config/map-lore.yaml`, one set for each realm, over the map as Azgaar wrote it (the commit named there as
`source`) and writes the JSON and the `.map` file here. Coasts, towns, borders and the ways of the rivers stay as
drawn. Change a rule there, never a cell here, then run `npm run map:lore`, `npm run export:world-sim` and
`npm run audit:placement`. Add `-- --check` to see whether the files are current.

## Azgaar version warning (2026-12-20)

The checked-in Ilondar export was made with Azgaar Fantasy Map Generator
**v1.138.0**. Azgaar **v1.163.0** reworked climate (winds, currents,
seasons, Köppen classes). Tested on a copy on 2026-12-20: the map loads
in v1.163 with geography, biomes, rivers and burgs unchanged, and this
repo's importer reads the v1.163 export fine — but saving/exporting from
v1.163 rewrites the economy layer (goods distribution/deposits, deals,
treasuries, prosperity). Goods/markets/deals are campaign metadata only
here, so builder behaviour is unaffected; the risk is to the Azgaar-side
data. Adopting v1.163 should be a deliberate migration, not a casual
re-save. Until then, avoid climate-recalculation triggers in newer Azgaar
versions: changing climate settings, moving the map on the globe, editing
the heightmap, or clicking Apply in the Climate Editor — the first
recalculation regenerates temperature, precipitation, rivers and biomes.
