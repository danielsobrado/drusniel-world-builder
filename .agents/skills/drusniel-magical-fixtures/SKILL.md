---
name: drusniel-magical-fixtures
description: "Design readable animated emissive fantasy inscriptions, signs and magical fixtures with controlled spill and cost."
---

# drusniel-magical-fixtures

Adapted from [MengTo/Skills animate-a-station-sign](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/animate-a-station-sign/SKILL.md), MIT, Copyright (c) 2026 Meng To; see .agents/licenses/MengTo-Skills.txt. Project-specific guidance; no upstream example assets or scripts imported.

Read root AGENTS.md and CLAUDE.md and the relevant project skills before work. Use current code, YAML configuration, existing ownership and QA. Work only in main; no GitHub Actions, unauthorized dependencies or long GPU/browser runs. These are adaptable techniques, not a feature authorization or a prescribed architecture. Follow the interior programme at docs/plans/interior-hybrid-gi/ and report actual evidence and blockers.

## Scope
Optional reference for approved interior/art or gameplay work. Do not introduce weather APIs, puzzles or spell features merely to reproduce Room 07. Reuse world time, existing VFX/material and interaction systems.

## Light and motion
- Build a believable fixture: opaque housing or carved surface, emissive insert/engraving, depth and appropriate reflective material. Keep the brightest region within the intended shape; inspect glow and nearby material at multiple angles.
- Render changing inscriptions or glyphs to padded atlas rows only when content changes; update uniforms for animation instead of regenerating textures each frame. Isolate mip/blur sampling, fade subpixel patterns to average coverage and maintain legibility at distance.
- Use one coherent simulation clock; keep emission continuous during transitions when the fixture should stay lit, support intentionally dark state separately. Design optional subtle local spill consistent with the lighting system; do not introduce a scene light per glyph, duplicate baked GI or add whole-frame viewport effects without admission.
- For puzzles or state-dependent signs, define ownership, priority and stable fallback; missing assets/data must not flash or display invalid values. Provide reduced motion and legible static state if interaction requires reading.

## Evidence
Check doorway readability, near detail, different viewing angles, daylight/night, transition continuity, temporal aliasing and no leaks through opaque backs. Verify cache updates only on change, bounded resources and no shader recompilation caused by light count changes.
