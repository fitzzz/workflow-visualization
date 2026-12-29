---
paths:
  - "styles/**"
  - "src/dom/**"
  - "src/core/metrics.ts"
  - "examples/index.html"
---

# UI Design Language & Model Assignment Trap Rules

## Mandatory UI Model Delegation (Locked)

When Antigravity (`agy`) is the primary workspace agent, delegate all UI, CSS, visual styling and layout presentation work to `GPT-6.3-Astra XHigh`. Launch a **live, visible** terminal in `herdr-app` via `hc` with native routing. Never use a hidden `codex exec` or silently substitute a different model.

## Locked workflow canvas

The reference applies to the diagram alone. Keep the viewer independent of host names, data and surrounding application controls.

- Use a `#f8fbfe` canvas in a `1px solid #ccd9e6` frame with a 7px radius. Keep the grid fixed to the viewport during zoom and pan. Draw `#58769738` dots on a 16px grid over `radial-gradient(ellipse at center, #e6f4ff88, transparent 64%)`.
- Every workflow box, including four-layer architecture and legacy plan boxes, uses centered text and alignment. Put a short uppercase `#59718a` 10px Geist Mono eyebrow over a concise two-to-four-word Title Case `#17191c` 14px Inter Variable title (16px for hubs). Use a 4px gap (2px compact). Preserve acronyms and allow wrapping. A routine may use its time as the eyebrow. Retain live status dots.
- Keep descriptions and subtext exclusively in the node preview. Never repeat prose on a box or measure it for card geometry. Keep ensemble members, authored badges, rules, facts, fallbacks and source links in that same preview.
- Use white cards with a `1px solid #b8cadd` border, 6px radius and `0 2px 5px rgba(37, 74, 112, 0.055)` shadow. Hover changes text to `#005fc9` and border to `#0874dc`.
- Triggers use `#12243a` fill and border, a white title and a `#c5d4e4` eyebrow.
- Drill targets, portals and external nodes use a dashed `#b8cadd` border and `#175693` title. Show the inline ↗ and reserve its 20px only on cards with a nonempty `drill_to.target`. An unlinked portal or external handoff keeps its centered title and pins its preview on activation. Never use an Open badge.
- Negative and fallback cards use an EXCEPTION eyebrow in `#89520e`, a `#fffcf7` surface, `#e5c59c` border and dashed `#c87127` incoming wires. Keep independent standby slots dashed.
- Decisions show only the centered question inside a white SVG diamond with a 1.35px `#6595c2` stroke. Hover changes the fill to `#f2f9ff` and stroke to `#2d86df`.
- Use rounded orthogonal wires with a 1.6px base stroke. Give each wire a solid 6px canvas-colored halo, including dashed lines. Paint the halos of shared bus legs together before their strokes so real junctions stay connected. Place branch labels near their source after routing and preserve authored Title Case. Keep other edge annotations uppercase. Avoid wires and crossings.
- Give every unblocked wire a single `.wv-wire-ball` with a 3px radius, solid wire-colored fill and 1.6px canvas-colored outline. Keep ports flush. Draw balls above all line halos. Use SVG `animateMotion` with a local `mpath` reference to the exact rounded path, paced over a repeating four-second cycle from source to arrowhead. Stagger sibling branches and keep their slots stable on live updates. Reuse that path for the knockout with `use`.
- Open each view at exactly 100%. Center the visible content on each axis that fits, excluding layout padding. Start overflow with a 16px margin (12px compact) and allow scrolling or panning. Keep hubs centered. Zoom steps must land on 100%. Click `%` to reset to 100% or `[ ]` to fit all.
- Drag directly on the canvas, stage headings or cards to pan, with no "Explore canvas" mode. Prevent text selection there. Keep preview, inspector and panel text selectable.
- Animate only `.wv-stage.wv-navigating` between views from 96% scale and 40% opacity over 0.24s with ease-out. Mount and resize at full opacity. Preserve zoom on resize. Disable transitions and entrance motion and hide the balls for reduced motion and print.
- Write workflow descriptions in short sentences. Separate them with periods instead of semicolons.
- Render `live.signals` as crisp active arrows for cross-group and peer-to-peer flows. Keep signal wires, moving balls and labels above muted base spokes.
- Treat `edge.visibility: "active"` as an activity-gated pathway. Hide it at rest, reveal it with its pill on endpoint hover or pin, and illuminate it when its live edge is active.
- Default swimlanes and sidecars use translucent crystal white (34% white) with a 1px ice-blue `#c6dbee` border. External boundaries use 40% white and a stronger `#91b2d1` dashed outline. Keep the dot grid visible through each surface. Cards stay solid and elevated.
- Share one viewer-scoped diagonal SVG reflection across those panels. Inset the sheen from the outline, with a 1px white highlight along the rounded top edge. In dark mode use translucent deep blue, a muted blue reflection and a pale rim. Switch the fill, reflection, rim and header colors together with CSS tokens. Leave hue palettes and unframed lanes untouched.
- Use cool blue mono headings, with light outlined tags for boundaries and sidecars that adapt to dark mode. Keep safety strips and KPI panels quiet.

