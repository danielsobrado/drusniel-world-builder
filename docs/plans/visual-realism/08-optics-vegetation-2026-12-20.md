# P8 and P9 · Surface optics and vegetation

[Execution index](00-start-2026-12-20.md) · 20 December 2026 · Implementation specification · [Next](09-effects-2026-12-20.md)

## P8 · Selective response

Route by semantic metadata. Use ordinary standard node materials for opaque generic outdoor receivers. Keep room and location custom lighting in its current space. Use MeshPhysicalNodeMaterial only in a specialized prepared batch with matching maps and tangents. No per-object shader, viewport copy, additional scene transmission pass or material promotion by name.

For the manual path V and L point to viewer and source. H=normalize(V+L) with N fallback. Define nv=max(.001,dot(N,V)), nl=sat(dot(N,L)), nh=sat(dot(N,H)), vh=sat(dot(V,H)). Skip direct contribution for nl=0. For perceptual r in [.045,1] and metallic m use the following equations.

```text
alpha = r*r
a2 = alpha*alpha
F0 = mix(vec3(.04),base,m)
F = F0 + (1-F0)*(1-vh)^5
D = a2 / (pi*(nh*nh*(a2-1)+1)^2)
G1(x) = 2*x/(x+sqrt(a2+(1-a2)*x*x))
spec = D*G1(nv)*G1(nl)*F / max(4*nv*nl,1e-6)
diff = (1-m)*(1-F)*base/pi
direct = (diff+spec)*nl*incidentRGB*shadowVisibility
```

Use current Three shading where present. Do not synthesize a directional BRDF from directionless baked vertex light. In those rooms preserve diffuse bake and use P7 filtered specular scaled by Schlick with nv replacing vh and existing roughness response. If no host response exists use `(1-.55*r)*F(nv)*so`. Replace old term. Avoid a second Fresnel multiplier on a PMREM path already applying an environment BRDF.

| Receiver | Parameters and behavior |
|---|---|
| Leaf | P9 owns all transmission |
| Wax, marble, bone, snow | Thickness defaults 6,12,4,8 mm. Weights .28,.12,.10,.16 |
| Silk, velvet, fabric, hair/fur | Sheen strength .23,.36,.12,.20. Fibre exponent 5,3,5,4 |
| Brushed iron and copper | Anisotropy .42 and .32 along source tangent. Use Three's physical binding, isotropic GGX for missing tangents |
| Ceramic, waxed wood, wet leather | Coat weights .55,.18,.24. Roughness .14,.30,.22. Multiply leather weight by film |
| Ice, dirty glass | Current dedicated transmission only. Absorption per m [.65,.22,.11] and [2.4,1.8,1.5]. Fallback thickness .25 m and .008 m |
| Rain droplets | For existing wet coat use `w=.10*film*S(.78,.93,poreNoise)`. Mix toward current droplet normal and roughness .10 by w. Skip if no mask |
| Skin and faces | Reserve character shading. No full-screen diffusion pass |

Thin approximation substitutes Lambert cosine with `mix(nl,sat((dot(N,L)+.35)/1.35),weight*exp(-thicknessMM/12))` on diffuse direct only. Preserve source visibility. Sheen uses `w=strength*(1-nv)^exponent` and with a tangent multiply by `sqrt(max(0,1-dot(T,H)^2))`. Mix base response toward incident reflected light tinted by base/max(.001,maxComponent(base)) at that weight. A coat uses `w=coatWeight*(.04+.96*(1-nv)^5)` and mixes base and its filtered reflection. Never add a coat already handled by Three. For transmission use `T=exp(-absorption*thicknessM/max(.2,nv))` componentwise on existing transmitted light. Keep glass in current queue.

Test `test/visual-realism/optics.test.js` across r=.045,.2,.6,1 and m=0,.5,1. Validate metallic diffuse=0, normal Fresnel=F0, no NaNs at opposite vectors, monotonic absorption and transparent ordering. Integrate the manual white-furnace reference over cosine-weighted directions using P4 sequence with 65,536 samples, r≥.3 and nv=1,.5. Require each RGB reflectance ≤1.02 and nonnegative. For smaller r test finite analytic values and compare with Three's reference.

