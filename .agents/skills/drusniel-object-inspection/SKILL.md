---
name: drusniel-object-inspection
description: "Plan occlusion-aware object picking, close inspection and exact return of fantasy props."
---

# drusniel-object-inspection

Adapted from [MengTo/Skills inspect-game-cartridges](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/inspect-game-cartridges/SKILL.md), MIT, Copyright (c) 2026 Meng To; see .agents/licenses/MengTo-Skills.txt. Project-specific guidance; no upstream example assets or scripts imported.

Read root AGENTS.md and CLAUDE.md and the relevant project skills before work. Use current code, YAML configuration, existing ownership and QA. Work only in main; no GitHub Actions, unauthorized dependencies or long GPU/browser runs. These are adaptable techniques, not a feature authorization or a prescribed architecture. Follow the interior programme at docs/plans/interior-hybrid-gi/ and report actual evidence and blockers.

## Scope
Reference for approved future gameplay, not permission to build inventory, combat or a second renderer now. Inspect current player interaction, collision, inventory and ownership contracts first. Start with one object such as a key, potion or artefact.

## Interaction
- Use a logical target ID shared by hover label and action. Raycast against occluding solid geometry as well as interactables; stop at walls/opaque blockers, explicitly define any transparent pass-through. Use same camera, canvas bounds and interaction range for hover and activation.
- Preserve parent, local transform, slot and authoritative object state. Lift clear of neighboring geometry, preserve world transform on reparent, fit inspection framing by bounds, allow rotate/zoom/reset/close and restore exactly. Do not leave a duplicate in the room. Distinguish inspect from take/drop.
- Recognizable silhouette, back, underside, thickness and physically plausible material finish matter during a full turn. Keep a stable local reflection environment while the object rotates; evaluate whether shared room or isolated inspection light is best. No extra permanent render pass without measurement.
- Handle keyboard, pointer cancellation, Escape, controller/touch if supported, rapid repeat, unloading/teleport, state changes and device recovery. Preserve gameplay camera/input ownership. Do not assume centered meshes or uniform ancestor scales; test or explicitly validate supported transforms.

## Evidence
Full rotation, occluded target, exact restoration, repeated pickup, cancellation and no duplicate resources or state. Measure first open and warm open latency, shader preparation, resource deltas and frame times. Follow current gameplay authorization and visual acceptance.
