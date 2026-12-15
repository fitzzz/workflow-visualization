# workflow-visualization

Application-agnostic, offline-safe, zoomable workflow and hierarchy viewer package (`~35 KB` gzipped IIFE bundle, zero runtime dependencies, React + custom element + WKWebView bridge).

## Highlights

- **Coordinate-free semantic graphs (`schemas/workflow-graph.v1.schema.json`):** Authors and agents describe meaning, never pixel coordinates; deterministic layout guarantees zero wires through nodes across desktop (`1440px`+) and mobile (`390px`).
- **Multi-altitude focus & zoom:** Clicking a group centers that group on the dotted canvas (`<= 1.0px` center error) with cross-team intersection pathways and smooth cursor-anchored wheel zoom and pan.
- **Rich flowchart & topology primitives:** Multi-band swimlanes, vertical 1-to-N labeled fan-out manifolds (`arrange: "tracks"` + `manifold` / `collector` buses), 3-column system topology & scheduled routines (`layout: "topology"`, `surface: "focal"`, right-aligned `schedule` badges), decision diamonds, parallel/ensemble gates, dashed external boundaries with return sidecars, safety-net strips, progressive disclosure on click, trace playback, and a declarative bottom KPI dashboard slot.
- **Legacy diagram adapter:** Lossless `fromPlanDiagramV1` / `toPlanDiagramV1` conversion with `data-note-anchor` parity.

## Package Exports

| Subpath | Purpose |
| --- | --- |
| `workflow-visualization` | Full ESM entrypoint (schema, core, DOM, adapter) |
| `workflow-visualization/schema` | Types, strict validator, and semantic diff engine |
| `workflow-visualization/core` | Deterministic hub/flow/tier layout, orthogonal router, camera math |
| `workflow-visualization/dom` | Interactive DOM renderer, split-view panel, standalone HTML exporter |
| `workflow-visualization/react` | Optional React 18+ wrapper component (`WorkflowViewer`) |
| `workflow-visualization/adapters/plan-v1` | Lossless `fromPlanDiagramV1` / `toPlanDiagramV1` adapter |
| `workflow-visualization/embed` | Zero-CDN minified browser IIFE bundle (`<workflow-viewer>` + WKWebView bridge) |
| `workflow-visualization/styles/tokens.css` | Light and dark design tokens and component styles |
| `workflow-visualization/schemas/workflow-graph.v1.schema.json` | Canonical JSON Schema for `workflow.v1` documents |

## Quick Start

```bash
# Build all ESM subpaths, standalone IIFE bundle, and offline viewer.html
npm run build

# Run full verification suite (docs:check, build, agnosticism, unit tests, Chromium E2E)
npm run verify
```

Open [demo/index.html](demo/index.html) over a local static server after `npm run build` to explore the interactive Acme Cloud demo catalog (Overview hub, Growth team hub, Verification Stage 1 & Stage 2 flows, 3-column Platform Topology & Scheduled Routines, Billing Invoice Multi-Band Manifold, and Legacy Plan v1).

## Scripts

- `npm run build`: Builds `dist/` ESM subpaths, `dist/embed.iife.js`, and self-contained `dist/viewer.html`.
- `npm test`: Runs Node unit tests across schema validation, deterministic layout/routing, legacy plan adapter, and trace/diff logic.
- `npm run verify:agnosticism`: Enforces core domain agnosticism, zero network calls in `src/`/`styles/`, zero U+2014 em dashes, and `<= 45 KB` gzipped IIFE bundle size.
- `npm run verify:chromium`: Runs headless Chromium E2E checks at `1440x900` and `390x844`.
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
