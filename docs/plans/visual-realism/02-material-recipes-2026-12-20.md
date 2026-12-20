# P1 · Deterministic material recipes

[Execution index](00-start-2026-12-20.md) · 20 December 2026 · Implementation specification · [Next](03-surface-shading-2026-12-20.md)

Keep existing PTL recipes and staged baker intact. Use a pure CPU reference and the same equations in new `scripts/bake-visual-surfaces.mjs`. Run `node scripts/bake-visual-surfaces.mjs --config config/visual-realism.yaml --out tmp/visual-realism/bakes` and repeat with `--check` to regenerate in memory and compare every byte. No Lab checkout needed for these supplemental tiles. Load only through existing residency and manifest handling. No full-size noise stack in the gameplay shader.

For every family use 512² output texels. Linear channel arithmetic uses float64 in the reference. Round once at output. Sample texel centres `u=(i+.5)/512,v=(j+.5)/512`. U follows a board, course, weave or flow. V crosses it. Both repeat at 1. Source the first UTF-8 byte-sorted regular PNG in each named directory of [the local CC0 pack](../../../assets/source-library/noise/README.md), verify 512², decode with the existing image tools, ignore ICC transfer and use red/255 as scalar data. Write relative paths, content hashes and attribution in the manifest. Missing source blocks that recipe, preserves the old asset and fails check. For runtime masks pack perlin/cracks/streak into linear RGB and cache one shared tile.

`N(name,a,b)` is wrapped bilinear red at `(a*u+ru,b*v+rv)`. For each family and name take ru and rv from P0 keyed by purpose name and index 0 and 1. At coordinate x sample around `x*512-.5` with positive modular indices. Let `p=N(perlin,1,1)`, `q=N(super-noise,4,4)`, `f=N(grainy,8,8)`, `g=N(streak,1,8)`, `b=N(vein,2,2)`, `k=N(cracks,2,2)`, `c=N(voronoi,2,2)`, `t=N(turbulence,2,2)`.

```text
fracture = S(.65,.90,k)
pore     = S(.78,.96,f)
vein     = S(.68,.92,b)
band     = .5+.5*cos(2*pi*(8*v+.35*p+.12*t))
ring     = .5+.5*cos(2*pi*(14*v+.8*p+.45*g))
weave    = .5+.25*cos(2*pi*64*u)+.25*cos(2*pi*64*v)
row      = floor(6*v)
a        = fract(4*u+.5*row)
d        = fract(6*v)
joint    = 1-S(.025,.085,min(a,1-a,d,1-d))
```

Six staggered rows make the repeat periodic. On individual stones, boards or tiles set joint=0. Bake separate flat-sheet and modelled-element rows only for cobble and roof. P is repeat length in metres on both axes. D is maximum relief in mm. r,m,a denote dry perceptual roughness, metallic fraction and porosity. h is the raw height function and z is the defect mask. Implicit products mean multiplication.

| Family | P | D | r | m | a | h | z |
|---|---:|---:|---:|---:|---:|---|---|
| limestone | 1 | 8 | .79 | 0 | .72 | .52+.21p+.14band-.23pore-.35fracture | pore |
| granite | 1 | 5 | .67 | 0 | .25 | .49+.22c+.18f-.31fracture | fracture |
| sandstone | 1.5 | 12 | .84 | 0 | .81 | .42+.31band+.15t-.22fracture | 1-band |
| marble | 1 | 1 | .29 | 0 | .12 | .55+.09p-.05vein+.04q | vein |
| cobble | 1.6 | 24 | .73 | 0 | .48 | .72+.13p+.09q-.60joint-.12pore | joint |
| oak | 1 | 3 | .56 | 0 | .43 | .42+.20ring+.18g-.12fracture | 1-ring |
| oldTimber | 1 | 7 | .81 | 0 | .74 | .45+.17ring+.23g-.39fracture | fracture |
| iron | .5 | 1.2 | .41 | 1 | .04 | .53+.17c+.08q-.15pore | pore |
| copper | .5 | .6 | .32 | 1 | .03 | .54+.14g-.09pore | vein |
| leather | .4 | 1.5 | .57 | 0 | .35 | .47+.22c+.16f-.16fracture | fracture |
| fabric | .25 | .7 | .88 | 0 | .64 | .32+.46weave+.08f | 1-weave |
| plaster | 1.5 | 5 | .85 | 0 | .69 | .59+.15p+.10q-.33fracture | fracture |
| ceramic | .5 | .45 | .23 | 0 | .09 | .64+.04p-.09fracture | fracture |
| bone | .4 | 1.2 | .62 | 0 | .40 | .58+.10g-.14pore | pore |
| roof | 1.2 | 9 | .72 | 0 | .55 | .62+.14band+.08q-.43joint | joint |
| soil | 2 | 18 | .91 | 0 | .95 | .31+.43t+.17q-.12pore | 1-t |

Resolve exact semantic family first. Otherwise stone→limestone, wood/timber→oak, metal→iron, cloth→fabric, tile→roof, earth→soil, mortar→plaster. Retain authored scan channels. Unknown slots keep the host. End grain applies when `abs(dot(grainAxis,Ng))>.85`. Replace ring by `.5+.5*cos(2*pi*(12*length(uv-.5)+.2*p))` in the cap's bounded local [0,1] frame. Preserve existing wear geometry and edge attributes for chips, knots and hammer marks.

## Derived channels

```text
H = sat(h)
s = P/512
du = (H[i+1,j]-H[i-1,j])*.001*D/(2*s)
dv = (H[i,j+1]-H[i,j-1])*.001*D/(2*s)
n = normalize((-du,-dv,1))
mean4 = (H[i+1,j]+H[i-1,j]+H[i,j+1]+H[i,j-1])/4
C = sat(3*max(0,mean4-H)+.30*z)
AO = 1-.40*C
gain = clamp(1+.18*(p-.5)+.10*(q-.5)-.12*z,.70,1.20)
R = clamp(r+.09*(f-.5)+.10*C,.045,1)
```

Wrap borders. Calculate normals before quantization. New supplemental maps are two linear RGBA8 planes. A=[nx×.5+.5,ny×.5+.5,H,C], B=[gain/1.25,R,m,AO]. Encode `floor(255*sat(x)+.5)`. Porosity stays in the row. Decode Z from `sqrt(max(0,1-dot(xy,xy)))` then normalize. Respect PTL ARM layout. Never treat a constant alpha placeholder as relief. Expose a hasHeight bit. Use a single height source.

Generate full mips to 1² from the unquantized previous level. Average unit normals then normalize with +Z fallback, average roughness to the fourth power then take fourth root, average other channels linearly. One variant uses 2,796,200 bytes. Store tightly packed mip chains A then B in one .bin per variant with JSON sidecar containing schema, family, variant, width, mipCount, byteLength, P, D, hasHeight, sourceDigests, recipeDigest and payloadDigest. Use existing DDC integrity and atomic publish. On mismatch evict once and fall back. Keep the PTL format unchanged.

Add `test/visual-realism/recipes.test.js` for all rows, sampling at u and u+1, the 6-row stagger, modelled faces, a flat synthetic height ramp, deterministic repeat and cache invalidation after changing one source. A flat normal decodes within .006 Euclidean error after 8-bit packing.
