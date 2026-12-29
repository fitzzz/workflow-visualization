<p align="center">
  <a href="https://fitzzz.github.io/workflow-visualization/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/hero-dark.png">
      <source media="(prefers-color-scheme: light)" srcset=".github/assets/hero-light.png">
      <img alt="Workflow Visualization: Describe the steps. Get the diagram." src=".github/assets/hero-light.png" width="100%">
    </picture>
  </a>
</p>

# workflow-visualization

**[Website & Live Demo](https://fitzzz.github.io/workflow-visualization/)** · **[Examples](examples/)** · **[JSON Schema](schemas/workflow-graph.v1.schema.json)** · **[MIT License](LICENSE)**

Application-agnostic, offline-safe, zoomable workflow and hierarchy viewer package (`<45 KB` gzipped IIFE bundle, zero runtime dependencies, React + `<workflow-viewer>` custom element + WKWebView bridge).

You or your agent write **coordinate-free semantic JSON** (`workflow.v1`). The deterministic layout kernel and orthogonal router compute zero-overlap geometry (`wiresThroughNodes === 0`) across desktop (`1440px`+) and mobile (`390px`) automatically.

---

## Get Started

### 1. Ask your agent

Paste this into your current coding agent session:

```text
Read the README and schemas/workflow-graph.v1.schema.json in https://github.com/fitzzz/workflow-visualization

Visualize the workflow of what we are working on in this session as one workflow.v1 JSON file. Use short Title Case labels and one-sentence summaries with periods instead of semicolons. Run the file through validateDocument and fix every error, then render a standalone HTML page with the viewer and present it to me.
```

### 2. Add one to a page

Clone the repository, save this as `hello.html` inside it, and open it:

```html
<!doctype html>
<meta charset="utf-8">
<link rel="stylesheet" href="styles/tokens.css">

<workflow-viewer style="height: 420px">
<script type="application/json">
{
  "schema_version": "workflow.v1",
  "id": "hello",
  "title": "Hello",
  "root_view": "main",
  "views": {
    "main": {
      "id": "main",
      "title": "Hello",
      "layout": "flow",
      "nodes": [
        { "id": "start", "kind": "trigger", "label": "Start Here" },
        { "id": "work", "kind": "step", "label": "Do the Work" },
        { "id": "done", "kind": "terminal", "label": "Finish" }
      ],
      "edges": [
        { "id": "a", "from": "start", "to": "work" },
        { "id": "b", "from": "work", "to": "done" }
      ]
    }
  }
}
</script>
</workflow-viewer>

<script src="dist/embed.iife.js"></script>
```

---

## Visual Examples Gallery

Every screenshot below is rendered directly from a coordinate-free JSON file in [examples/](examples/index.html) using the standalone browser bundle (zero manual pixel positions).

### 1. Multi-Band Swimlanes, 1-to-N Labeled Manifold & External Portal Sidecar
**Domain: E-Commerce Support Automation** · [examples/04-support-inbox-manifold.json](examples/04-support-inbox-manifold.json)
Stacked swimlanes (`Step 1` -> `Step 2` -> dashed external `Carrier Portal Pool` + `Back to Support Server` sidecar), 1-to-4 vertical labeled fan-out manifold (`arrange: "tracks"` + `manifold`), right-side `collector` convergence into `Inbox Zero`, and bottom interactive watchdog chips.

![Support Inbox & Carrier Portal Manifold](examples/screenshots/04-support-inbox-manifold.png)

### 2. Three-Column System Topology & Scheduled Routines
**Domain: Media Streaming Platform** · [examples/03-streaming-topology-routines.json](examples/03-streaming-topology-routines.json)
`layout: "topology"` pairing dashed external edge workers and direct APIs on the left, a sapphire focal stack (`surface: "focal"`) with a dashed shadow/standby slot in the center, and scheduled `routine` cards with a centered time eyebrow on the right.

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

### 8. Illustrated Observatory Map

[Observatory Network JSON](examples/08-observatory-map.json) connects eleven groups to a central hub. Open Dispatch to see the observation workflow or Archive to see the system architecture.

![Illustrated Observatory Network](examples/screenshots/08-observatory-map.png)

### 9. Schedules and Linked Workflows

[Observation Window JSON](examples/09-observation-window.json) combines two timers and a linked caller. Hover over an item to read its explanation, click a clock to pin it, or follow Field Stations to its destination.

![Observation Window with Two Schedules and a Linked Caller](examples/screenshots/09-observation-window.png)

### 10. Four-Layer Architecture

[Observatory Architecture JSON](examples/10-observatory-architecture.json) uses centered columns and strong borders for the two control points. Hover or tap any card to read its description. Dotted routes carry results to read-only reviewers.

![Observatory Architecture with Four Layers](examples/screenshots/10-observatory-architecture.png)

---

## Highlights

- **Coordinate-free semantic graphs (`schemas/workflow-graph.v1.schema.json`):** Authors and agents describe meaning, never pixel coordinates; deterministic layout guarantees zero wires through nodes across desktop (`1440px`+) and mobile (`390px`).
- **Multi-altitude focus & zoom:** Clicking a group centers that group on the dotted canvas (`<= 1.0px` center error) with cross-team intersection pathways and smooth cursor-anchored wheel zoom and pan.
- **Centered cards** show a short uppercase eyebrow and a two-to-four-word Title Case title. Keep descriptions in the preview, including in architecture diagrams. Write short sentences separated by periods. The validator warns about semicolons in descriptions. A routine uses its schedule as its eyebrow. The preview lists ensemble members.
- **Semantic color and motion** distinguish navy triggers, dashed blue handoffs, white decision diamonds and warm amber exceptions. A moving dot traces each unblocked wire from its source to the arrowhead. Staggered dots follow each branch through shared rails, and a narrow gap separates crossing wires. Print and reduced motion hide the dots and disable transitions and the entrance animation.
- **Translucent swimlanes** let the dot grid show through a crystal-white surface with a subtle diagonal reflection. External boundaries keep a dashed blue outline. Dark mode uses translucent midnight blue.
- **Focal zones** default to sapphire with `surface: "focal"`. Set `hue` to `sapphire`, `indigo`, `emerald`, `burgundy`, `amber`, `slate` or `obsidian`. The first six adapt to light and dark themes. Obsidian stays dark.
- **Workflow layouts** include swimlanes, labeled manifolds, collectors, routine schedules, ensembles and external boundaries. Safety strips, trace playback and KPI panels keep operational details within reach.
- **Legacy diagram adapter:** Lossless `fromPlanDiagramV1` / `toPlanDiagramV1` conversion with `data-note-anchor` parity.

## Optional Node Presentations

Omit `presentation` for the standard centered card. Combine presentation with a semantic `kind` so the graph keeps its routing, reachability and navigation behavior. Use Title Case for display names and branch labels. The viewer preserves acronyms, times and authored case.

| Node `presentation` | Suggested `kind` | What appears on the canvas |
| --- | --- | --- |
| `illustration` | `hub`, `group`, `unit` | Artwork above a nameplate. An optional `caption` appears after a divider. |
| `schedule` | `trigger` | Give each schedule its own clock and one-line time or cadence in `label`. The label uses regular 400 weight and keeps its gold underline on hover or focus. Use `caption` for the source name in the pinned preview. |
| `link` | `trigger` for a caller, `portal` for a handoff | Artwork, the caller or destination name in `label`, and its workflow name in `caption`. |
| `incoming` | `trigger` | White entry card with an explanation-only preview. Connect each external source to it with an ordinary edge. |
| `description` | `step` | Centered eyebrow and title. A `tiers` view with this presentation centers its columns vertically. The summary appears only in the preview. |

```json
{
  "id": "morning",
  "kind": "trigger",
  "presentation": "schedule",
  "label": "5:30 AM ET",
  "caption": "Morning Forecast",
  "detail": { "summary": "Check conditions at the start of the morning shift." }
}
```

- **Images and icons** can travel inside the JSON as `artwork`, a base64 PNG or SVG image data URI. The renderer uses an image element. For local host assets, supply `visual_key` and fill the element passed to `slots.renderNodeVisual(node, el)`. Return a cleanup function for animated artwork. An initial fills an empty illustration slot. Set `hue` to a zone palette name to tint the node and its connections.
- **Previews** open on hover or keyboard focus. Click or tap a node to pin the same preview, or call `controller.select(nodeId)`. Select text or use Tab to reach links. Click again, press outside or use Escape to clear the selection. Hosts receive `onSelect` and the panel receives the current node ID. Toolbar Trace mode keeps its own click behavior.
- **Details** include distinct `summary` and `detail.summary` text, live metadata, authored rules, facts, fallback plans, sources, references and optional `slots.renderDetailExtras`. Long previews scroll within the canvas. Safety items and strips retain a separate inspector that closes when a node preview opens.
- **Linked cards** show ↗ only when `drill_to.target` is set. Click the title to navigate or the eyebrow to pin details. Illustrated links navigate on activation. Unlinked portals and external steps keep the dashed handoff border and pin their preview on click.
- **Destinations** use `drill_to.target`, such as `observatory-map#field-stations`. A catalog match navigates and calls `onNavigate`. An unresolved reference calls `onOpenRef({ ref, nodeId })` when supplied. The custom element emits `wv-open-ref` and the native bridge emits `openRef`. Standalone HTML can navigate within its embedded document.
- **Schedule connections** group clocks that feed the same step. Their automatic, unlabeled leads share one rail and one centered arrowhead. Hover or focus a clock to follow its individual path.
- **Live cross-group signals** keep hub maps calm when idle while surfacing active cross-group or peer-to-peer traffic. Pass runtime `live.signals` to `setLive(...)` to route active arrows on demand without moving nodes or camera, or set `visibility: "active"` on authored `edges` so latent pathways stay hidden when idle, reveal on endpoint hover, and illuminate when `live.edges[id].active` is true.
- **Canvas navigation** starts each view at exactly 100%. Each axis centers the content when it fits. Overflow starts with a 16px margin on desktop or 12px on compact screens. Hubs stay centered. Drag the canvas, a heading or a card to pan without selecting text. In embedded views, `interaction: 'guarded'` allows direct dragging and scrolls overflow with the wheel. Preview, inspector and panel text stays selectable.
- **Zoom controls** step through 100% in both directions. Click the percentage to reset to 100% or use **Fit to canvas** to see the whole diagram. Resizing preserves zoom. Only navigation between views triggers the entrance animation.
- **Canvas layout** keeps the 16px grid fixed. Linked multi-source flows switch from columns to rows on compact screens. Views with explicit presentations omit the automatic legend by default. Set `showLegend: true` to restore it. Safety strips appear only when authored.
- **Host zoom controls** can set `showToolbar: false` and supply `onCameraChange({ scale, tx, ty })` to the DOM or React viewer. The viewport starts at the inside edge of the frame. The callback reports the initial 100% scale and subsequent camera updates, including wheel zoom, pinch, pan, `zoomBy` and `fit`.

## Quick Start

```bash
# Build all ESM subpaths, standalone IIFE bundle, and offline viewer.html
npm run build

# Run full verification suite (docs:check, build, agnosticism, unit tests, Chromium E2E)
npm run verify

# Re-render all example screenshots under examples/screenshots/
npm run examples:screenshots
```

Serve the repository over any local static HTTP server (for example `python3 -m http.server 4762`) and open [examples/index.html](examples/index.html) to explore every example interactively with zoom, pan, selectable previews, trace stepping, and light/dark theme switching.

## Package Exports

| Subpath | Purpose |
| --- | --- |
| `workflow-visualization` | Full ESM entrypoint (schema, core, DOM, adapter) |
| `workflow-visualization/schema` | Types, strict validator, and semantic diff engine |
| `workflow-visualization/core` | Deterministic hub/flow/tiers/topology layout, orthogonal router, camera math and `SCENE_PADDING`, the space included in layout bounds for Fit |
| `workflow-visualization/dom` | Interactive DOM renderer, split-view panel, standalone HTML exporter |
| `workflow-visualization/react` | Optional React 18+ wrapper component (`WorkflowViewer`) |
| `workflow-visualization/adapters/plan-v1` | Lossless `fromPlanDiagramV1` / `toPlanDiagramV1` adapter |
| `workflow-visualization/embed` | Zero-CDN minified browser IIFE bundle (`<workflow-viewer>` + WKWebView bridge) |
| `workflow-visualization/styles/tokens.css` | Light and dark design tokens and component styles |
| `workflow-visualization/schemas/workflow-graph.v1.schema.json` | Canonical JSON Schema for `workflow.v1` documents |

## Scripts

- `npm run build`: Builds `dist/` ESM subpaths, `dist/embed.iife.js`, and self-contained `dist/viewer.html`.
- `npm run site:build`: Builds the static landing page and Open Graph card into `site/dist/` from `site/src/` and the repository's own built bundle, styles, fonts, and examples.
- `npm test`: Runs Node unit tests across schema validation, deterministic layout/routing, legacy plan adapter, and trace/diff logic.
- `npm run examples:screenshots` renders every workflow in `examples/*.json` at a 1720px viewport width and 100% canvas zoom. Each PNG is 1720px wide and uses the same [six type tokens](.ai/rules/ui-design-language.md#locked-even-integer-type-scale).
- `npm run verify:agnosticism`: Enforces core domain agnosticism, zero network calls in `src/`/`styles/`, zero U+2014 em dashes, and `<= 45 KB` gzipped IIFE bundle size.
- `npm run verify:chromium` checks standalone HTML export, typography, frame and card bounds, semantic colors, wire geometry, animated marker positions, motion preferences, illustrated ports across resize, selectable previews, pinned schedules and navigation in `examples/index.html` at `1440x900` and `390x844`. It also checks seven clocks sharing a single arrow, individual hover feedback and tight framing. Both sizes and a 650px embedded workflow exercise 100% opening, zoom stops, repeated drags and resize stability.
- `npm run docs:build`: Regenerates [AGENTS.md](AGENTS.md) and [.ai/rules/index.md](.ai/rules/index.md).
- `npm run docs:check`: Validates autonomous repository marker, front matter, symlinks, link integrity, and README freshness.
- `npm run verify`: Runs every verification gate in sequence.

## Architecture & Docs

- [AGENTS.md](AGENTS.md): Generated resolver entrypoint for autonomous agents
- [docs/rules/architecture.md](docs/rules/architecture.md): Module boundaries, rendering pipeline, and invariants
- [docs/rules/naming.md](docs/rules/naming.md): Ubiquitous domain language and canonical identifiers
- [docs/capabilities/matrix.md](docs/capabilities/matrix.md): Feature parity matrix across target surfaces

## License

Open-source product by [Fitz Blaku](https://x.com/fitzblaku). Licensed under the [MIT](LICENSE) License.
