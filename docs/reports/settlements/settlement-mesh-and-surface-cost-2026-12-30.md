# What town meshes and baked surfaces cost

PR 29 of the [house styles and faster towns plan](../../plans/libraries/lab-integration-house-styles-and-towns-2026-12-31.md).
Sizes are final for the code at `f20443a1`. Build times are from a cloud server and only show proportions. Everything that needs a
graphics card is open: items 88 and 89 of the [long-run queue](../../queue/long-run-queue-2027-01-01.md).

| Question of the plan | Answer |
|---|---|
| Megabytes a town | 488 MiB in memory at the median, near and far tiers. On disk 140 MiB compressed as they are, 93 MiB packed and compressed |
| Seconds of bakes in the first and the second town | Open: item 89 |
| Share of arrival spent building meshes | Open: item 89. The work is larger than the plan assumed, see below |

## How it was measured

Node 22 on an Intel Xeon server, one mesh at a time with nothing else running, through the function that the settlement worker uses
(`buildSettlementMeshData`). "Packed" is the record that PR 30 describes, made for real: 16 bits for position, normal, uv and colour, 8 for
shade, welded after rounding. Compression is gzip at its default level, as the derived cache uses.

```bash
node scripts/count-settlement-meshes.mjs                                              # about 1 minute
node scripts/measure-settlement-meshes.mjs --places tmp/settlement-meshes/places.json # about 5 minutes
```

## What the map asks for

| Measure | Value |
|---|---|
| Meshes a town needs | 23 to 72, median 51 |
| Of these, houses | 10 to 54, median 37 |
| Different meshes in the 438 towns | 387, of them 276 houses |
| The same with 62 gates and 543 outposts | 462 |
| New meshes for the 2nd to 10th town of a realm | 0 to 16. One town of Wyrmreach asks for 61, because it is built in another style |

These agree with the plan's own count for the towns. The outposts were not in it.

## What a mesh weighs

| | All 462 | The 276 houses |
|---|---|---|
| Near triangles | 128 to 107,570, median 43,058 | 22,192 to 107,570, median 57,242 |
| In memory, MiB each | Median 7.8, at most 24.0 | Median 12.7, at most 24.0 |
| Welded, nothing rounded | Median 5.8 | Median 10.1 |
| As it is, compressed | Median 2.1 | Median 3.7 |
| Packed | Median 2.7, at most 8.8 | Median 4.7 |
| Packed and compressed | Median 1.4, at most 4.3 | Median 2.4 |
| Bytes a triangle: memory, compressed, packed, both | 134, 38, 50, 25 | 134, 38, 50, 25 |

The plan quoted 15,000 to 48,000 triangles a house, from the guide. Houses are heavier than that today. Of the 276, 35 have no far tier,
because the lighter version was refused, so they are drawn in full at every distance.

| A town, near and far, MiB | Least | Median | Most | Hatleham, 60 meshes |
|---|---|---|---|---|
| In memory | 165 | 488 | 693 | 594 |
| Compressed | 50 | 140 | 203 | 170 |
| Packed | 64 | 183 | 270 | 222 |
| Packed and compressed | 33 | 93 | 135 | 113 |

## What this means for the cache

| Style | Meshes | Compressed, MiB | Packed and compressed, MiB |
|---|---|---|---|
| `granite-slate` | 70 | 169 | 111 |
| `limestone-slate` | 97 | 231 | 153 |
| `granite-slate-steep` | 95 | 232 | 154 |
| `granite-slate-low` | 105 | 206 | 138 |
| `limestone-terracotta-low` | 95 | 206 | 137 |

- **The limit of 448 MiB with 192 MiB for meshes stands.** The plan's rule is every design of the largest style and a quarter to spare. That
  is 154 × 1.25 = 192 MiB, if the records are packed and compressed.
- **Without packing it does not fit.** Compressed as they are, the same rule asks for 290 MiB, more than the whole cache has today (256 MiB).
- **67 of the 462 meshes are over 16 MiB in memory,** the most a record may hold (`derivedCache.records.maxBytes`). The cache checks that
  size again when it unpacks a record, so these cannot be kept until PR 30 packs them. Packed, none is over 9 MiB.
- **Compression is worth keeping after packing:** it halves the packed record. What unpacking costs in the worker is not measured.

## Build time

| On this server | Value |
|---|---|
| A mesh | 2 to 681 ms, median 294 |
| A house | 180 to 681 ms, median 391 |
| All meshes of a town, one worker | 5.7 to 23.3 s, median 16.0 |
| Hatleham | 19.6 s |

On the game's PC it is a third less: a house 127 to 437 ms, median 262; a town 3.8 to 15.7 s, median 10.8; Hatleham 13.3 s (item 89).

The plan reckoned with 0.1 s a mesh and so 6 s for Hatleham, from the guide. A house with a far tier is built twice, which the 0.1 s
may not include.

## What is still open

1. Whether building meshes holds arrival up. Item 89 has the times, not the answer; item 92 can give it.

Answered since: the bakes of a first town take 3.7 to 4.4 s and those of a second 0.7 (item 89), and the eight baked surfaces are 2.76 MB as
files (item 88).
