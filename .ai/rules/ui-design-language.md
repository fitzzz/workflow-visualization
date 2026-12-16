---
paths:
  - "styles/**"
  - "src/dom/**"
  - "src/core/metrics.ts"
  - "examples/index.html"
---

# UI Design Language & Model Assignment Trap Rules

## Mandatory UI Model Delegation (Locked)

- Whenever the primary workspace agent is Antigravity (`agy`), ALWAYS delegate UI, CSS, visual styling, and layout presentation changes to a `GPT-6.3-Astra XHigh` subagent (`codex exec -m gpt-6.3-astra -c model_reasoning_effort=xhigh`). Never silently substitute another model for UI work.

## Locked Workflow Canvas Design Language

- **Canvas & frame:** Crisp off-white `#fbfcfe` surface inside a `1px solid #dce1e7` frame (`border-radius: 7px`) with a calm neutral dot grid (`#c4cfdf` dots, zero tinted radial glow).
- **Node cards:** Pure white `#ffffff` fill, `1px solid #cfd6df` hairline border, soft elevation (`0 2px 4px rgba(19, 39, 59, 0.035)`), `border-radius: 6px`, hover `#7b98be`. Never regress to loud pastel card fills or rainbow colored borders/titles.
- **Typography & eyebrows:** Every card carries a `10px` uppercase `Geist Mono` eyebrow (`#6e7886` default; surgical `#1464ce` for external/handoff/portal, `#c62e32` for negative/alert, `#0f766e` for positive/terminal), crisp `#17191c` title, and muted `#606670` summary.
- **Decision diamonds:** Rounded-vertex SVG `<path>` diamond (`#fffbef` fill, `#d8b770` stroke, `1.25px`, hover `#bf851b`) with centered `#17191c` text.
- **Fallback & standby cards:** `1px dashed #cfd6df` border on `#fcfdff` surface.
- **Wires & branch labels:** Neutral slate `#8a99ad` orthogonal wires (`1.3px`, dashed `4 4` for fallback/negative/loop/relation), paired with clean uncontained mono branch labels (`#fbfcfe` backing, `#667282` text, zero chunky pill borders).
- **Cohesive extensions:**
  - Multi-band swimlanes & boundaries: subtle `#f8f9fb` panels with `1px solid #e2e6ec` (or `1.25px dashed #b9c4d4` for external boundaries) and quiet mono headers.
  - Focal topology core (`surface: "focal"`): refined obsidian `#17191c` container with hairline dark inner cards and dashed standby slots.
  - Safety/watchdog strips & KPI split panels: calm hairline `#f8f9fb`/`#ffffff` surfaces (`1px solid #e7e9ec`), white hairline chips, and `#17191c` tabular `Geist Mono` metrics.
- **Verification:** Re-render screenshots via `npm run examples:screenshots` and inspect both desktop (`1440x900`) and mobile (`390x844`) after every visual change.
