---
read_when: auditing automatable operational bottlenecks, closed verification loops, or reserved human-authority release gates
paths:
  - "docs/operations/**"
  - "package.json"
  - "scripts/**"
checks:
  - "scripts/docs.mjs"
  - "scripts/verify-agnosticism.mjs"
  - "scripts/verify-chromium.mjs"
---

# Human-in-the-Loop Ledger ("The Loop")

This ledger separates automatable operational work (to close via deterministic tooling) from reserved human-authority decisions (where agents prepare crisp evidence and keep final approval with the project owner).

## Open Loops (Automation Candidates)

| Loop ID | Area | Bottleneck | How to Close the Loop | Target Owner / Tool |
| --- | --- | --- | --- | --- |
| LOOP-O1 | Cross-browser coverage | E2E currently runs headless Chromium only; Safari/WebKit and WKWebView rendering parity require manual checks | Add optional WebKit Playwright verification pass when WebKit browser binaries are available | `scripts/verify-chromium.mjs` |
| LOOP-O2 | Visual regression diffing | Layout assertions check geometry (`wiresThroughNodes === 0`, `centerErrorPx <= 1.0`, zero overflow) without pixel/SVG snapshot diffs | Add deterministic SVG structure and bounding-box golden snapshots under `tests/` | `tests/layout-router.test.ts` |
| LOOP-O3 | Package publish dry-run | `npm pack --dry-run` tarball audit is not yet wired into `npm run verify` | Add a standard-library package tarball allowlist gate verifying `package.json` `exports` and `files` | `scripts/verify-agnosticism.mjs` |

## Closed Loops (Autonomously Agent-Managed)

| Loop ID | Area | Autonomous Toolchain | Verification Gate |
| --- | --- | --- | --- |
| LOOP-C1 | Agent entrypoint and docs freshness | `npm run docs:build` regenerates `AGENTS.md` and `.ai/rules/index.md` from `.ai/guidelines/`, `.ai/rules/`, and `docs/` front matter | `npm run docs:check` |
| LOOP-C2 | Core agnosticism, offline safety, typography, and bundle cap | `scripts/verify-agnosticism.mjs` audits domain-word isolation, zero network calls, zero `U+2014` em dashes, and `<= 45 KB` gzipped IIFE size | `npm run verify:agnosticism` |
| LOOP-C3 | Schema, layout geometry, routing, adapter, and diff correctness | Node built-in test runner executes strict schema, zero wire overlap, exact hub centering, legacy Plan v1 round-trip, and trace/diff tests | `npm test` |
| LOOP-C4 | Desktop, mobile and embedded rendering | Playwright Chromium checks drill-down, split-view KPI highlighting, preview pinning, safety details, trace stepping, wheel zoom and fitted bounds at `1440x900` and `390x844`. Both sizes and a 650px embed exercise 100% opening and reset, repeated drags, selection and resizing. | `npm run verify:chromium` |
| LOOP-C5 | Single-command release readiness | `npm run verify` chains docs, build, agnosticism, unit tests, and headless browser E2E | `npm run verify` |

## Reserved Human-Authority Loops

| Loop ID | Decision | Human Authority | Agent Preparation / Relay | Turnaround Cost |
| --- | --- | --- | --- | --- |
| LOOP-H1 | Public GitHub repository creation and initial push | Project Maintainer | Scrub all fixtures, rebuild clean single-commit history, run full `npm run verify` and tree-wide grep audit, then present go-live approval card | 1 approval |
| LOOP-H2 | Breaking changes to `workflow.v1` JSON Schema or public package exports | Project Maintainer | Draft schema diff, migration notes, and backward-compatibility impact before bumping major version | 1 decision |
| LOOP-H3 | npm registry publication and versioned public releases | Project Maintainer | Prepare changelog, `npm pack --dry-run` manifest, and passing `npm run verify` evidence | 1 approval |
| LOOP-H4 | License changes or adding runtime dependencies | Project Maintainer | Document dependency rationale, bundle size delta, and offline/security impact | 1 decision |
