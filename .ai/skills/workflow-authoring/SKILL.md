---
name: workflow-authoring
description: Author and validate coordinate-free workflow.v1 JSON documents, multi-altitude hub views, flowcharts, and KPI split panels.
---

# Workflow Authoring (`workflow.v1`)

Use this skill when authoring, migrating, or auditing `workflow.v1` JSON documents or example catalogs in this repository.

## Rules

1. **Author semantics, never coordinates:** Declare `layout` (`hub`, `flow`, `tiers`, or `topology`), `zones` (including `arrange: "tracks"`, `column`, and `surface: "focal"`), `nodes` (including `kind: "routine"` with `schedule`), `edges`, `buses` (including `kind: "manifold"` and `kind: "collector"`), `intersections`, `strips`, and `panel`. Never embed pixel positions.
2. **Center hubs explicitly:** Every `layout: "hub"` view must set `center_node_id` to the focal hub node so the camera centers that group with `<= 1.0px` error.
3. **Satisfy strict semantic rules:**
   - Every `decision` node needs at least two outgoing edges.
   - Every `ensemble` node needs at least two `members`.
   - Every `manifold` bus needs 1 source and at least 2 targets.
   - Every `topology` view needs at least 1 declared zone.
   - Flow graphs cannot contain non-`loop` cycles.
   - Never include Unicode `U+2014` em dashes or secret prefixes (`sk-`, `ghp_`, etc.).
4. **Choose presentation only when needed.** Use the [node presentation guide](../../../README.md#optional-node-presentations). External schedules and callers are trigger nodes pointing to an incoming trigger. Linked destinations use `drill_to`. Never bundle multiple schedules into a count label like `"3 Schedules (ET)"` or `"7 Schedules"`; list every distinct schedule explicitly as its own `presentation: "schedule"` trigger node (each with its exact time/cadence label and binding) feeding the target step. Use embedded PNG or SVG data for portable artwork and source-side branch captions. Give each box a concise two-to-four-word Title Case title. Put prose in the preview through `summary` or `detail.summary`, including for architecture tiers, and use periods to separate sentences instead of semicolons (`;`). Keep safety strips opt-in.
5. **Validate before shipping:** Run `npm test` and `npm run verify:agnosticism` after any schema or fixture update.
