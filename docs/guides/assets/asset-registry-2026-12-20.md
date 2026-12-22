# Asset registry

Every GLB in the repository and in the local source library has one record in
`assets/asset-registry.json`: where it came from, who made it, its licence,
whether the repository may hold it, what it costs (triangles, textures, bytes),
its style, the biomes it is drawn in and where it is used.

## Parts

| Part | Role |
|---|---|
| `config/asset-provenance.yaml` | Curated: licence terms and commit policy, source rules (URL, author, licence, style, builder), and the `review` list of committed files awaiting a decision |
| `scripts/build-asset-registry.mjs` | Measures every GLB, follows derived files back to their source, adds usage and biomes, writes the registry and the credits block in `THIRD_PARTY_NOTICES.md` |
| `scripts/lib/asset-registry/` | `glbStats` (geometry, textures, embedded metadata), `lineage` (manifests), `usage` (config rows and code), `provenance` (rules and licences), `credits` |
| `src/editor/assets/registry/AssetRegistry.js` | Queries: `get`, `committable`, `lineage`, `inBiome` |
| `scripts/stage-registered-assets.mjs` | `git add -f` for every committable GLB; lists committed ones the registry refuses |
| `test/asset-registry.test.js` | The contract below |

## Where provenance comes from

A record takes each field from the first of these that has it:

1. its rule in `config/asset-provenance.yaml` (first matching rule wins);
2. what a manifest recorded about it (`sourceAsset` in the extraction, wildlife
   and character manifests);
3. the Sketchfab metadata its exporter embedded (`asset.extras`);
4. its parent: the file it was extracted, prepared or optimised from.

Parents come from the runtime, extraction, wildlife and character manifests,
from an embedded `preparedFrom`/`extractedFrom` inside the repository, and from
the optimiser's naming convention (`public/assets/x` from
`assets/runtime-sources/x`). A link into another project (a donor's own path)
is kept as `upstream`, not followed. Poly Haven scans get their rules from
`scripts/understory-sources.config.mjs` and authors from the Poly Haven lock.

Usage comes from every `scene:` row in `editor.config.yaml` and `config/**`
(with its `tileIds` as Azgaar biome names; no `tileIds` is `any`) and from
`/assets/….glb` literals in `src/`. It flows back from a published file to every
file it was made from.

A file nothing explains is `LicenseRef-Unverified`, which is never committed.

## What goes into git

`*.glb` stays in `.gitignore`. A GLB enters git only through the registry:
`commit` is true when its licence allows the repository to hold it and it is
under 95 MB (GitHub refuses files over 100 MB). Kept out:

- CC BY-NC (keeps a non-commercial restriction out of the repository);
- Sketchfab Standard (the file itself may not be passed on);
- unverified files;
- `medieval_kit.glb` (138 MB): rebuild it with
  `tools/blender/medieval_town_kit/build_kit.py` (about 20 s).

Committed files the registry refuses are held in `review` with the decision
they wait on, so the test names them instead of failing silently.

## Workflow

```powershell
npm run assets:registry          # after adding, rebuilding or removing any GLB
npm run assets:stage             # stage every committable GLB
node --test test/asset-registry.test.js
```

To add a download: place it as `assets/README.md` says, add a rule (or only a
`style`, when the file carries Sketchfab metadata), rebuild the registry, and
commit the GLB, the registry and `THIRD_PARTY_NOTICES.md` together.
`npm run assets:registry:check` fails when either generated file is stale.

A file absent from this machine keeps its previous record, so a partial
checkout never erases what a complete one measured.

## Test contract

- every GLB on disk has a record;
- every committed GLB is committable or held by a `review` entry;
- every licence is known, and only licences that allow it are committable;
- the credits name the source of every committed file that needs attribution;
- every `review` glob still matches a file;
- every parent is registered.