### Optional presentations

- Keep minimal cards as the default. For `illustration`, place unboxed artwork over a white outlined nameplate with an optional count. Use 120px art on hubs and 72px on satellites. Target the image perimeter or bottom of the caption. Keep the dot grid stationary and cap automatic zoom at 100%.
- Give each distinct schedule its own `kind: "trigger"`, `presentation: "schedule"` node with a 28px clock and its exact time or cadence on one line. Use regular 400 weight at `--wv-fs-title`, including on hover and focus. Preserve the gold accent and underline. Never bundle schedules into a count label such as `3 Schedules (ET)`.
- Group clocks feeding the same step closely. Merge their leads onto one shared collector rail with a single centered arrowhead. Keep each leg independently highlightable.
- Link sources and destinations use 56px artwork with the name above a muted workflow caption. Align horizontal leads with artwork centers. Use Title Case for names and branch captions, preserving acronyms and times.
- Use one `.wv-preview` for hover, keyboard focus, click, touch and programmatic node selection. Position it above the node or below if space is limited. Clamp it within the viewport and allow scrolling for longer content. Keep text selectable while the pointer moves into it.
- Pin on click or tap and clear the selection on repeat activation, outside press or Escape. A linked title or illustrated link navigates directly. A drillable card eyebrow pins its preview. Preserve toolbar Trace mode and host selection callbacks.
- Use a quiet uppercase eyebrow, title and body. Include only authored or live details, with metadata as text. Avoid chip rows, close buttons and Trace actions in node previews. Show only the explanation for an incoming trigger. Keep a destination icon aligned with the first line of its action. Reserve `.wv-inspector` for safety items and strips. Never show both surfaces at once.
- In architecture tiers, vertically center the columns. Use the same centered eyebrow and title as every other box. The `description` presentation affects column layout only. Keep strong borders for control points and dotted styling for read-only destinations. Omit unrequested rails and legends.

Run `npm run verify` at both browser sizes (1440x900 and 390x844). Rebuild and inspect all ten 1720px-wide examples at 100% zoom with `npm run examples:screenshots`.

## Focal zones and ZoneHue

A zone with `surface: "focal"` defaults to `sapphire`. The six royal hues are `sapphire`, `indigo`, `emerald`, `burgundy`, `amber` and `slate`. Use one hue for the panel, header, card borders, eyebrows, live dots, connecting wires, arrowheads and labels. Keep blocked and active states distinct. An explicit `hue` also works on a standard zone and preserves its header alignment.

- In light mode, use a luminous tinted panel with a crisp outline, white elevated cards, `#17191c` titles and a dashed, lightly tinted standby card.
- In dark mode, use deep jewel tones, lighter card fills, luminous borders and high-contrast text. Switching themes must update the SVG and HTML layers together.
- Only an explicit `hue: "obsidian"` uses the fixed dark palette in both themes. Use `#14171d` for the panel, `#20252e` for cards, `#3c4554` for their borders and `#4f5b6e` for dashed standby borders. Keep the wires legible against the surrounding canvas.

Set `data-hue` on the zone group, rectangles, header, note and cards. Add `data-surface="focal"` only for focal zones. Scope palette properties in `styles/tokens.css`.

## Locked even-integer type scale

Use the bundled Inter Variable and Geist Mono fonts with automatic optical sizing and antialiasing. Every CSS font size, SVG text size and inline text size must use one of these six tokens from `styles/tokens.css`. Use even integer pixel sizes only. Half pixels, other fractions and odd integers are forbidden for font sizes. Only the KPI token changes in compact views.

| Token | Regular | Compact | Typography and use |
| --- | --- | --- | --- |
| `--wv-fs-eyebrow` | 10px | 10px | Uppercase Geist Mono, weight 500 to 550, tracking 0.06em. Use for eyebrows, preview metadata, guard and section headings, safety titles and KPI metadata. Edge labels use weight 520 and tracking 0.05em. |
| `--wv-fs-body` | 12px | 12px | Inter Variable 400 with 1.38 line height for prose, ensemble members, guards, legends, notes and tables. Use Geist Mono 500 for telemetry, values and code references. Zone headers use uppercase Geist Mono 550 with 0.06em tracking. |
| `--wv-fs-chrome` | 12px | 12px | Inter Variable 500 for buttons, tabs, playback controls, safety chips, strip labels and KPI labels. |
| `--wv-fs-title` | 14px | 14px | Inter Variable 575 with 1.28 line height and -0.01em tracking for standard card titles. Decisions use weight 520 and 1.32 line height. Inspector titles use weight 600. |
| `--wv-fs-hub` | 16px | 16px | Inter Variable 600 with 1.25 line height and -0.015em tracking for hub titles and the gallery heading. |
| `--wv-fs-kpi` | 20px | 18px | Geist Mono 550 with tabular numerals and -0.03em tracking for KPI values. |

Keep the text measurements in `src/core/text.ts` and `src/core/metrics.ts` aligned with these line heights and letter spacing. Measure eyebrow text as displayed while preserving the original text in the document.
