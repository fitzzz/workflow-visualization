---
read_when: tracking feature parity, prioritization, or verification status across web, React, custom element, WKWebView, and HTML export surfaces
paths:
  - "docs/capabilities/**"
  - "src/dom/**"
  - "src/react/**"
  - "src/embed/**"
checks:
  - "tests/layout-router.test.ts"
  - "scripts/verify-chromium.mjs"
---

# Capabilities Matrix

Sections and items are ordered by descending importance. Scores follow `1-10` (`Ramp 1: 6-10`, `Ramp 2: 4-5`, `Ramp 3: 1-3`).

## Core Layout, Schema, and Rendering

| Capability | Score | Ramp | Browser DOM | React | Custom Element | WKWebView (`viewer.html`) | Standalone HTML Export | Verification |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Strict `workflow.v1` schema + 10 semantic rules | 10 | Ramp 1 | Yes | Yes | Yes | Yes | Yes | `tests/schema.test.ts` |
| Deterministic zero-overlap orthogonal routing (`wiresThroughNodes === 0`) | 10 | Ramp 1 | Yes | Yes | Yes | Yes | Yes | `tests/layout-router.test.ts` |
| Illustrated hubs, individually selectable schedules with shared collector rails, linked workflows and centered architecture tiers | 9 | Ramp 1 | Yes | Yes | Embedded artwork | Embedded artwork | Embedded artwork | `tests/layout-router.test.ts`, `tests/schema.test.ts`, `scripts/verify-chromium.mjs` |
| Selectable previews, pinned schedules and handoff navigation | 9 | Ramp 1 | Yes | Yes | `wv-open-ref` | `openRef` | Within document | `scripts/verify-chromium.mjs` |
| Multi-altitude hub centering (`centerErrorPx <= 1.0px`) & drill-down | 9 | Ramp 1 | Yes | Yes | Yes | Yes | Partial (static snapshot) | `tests/layout-router.test.ts`, `scripts/verify-chromium.mjs` |
| Flowchart primitives (multi-band swimlanes, zones, diamonds, ensembles, vertical `manifold` fan-out, `collector` rails, safety strips) | 9 | Ramp 1 | Yes | Yes | Yes | Yes | Yes | `tests/layout-router.test.ts`, `scripts/verify-chromium.mjs` |
| 3-column system `topology` layout (external groups, seven focal hues, dashed standby slots, inline `routine` schedules) | 9 | Ramp 1 | Yes | Yes | Yes | Yes | Yes | `tests/layout-router.test.ts`, `scripts/verify-chromium.mjs` |
| Centered cards, semantic colors, entrance motion only between views and staggered SVG dots on unblocked wires with reduced motion and print support | 9 | Ramp 1 | Yes | Yes | Yes | Yes | Yes | `scripts/verify-chromium.mjs` |
| Exact 100% opening and reset, fit, cursor-anchored wheel zoom, direct drag panning, touch gestures and stable zoom on resize | 9 | Ramp 1 | Yes | Yes | Yes | Yes | Yes (embedded) | `tests/layout-router.test.ts`, `scripts/verify-chromium.mjs` |
| Host zoom controls with `showToolbar: false` and `onCameraChange` | 9 | Ramp 1 | Yes | Yes | N/A | N/A | N/A | `scripts/verify-chromium.mjs` |
| Offline-safe zero-network bundle (`<= 45 KB` gzipped) | 9 | Ramp 1 | Yes | Yes | Yes | Yes | Yes | `scripts/verify-agnosticism.mjs` |

## Interactive Controls, Telemetry, and Adapters

| Capability | Score | Ramp | Browser DOM | React | Custom Element | WKWebView (`viewer.html`) | Standalone HTML Export | Verification |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Split-view bottom KPI panel with node cross-highlighting & confirmable controls | 8 | Ramp 1 | Yes | Yes | Yes | Yes | Partial (read-only) | `scripts/verify-chromium.mjs` |
| One selectable hover and pin preview for node details, live text, rules, fallbacks, facts and links. Safety items and strips alone use the inspector. | 8 | Ramp 1 | Yes | Yes | Yes | Yes | Partial | `scripts/verify-chromium.mjs` |
| Lossless Legacy Plan v1 adapter (`fromPlanDiagramV1` / `toPlanDiagramV1`) + anchor parity | 8 | Ramp 1 | Yes | Yes | Yes | Yes | Yes | `tests/adapter-plan-v1.test.ts`, `scripts/verify-chromium.mjs` |
| Synthetic step-by-step trace playback ("Show example") & backward/forward trace highlight | 7 | Ramp 1 | Yes | Yes | Yes | Yes | Partial | `tests/diff-and-trace.test.ts`, `scripts/verify-chromium.mjs` |
| Semantic document diff (`diffDocuments`) with `was[]` rename tracking | 7 | Ramp 1 | Yes (API) | Yes (API) | Yes (API) | Yes (API) | N/A | `tests/diff-and-trace.test.ts` |
| Light default + dark theme token switching | 6 | Ramp 1 | Yes | Yes | Yes | Yes | Yes | `scripts/verify-chromium.mjs` |
| Cross-team intersection portal navigation | 6 | Ramp 1 | Yes | Yes | Yes | Yes | Partial | `tests/diff-and-trace.test.ts`, `scripts/verify-chromium.mjs` |

## Planned / Nice-to-Have

| Capability | Score | Ramp | Browser DOM | React | Custom Element | WKWebView (`viewer.html`) | Standalone HTML Export | Verification |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Node search/jump palette for large catalogs | 5 | Ramp 2 | Planned | Planned | Planned | Planned | N/A | Pending |
| Direct SVG / PNG file export helper | 4 | Ramp 2 | Planned | Planned | Planned | Planned | N/A | Pending |
| Headless WebKit E2E check in addition to Chromium | 4 | Ramp 2 | Planned | Planned | Planned | Planned | N/A | Pending |