## P9 · Finish the pending foliage path

[Close foliage handoff](../../reports/vegetation/close-foliage-2026-12-20.md) and [vegetation response](../../reports/vegetation/vegetation-response-2026-12-21.md) own donor, hierarchy, capture, residency and publication. **V02 was subsequently re-enabled.** Preserve its per-floor sweep and canopy breakup. Do not use a historical disabled value to override current config. Tone, edge and optics are candidate code. V04, close hierarchy, shrubs and trees require matching data. New registry entries alone are insufficient.

1. Run the ledger's non-browser preflight including `node scripts/run-close-foliage-qa.mjs --validate-only`, `node scripts/run-vegetation-response-qa.mjs --validate-only` and its CPU suites. Missing donor, material mismatch or an obsolete atlas is BLOCKED.
2. With the queue authorized, follow paired capture, staged build, repeat build, validation and publication order. Use the exact control for item 70. Regenerate matching impostor normals and colour before V04 and hierarchy share a signature. Publish compatible manifest last and retain prior generation for rollback. Keep fallback visible until replacement is prepared in all consuming passes.
3. In existing response functions apply only missing inputs below. Match current leaf/cluster/crown normal hierarchy and optical split. Preserve authoritative V04 weights. No second placement pass, per-leaf draw, independent wind clock or lighting stack. Generated blades and twigs keep authored attachments. Reject unidentified leaf donors.
4. Test at identical placements. Inspect transitions walking both ways, grazing sunlight, wet specular, dark understory against white sky, snow, high wind and rebasing.

### Deterministic inputs

Use existing ecological cover c, wetness M, sky visibility v and normalized seasonal senescence s. Unknown season means s=0. Generate per-plant U and per-connected-leaf Uleaf from P0 with purposes maturity and leaf. Prefer existing age and thickness. Fallback `maturity=.25+.75*U` and `thicknessMM=.12+.22*maturity+.06*Uleaf`. Transmission multiplier relative to .25 mm leaf is `clamp(exp(-1.6*(thicknessMM-.25))*(1-.25*s),.60,1.20)`. Multiply V03 amplitude once. Preserve shadow visibility. Use diffuse hierarchy only for diffuse shading. Keep leaf-local normals for wet highlights.

Move pigment toward biome litter colour by `sat(.6*s*(.5+.5*Uleaf))` before shared grade. Preserve protected accents. For a close blade with t from root=0 to tip=1 and normalized lateral l in [-1,1], add `bladeWidth*(.035+.08*s)*l*l*t*t` along authored curl normal during pack build. Update normals and bounds. Do not disturb branch attachments or deform proxy cards twice.

For damage choose leaves with `Uleaf<.08*maturity*(.5+.5*M)`. In close pack bake only, clip one circular notch radius .06 bladeWidth centred on positive edge at t=.65 in existing cutout atlas variant. Use connected leaf's own UV island only. With shared UVs skip. Reject if aggregate projected coverage changes by more than 1%. Rebuild dependent atlases. Do not add fragment discard branches on distant leaves.

For crowding count approved neighbor crowns intersecting the current crown sphere, normalized `competition=sat(count/6)`. Bias terminal shoot direction toward P4 bent direction in object space by `.12*competition*(1-v)` during deterministic baking only when the direction comes from persistent structural data. Otherwise use existing growth direction. Never feed camera-local WSC state into a persistent prototype. Reuse V06 wind shelter. Replace canopy term with max(c,.15×competition) where present. No extra AO layer.

### Succession

Use abandonment records or explicit ruin metadata. For A abandoned years, `u=1-exp(-max(A,0)/85)`. If missing use P3 ruin age. Set visual potential for moss u×M, litter u×(.35+.65×c) and understory u×M×(1-traffic)×v. Apply as max with existing masks to approved existing locations only. Retain all clearance, access and exclusion masks. No new collision trees, saved placements or path blockers.

Add `test/visual-realism/plant-response.test.js` for root invariance, unchanged placements and canopy IDs, deterministic reorder, monotonic thickness, protected hues, wet lobe independence, atlas signature, unchanged closed paths and camera-independent prototype hashes. Evidence for new features cannot reuse a V00 pass.
