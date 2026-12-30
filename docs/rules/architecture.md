---
read_when: changing module boundaries, layout algorithms, rendering pipelines, bundling, or package exports
paths:
  - "src/**"
  - "styles/**"
  - "schemas/**"
  - "scripts/build.mjs"
  - "package.json"
checks:
  - "tests/layout-router.test.ts"
  - "tests/adapter-plan-v1.test.ts"
  - "tests/diff-and-trace.test.ts"
  - "scripts/verify-agnosticism.mjs"
---

# Architecture and Invariants

`workflow-visualization` separates semantic graph contracts, pure deterministic layout math, DOM painting, and thin embed/framework wrappers so any host application can embed rich interactive workflows without pulling in runtime dependencies or domain lock-in.

## Module Dependency Flow

```text
schemas/workflow-graph.v1.schema.json
  -> src/schema/   (types, strict/legacy validator, semantic diff)
  -> src/core/     (metrics, hub/flow/tiers/topology layout, orthogonal router, camera, trace)
  -> src/dom/      (SVG/DOM painter, selectable previews, pan/zoom gestures, split-view KPI panel, export-html)
  -> src/react/    (optional React 18+ wrapper)
  -> src/embed/    (<workflow-viewer> custom element, WKWebView bridge, global IIFE bundle)
  -> src/adapters/ (lossless LegacyPlanDiagramV1 <-> WorkflowDocumentV1 converter)
```

## Non-Negotiable Boundaries

1. **Pure Core (`src/schema/`, `src/core/`):** Zero DOM access (`window`, `document`), zero network calls, zero external packages. Every layout and routing function is pure and deterministic given a `WorkflowViewV1` and viewport configuration (`regular` vs `compact`).
2. **Domain Agnosticism:** Core directories (`src/schema`, `src/core`, `src/dom`, `src/react`, `src/embed`) must never reference host apps, example brand names, or business-vertical nouns. Example workflows belong exclusively under `examples/`.
3. **Offline-Safe Rendering:** `src/` and `styles/` must contain zero network requests, CDN URLs, or external font imports (only the standard `http://www.w3.org/2000/svg` namespace URI and local relative SIL OFL 1.1 `.woff2` font files under `styles/fonts/` are allowed).
4. **Routing and Centering Guarantees:**
   - `reportScene(scene)` enforces `wiresThroughNodes === 0`, `overlappingSegments === 0`, `microJogs === 0`, and `zoneBorderGrazes === 0` (`>= 15px` parallel clearance from visible zone borders) across all supported layouts (`hub`, `flow`, `tiers`, `topology`) at both `1440px` (`regular`) and `390px` (`compact`).
   - `src/core/router.ts` routes cross-stage downward transitions onto `north` faces, avoids header-blocked `north` exits on sidecar cards, keeps direct collinear neighbors straight at `0.5` port slots while offsetting outer wrap-arounds, and keeps edge labels clear of visible zone borders.
   - `hub` layouts place `center_node_id` at `(0, 0)`, snap satellites and perimeter portals onto uniform column/row rails, and `computeCameraAtScale` / `computeCameraFit` center the hub within `<= 1.0px` even with asymmetric viewport insets.
   - Viewers mount at exact `1.0` (`100%`) scale via `computeCameraAtScale` framed against actual visual content bounds (centering whenever content fits inside the viewport, or aligning to a `16px` desktop / `12px` compact margin on overflow), step zoom along `ZOOM_STOPS` so `100%` is always directly reachable, pan directly on drag without text selection or an `"Explore canvas"` lock, and preserve scale cleanly across container resizes via `requestAnimationFrame` without re-triggering entrance animations.
   - Many-to-one `presentation: "schedule"` triggers feeding a shared target step cluster tightly in `src/core/layout-flow.ts` (aligning downstream steps to their feeder centers) and merge onto one shared collector rail in `src/core/router.ts` (`__sched_collector_<targetId>`) so dense schedule lists enter cleanly on a single centered port with zero crossings.
   - Live cross-group and peer-to-peer signals (`LiveState.signals` via `setLive`) route on demand through `routeSceneEdges` without shifting node placement or camera framing, while authored `edge.visibility: "active"` and `kind: "handoff"` edges (plus non-spoke edges on illustrated hubs) never inflate hub `labelGap` or resting `scene.bounds`, staying hidden when idle, revealing on endpoint hover, and illuminating when `live.edges[id].active` is true.
   - `zoomAboutPoint` preserves the world point directly under the pointer cursor.
