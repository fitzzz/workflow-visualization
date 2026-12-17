# workflow-visualization

Application-agnostic, offline-safe, zoomable workflow and hierarchy viewer package (`~44 KB` gzipped IIFE bundle, zero runtime dependencies, React + custom element + WKWebView bridge).

Authors and agents write **coordinate-free semantic JSON** (`workflow.v1`). The deterministic layout kernel and orthogonal router compute zero-overlap geometry (`wiresThroughNodes === 0`) across desktop (`1440px`+) and mobile (`390px`) automatically.

---

## Visual Examples Gallery

Every screenshot below is rendered directly from a coordinate-free JSON file in [examples/](examples/index.html) using the standalone browser bundle (zero manual pixel positions).

### 1. Multi-Band Swimlanes, 1-to-N Labeled Manifold & External Portal Sidecar
**Domain: E-Commerce Support Automation** · [examples/04-support-inbox-manifold.json](examples/04-support-inbox-manifold.json)
Stacked swimlanes (`Step 1` -> `Step 2` -> dashed external `Carrier Portal Pool` + `Back to Support Server` sidecar), 1-to-4 vertical labeled fan-out manifold (`arrange: "tracks"` + `manifold`), right-side `collector` convergence into `Inbox Zero`, and bottom interactive watchdog chips.

![Support Inbox & Carrier Portal Manifold](examples/screenshots/04-support-inbox-manifold.png)

### 2. Three-Column System Topology & Scheduled Routines
**Domain: Media Streaming Platform** · [examples/03-streaming-topology-routines.json](examples/03-streaming-topology-routines.json)
`layout: "topology"` pairing dashed external edge workers and direct APIs on the left, a sapphire focal stack (`surface: "focal"`) with a dashed shadow/standby slot in the center, and scheduled `routine` cards with right-aligned schedules on the right.

![Media Streaming Topology & Scheduled Routines](examples/screenshots/03-streaming-topology-routines.png)

### 3. CI/CD Release Pipeline with Parallel Gates, Safety Nets & Live KPI Split
**Domain: Software Delivery & DevOps** · [examples/02-cicd-release-pipeline.json](examples/02-cicd-release-pipeline.json)
Signed trigger with docked `Auto-Skip If` guards, parallel splitter/collector checks, dashed ephemeral staging boundary, decision diamonds, dual-approval `ensemble`, outcome-bar fan-out, safety-net strip, and declarative bottom KPI split panel with confirmable controls.

![Zero-Downtime CI/CD Release Pipeline](examples/screenshots/02-cicd-release-pipeline.png)

### 4. Multi-Altitude Subsystem Hub & Cross-Team Intersection Portals
**Domain: Autonomous Warehouse Robotics** · [examples/07-robotics-navigation-hub.json](examples/07-robotics-navigation-hub.json)
Drilled subsystem hub centered with `0.00px` error (`layout: "hub"`), surrounded by 6 specialized workers, 4 dashed cross-team intersection portals, and a synchronized bottom KPI panel.

![Path Planner Subsystem Hub & Intersection Portals](examples/screenshots/07-robotics-navigation-hub.png)

### 5. Organization-Wide Hub & Spoke Overview
**Domain: Autonomous Fleet Operations** · [examples/01-robotics-fleet-hub.json](examples/01-robotics-fleet-hub.json)
Top-level hub connecting a central control plane to 8 operating subsystems with directional flow arcs and one-click drill-down (↗).

![Autonomous Fulfillment Fleet Hub](examples/screenshots/01-robotics-fleet-hub.png)

### 6. Clinical Intake & Acuity Triage Flow
**Domain: Telehealth & Healthcare Operations** · [examples/05-clinical-triage-flow.json](examples/05-clinical-triage-flow.json)
Parallel patient vitals checks, emergency red-flag bypass, dual acuity scoring ensemble, escalation loop, and 4 care pathways with clinical safety guardrails.

![Clinical Intake & Acuity Triage Flow](examples/screenshots/05-clinical-triage-flow.png)

### 7. Layered Architecture Tiers
**Domain: Fintech Real-Time Payments** · [examples/06-payments-architecture-tiers.json](examples/06-payments-architecture-tiers.json)
Four-tier horizontal architecture (`layout: "tiers"`, `direction: "LR"`) combining synchronous solid payment paths with dotted audit and risk relations.

![Real-Time Payments Layered Architecture](examples/screenshots/06-payments-architecture-tiers.png)

---

## Highlights

