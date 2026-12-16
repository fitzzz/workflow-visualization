---
read_when: making product, UX, schema, licensing, or visual-design tradeoffs for workflow-visualization
paths:
  - "docs/product/**"
  - "styles/**"
  - "src/dom/**"
  - "examples/**"
  - "README.md"
checks:
  - "scripts/docs.mjs"
  - "scripts/verify-agnosticism.mjs"
---

# Product Vision and Preferences

Every entry under **Stated Human Preferences (Locked)** traces directly to an explicit instruction from the project maintainer. Agent recommendations and operational defaults are kept strictly separate.

## Stated Human Preferences (Locked)

| Preference | Source | Implications |
| --- | --- | --- |
| Standalone open-source MIT repository named `workflow-visualization` (`Copyright (c) 2026` in `LICENSE`) | Maintainer repository bootstrap request (2026-12-15) | Keep `package.json` `name` set to `workflow-visualization`, `license` set to `MIT`, and ship a clean standard MIT `LICENSE`. |
| Zero private or internal names anywhere in code, example data, tests, scripts, docs, or Git history | Maintainer repository bootstrap request (2026-12-15) | Use realistic synthetic examples across diverse domains preserving full visual richness; never leak internal company, team, person, or vendor identifiers. |
| Zero Unicode `U+2014` em dashes across the repository | Maintainer repository bootstrap request (2026-12-15) | Enforce zero `U+2014` in both strict schema validation and repository-wide verification scripts. |
| Autonomous agent-managed repository structure with modular `AGENTS.md` resolver and README freshness check | Maintainer repository bootstrap request (2026-12-15) | Maintain `.ai/autonomously-agent-repo.json`, generated `AGENTS.md`, `docs/operations/human-in-the-loop.md`, `docs/rules/`, and `docs:build`/`docs:check`. |
| Clean light default theme with optional dark theme toggle | Maintainer UI default policy & standalone gallery | Default viewer mounts to crisp light palette (`#fbfcfe` canvas, `#17191c` ink text); dark mode remains opt-in via `theme: 'dark'`. |
| Calm monochrome-first workflow canvas design language | Maintainer UI direction (2026-12-15, P-22/T-4) | Use `#fbfcfe` dot-grid canvas, white hairline `#cfd6df` cards with uppercase `Geist Mono` eyebrows, `#17191c` titles, rounded warm-cream `#fffbef`/`#d8b770` decision diamonds, dashed `#fcfdff` fallback/standby cards, neutral `#8a99ad` wires with uncontained mono branch labels, obsidian `#17191c` focal core stacks, and quiet hairline safety strips and KPI panels across every primitive. |
| Always delegate UI changes to `GPT-6.3-Astra XHigh` when primary workspace model is `agy` | Maintainer model assignment rule (2026-12-15, P-22/T-4) | Enforced permanently in `.ai/guidelines/main.md`, `.ai/rules/ui-design-language.md`, and generated `AGENTS.md`: whenever the primary agent is Antigravity (`agy`), spawn a `GPT-6.3-Astra XHigh` subagent for UI/CSS/visual work. |
| Public GitHub repository creation and push gated by explicit maintainer approval | Maintainer repository bootstrap request (2026-12-15) | Prepare and verify everything locally first; never create or push the public remote until explicitly approved. |

## Agent Operational Decisions

- **Diverse multi-domain examples (`examples/`):** Ships 7 coordinate-free JSON examples across robotics fleet hubs, CI/CD release pipelines, media streaming topologies, e-commerce support manifolds, clinical triage, and real-time payments architecture, with rendered screenshots under `examples/screenshots/` showcased in `README.md`.
- **Zero-dependency tooling:** `scripts/docs.mjs`, `scripts/verify-agnosticism.mjs`, and `scripts/build.mjs` rely strictly on Node built-in modules (plus `bun build` for bundling and Playwright Chromium for E2E) so `npm run docs:check` works on any clean checkout with zero `npm` devDependencies.
- **Single-command `verify` gate:** `npm run verify` runs `docs:check`, `build`, `verify:agnosticism`, `test`, and `verify:chromium` in sequence.

## Exploratory Ideas

- Optional WebKit/Safari Playwright E2E pass alongside Chromium.
- Interactive search/filter bar inside the viewer toolbar for large catalogs (50+ nodes).
- Export-to-SVG and PNG helpers complementing standalone HTML export (`renderStandaloneHtml`).
