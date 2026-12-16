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
- **Card text** uses `#17191c` for titles and `#606670` for summaries. Eyebrows sit `5px` above the title (`2px` in compact views) with a `1.45` line height. Use `#6e7886` by default, `#1464ce` for external/handoff/portal, `#c62e32` for negative/alert, and `#0f766e` for positive/terminal.
- **Decision diamonds:** Rounded-vertex SVG `<path>` diamond (`#fffbef` fill, `#d8b770` stroke, `1.25px`, hover `#bf851b`) with centered `#17191c` text.
- **Fallback & standby cards:** `1px dashed #cfd6df` border on `#fcfdff` surface.
- **Wires & branch labels** pair neutral slate `#8a99ad` orthogonal wires (`1.3px`, dashed `4 4` for fallback/negative/loop/relation) with borderless uppercase `#667282` labels on `#fbfcfe`.
- **Cohesive extensions:**
  - Multi-band swimlanes & boundaries: subtle `#f8f9fb` panels with `1px solid #e2e6ec` (or `1.25px dashed #b9c4d4` for external boundaries) and quiet mono headers.
  - Focal topology core (`surface: "focal"`): refined obsidian `#17191c` container with hairline dark inner cards and dashed standby slots.
  - Safety/watchdog strips & KPI split panels: calm hairline `#f8f9fb`/`#ffffff` surfaces (`1px solid #e7e9ec`), white hairline chips, and `#17191c` tabular `Geist Mono` metrics.
- **Verification:** Re-render screenshots via `npm run examples:screenshots` and inspect both desktop (`1440x900`) and mobile (`390x844`) after every visual change.

## Locked type scale

Use the bundled Inter Variable and Geist Mono fonts with automatic optical sizing and antialiasing. Every CSS font size, SVG text size and inline text size must use one of these six tokens from `styles/tokens.css`. Only the eyebrow and KPI tokens change in compact views.

| Token | Regular | Compact | Typography and use |
| --- | --- | --- | --- |
| `--wv-fs-eyebrow` | 10px | 9.5px | Uppercase Geist Mono, weight 500 to 550, tracking 0.06em. Use for eyebrows, badges, member chips, guard and section headings, safety titles and KPI metadata. Edge labels use weight 520 and tracking 0.05em. |
| `--wv-fs-body` | 11.5px | 11.5px | Inter Variable 400 with 1.38 line height for prose, guards, legends, notes and tables. Use Geist Mono 500 for telemetry, schedules, values and code references. Zone headers use uppercase Geist Mono 550 with 0.06em tracking. |
| `--wv-fs-chrome` | 12px | 12px | Inter Variable 500 for buttons, tabs, playback controls, safety chips, guard prompts, strip labels and KPI labels. |
| `--wv-fs-title` | 13.5px | 13.5px | Inter Variable 575 with 1.28 line height and -0.01em tracking for standard card titles. Decisions use weight 520 and 1.32 line height. Inspector titles use weight 600. |
| `--wv-fs-hub` | 15px | 15px | Inter Variable 600 with 1.25 line height and -0.015em tracking for hub titles only. |
| `--wv-fs-kpi` | 20px | 18px | Geist Mono 550 with tabular numerals and -0.03em tracking for KPI values. |

Keep the text measurements in `src/core/metrics.ts` aligned with these line heights and letter spacing. Measure uppercase labels as displayed while preserving the original text in the document.