- **Coordinate-free semantic graphs (`schemas/workflow-graph.v1.schema.json`):** Authors and agents describe meaning, never pixel coordinates; deterministic layout guarantees zero wires through nodes across desktop (`1440px`+) and mobile (`390px`).
- **Multi-altitude focus & zoom:** Clicking a group centers that group on the dotted canvas (`<= 1.0px` center error) with cross-team intersection pathways and smooth cursor-anchored wheel zoom and pan.
- **Centered cards** show an uppercase eyebrow and title. Click to inspect summaries, badges, facts, rules and references. On a drillable hub card, the title opens the linked view and the eyebrow opens its Inspector.
- **Semantic color and motion** distinguish navy triggers, dashed blue handoffs, white decision diamonds and warm amber exceptions. A moving dot traces each unblocked wire from its source to the arrowhead. Staggered dots follow each branch through shared rails, and a narrow gap separates crossing wires. Print and reduced motion hide the dots and disable transitions and the entrance animation.
- **Translucent swimlanes** let the dot grid show through a crystal-white surface with a subtle diagonal reflection. External boundaries keep a dashed blue outline. Dark mode uses translucent midnight blue.
- **Focal zones** default to sapphire with `surface: "focal"`. Set `hue` to `sapphire`, `indigo`, `emerald`, `burgundy`, `amber`, `slate` or `obsidian`. The first six adapt to light and dark themes. Obsidian stays dark.
- **Workflow layouts** include swimlanes, labeled manifolds, collectors, routine schedules, ensembles and external boundaries. Safety strips, trace playback and KPI panels keep operational details within reach.
- **Legacy diagram adapter:** Lossless `fromPlanDiagramV1` / `toPlanDiagramV1` conversion with `data-note-anchor` parity.

## Quick Start

```bash
# Build all ESM subpaths, standalone IIFE bundle, and offline viewer.html
npm run build

# Run full verification suite (docs:check, build, agnosticism, unit tests, Chromium E2E)
npm run verify

# Re-render all example screenshots under examples/screenshots/
npm run examples:screenshots
```

Serve the repository over any local static HTTP server (for example `python3 -m http.server 4762`) and open [examples/index.html](examples/index.html) to explore every example interactively with zoom, pan, inspector disclosure, trace stepping, and light/dark theme switching.

## Package Exports

| Subpath | Purpose |
| --- | --- |
| `workflow-visualization` | Full ESM entrypoint (schema, core, DOM, adapter) |
| `workflow-visualization/schema` | Types, strict validator, and semantic diff engine |
| `workflow-visualization/core` | Deterministic hub/flow/tiers/topology layout, orthogonal router, camera math |
| `workflow-visualization/dom` | Interactive DOM renderer, split-view panel, standalone HTML exporter |
| `workflow-visualization/react` | Optional React 18+ wrapper component (`WorkflowViewer`) |
| `workflow-visualization/adapters/plan-v1` | Lossless `fromPlanDiagramV1` / `toPlanDiagramV1` adapter |
| `workflow-visualization/embed` | Zero-CDN minified browser IIFE bundle (`<workflow-viewer>` + WKWebView bridge) |
| `workflow-visualization/styles/tokens.css` | Light and dark design tokens and component styles |
| `workflow-visualization/schemas/workflow-graph.v1.schema.json` | Canonical JSON Schema for `workflow.v1` documents |

## Scripts

- `npm run build`: Builds `dist/` ESM subpaths, `dist/embed.iife.js`, and self-contained `dist/viewer.html`.
- `npm test`: Runs Node unit tests across schema validation, deterministic layout/routing, legacy plan adapter, and trace/diff logic.
- `npm run examples:screenshots` renders every workflow in `examples/*.json` at a 1720px viewport width and 100% canvas zoom. Each PNG is 1720px wide and uses the same [six type tokens](.ai/rules/ui-design-language.md#locked-even-integer-type-scale).
- `npm run verify:agnosticism`: Enforces core domain agnosticism, zero network calls in `src/`/`styles/`, zero U+2014 em dashes, and `<= 45 KB` gzipped IIFE bundle size.
- `npm run verify:chromium` checks standalone HTML export, typography, frame and card bounds, semantic colors, wire geometry, animated marker positions, motion preferences and interactions in `examples/index.html` at `1440x900` and `390x844`.
- `npm run docs:build`: Regenerates [AGENTS.md](AGENTS.md) and [.ai/rules/index.md](.ai/rules/index.md).
- `npm run docs:check`: Validates autonomous repository marker, front matter, symlinks, link integrity, and README freshness.
- `npm run verify`: Runs every verification gate in sequence.

## Architecture & Docs

- [AGENTS.md](AGENTS.md): Generated resolver entrypoint for autonomous agents
- [docs/rules/architecture.md](docs/rules/architecture.md): Module boundaries, rendering pipeline, and invariants
- [docs/rules/naming.md](docs/rules/naming.md): Ubiquitous domain language and canonical identifiers
- [docs/capabilities/matrix.md](docs/capabilities/matrix.md): Feature parity matrix across target surfaces

## License

Licensed under the [MIT](LICENSE) License.