5. **Rendering and measurements**
   - `src/core/text.ts` and `src/core/metrics.ts` measure visible card rows using the same type scale as `styles/tokens.css`. Summary, badge and member changes leave every box unchanged, including the centered four-layer tier presentation. Only the title and short eyebrow, including routine timing, determine text height. The CSS dot grid stays fixed while the stage transforms.
   - `artworkSize` gives the painter and router the same image footprint before decoding. Orthogonal points reserve the full caption rectangle. The rendered SVG path extends top and side leads to the image perimeter. The arrow, halo and moving marker share this path, including after resize.
   - `src/dom/preview.ts` owns one unscaled popup per viewer. Hover and focus show the same content as click, tap and controller selection. A pin updates the host callback, panel and neighboring highlights. Repainting restores a pin without replaying the selection. Repeating the activation, pressing outside or using Escape clears it. Only safety items and strips may populate the inspector. Dismiss that inspector before showing a node preview. It uses plain text, delegates destinations through the mount controller and releases timers and document listeners on destroy. Base64 artwork renders only through an image element. Local visual slots stay host-controlled. The node preview reads both authored and live metadata.
   - `src/core/router.ts` places labels after all routes are known, scoring every non-overlapping candidate so branch and flow labels never sit on or visually attach to a different crossing wire. Decision diamonds split colliding auto-routed branches across free compass tips. The preferred segment for a manifold label stays on its own branch.
   - Default framed zones share a viewer-scoped SVG gradient over translucent fills. A separate top highlight keeps the outline and external dashes visible. CSS tokens update both layers when the theme changes. Focal and explicitly hued zones retain their own palettes.
   - `SCENE_PADDING` in `src/core/metrics.ts` defines the 24px perimeter included in scene bounds for Fit. The 100% camera excludes that perimeter when comparing each content span to the available space.
   - `src/dom/painter.ts` emits one path per wire with a viewer-scoped ID. SVG `use` references it for the crossing halo. Schedule collectors apply opacity once to the group and draw one arrowhead using an unstroked reference to one leg. Each leg retains its own hover state. A separate layer above the wires uses `animateMotion` and `mpath` to move one outlined circle along each unblocked path. Bus legs have distinct start offsets on a shared SVG clock. The camera compensates for zoom to keep dots readable.
   - `renderStandaloneHtml` escapes closing script tags inside the bundled viewer before embedding it. Chromium exercises the exported HTML with the built IIFE and samples the SVG clock.
   - Only view navigation adds `.wv-stage.wv-navigating`. Initial rendering and resizing leave the stage fully opaque. `scripts/render-examples.mjs` checks exact 100% camera scale and frame bounds and freezes the SVG clock for repeatable uniform-width PNGs.
6. **Bundle and Packaging Contract:**
   - `scripts/build.mjs` compiles ESM subpaths (`dist/index.js`, `schema.js`, `core.js`, `dom.js`, `adapters-plan-v1.js`, `react.js`), a minified zero-CDN IIFE (`dist/embed.iife.js`), a self-contained offline `dist/viewer.html`, and copies `styles/fonts/` to `dist/fonts/`.
   - The IIFE entry imports `src/embed/index.ts` for its registration of `window.WorkflowViewer` and the custom element. This avoids bundling a second module export table. Keep `dist/embed.iife.js` at `<= 45 KB` gzipped.
   - `react` is an optional `peerDependency` (`>=18`) and stays externalized in `dist/react.js`.
   - Every subpath in `package.json` `exports` must match a built file or shipped asset and stay documented in `README.md`.
