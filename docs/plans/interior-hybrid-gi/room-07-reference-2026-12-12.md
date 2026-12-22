# Room 07 — complementary interior research

Reviewed 2026-12-12. Upstream: [ROOM-07.md](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/ROOM-07.md), pinned at cca600cf28d1787f155074d1e623317a72bfe113. The upstream MIT license is retained at [.agents/licenses/MengTo-Skills.txt](../../../.agents/licenses/MengTo-Skills.txt). We adapted guidance, not upstream runtime scripts, artwork or example assets.

Room 07 demonstrates a compact cyberpunk room organized around a radio desk beside a platform. Its five skills address room layout, book interaction, collectible inspection, detailed hardware and illuminated signs. Its value for Drusniel is composition, coherent practical lighting, lived-in detail, material response and physical interaction. It does not establish a multi-bounce GI implementation or publish verified FPS results that match our flagship target. Use it alongside the original industrial GI reference and our research, not in place of either.

| Upstream source | Canonical adaptation | Suggested use |
| --- | --- | --- |
| [Build a cyberpunk room](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/build-a-cyberpunk-room/SKILL.md) | [Interior art direction](../../../.agents/skills/drusniel-interior-art-direction/SKILL.md) | Early: build a purposeful, walkable room; compose doorway, destination and depth; coordinate practical lights, route and exterior; measure first usable frame. |
| [Model retro consoles](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/model-retro-consoles/SKILL.md) | [Interior materials](../../../.agents/skills/drusniel-interior-materials/SKILL.md) | Early: construction detail, bevels, contact and localized wear, distinct roughness, shared padded atlases. |
| [Inspect game cartridges](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/inspect-game-cartridges/SKILL.md) | [Object inspection](../../../.agents/skills/drusniel-object-inspection/SKILL.md) | Later if valuable: exact pickup/return, occlusion-aware targets (also inspired by room skill), all-angle inspection, stable reflections. |
| [Readable 3D books](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/build-readable-3d-books/SKILL.md) | [Interactive books](../../../.agents/skills/drusniel-interactive-books/SKILL.md) | Later: spellbooks, journals, lore; gutter-pinned page turns, lazy print textures, stale-load protection and bookmarks. |
| [Animate a station sign](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/animate-a-station-sign/SKILL.md) | [Magical fixtures](../../../.agents/skills/drusniel-magical-fixtures/SKILL.md) | Optional: glyphs and illuminated inscriptions, atlas updates only on change, controlled spill, anti-aliasing and continuity. |

## Advice to Astra

The priority ordering is a hypothesis, not a phase mandate. Identify which techniques actually advance the visual and performance vision; feel free to combine, revise or omit them. Consider how good art direction and material craftsmanship interact with physically plausible lighting, not just how many new effects can be added. Preserve deterministic building identity, current world/collision ownership and the existing QA rules. Verify results in matched game captures and real first-person motion. Use approved hardware testing to validate frame tails, residency, startup and entrance cost.

A suggested experiment is to compare the same seeded room before and after a coherent art/material pass, holding lighting and camera constant, then evaluate the combined art and GI improvements. Astra may choose a more useful experiment. Gameplay-oriented features should not become prerequisites for the flagship visual acceptance unless justified.

No source or runtime implementation was changed by adding these skills. The skills are available to coding agents through canonical files and Claude discovery adapters. Actual rendering and performance effects remain untested.
