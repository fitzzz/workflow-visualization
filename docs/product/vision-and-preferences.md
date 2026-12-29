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
| Clean light default theme with optional dark theme toggle | Maintainer UI default policy & standalone gallery | Default viewer mounts to crisp light palette (`#f8fbfe` canvas, `#17191c` ink text); dark mode remains opt-in via `theme: 'dark'`. |
| Centered, minimal workflow cards with semantic color and motion | Maintainer canvas comparison and reference (2026-12-16) | Center the mono eyebrow and title. Keep prose and badge text in the node preview. Use navy triggers, dashed blue handoffs, warm exceptions, white blue-outlined decision diamonds and staggered moving dots on unblocked wires. Keep branch direction legible through crossings and shared rails. Respect reduced motion. |
| One preview for workflow nodes | Maintainer hover and click review (2026-12-18) | Every box uses a centered short eyebrow and a two-to-four-word Title Case title, including architecture tiers. Keep descriptions exclusively in the selectable hover preview. Pin it on click or tap. Avoid badge chips, close buttons and Trace controls inside it. Keep the inspector for safety items and strips only. |
| Optional illustrations and workflow links | Maintainer map and workflow review (2026-12-18) | Let hosts choose unboxed artwork or standard cards. Keep external clocks and workflow identities on the canvas, previews selectable, handoffs navigable and the background grid stationary. Center the four layers and keep their cards minimal. |
| Never bundle multiple schedules into count labels | Maintainer live workflow review (2026-12-21) | Never collapse recurring triggers into count placeholders like `"3 Schedules (ET)"`. List every distinct schedule explicitly as its own `presentation: "schedule"` trigger node with its exact cadence/time label feeding the target step. |
| Navigable `↗` arrows only on real `drill_to.target` links | Maintainer live workflow review (2026-12-21) | Render the inline `↗` navigation arrow only when a node actually carries a navigable `drill_to.target` destination; never show a dead `↗` affordance on non-navigable signal/portal/external cards. |
| Open at exact 100% scale with direct panning and clean zoom stops | Maintainer embedded plan video review (2026-12-21) | Open every workflow at exact `100%` zoom (scrolling/panning for overflow) instead of auto-shrinking to fit. Frame against actual visual content bounds (centering whenever the diagram fits, or aligning to a crisp `16px` margin when overflowing) so rightmost nodes are never unnecessarily clipped. Snap zoom controls to explicit stops that always land on exact `100%` (clicking `%` resets to `100%`; `[ ]` fits all). Pan directly on drag without any `"Explore canvas"` mode, never select canvas text during drag, keep previews selectable, and never flicker or reset zoom on resize. |
| Clean collector rails and non-bold labels for scheduled triggers | Maintainer live workflow video review (2026-12-21) | Group `>= 2` schedule triggers feeding the same step into a tight vertical cluster feeding one shared collector rail and a single centered entry arrowhead (zero crowded parallel lanes or stacked arrowheads). Render clock schedule labels in regular non-bold weight (`400`) so they stay quieter than primary step titles. |
| Zero-clutter live cross-group and peer-to-peer signal arrows | Maintainer fleet map video review (2026-12-29) | Support activity-gated cross-group and peer-to-peer signal flows on hub maps via runtime `LiveState.signals` (routed cleanly on demand with zero resting clutter or node shift) and optional `edge.visibility: "active"` (hidden when idle, revealed quietly on endpoint hover, illuminated when active). |
| Use periods instead of semicolons in workflow descriptions | Maintainer embedded plan video review (2026-12-21) | Write node, view, and document descriptions as crisp sentences separated by periods, never semicolons (`;`). Enforce with a validator warning (`semicolon-prose`) and clean authoring rules. |
| Crystal-white translucent swimlanes | Maintainer feedback on the support example (2026-12-17) | Keep the grid visible through default lanes, external boundaries and sidecars. Use a subtle diagonal reflection and a thin highlight along the top. Keep external borders dashed and adapt the translucent treatment to dark mode. |
| Consistent typography and selectable focal hues | Maintainer gallery and focal zone requests (2026-12-16) | Keep the [even-integer font scale](../../.ai/rules/ui-design-language.md#locked-even-integer-type-scale) across all canvases and panels. Default focal zones to sapphire. Support all seven hues in both themes, with obsidian available by explicit choice. |
| Delegate UI changes to `GPT-6.3-Astra XHigh` when the primary workspace model is `agy` | Maintainer model assignment and visible terminal instructions (2026-12-15 and 2026-12-16) | Launch a live, visible `herdr-app` / `hc` terminal as described in the [UI rules](../../.ai/rules/ui-design-language.md). |
| Public GitHub repository creation and push gated by explicit maintainer approval | Maintainer repository bootstrap request (2026-12-15) | Prepare and verify everything locally first; never create or push the public remote until explicitly approved. |

## Agent Operational Decisions

- **Diverse multi-domain examples (`examples/`):** Ships 10 coordinate-free JSON examples across robotics fleet hubs, CI/CD release pipelines, media streaming topologies, e-commerce support manifolds, clinical triage, real-time payments architecture and an observatory network, with rendered screenshots under `examples/screenshots/` showcased in `README.md`.
- **Zero-dependency tooling:** `scripts/docs.mjs`, `scripts/verify-agnosticism.mjs`, and `scripts/build.mjs` rely strictly on Node built-in modules (plus `bun build` for bundling and Playwright Chromium for E2E) so `npm run docs:check` works on any clean checkout with zero `npm` devDependencies.
- **Single-command `verify` gate:** `npm run verify` runs `docs:check`, `build`, `verify:agnosticism`, `test`, and `verify:chromium` in sequence.

## Exploratory Ideas

- Optional WebKit/Safari Playwright E2E pass alongside Chromium.
- Interactive search/filter bar inside the viewer toolbar for large catalogs (50+ nodes).
- Export-to-SVG and PNG helpers complementing standalone HTML export (`renderStandaloneHtml`).
