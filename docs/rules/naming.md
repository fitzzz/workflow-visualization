---
read_when: naming schema fields, TypeScript types, layout modules, DOM hooks, or example fixtures
paths:
  - "schemas/**"
  - "src/**"
  - "examples/**"
checks:
  - "tests/schema.test.ts"
  - "scripts/verify-agnosticism.mjs"
---

# Ubiquitous Language and Naming (`workflow-visualization`)

Keep domain language consistent across JSON Schema (`schemas/workflow-graph.v1.schema.json`), TypeScript (`src/`), CSS (`styles/tokens.css`), tests (`tests/`), and docs (`docs/`).

## Bounded Contexts

| Context | Responsibility | Source Directory | Avoid Synonyms |
| --- | --- | --- | --- |
| Schema | Canonical `workflow.v1` types, strict/legacy validation, semantic diffing | `src/schema/`, `schemas/` | Spec, Model, AST |
| Layout & Routing Core | Deterministic coordinate-free placement, orthogonal edge routing, camera math, trace highlighting | `src/core/` | GraphEngine, CanvasMath, Renderer |
| DOM Renderer | Interactive dotted-canvas painter, gestures, node preview, safety inspector, split-view KPI panel, HTML export | `src/dom/` | View, Widget, UIKit |
| Framework Wrappers | Thin React component, Web Component (`<workflow-viewer>`), WKWebView bridge | `src/react/`, `src/embed/` | Plugins, SDKs |
| Adapters | Lossless converters between external diagram formats and `workflow.v1` | `src/adapters/` | Parsers, Importers |

## Core Aggregates, Value Objects, and Actions

| Canonical Term | Kind | Meaning | Avoid Synonyms |
| --- | --- | --- | --- |
| `WorkflowDocumentV1` | Aggregate Root | Top-level semantic graph document (`schema_version: 'workflow.v1'`) containing actors, tabs, and views | DiagramDoc, FlowConfig, Map |
| `WorkflowViewV1` | Entity | Single renderable altitude (`layout: 'hub' \| 'flow' \| 'tiers' \| 'topology'`) with zones, nodes, edges, buses, intersections, strips, and optional panel | Canvas, Page, Screen |
| `WorkflowZoneV1` | Entity | Semantic container grouping nodes (`stage`, `boundary`, or `lane`; optional `arrange: 'tracks'`, `column`, `surface: 'focal'`, `hue: ZoneHue`) | Swimlane, Box, GroupBox |
| `WorkflowNodeV1` | Entity | Semantic unit (`hub`, `group`, `unit`, `trigger`, `step`, `decision`, `ensemble`, `outcome`, `terminal`, `portal`, `routine`; optional `schedule`) | Card, Vertex, Block |
| `WorkflowEdgeV1` | Value Object | Directed semantic connection (`flow`, `branch`, `handoff`, `fallback`, `return`, `loop`, `relation`) | Link, Wire, Connector |
| `WorkflowBusV1` | Value Object | Shared multi-target trunk (`splitter`, `collector`, `outcome-bar`, `manifold`) | Fanout, JoinBar |
| `WorkflowIntersectionV1` | Value Object | Cross-team or cross-document portal link (`inbound`, `outbound`, `bidirectional`) | Bridge, PortalEdge |
| `NodePresentation` | Value Object | Optional node `presentation` selects `illustration`, `schedule`, `link`, `incoming` or `description`. Use `artwork` for embedded image data, `visual_key` for a local slot and `caption` for supporting text. | NodeStyle, Template |
| `WorkflowPanelV1` | Value Object | Declarative bottom split-view KPI, control, and limit dashboard slot | Footer, Drawer, MetricsBar |
| `Scene` | Value Object | Deterministic placed geometry (`nodes`, `zones`, `edges`, `buses`, `portals`, `bounds`) produced by `layoutView` | LayoutResult, Frame |
| `mountWorkflowViewer` | Command | Mounts an interactive viewer controller onto a host DOM element | initViewer, createCanvas |
| `fromPlanDiagramV1` / `toPlanDiagramV1` | Adapter Functions | Lossless bidirectional conversion for legacy lane/node/edge plan diagrams | parsePlan, convertLegacy |

## CSS and DOM Attribute Conventions

- Prefix all CSS classes and custom properties with `wv-` (`styles/tokens.css`).
- Prefix viewer test/interaction data hooks with `data-wv-*` (`data-wv-node`, `data-wv-kpi`, `data-wv-control`, `data-wv-portal`, `data-wv-safety-item`, `data-wv-example-btn`).
- Support host-supplied node attributes via `getNodeAttributes` (for example `data-note-anchor="diagram:<id>"`) without baking host conventions into `src/core/`.
