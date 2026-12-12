# Ocean storm appearance — Phase II

Baseline: a2eb204992e72ee42f2b8ce3a9bea7ac3b203d64. Reference: https://github.com/heldeneye/storm-passage (no declared reuse license at review). No donor code, shaders or textures are imported. Independently implemented rendering candidates use our existing wave and texture sources.

## Implemented candidate (not promoted)

- Two directional height probes on existing analytical offshore carriers and long swell, with soft direct-light attenuation and low-sun guards.
- Bounded analytical whitecap history, using two earlier evaluations and exponential decay. This is a deterministic visual approximation, **not** a GPU accumulation/advection field or a Jacobian breaker detector.
- Grazing, steep, nearby wave-face detail projected onto vertical coordinates, reusing the existing detail map.
- Geography-weighted effect on exposed offshore water, high/ultra only. Existing CPU/vertex wave geometry, reflection residency, coastal surf and inland water are unchanged.
- Config: `config/water-visual.yaml`, `water.sea.stormAppearance.enabled` (false until native A/B acceptance). Strengths can independently be set to zero.
- Config tests are supplied; full build and GPU acceptance have not been run in the connector-only editing environment.

## Displacement numerical foundation

Added QA-only FFT field modes for horizontal displacement and its gradient, with an independent CPU Fourier oracle, Jacobian calculation, and bounded material-coordinate inverse. Existing slope mode and output layout stay intact; the new fields are not consumed by production geometry. The existing GPU QA sweeps now include them. Native GPU validation, resource publication, and gameplay integration remain pending.

## Multi-field runtime and persistent foam candidate

Optional `water.sea.offshoreFft.breakers.enabled` (false by default) now publishes displacement, diagonal/cross gradients and foam alongside the existing slope texture. Reuses one FFT runtime and scratch buffers, with fixed evolution kernels per extra field, separate RG16F outputs, and double-buffered foam render passes. Breaker density is computed per spectral cascade from its horizontal displacement Jacobian; history advects with world wind, uses the exact constant-forcing decay/injection solution, and resets on seek or a time gap. The material uses the new coverage in place of the analytic history when available, with the existing offshore geography fade. It does not yet include long analytic swell compression or cross-cascade Jacobian terms and does not displace actual geometry. Additional dispatches are charged to the existing compute budget; memory is included in runtime residency accounting. No additional frame work while ocean slots are not visible. Native GPU validation, frame-time measurements, field alignment and A/B art calibration remain mandatory. No GPU benchmark has been run here.

## Long-swell horizontal geometry candidate

The existing 48–160 m analytical swell now optionally moves water vertices horizontally, preserving the short FFT as normal detail at the current mesh resolution. The CPU and GPU share amplitudes, phases and a globally bounded orbital gain; the gameplay query inverts the displacement with static geography resampling. The mesh's culling bounds include horizontal excursion. Triangle-derived normals follow the displaced surface; horizon flattening and the coast fade prevent exposed gaps at the resident edge and shoreline. Set `water.sea.offshoreFft.geometry.horizontalChop: 1` for native QA; default 0. The horizontal gradient bound covers the unweighted wave field, not arbitrary geography changes. CPU fallback handles failed inversions; render-only rim flattening is not part of gameplay sampling. Native mesh/physics parity, camera distance and transition tests, build and GPU performance are pending. Short FFT geometry requires a separate adequately sampled near-field mesh or other validated solution.

## Offshore spray and spindrift candidate

`water.sea.oceanSpray.enabled` is false by default. High and ultra tiers may opt in to an independently bounded offshore spray pool using the existing compact coastal particle renderer. Fixed-rate canonical cell probes select storm crest passages (authored carrier height proxy, not FFT Jacobian readback), verify ocean depth, coverage and shore distance, and sample the animated surface for birth height. World wind drives both ballistic droplets and longer-lived, low-gravity spindrift; GPU billboards advance from birth records, and only compacted/dirty rows upload. No polling when ocean slots are hidden or the camera is far above/below sea level; clear on teleport, backward seek or long time gap. Hard limits apply to probes, events and particles. Native rendered acceptance remains pending: verify crest alignment with the actual surf model, wind direction, camera-facing billboards, underwater/rebase behavior, startup compilation and full-frame cost. The isolated policy suite passed 4/4 against hash-matched source. The native FFT QA suite now also renders the actual spray pool and checks particle/mist caps, visible pixels, rebase, expiry and reset/reuse; it has not yet been executed. The emission proxy does not claim exact correspondence with the GPU foam field; a GPU-driven emitter may replace it if the visual or CPU budget fails.

## TODO: remaining execution phases

1. Establish native WebGPU A/B baseline (calm, windy, storm, low sun, lightning, player eye level, offshore/coast/lake/river/underwater, moving camera, floating-origin rebase); preserve identical time/pose/quality. Compare GPU timing, frame pacing, memory, compile warmup and visual evidence. Validate candidate before enabling by default.
2. Extend the existing FFT representation with horizontal displacement and derivatives. Evaluate spectral displacement against CPU Fourier oracle, account for Nyquist, preserve spectral energy and nonfolding bounds. Introduce canonical Eulerian inverse query for swimming, camera, contact and future vessels before enabling geometry. Preserve nearshore attenuation, chunk seams, culling bounds, fallbacks and lifecycle. Do not copy donor code.
3. Build persistent GPU foam injection from the displacement Jacobian with time-based decay, advection, bounded mip-filtered fields, deterministic reset/seek and device-loss/residency behavior. Keep surf/swash ownership intact. Replace analytic history if it wins A/B, rather than summing both.
4. Extend existing coastal spray architecture to offshore breaker events, bounded near-camera sampling, world wind, partial upload/GPU trajectories, tier budgets, rebase and inland inactivity. Validate particle overdraw and no frame spikes.
5. Evaluate cubic reconstruction and multiscale displacement with screen-space sampling; only introduce a camera-centered offshore mesh if it demonstrably improves the current chunk/horizon approach without duplicate water geometry. Future boat wake/rogue-wave mechanics require gameplay contracts.
6. Revisit crest transmission and lightning cohesion against actual sky/optics; do not hardcode a storm palette. Evaluate each candidate separately; keep successful changes independently switchable.

## Acceptance

Use `npm test`, `npm run lint`, `npm run build`, `npm run qa:ocean-fft`, `npm run qa:water:acceptance` and existing visual/performance harnesses locally (no GitHub Actions). Proposed RTX 4080/1440p budgets: total ocean exclusive GPU <= 3 ms, added CPU <= 0.5 ms/frame, added GPU memory <= 64 MB, no added gameplay pipeline compilation, no inland work attributable to new FFT/particle passes. These are targets, not measurements. Revert any visual/performance regression or unsupported GPU path.

## Astra planning brief

Act as senior rendering engineer and technical art director. Review the current main branch, Phase I QA evidence, the source reference (research only), and the candidate above. Challenge assumptions and propose better alternatives where appropriate. Design an evidence-driven sequence of small execution prompts for a second AI. Set a high bar for physically plausible storm and calm water, stable first-person visuals, world-scale determinism, weather coherence, and real hardware performance. Specify dependencies, implementation options, QA scenes, oracle comparisons, failure/rollback paths and measurable promotion gates. Avoid prescribing a specific algorithm unless evidence supports it. Keep existing geography, shoreline, swimming and resource ownership contracts. No GitHub Actions. Do not claim completion until the evidence exists.
