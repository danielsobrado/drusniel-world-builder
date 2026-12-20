# P2 · Surface evaluation and repetition control

[Execution index](00-start-2026-12-20.md) · 20 December 2026 · Implementation specification · [Next](04-weathering-2026-12-20.md)

## Build once

Register stable row ID, plane handles, orientation, metres per UV unit, matching family, edge weights and a height-valid bit. Use shared uniforms and existing batches. Variant selection happens at draw preparation. Preserve all old inputs until both planes and the compiled variant are ready. Without a stable frame retain existing built elements. For isotropic terrain inherit the current terrain frame. Bake new large-scale transfer into existing material layers. Keep family graphs out of the terrain megashader. Never re-add a stripped rock tangent stream. Use baked projections for rocks near the vertex-buffer limit.

1. Resolve semantic coordinates and unmodified geometric normal. Evaluate coverage and gradients unconditionally before branching.
2. Use canonical XZ for horizontal macro pigment, stable wall-run coordinates on vertical faces. Sample periodic world noise in 24 m and 7 m frames. `macro=1+.14*(n24-.5)+.07*(n7-.5)`. Samples in [0,1], default .5. For baked macro set macro=1.
3. Select structural frame(s) below. Run P6 before reading correlated channels. Keep coverage, geometric joints, snow exposure and projected decals fixed to physical coordinates.
4. Calculate linear albedo `clamp(hostAlbedo*macro*mix(1,gain,w),0,1)`. For textured hosts w=.28, untextured w=1. Use `clamp(hostR+w*(R-row.r),.045,1)` for authored roughness, otherwise R. Preserve authored metalness. For coincident cavities use min(hostAO,AO), applied once to indirect diffuse.
5. Compose normals, P3 permanent wear, contact and existing coats. Pass to P4 diffuse and P7/P8 specular. P5 acts on scene-linear radiance once. Keep current exposure and output transform.

## Sampling domains

`rho=max(length(dFdx(uv)),length(dFdy(uv)),1e-8)` in cycles per pixel. Use unwrapped coordinates. For width N, `lod=clamp(log2(N*rho),0,log2(N))`. GPU uses explicit gradients when anisotropic filtering is available. Set F to the maximum length of the two position derivatives in metres per pixel. Detail weight for period P is `1-S(.25,.5,F/P)`. Structural repeats use P1. Fine detail uses the same plane A normal at 8× frequency only on untextured stone, wood and soil with slope weight `.18*(1-S(.25,.5,8*F/P))*(1-S(3,7,distanceM))`. Subpixel detail contributes roughness. No extra sample in the far variant.

For timber, tile courses, woven cloth and brick keep authored direction. Never randomize triangles. [Paving](../../../src/editor/world/settlements/paving/pavingUntiling.js) retains its two-copy implementation, frequency, frame sequence and correlated maps. Do not layer another anti-tiler on it.

For isotropic granite, limestone, plaster, marble and soil use this two-copy approximation during patch baking. Apply to a continuous physical domain including a one-texel neighbor gutter. Never bake across unrelated material IDs.

```text
x = 8*clamp(n24*.7+n7*.3,0,1)
a = floor(x)
b = a+1
offset(j) = fract((.754877666*j,.569840296*j))
uv0 = uv+offset(a)
uv1 = uv+offset(b)
s = S(0,1,fract(x))
weight = sat(s + .55*(H1-H0)*4*s*(1-s))
```

Read all channels with their corresponding offset and the same base gradients. Mix scalars with weight and use `normalize(mix(n0,n1,weight))` for the alternatives. At integer x the second frame becomes the first. For modelled blocks use one offset per semantic block for isotropic materials. For a repeating bake ensure both macro noise frames wrap over the complete domain or leave them to the world layer.

For a new cliff without UVs, use orthogonal projection during baking. For each of X,Y,Z choose N as the signed basis axis towards Ng, T as +Z,+X,+X respectively, B=cross(N,T). Project `(dot(Pw,T),dot(Pw,B))/P`. Use `wi=abs(Ng[i])^4 / sum(abs(Ng)^4)`. Convert each tangent normal to its T,B,N basis. Blend its perturbation relative to N into Ng and normalize. Flat inputs equal Ng. Never perform three POM marches.

## Normal composition and stability

For base/detail in the same tangent frame use `t=nBase+(0,0,1)`, `u=nDetail*(-1,-1,1)`, `n=normalize(t*dot(t,u)/max(t.z,1e-5)-u)`. Attenuate detail first by normalizing (w×xy,z). Transform to host space once. Use [filterSpecularRoughness](../../../src/render/materials/specularAntialiasing.js) on sampled tangent normal before any derivative-based normal transform. Its current variance is `min(.12,.15*(dot(dx,dx)+dot(dy,dy)))` and result `min(1,r^4+variance)^.25`. Apply once. Keep derivatives outside divergent loops.

For screen height h pixels modulate detail by S(24,48,h). Preserve scene LOD thresholds. In HLOD keep average linear albedo and mean fourth-power roughness from the dry bake. Never bake a transient snowy frame permanently.

In `test/visual-realism/surface.test.js` test heightBlend endpoints, directional arrow texture, negative coordinate seams, neutral detail identity, three flat chart normals, zero footprint, mip limits and fallback. Require dot ≥.9999 for float reference normals, linear error ≤2/255 after packing, no nonfinite values and identical keys across a rebase. Generate actual WebGPU and WebGL shaders for both town paths and a terrain receiver. Far variants have no POM loop or detail binding.
