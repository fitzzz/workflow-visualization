---
read_when: making product, UX, schema, licensing, or visual-design tradeoffs for workflow-visualization
paths:
  - "docs/product/**"
  - "styles/**"
  - "demo/**"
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
| Zero private or internal names anywhere in code, demo data, tests, scripts, docs, or Git history | Maintainer repository bootstrap request (2026-12-15) | Use realistic synthetic examples (such as Acme Cloud, Core Platform, Growth, Verification, Billing) preserving full visual richness; never leak internal company, team, person, or vendor identifiers. |
| Zero Unicode `U+2014` em dashes across the repository | Maintainer repository bootstrap request (2026-12-15) | Enforce zero `U+2014` in both strict schema validation and repository-wide verification scripts. |
| Autonomous agent-managed repository structure with modular `AGENTS.md` resolver and README freshness check | Maintainer repository bootstrap request (2026-12-15) | Maintain `.ai/autonomously-agent-repo.json`, generated `AGENTS.md`, `docs/operations/human-in-the-loop.md`, `docs/rules/`, and `docs:build`/`docs:check`. |
| Clean light default theme with optional dark theme toggle | Maintainer UI default policy & standalone demo | Default viewer mounts to crisp light palette (`#ffffff` canvas, dark ink text); dark mode remains opt-in via `theme: 'dark'`. |
| Public GitHub repository creation and push gated by explicit maintainer approval | Maintainer repository bootstrap request (2026-12-15) | Prepare and verify everything locally first; never create or push the public remote until explicitly approved. |

## Agent Operational Decisions

- **Synthetic demo domain (`Acme Cloud`):** Modeled as a B2B SaaS operations platform with an 11-team Overview hub, an 8-worker Growth team hub with 5 cross-team intersections, Verification Stage 1 and Stage 2 flowcharts with blind two-AI ensembles, 5 safety nets, and split-view KPI panels, plus a three-tier Legacy Plan v1 architecture fixture.
- **Zero-dependency tooling:** `scripts/docs.mjs`, `scripts/verify-agnosticism.mjs`, and `scripts/build.mjs` rely strictly on Node built-in modules (plus `bun build` for bundling and Playwright Chromium for E2E) so `npm run docs:check` works on any clean checkout with zero `npm` devDependencies.
- **Single-command `verify` gate:** `npm run verify` runs `docs:check`, `build`, `verify:agnosticism`, `test`, and `verify:chromium` in sequence.

## Exploratory Ideas

- Optional WebKit/Safari Playwright E2E pass alongside Chromium.
- Interactive search/filter bar inside the viewer toolbar for large catalogs (50+ nodes).
- Export-to-SVG and PNG helpers complementing standalone HTML export (`renderStandaloneHtml`).
