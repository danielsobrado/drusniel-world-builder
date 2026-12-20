# P4 · Directional sky visibility and indirect lighting

[Execution index](00-start-2026-12-20.md) · 20 December 2026 · Implementation specification · [Next](06-atmosphere-2026-12-20.md)

The audited [settlement settings](../../../config/settlement-visual-quality.yaml) have `lighting.spatialGroundBounce.enabled=false` and earthTint .65. Preserve that state in the control. Use its true arm as the first isolated comparison without new lighting. Compare the same camera just outside and inside the town influence boundary. For the integrated candidate route local mode through that resolver when P4 is on. The camera-global town tint and local replacement must be mutually exclusive. Honor explicit QA control overrides.

Reuse [WorldSurfaceAmbient](../../../src/editor/stylized/worldSurfaceContext/WorldSurfaceAmbient.js) and its CPU mirror. Preserve canopy, contact, capped gain and luminance-preserving town hue. The new data describes additional opaque terrain and architecture. Exclude leaves, grass, canopy, AO, support shadows, particles and decorative darkening from this blocker pass. V02 sun permission governs direct light independently.

## Visibility calculation

Use P3 spatial bins, terrain evaluator and resolved occluders. Work in a cancellable worker in 8×8 WSC tiles. Only invalidate changed cells plus 24 m halo. For point P use `P+.04*Ng`. Ground texels use Ng=up. For vertical façades evaluate at the baked surface samples on the exposed side.

For i=0..15 let `y=(i+.5)/16`, `phi=2*pi*fract(i*.6180339887498949)` and `d=(cos(phi)*sqrt(1-y²),y,sin(phi)*sqrt(1-y²))`. Weight `w=max(0,dot(Ng,d))`. Trace nonzero weights out to 24 m. Use P3 face intersections and terrain at distances .5,1,2,4,8,12,16,20,24 m. Terrain blocks if height exceeds sample y by .02 m. Unknown samples shorten confidence. A known nearer blocker terminates the ray. Ignore the originating face.

```text
W = sum(w over known rays)
confidence = W / max(1e-6,sum(w over all rays))
open = sum(w*clear)/max(W,1e-6)
B = normalize(sum(w*clear*d))
V = .18+.82*open
```

When W=0 set confidence=0, V=1 and B=Ng. Use Ng for zero length and for open=1 to remove directional quadrature bias. Store [open,.5+.5×B.x,.5+.5×B.z,confidence] as RGBA8. Decode positive Y by square root as in P1. For stacked levels keep transfer per existing vertex or chart. Exclude dynamic actors and doors from persistent sky occlusion. Dynamic door light stays with aperture owner. If all 128² cells rebuilt, ceiling is 262,144 directions and 2,359,296 terrain comparisons. Queue dirty tiles, never issue synchronously in a player update.

## Lighting equation

Fsky is current sky fill after existing canopy/contact attenuation, G is worldSurfaceAmbient groundBounce, v is WSC border-validity times transfer confidence. Define `h=sat(.5+.5*dot(N,B))` and `h0=sat(.5+.5*N.y)` for shading normal N.

```text
directionGain = clamp((.25+.75*h)/(.25+.75*h0),.75,1.20)
newSky = Fsky*mix(1,V*directionGain,v)
newGround = G*mix(1,.55+.45*open,v)
```

For wall colour accumulate linear albedo of first opaque hits weighted by `w/(1+(distance/6)^2)`, divide by the sum. Store this RGB only on built receivers with available chart or transfer channels. Let C be that mean, k=.20×v×(1-open). For nonzero Y(C) use `newGround=mix(newGround,C*Y(newGround)/Y(C),k)`. Preserve direct shadowing. Use the resulting sky and ground in place of existing fill. No additional emission on a PBR path already receiving this light.

For specular occlusion define `a=sat(materialAO)` and `nv=sat(dot(N,Veye))`. Use `so=sat(pow(nv+a,exp2(-16*r-1))-1+a)` for perceptual roughness r. Apply to environment reflection once unless Three already does it. On manually lit outdoor surfaces multiply by `mix(1,.35+.65*open,v*r)`. Leave direct highlights and fire alone. For coincident screen and material occlusion compose with min. No extra GTAO pass.

## Interiors

Read the [measured comparison](../interior-hybrid-gi/fixtures/bounce/review-2026-12-16.md). Keep established 0.2 m patches, receiver and emitter storage, time modulation, direct windows, per-source controls and solver cache. Preserve tested ray count and sampling scheme. No interior probe volume or duplicate diffuse bake.

For newly supported geometry group by room, storey, solid side, material and `floor(localSurfaceUVmetres/.2)`. Never merge opposite partition sides. Use this independent single-bounce oracle for a Lambertian white room. Cast 256 cosine-weighted rays with `u=(i+.5)/256`, `phi=2*pi*fract(i*.6180339887498949)` and local vector `(sqrt(u)*cos(phi),sqrt(u)*sin(phi),sqrt(1-u))`. Lift by 2 mm in the face normal. Trace to first solid. For each light channel accumulate `hitAlbedo*hitDirectIrradiance/pi` as incoming radiance. A miss contributes zero. Divide by 256 including misses. Multiply the mean by receiverAlbedo for final indirect diffuse radiance. A direct window source is not a second diffuse hit. Never apply albedo twice.

Test portal segments against actual open polygons and intervening solids. Cache by geometry, materials, emitter and aperture revisions, solver schema and seed. Exclude time, exposure and floating origin. Reject stale work by epoch. Schedule approached room before visible neighbors. Retain existing light until replacement is complete and fade with S(0,.35,elapsedSeconds). Keep fire, window daylight and sky channels distinct.

Keep quarter and half resolution SSGI and stochastic SSR comparisons in R187RenderExperiments.js. Match depth convention, normal space, exposure and jitter. With temporal filtering use P11 motion and resets. Otherwise use the existing denoiser where supported. Missing inputs block the comparison. Never register the comparison as a production diffuse pass.

Write `test/visual-realism/ambient.test.js` for open sky, half-blocked equal-weight fixture, all blocked, all unknown, a saturated red wall, two-storey roof, partition, two-room door and moving camera with fixed receiver. Require unchanged output at confidence=0, hue-transfer luminance error <1e-5 before packing, CPU/TSL visibility error ≤2/255 and zero transfer through a sealed wall in the oracle. Flag any outdoor jump above .02 linear RGB on a held patch crossing the settlement boundary.
