// src/schema/validate.ts
var ID_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/;
var TARGET_REF_RE = /^[a-z0-9][a-z0-9._/-]{0,120}(#[a-z0-9][a-z0-9._-]{0,79})?$/;
var SIGNAL_RE = /^[a-z0-9][a-z0-9._-]*\.v[1-9][0-9]*$/;
var SECRET_RE = /\b(?:sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{10,}|xoxb-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{12,})/;
var TONES = new Set([
  "neutral",
  "anchor",
  "internal",
  "external",
  "decision",
  "positive",
  "fast",
  "negative",
  "judgment"
]);
var STATUS_STATES = new Set(["live", "pilot", "shadow", "paused", "draft", "closed", "readonly"]);
var ACTOR_KINDS = new Set(["internal", "external", "human", "schedule"]);
var LAYOUT_MODES = new Set(["hub", "flow", "tiers", "topology"]);
var DIRECTIONS = new Set(["TB", "LR"]);
var ZONE_KINDS = new Set(["stage", "boundary", "lane"]);
var ZONE_BORDERS = new Set(["solid", "dashed", "none"]);
var ZONE_ARRANGES = new Set(["flow", "row", "column", "tracks"]);
var ZONE_PLACEMENTS = new Set(["stack", "beside"]);
var ZONE_COLUMNS = new Set(["left", "center", "right"]);
var ZONE_SURFACES = new Set(["default", "focal"]);
var ZONE_HUES = new Set(["sapphire", "indigo", "emerald", "burgundy", "amber", "slate", "obsidian"]);
var NODE_KINDS = new Set([
  "hub",
  "group",
  "unit",
  "trigger",
  "step",
  "decision",
  "ensemble",
  "outcome",
  "terminal",
  "portal",
  "routine"
]);
var NODE_BORDERS = new Set(["plain", "strong", "dashed", "dotted"]);
var QUORUMS = new Set(["all", "majority", "any"]);
var NOTIFY_MODES = new Set(["silent", "brief", "alert", "summary"]);
var EDGE_KINDS = new Set(["flow", "branch", "handoff", "return", "fallback", "loop", "relation"]);
var EDGE_STYLES = new Set(["solid", "dashed", "dotted"]);
var PORT_HINTS = new Set(["auto", "east", "south", "north", "west"]);
var BUS_KINDS = new Set(["splitter", "collector", "outcome-bar", "manifold"]);
var INTERSECTION_DIRS = new Set(["inbound", "outbound", "bidirectional"]);
var STRIP_KINDS = new Set(["control", "safety", "notice"]);
var KPI_UNITS = new Set(["count", "percent", "currency", "duration", "rate", "state"]);
var KPI_GOOD = new Set(["up", "down", "band"]);
var CONTROL_KINDS = new Set(["stop-resume", "mode-switch", "replay"]);
var PARITY_NODE_KINDS = new Set(["outcome", "step", "decision", "unit"]);
function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function validateDocument(input, opts) {
  const errors = [];
  const warnings = [];
  const detectedProfile = opts?.profile ?? (isPlainObject(input) && isPlainObject(input.ext) && input.ext.profile === "legacy-plan-v1" ? "legacy-plan-v1" : "strict");
  const strict = detectedProfile === "strict";
  const err = (code, path, message) => {
    errors.push({ code, path, message, severity: "error" });
  };
  const warn = (code, path, message) => {
    warnings.push({ code, path, message, severity: "warning" });
  };
  const checkAllowedKeys = (obj, allowed, path) => {
    for (const key of Object.keys(obj)) {
      if (!allowed.has(key)) {
        err("additional-property", `${path}.${key}`, `Unexpected property "${key}".`);
      }
    }
  };
  const checkString = (val, path, limits = {}) => {
    if (val === undefined) {
      if (limits.required)
        err("required", path, "Missing required string.");
      return;
    }
    if (typeof val !== "string") {
      err("type", path, "Expected string.");
      return;
    }
    if (limits.min !== undefined && val.length < limits.min) {
      err("min-length", path, `String length ${val.length} is shorter than minimum ${limits.min}.`);
    }
    if (limits.max !== undefined && val.length > limits.max) {
      if (strict || !limits.relaxMax) {
        err("max-length", path, `String length ${val.length} exceeds maximum ${limits.max}.`);
      } else {
        warn("max-length-legacy", path, `String length ${val.length} exceeds strict cap ${limits.max}.`);
      }
    }
    if (limits.pattern && !limits.pattern.test(val)) {
      err("pattern", path, `String "${val}" does not match required pattern.`);
    }
  };
  const EM_DASH = String.fromCharCode(8212);
  const scanStrings = (val, path) => {
    if (typeof val === "string") {
      if (val.includes(EM_DASH)) {
        if (strict) {
          err("em-dash", path, "Unicode U+2014 em dash is disallowed in strict profile.");
        } else {
          warn("em-dash", path, "Unicode U+2014 em dash found in legacy document.");
        }
      }
      if (SECRET_RE.test(val)) {
        err("secret-hygiene", path, "String matches a restricted credential prefix.");
      }
      return;
    }
    if (Array.isArray(val)) {
      for (let i = 0;i < val.length; i++)
        scanStrings(val[i], `${path}[${i}]`);
      return;
    }
    if (isPlainObject(val)) {
      for (const [k, v] of Object.entries(val))
        scanStrings(v, `${path}.${k}`);
    }
  };
  if (!isPlainObject(input)) {
    err("type", "$", "Document root must be an object.");
    return { valid: false, errors, warnings };
  }
  scanStrings(input, "$");
  checkAllowedKeys(input, new Set([
    "schema_version",
    "id",
    "eyebrow",
    "title",
    "subtitle",
    "status",
    "cadence",
    "actors",
    "root_view",
    "views",
    "tabs",
    "sync",
    "ext"
  ]), "$");
  if (input.schema_version !== "workflow.v1") {
    err("schema-version", "$.schema_version", 'schema_version must be "workflow.v1".');
  }
  checkString(input.id, "$.id", { required: true, pattern: ID_RE });
  checkString(input.eyebrow, "$.eyebrow", { min: 1, max: 48 });
  checkString(input.title, "$.title", { required: true, min: 1, max: 72, relaxMax: true });
  checkString(input.subtitle, "$.subtitle", { max: 140, relaxMax: true });
  checkString(input.cadence, "$.cadence", { max: 72 });
  checkString(input.root_view, "$.root_view", { required: true, pattern: ID_RE });
  if (input.status !== undefined) {
    if (!isPlainObject(input.status)) {
      err("type", "$.status", "status must be an object.");
    } else {
      checkAllowedKeys(input.status, new Set(["label", "state"]), "$.status");
      checkString(input.status.label, "$.status.label", { required: true, min: 1, max: 28 });
      if (typeof input.status.state !== "string" || !STATUS_STATES.has(input.status.state)) {
        err("enum", "$.status.state", "Invalid status.state.");
      }
    }
  }
  const actorIds = new Set;
  if (input.actors !== undefined) {
    if (!isPlainObject(input.actors)) {
      err("type", "$.actors", "actors must be an object.");
    } else {
      for (const [aId, actor] of Object.entries(input.actors)) {
        actorIds.add(aId);
        const aPath = `$.actors.${aId}`;
        if (!ID_RE.test(aId))
          err("pattern", aPath, "Invalid actor key.");
        if (!isPlainObject(actor)) {
          err("type", aPath, "Actor must be an object.");
          continue;
        }
        checkAllowedKeys(actor, new Set(["label", "kind", "tone"]), aPath);
        checkString(actor.label, `${aPath}.label`, { required: true, min: 1, max: 36 });
        if (typeof actor.kind !== "string" || !ACTOR_KINDS.has(actor.kind)) {
          err("enum", `${aPath}.kind`, "Invalid actor.kind.");
        }
        if (actor.tone !== undefined && (typeof actor.tone !== "string" || !TONES.has(actor.tone))) {
          err("enum", `${aPath}.tone`, "Invalid actor.tone.");
        }
      }
    }
  }
  if (input.sync !== undefined) {
    if (!isPlainObject(input.sync)) {
      err("type", "$.sync", "sync must be an object.");
    } else {
      checkAllowedKeys(input.sync, new Set(["sources", "inventory_cmd", "parity"]), "$.sync");
      if (!Array.isArray(input.sync.sources) || input.sync.sources.length < 1) {
        err("required", "$.sync.sources", "sync.sources must be a non-empty array.");
      } else {
        input.sync.sources.forEach((s, idx) => checkString(s, `$.sync.sources[${idx}]`, { min: 1, max: 160 }));
      }
      checkString(input.sync.inventory_cmd, "$.sync.inventory_cmd", { max: 160 });
      if (input.sync.parity !== undefined) {
        if (!Array.isArray(input.sync.parity)) {
          err("type", "$.sync.parity", "sync.parity must be an array.");
        } else {
          input.sync.parity.forEach((p, idx) => {
            const pPath = `$.sync.parity[${idx}]`;
            if (!isPlainObject(p)) {
              err("type", pPath, "Parity entry must be an object.");
              return;
            }
            checkAllowedKeys(p, new Set(["file", "symbol", "node_kind"]), pPath);
            checkString(p.file, `${pPath}.file`, { required: true, min: 1, max: 160 });
            checkString(p.symbol, `${pPath}.symbol`, { required: true, min: 1, max: 96 });
            if (typeof p.node_kind !== "string" || !PARITY_NODE_KINDS.has(p.node_kind)) {
              err("enum", `${pPath}.node_kind`, "Invalid parity node_kind.");
            }
          });
        }
      }
    }
  }
  const validateDetail = (detail, path) => {
    if (detail === undefined)
      return;
    if (!isPlainObject(detail)) {
      err("type", path, "detail must be an object.");
      return;
    }
    checkAllowedKeys(detail, new Set(["summary", "bullets", "rules", "fallback", "effects", "facts", "links", "source"]), path);
    checkString(detail.summary, `${path}.summary`, { max: 220, relaxMax: true });
    checkString(detail.fallback, `${path}.fallback`, { max: 220, relaxMax: true });
    if (detail.bullets !== undefined) {
      if (!Array.isArray(detail.bullets))
        err("type", `${path}.bullets`, "bullets must be an array.");
      else {
        if (strict && detail.bullets.length > 6)
          err("max-items", `${path}.bullets`, "Max 6 bullets.");
        detail.bullets.forEach((b, i) => checkString(b, `${path}.bullets[${i}]`, { min: 1, max: 130, relaxMax: true }));
      }
    }
    if (detail.effects !== undefined) {
      if (!Array.isArray(detail.effects))
        err("type", `${path}.effects`, "effects must be an array.");
      else {
        if (strict && detail.effects.length > 5)
          err("max-items", `${path}.effects`, "Max 5 effects.");
        detail.effects.forEach((ef, i) => checkString(ef, `${path}.effects[${i}]`, { min: 1, max: 110, relaxMax: true }));
      }
    }
    if (detail.rules !== undefined) {
      if (!Array.isArray(detail.rules))
        err("type", `${path}.rules`, "rules must be an array.");
      else {
        if (strict && detail.rules.length > 8)
          err("max-items", `${path}.rules`, "Max 8 rules.");
        detail.rules.forEach((r, i) => {
          const rp = `${path}.rules[${i}]`;
          if (!isPlainObject(r)) {
            err("type", rp, "Rule must be an object.");
            return;
          }
          checkAllowedKeys(r, new Set(["label", "ref", "binds"]), rp);
          checkString(r.label, `${rp}.label`, { required: true, min: 1, max: 36, relaxMax: true });
          checkString(r.ref, `${rp}.ref`, { max: 120 });
          checkString(r.binds, `${rp}.binds`, { max: 64 });
        });
      }
    }
    if (detail.facts !== undefined) {
      if (!Array.isArray(detail.facts))
        err("type", `${path}.facts`, "facts must be an array.");
      else {
        if (strict && detail.facts.length > 6)
          err("max-items", `${path}.facts`, "Max 6 facts.");
        detail.facts.forEach((f, i) => {
          const fp = `${path}.facts[${i}]`;
          if (!isPlainObject(f)) {
            err("type", fp, "Fact must be an object.");
            return;
          }
          checkAllowedKeys(f, new Set(["label", "value"]), fp);
          checkString(f.label, `${fp}.label`, { required: true, min: 1, max: 32, relaxMax: true });
          checkString(f.value, `${fp}.value`, { required: true, min: 1, max: 64, relaxMax: true });
        });
      }
    }
    if (detail.links !== undefined) {
      if (!Array.isArray(detail.links))
        err("type", `${path}.links`, "links must be an array.");
      else {
        if (strict && detail.links.length > 6)
          err("max-items", `${path}.links`, "Max 6 links.");
        detail.links.forEach((l, i) => {
          const lp = `${path}.links[${i}]`;
          if (!isPlainObject(l)) {
            err("type", lp, "Link must be an object.");
            return;
          }
          checkAllowedKeys(l, new Set(["label", "ref"]), lp);
          checkString(l.label, `${lp}.label`, { required: true, min: 1, max: 40 });
          checkString(l.ref, `${lp}.ref`, { required: true, min: 1, max: 160 });
        });
      }
    }
    if (detail.source !== undefined) {
      if (!Array.isArray(detail.source))
        err("type", `${path}.source`, "source must be an array.");
      else {
        if (strict && detail.source.length > 6)
          err("max-items", `${path}.source`, "Max 6 source bindings.");
        detail.source.forEach((s, i) => {
          const sp = `${path}.source[${i}]`;
          if (!isPlainObject(s)) {
            err("type", sp, "Source binding must be an object.");
            return;
          }
          checkAllowedKeys(s, new Set(["path", "symbol", "constant", "equals"]), sp);
          checkString(s.path, `${sp}.path`, { required: true, min: 1, max: 200 });
          checkString(s.symbol, `${sp}.symbol`, { min: 1, max: 96 });
          checkString(s.constant, `${sp}.constant`, { min: 1, max: 96 });
          if (s.equals !== undefined && typeof s.equals !== "string" && typeof s.equals !== "number" && typeof s.equals !== "boolean") {
            err("type", `${sp}.equals`, "equals must be string, number, or boolean.");
          }
        });
      }
    }
  };
  if (!isPlainObject(input.views) || Object.keys(input.views).length < 1) {
    err("required", "$.views", "views must be a non-empty object.");
    return { valid: false, errors, warnings };
  }
  if (typeof input.root_view === "string" && !(input.root_view in input.views)) {
    err("root-view-missing", "$.root_view", `root_view "${input.root_view}" not found in views.`);
  }
  if (input.tabs !== undefined) {
    if (!Array.isArray(input.tabs)) {
      err("type", "$.tabs", "tabs must be an array.");
    } else {
      input.tabs.forEach((t, idx) => {
        const tp = `$.tabs[${idx}]`;
        if (!isPlainObject(t)) {
          err("type", tp, "Tab must be an object.");
          return;
        }
        checkAllowedKeys(t, new Set(["id", "label", "view_id"]), tp);
        checkString(t.id, `${tp}.id`, { required: true, pattern: ID_RE });
        checkString(t.label, `${tp}.label`, { required: true, min: 1, max: 36 });
        checkString(t.view_id, `${tp}.view_id`, { required: true, pattern: ID_RE });
        if (typeof t.view_id === "string" && !(t.view_id in input.views)) {
          err("tab-view-missing", `${tp}.view_id`, `Tab view_id "${t.view_id}" does not exist.`);
        }
      });
    }
  }
  for (const [viewKey, rawView] of Object.entries(input.views)) {
    const vp = `$.views.${viewKey}`;
    if (!isPlainObject(rawView)) {
      err("type", vp, "View must be an object.");
      continue;
    }
    checkAllowedKeys(rawView, new Set([
      "id",
      "title",
      "summary",
      "layout",
      "direction",
      "center_node_id",
      "zones",
      "nodes",
      "edges",
      "buses",
      "intersections",
      "strips",
      "panel",
      "examples"
    ]), vp);
    checkString(rawView.id, `${vp}.id`, { required: true, pattern: ID_RE });
    if (rawView.id !== viewKey) {
      err("view-id-mismatch", `${vp}.id`, `View id "${String(rawView.id)}" must match key "${viewKey}".`);
    }
    checkString(rawView.title, `${vp}.title`, { required: true, min: 1, max: 64, relaxMax: true });
    checkString(rawView.summary, `${vp}.summary`, { max: 160, relaxMax: true });
    if (typeof rawView.layout !== "string" || !LAYOUT_MODES.has(rawView.layout)) {
      err("enum", `${vp}.layout`, "Invalid view.layout.");
    }
    if (rawView.direction !== undefined && (typeof rawView.direction !== "string" || !DIRECTIONS.has(rawView.direction))) {
      err("enum", `${vp}.direction`, "Invalid view.direction.");
    }
    const allViewIds = new Set;
    const zoneIds = new Set;
    const nodeIds = new Set;
    const endpointIds = new Set;
    const registerId = (id, path, bucket) => {
      if (typeof id !== "string")
        return;
      if (allViewIds.has(id)) {
        err("duplicate-id", path, `Duplicate id "${id}" within view "${viewKey}".`);
      }
      allViewIds.add(id);
      if (bucket === "zone") {
        zoneIds.add(id);
        endpointIds.add(id);
      } else if (bucket === "node") {
        nodeIds.add(id);
        endpointIds.add(id);
      }
    };
    const rawZones = Array.isArray(rawView.zones) ? rawView.zones : [];
    if (rawView.zones !== undefined && !Array.isArray(rawView.zones)) {
      err("type", `${vp}.zones`, "zones must be an array.");
    }
    if (strict && rawZones.length > 8) {
      err("max-items", `${vp}.zones`, `View has ${rawZones.length} zones; maximum is 8.`);
    }
    rawZones.forEach((z, idx) => {
      const zp = `${vp}.zones[${idx}]`;
      if (!isPlainObject(z)) {
        err("type", zp, "Zone must be an object.");
        return;
      }
      checkAllowedKeys(z, new Set([
        "id",
        "kind",
        "label",
        "note",
        "actor",
        "tone",
        "border",
        "arrange",
        "placement",
        "beside_zone_id",
        "column",
        "surface",
        "hue",
        "order"
      ]), zp);
      checkString(z.id, `${zp}.id`, { required: true, pattern: ID_RE });
      registerId(z.id, `${zp}.id`, "zone");
      if (typeof z.kind !== "string" || !ZONE_KINDS.has(z.kind))
        err("enum", `${zp}.kind`, "Invalid zone.kind.");
      checkString(z.label, `${zp}.label`, { required: true, min: 1, max: 48, relaxMax: true });
      checkString(z.note, `${zp}.note`, { max: 48, relaxMax: true });
      if (z.actor !== undefined && (typeof z.actor !== "string" || !actorIds.has(z.actor))) {
        err("unknown-actor", `${zp}.actor`, `Actor "${String(z.actor)}" is not declared in doc.actors.`);
      }
      if (z.tone !== undefined && (typeof z.tone !== "string" || !TONES.has(z.tone))) {
        err("enum", `${zp}.tone`, "Invalid zone.tone.");
      }
      if (z.border !== undefined && (typeof z.border !== "string" || !ZONE_BORDERS.has(z.border))) {
        err("enum", `${zp}.border`, "Invalid zone.border.");
      }
      if (z.arrange !== undefined && (typeof z.arrange !== "string" || !ZONE_ARRANGES.has(z.arrange))) {
        err("enum", `${zp}.arrange`, "Invalid zone.arrange.");
      }
      if (z.placement !== undefined && (typeof z.placement !== "string" || !ZONE_PLACEMENTS.has(z.placement))) {
        err("enum", `${zp}.placement`, "Invalid zone.placement.");
      }
      if (z.column !== undefined && (typeof z.column !== "string" || !ZONE_COLUMNS.has(z.column))) {
        err("enum", `${zp}.column`, "Invalid zone.column.");
      }
      if (z.surface !== undefined && (typeof z.surface !== "string" || !ZONE_SURFACES.has(z.surface))) {
        err("enum", `${zp}.surface`, "Invalid zone.surface.");
      }
      if (z.hue !== undefined && (typeof z.hue !== "string" || !ZONE_HUES.has(z.hue))) {
        err("enum", `${zp}.hue`, "Invalid zone.hue.");
      }
      if (z.order !== undefined && (!Number.isInteger(z.order) || z.order < 0)) {
        err("type", `${zp}.order`, "zone.order must be a non-negative integer.");
      }
    });
    rawZones.forEach((z, idx) => {
      if (isPlainObject(z) && z.beside_zone_id !== undefined) {
        if (typeof z.beside_zone_id !== "string" || !zoneIds.has(z.beside_zone_id)) {
          err("missing-ref", `${vp}.zones[${idx}].beside_zone_id`, `beside_zone_id "${String(z.beside_zone_id)}" does not resolve to a zone in this view.`);
        }
      }
    });
    const rawNodes = Array.isArray(rawView.nodes) ? rawView.nodes : [];
    if (!Array.isArray(rawView.nodes) || rawNodes.length < 1) {
      err("required", `${vp}.nodes`, "nodes must be a non-empty array.");
    }
    if (strict && rawNodes.length > 40) {
      err("max-items", `${vp}.nodes`, `View has ${rawNodes.length} nodes; maximum is 40.`);
    }
    const nodesByZone = new Map;
    const parsedNodes = [];
    rawNodes.forEach((n, idx) => {
      const np = `${vp}.nodes[${idx}]`;
      if (!isPlainObject(n)) {
        err("type", np, "Node must be an object.");
        return;
      }
      parsedNodes.push(n);
      checkAllowedKeys(n, new Set([
        "id",
        "was",
        "entity_id",
        "kind",
        "zone_id",
        "actor",
        "tone",
        "border",
        "standby",
        "label",
        "summary",
        "schedule",
        "badges",
        "visual_key",
        "members",
        "quorum",
        "inline_fallback",
        "guards",
        "notify",
        "metric_id",
        "binds",
        "drill_to",
        "change_mark",
        "detail"
      ]), np);
      checkString(n.id, `${np}.id`, { required: true, pattern: ID_RE });
      registerId(n.id, `${np}.id`, "node");
      if (typeof n.kind !== "string" || !NODE_KINDS.has(n.kind)) {
        err("enum", `${np}.kind`, "Invalid node.kind.");
      }
      checkString(n.label, `${np}.label`, { required: true, min: 1, max: 40, relaxMax: true });
      checkString(n.summary, `${np}.summary`, { max: 64, relaxMax: true });
      checkString(n.schedule, `${np}.schedule`, { min: 1, max: 32 });
      checkString(n.entity_id, `${np}.entity_id`, { min: 1, max: 96 });
      checkString(n.visual_key, `${np}.visual_key`, { min: 1, max: 48 });
      checkString(n.metric_id, `${np}.metric_id`, { pattern: ID_RE });
      checkString(n.binds, `${np}.binds`, { min: 1, max: 64 });
      if (n.was !== undefined) {
        if (!Array.isArray(n.was))
          err("type", `${np}.was`, "was must be an array.");
        else
          n.was.forEach((w, i) => checkString(w, `${np}.was[${i}]`, { pattern: ID_RE }));
      }
      if (n.zone_id !== undefined) {
        if (typeof n.zone_id !== "string" || !zoneIds.has(n.zone_id)) {
          err("missing-ref", `${np}.zone_id`, `zone_id "${String(n.zone_id)}" not found.`);
        } else if (typeof n.id === "string") {
          const list = nodesByZone.get(n.zone_id) ?? [];
          list.push(n.id);
          nodesByZone.set(n.zone_id, list);
        }
      }
      if (n.actor !== undefined && (typeof n.actor !== "string" || !actorIds.has(n.actor))) {
        err("unknown-actor", `${np}.actor`, `Actor "${String(n.actor)}" not found in doc.actors.`);
      }
      if (n.tone !== undefined && (typeof n.tone !== "string" || !TONES.has(n.tone))) {
        err("enum", `${np}.tone`, "Invalid node.tone.");
      }
      if (n.border !== undefined && (typeof n.border !== "string" || !NODE_BORDERS.has(n.border))) {
        err("enum", `${np}.border`, "Invalid node.border.");
      }
      if (n.standby !== undefined && typeof n.standby !== "boolean") {
        err("type", `${np}.standby`, "standby must be boolean.");
      }
      if (n.badges !== undefined) {
        if (!Array.isArray(n.badges))
          err("type", `${np}.badges`, "badges must be an array.");
        else {
          if (strict && n.badges.length > 2)
            err("max-items", `${np}.badges`, "Max 2 badges per node.");
          n.badges.forEach((b, i) => checkString(b, `${np}.badges[${i}]`, { min: 1, max: 24 }));
        }
      }
      if (n.members !== undefined) {
        if (!Array.isArray(n.members))
          err("type", `${np}.members`, "members must be an array.");
        else {
          if (strict && n.members.length > 4)
            err("max-items", `${np}.members`, "Max 4 members.");
          n.members.forEach((m, i) => checkString(m, `${np}.members[${i}]`, { min: 1, max: 24 }));
        }
      }
      if (n.quorum !== undefined && (typeof n.quorum !== "string" || !QUORUMS.has(n.quorum))) {
        err("enum", `${np}.quorum`, "Invalid quorum.");
      }
      if (n.notify !== undefined && (typeof n.notify !== "string" || !NOTIFY_MODES.has(n.notify))) {
        err("enum", `${np}.notify`, "Invalid notify.");
      }
      if (n.inline_fallback !== undefined) {
        if (!isPlainObject(n.inline_fallback)) {
          err("type", `${np}.inline_fallback`, "inline_fallback must be an object.");
        } else {
          checkAllowedKeys(n.inline_fallback, new Set(["label", "summary"]), `${np}.inline_fallback`);
          checkString(n.inline_fallback.label, `${np}.inline_fallback.label`, { required: true, min: 1, max: 28 });
          checkString(n.inline_fallback.summary, `${np}.inline_fallback.summary`, { required: true, min: 1, max: 56 });
        }
      }
      if (n.guards !== undefined) {
        if (!isPlainObject(n.guards)) {
          err("type", `${np}.guards`, "guards must be an object.");
        } else {
          checkAllowedKeys(n.guards, new Set(["label", "items"]), `${np}.guards`);
          checkString(n.guards.label, `${np}.guards.label`, { required: true, min: 1, max: 24 });
          if (!Array.isArray(n.guards.items) || n.guards.items.length < 1 || n.guards.items.length > 4) {
            err("range", `${np}.guards.items`, "guards.items must have 1 to 4 entries.");
          } else {
            n.guards.items.forEach((gi, i) => checkString(gi, `${np}.guards.items[${i}]`, { min: 1, max: 48 }));
          }
        }
      }
      if (n.drill_to !== undefined) {
        if (!isPlainObject(n.drill_to)) {
          err("type", `${np}.drill_to`, "drill_to must be an object.");
        } else {
          checkAllowedKeys(n.drill_to, new Set(["target", "view_id", "focus_node_id", "presentation"]), `${np}.drill_to`);
          checkString(n.drill_to.target, `${np}.drill_to.target`, { required: true, pattern: TARGET_REF_RE });
          checkString(n.drill_to.view_id, `${np}.drill_to.view_id`, { pattern: ID_RE });
          checkString(n.drill_to.focus_node_id, `${np}.drill_to.focus_node_id`, { pattern: ID_RE });
          if (n.drill_to.presentation !== undefined && n.drill_to.presentation !== "replace" && n.drill_to.presentation !== "split") {
            err("enum", `${np}.drill_to.presentation`, "Invalid presentation.");
          }
        }
      }
      if (n.change_mark !== undefined) {
        if (!isPlainObject(n.change_mark)) {
          err("type", `${np}.change_mark`, "change_mark must be an object.");
        } else {
          checkAllowedKeys(n.change_mark, new Set(["kind", "explanation", "ref_id"]), `${np}.change_mark`);
          if (n.change_mark.kind !== "added" && n.change_mark.kind !== "updated") {
            err("enum", `${np}.change_mark.kind`, "Invalid change_mark.kind.");
          }
          checkString(n.change_mark.explanation, `${np}.change_mark.explanation`, {
            required: true,
            min: 1,
            max: 220
          });
          checkString(n.change_mark.ref_id, `${np}.change_mark.ref_id`, { max: 64 });
        }
      }
      validateDetail(n.detail, `${np}.detail`);
      if (n.kind === "ensemble") {
        if (!Array.isArray(n.members) || n.members.length < 2) {
          err("ensemble-members", `${np}.members`, "Ensemble node must declare at least 2 members.");
        }
      }
      if (n.kind === "decision" && strict && typeof n.label === "string" && n.label.length > 28) {
        err("decision-label-length", `${np}.label`, "Decision label must be <= 28 chars in strict profile.");
      }
    });
    if (rawView.layout === "hub") {
      if (typeof rawView.center_node_id !== "string" || !nodeIds.has(rawView.center_node_id)) {
        err("hub-center-missing", `${vp}.center_node_id`, "Hub layout requires center_node_id referencing an existing node in the view.");
      }
    }
    if (rawView.layout === "topology" && rawZones.length < 1) {
      err("topology-zones-missing", `${vp}.zones`, "Topology layout requires at least one declared zone.");
    }
    const rawEdges = Array.isArray(rawView.edges) ? rawView.edges : [];
    if (!Array.isArray(rawView.edges)) {
      err("required", `${vp}.edges`, "edges must be an array.");
    }
    const decisionOutLabels = new Map;
    const flowAdj = new Map;
    const addAdj = (from, to) => {
      const fromNodes = zoneIds.has(from) ? nodesByZone.get(from) ?? [] : [from];
      const toNodes = zoneIds.has(to) ? nodesByZone.get(to) ?? [] : [to];
      for (const fn of fromNodes) {
        const set = flowAdj.get(fn) ?? new Set;
        for (const tn of toNodes)
          set.add(tn);
        flowAdj.set(fn, set);
      }
    };
    rawEdges.forEach((e, idx) => {
      const ep = `${vp}.edges[${idx}]`;
      if (!isPlainObject(e)) {
        err("type", ep, "Edge must be an object.");
        return;
      }
      checkAllowedKeys(e, new Set(["id", "from", "to", "kind", "label", "tone", "style", "port_hint", "bidirectional", "detail"]), ep);
      checkString(e.id, `${ep}.id`, { required: true, pattern: ID_RE });
      registerId(e.id, `${ep}.id`, "other");
      checkString(e.from, `${ep}.from`, { required: true, pattern: ID_RE });
      checkString(e.to, `${ep}.to`, { required: true, pattern: ID_RE });
      if (typeof e.from === "string" && !endpointIds.has(e.from)) {
        err("missing-ref", `${ep}.from`, `Edge from "${e.from}" does not exist in view.`);
      }
      if (typeof e.to === "string" && !endpointIds.has(e.to)) {
        err("missing-ref", `${ep}.to`, `Edge to "${e.to}" does not exist in view.`);
      }
      if (e.kind !== undefined && (typeof e.kind !== "string" || !EDGE_KINDS.has(e.kind))) {
        err("enum", `${ep}.kind`, "Invalid edge.kind.");
      }
      checkString(e.label, `${ep}.label`, { max: 32, relaxMax: true });
      if (e.tone !== undefined && (typeof e.tone !== "string" || !TONES.has(e.tone))) {
        err("enum", `${ep}.tone`, "Invalid edge.tone.");
      }
      if (e.style !== undefined && (typeof e.style !== "string" || !EDGE_STYLES.has(e.style))) {
        err("enum", `${ep}.style`, "Invalid edge.style.");
      }
      if (e.port_hint !== undefined && (typeof e.port_hint !== "string" || !PORT_HINTS.has(e.port_hint))) {
        err("enum", `${ep}.port_hint`, "Invalid edge.port_hint.");
      }
      if (e.bidirectional !== undefined && typeof e.bidirectional !== "boolean") {
        err("type", `${ep}.bidirectional`, "bidirectional must be boolean.");
      }
      if (e.detail !== undefined) {
        if (!isPlainObject(e.detail))
          err("type", `${ep}.detail`, "Edge detail must be an object.");
        else {
          checkAllowedKeys(e.detail, new Set(["summary", "contract"]), `${ep}.detail`);
          checkString(e.detail.summary, `${ep}.detail.summary`, { max: 180 });
          checkString(e.detail.contract, `${ep}.detail.contract`, { max: 120 });
        }
      }
      if (typeof e.from === "string" && typeof e.to === "string" && endpointIds.has(e.from) && endpointIds.has(e.to)) {
        const labels = decisionOutLabels.get(e.from) ?? [];
        labels.push(typeof e.label === "string" ? e.label.trim() : "");
        decisionOutLabels.set(e.from, labels);
        if (e.kind !== "loop") {
          addAdj(e.from, e.to);
        }
      }
    });
    const rawBuses = Array.isArray(rawView.buses) ? rawView.buses : [];
    if (rawView.buses !== undefined && !Array.isArray(rawView.buses)) {
      err("type", `${vp}.buses`, "buses must be an array.");
    }
    rawBuses.forEach((b, idx) => {
      const bp = `${vp}.buses[${idx}]`;
      if (!isPlainObject(b)) {
        err("type", bp, "Bus must be an object.");
        return;
      }
      checkAllowedKeys(b, new Set(["id", "kind", "sources", "targets", "trunk_label", "tone"]), bp);
      checkString(b.id, `${bp}.id`, { required: true, pattern: ID_RE });
      registerId(b.id, `${bp}.id`, "other");
      if (typeof b.kind !== "string" || !BUS_KINDS.has(b.kind)) {
        err("enum", `${bp}.kind`, "Invalid bus.kind.");
      }
      checkString(b.trunk_label, `${bp}.trunk_label`, { max: 40 });
      if (b.tone !== undefined && (typeof b.tone !== "string" || !TONES.has(b.tone))) {
        err("enum", `${bp}.tone`, "Invalid bus.tone.");
      }
      const srcs = Array.isArray(b.sources) ? b.sources : [];
      if (!Array.isArray(b.sources) || srcs.length < 1) {
        err("required", `${bp}.sources`, "bus.sources must be non-empty.");
      } else {
        srcs.forEach((s, si) => {
          if (typeof s !== "string" || !endpointIds.has(s)) {
            err("missing-ref", `${bp}.sources[${si}]`, `Bus source "${String(s)}" not found.`);
          }
        });
      }
      const tgts = Array.isArray(b.targets) ? b.targets : [];
      if (!Array.isArray(b.targets) || tgts.length < 1) {
        err("required", `${bp}.targets`, "bus.targets must be non-empty.");
      } else {
        tgts.forEach((t, ti) => {
          const tp = `${bp}.targets[${ti}]`;
          if (!isPlainObject(t)) {
            err("type", tp, "Bus target must be an object.");
            return;
          }
          checkAllowedKeys(t, new Set(["id", "label", "tone"]), tp);
          if (typeof t.id !== "string" || !endpointIds.has(t.id)) {
            err("missing-ref", `${tp}.id`, `Bus target "${String(t.id)}" not found.`);
          }
          checkString(t.label, `${tp}.label`, { max: 32 });
          if (t.tone !== undefined && (typeof t.tone !== "string" || !TONES.has(t.tone))) {
            err("enum", `${tp}.tone`, "Invalid bus target tone.");
          }
          for (const s of srcs) {
            if (typeof s === "string" && endpointIds.has(s) && typeof t.id === "string" && endpointIds.has(t.id)) {
              addAdj(s, t.id);
              const labels = decisionOutLabels.get(s) ?? [];
              labels.push(typeof t.label === "string" ? t.label.trim() : "");
              decisionOutLabels.set(s, labels);
            }
          }
        });
      }
      if (b.kind === "manifold" && strict) {
        if (srcs.length !== 1) {
          err("manifold-source", `${bp}.sources`, "Manifold bus must declare exactly 1 source.");
        }
        if (tgts.length < 2) {
          err("manifold-targets", `${bp}.targets`, "Manifold bus must declare at least 2 targets.");
        }
      }
    });
    const rawIntersections = Array.isArray(rawView.intersections) ? rawView.intersections : [];
    if (rawView.intersections !== undefined && !Array.isArray(rawView.intersections)) {
      err("type", `${vp}.intersections`, "intersections must be an array.");
    }
    rawIntersections.forEach((ix, idx) => {
      const ip = `${vp}.intersections[${idx}]`;
      if (!isPlainObject(ix)) {
        err("type", ip, "Intersection must be an object.");
        return;
      }
      checkAllowedKeys(ix, new Set([
        "id",
        "direction",
        "local_node_id",
        "signal",
        "remote_ref",
        "remote_group_label",
        "remote_unit_label",
        "label",
        "tone",
        "detail"
      ]), ip);
      checkString(ix.id, `${ip}.id`, { required: true, pattern: ID_RE });
      registerId(ix.id, `${ip}.id`, "other");
      if (typeof ix.direction !== "string" || !INTERSECTION_DIRS.has(ix.direction)) {
        err("enum", `${ip}.direction`, "Invalid intersection direction.");
      }
      if (typeof ix.local_node_id !== "string" || !nodeIds.has(ix.local_node_id)) {
        err("missing-ref", `${ip}.local_node_id`, `local_node_id "${String(ix.local_node_id)}" not found.`);
      }
      checkString(ix.signal, `${ip}.signal`, { required: true, pattern: SIGNAL_RE });
      checkString(ix.remote_ref, `${ip}.remote_ref`, { required: true, pattern: TARGET_REF_RE });
      checkString(ix.remote_group_label, `${ip}.remote_group_label`, { required: true, min: 1, max: 28 });
      checkString(ix.remote_unit_label, `${ip}.remote_unit_label`, { required: true, min: 1, max: 36 });
      checkString(ix.label, `${ip}.label`, { required: true, min: 1, max: 48 });
      if (ix.tone !== undefined && (typeof ix.tone !== "string" || !TONES.has(ix.tone))) {
        err("enum", `${ip}.tone`, "Invalid intersection tone.");
      }
      validateDetail(ix.detail, `${ip}.detail`);
    });
    const rawStrips = Array.isArray(rawView.strips) ? rawView.strips : [];
    if (rawView.strips !== undefined && !Array.isArray(rawView.strips)) {
      err("type", `${vp}.strips`, "strips must be an array.");
    }
    rawStrips.forEach((st, idx) => {
      const sp = `${vp}.strips[${idx}]`;
      if (!isPlainObject(st)) {
        err("type", sp, "Strip must be an object.");
        return;
      }
      checkAllowedKeys(st, new Set(["id", "kind", "label", "summary", "cadence", "zone_id", "tone", "items", "detail"]), sp);
      checkString(st.id, `${sp}.id`, { required: true, pattern: ID_RE });
      registerId(st.id, `${sp}.id`, "other");
      if (typeof st.kind !== "string" || !STRIP_KINDS.has(st.kind)) {
        err("enum", `${sp}.kind`, "Invalid strip.kind.");
      }
      checkString(st.label, `${sp}.label`, { required: true, min: 1, max: 64 });
      checkString(st.summary, `${sp}.summary`, { max: 140 });
      checkString(st.cadence, `${sp}.cadence`, { max: 32 });
      if (st.zone_id !== undefined && (typeof st.zone_id !== "string" || !zoneIds.has(st.zone_id))) {
        err("missing-ref", `${sp}.zone_id`, `strip.zone_id "${String(st.zone_id)}" not found.`);
      }
      if (st.tone !== undefined && (typeof st.tone !== "string" || !TONES.has(st.tone))) {
        err("enum", `${sp}.tone`, "Invalid strip.tone.");
      }
      if (st.items !== undefined) {
        if (!Array.isArray(st.items))
          err("type", `${sp}.items`, "strip.items must be an array.");
        else {
          if (strict && st.items.length > 8)
            err("max-items", `${sp}.items`, "Max 8 strip items.");
          st.items.forEach((it, ii) => {
            const ip = `${sp}.items[${ii}]`;
            if (!isPlainObject(it)) {
              err("type", ip, "Strip item must be an object.");
              return;
            }
            checkAllowedKeys(it, new Set(["id", "label", "summary", "trigger", "recovery", "targets", "binds", "detail"]), ip);
            checkString(it.id, `${ip}.id`, { required: true, pattern: ID_RE });
            checkString(it.label, `${ip}.label`, { required: true, min: 1, max: 32 });
            checkString(it.summary, `${ip}.summary`, { max: 64 });
            checkString(it.trigger, `${ip}.trigger`, { max: 120 });
            checkString(it.recovery, `${ip}.recovery`, { max: 120 });
            checkString(it.binds, `${ip}.binds`, { max: 64 });
            if (it.targets !== undefined) {
              if (!Array.isArray(it.targets))
                err("type", `${ip}.targets`, "targets must be an array.");
              else {
                it.targets.forEach((tId, ti) => {
                  if (typeof tId !== "string" || !endpointIds.has(tId)) {
                    err("missing-ref", `${ip}.targets[${ti}]`, `Strip target "${String(tId)}" not found.`);
                  }
                });
              }
            }
            validateDetail(it.detail, `${ip}.detail`);
          });
        }
      }
      validateDetail(st.detail, `${sp}.detail`);
    });
    if (rawView.panel !== undefined) {
      const pp = `${vp}.panel`;
      const panel = rawView.panel;
      if (!isPlainObject(panel)) {
        err("type", pp, "panel must be an object.");
      } else {
        checkAllowedKeys(panel, new Set(["slot", "entity_ref", "default_canvas_ratio", "tabs", "kpis", "controls", "limits", "rule_scope"]), pp);
        checkString(panel.slot, `${pp}.slot`, { required: true, pattern: ID_RE });
        checkString(panel.entity_ref, `${pp}.entity_ref`, { required: true, min: 1, max: 96 });
        if (panel.default_canvas_ratio !== undefined && (typeof panel.default_canvas_ratio !== "number" || panel.default_canvas_ratio < 0.35 || panel.default_canvas_ratio > 0.75)) {
          err("range", `${pp}.default_canvas_ratio`, "default_canvas_ratio must be between 0.35 and 0.75.");
        }
        checkString(panel.rule_scope, `${pp}.rule_scope`, { max: 64 });
        if (panel.tabs !== undefined) {
          if (!Array.isArray(panel.tabs))
            err("type", `${pp}.tabs`, "panel.tabs must be an array.");
          else {
            panel.tabs.forEach((t, ti) => {
              const tp = `${pp}.tabs[${ti}]`;
              if (!isPlainObject(t))
                err("type", tp, "Panel tab must be an object.");
              else {
                checkAllowedKeys(t, new Set(["id", "label"]), tp);
                checkString(t.id, `${tp}.id`, { required: true, pattern: ID_RE });
                checkString(t.label, `${tp}.label`, { required: true, min: 1, max: 24 });
              }
            });
          }
        }
        if (!Array.isArray(panel.kpis) || panel.kpis.length < 1) {
          err("required", `${pp}.kpis`, "panel.kpis must have at least 1 entry.");
        } else {
          if (strict && panel.kpis.length > 8)
            err("max-items", `${pp}.kpis`, "Max 8 KPIs.");
          panel.kpis.forEach((k, ki) => {
            const kp = `${pp}.kpis[${ki}]`;
            if (!isPlainObject(k)) {
              err("type", kp, "KPI must be an object.");
              return;
            }
            checkAllowedKeys(k, new Set(["id", "label", "unit", "window", "good", "floor", "ceiling", "targets", "default_display"]), kp);
            checkString(k.id, `${kp}.id`, { required: true, pattern: ID_RE });
            checkString(k.label, `${kp}.label`, { required: true, min: 1, max: 32 });
            if (typeof k.unit !== "string" || !KPI_UNITS.has(k.unit))
              err("enum", `${kp}.unit`, "Invalid KPI unit.");
            checkString(k.window, `${kp}.window`, { max: 24 });
            if (k.good !== undefined && (typeof k.good !== "string" || !KPI_GOOD.has(k.good))) {
              err("enum", `${kp}.good`, "Invalid KPI good direction.");
            }
            checkString(k.default_display, `${kp}.default_display`, { max: 24 });
            if (k.targets !== undefined) {
              if (!Array.isArray(k.targets))
                err("type", `${kp}.targets`, "targets must be an array.");
              else {
                k.targets.forEach((tId, ti) => {
                  if (typeof tId !== "string" || !endpointIds.has(tId)) {
                    err("missing-ref", `${kp}.targets[${ti}]`, `KPI target "${String(tId)}" not found.`);
                  }
                });
              }
            }
          });
        }
        if (panel.controls !== undefined) {
          if (!Array.isArray(panel.controls))
            err("type", `${pp}.controls`, "controls must be an array.");
          else {
            if (strict && panel.controls.length > 4)
              err("max-items", `${pp}.controls`, "Max 4 controls.");
            panel.controls.forEach((c, ci) => {
              const cp = `${pp}.controls[${ci}]`;
              if (!isPlainObject(c)) {
                err("type", cp, "Control must be an object.");
                return;
              }
              checkAllowedKeys(c, new Set(["id", "kind", "label", "confirm_prompt", "targets"]), cp);
              checkString(c.id, `${cp}.id`, { required: true, pattern: ID_RE });
              if (typeof c.kind !== "string" || !CONTROL_KINDS.has(c.kind)) {
                err("enum", `${cp}.kind`, "Invalid control.kind.");
              }
              checkString(c.label, `${cp}.label`, { required: true, min: 1, max: 36 });
              checkString(c.confirm_prompt, `${cp}.confirm_prompt`, { required: true, min: 1, max: 180 });
              if (c.targets !== undefined && Array.isArray(c.targets)) {
                c.targets.forEach((tId, ti) => {
                  if (typeof tId !== "string" || !endpointIds.has(tId)) {
                    err("missing-ref", `${cp}.targets[${ti}]`, `Control target "${String(tId)}" not found.`);
                  }
                });
              }
            });
          }
        }
        if (panel.limits !== undefined) {
          if (!Array.isArray(panel.limits))
            err("type", `${pp}.limits`, "limits must be an array.");
          else {
            if (strict && panel.limits.length > 6)
              err("max-items", `${pp}.limits`, "Max 6 limits.");
            panel.limits.forEach((l, li) => {
              const lp = `${pp}.limits[${li}]`;
              if (!isPlainObject(l)) {
                err("type", lp, "Limit must be an object.");
                return;
              }
              checkAllowedKeys(l, new Set(["id", "label", "unit", "default_value", "targets"]), lp);
              checkString(l.id, `${lp}.id`, { required: true, pattern: ID_RE });
              checkString(l.label, `${lp}.label`, { required: true, min: 1, max: 36 });
              checkString(l.unit, `${lp}.unit`, { required: true, min: 1, max: 24 });
              checkString(l.default_value, `${lp}.default_value`, { max: 32 });
              if (l.targets !== undefined && Array.isArray(l.targets)) {
                l.targets.forEach((tId, ti) => {
                  if (typeof tId !== "string" || !endpointIds.has(tId)) {
                    err("missing-ref", `${lp}.targets[${ti}]`, `Limit target "${String(tId)}" not found.`);
                  }
                });
              }
            });
          }
        }
      }
    }
    const rawExamples = Array.isArray(rawView.examples) ? rawView.examples : [];
    if (rawView.examples !== undefined && !Array.isArray(rawView.examples)) {
      err("type", `${vp}.examples`, "examples must be an array.");
    }
    rawExamples.forEach((ex, idx) => {
      const xp = `${vp}.examples[${idx}]`;
      if (!isPlainObject(ex)) {
        err("type", xp, "Example must be an object.");
        return;
      }
      checkAllowedKeys(ex, new Set(["id", "label", "summary", "batches"]), xp);
      checkString(ex.id, `${xp}.id`, { required: true, pattern: ID_RE });
      checkString(ex.label, `${xp}.label`, { required: true, min: 1, max: 48 });
      checkString(ex.summary, `${xp}.summary`, { max: 140 });
      if (!Array.isArray(ex.batches) || ex.batches.length < 1) {
        err("required", `${xp}.batches`, "example.batches must be non-empty.");
      } else {
        ex.batches.forEach((batch, bi) => {
          if (!Array.isArray(batch) || batch.length < 1) {
            err("required", `${xp}.batches[${bi}]`, "Each batch must be a non-empty array.");
          } else {
            batch.forEach((nId, ni) => {
              if (typeof nId !== "string" || !endpointIds.has(nId)) {
                err("missing-ref", `${xp}.batches[${bi}][${ni}]`, `Example id "${String(nId)}" not found.`);
              }
            });
          }
        });
      }
    });
    for (const n of parsedNodes) {
      if (n.kind === "decision" && typeof n.id === "string") {
        const labels = decisionOutLabels.get(n.id) ?? [];
        if (labels.length < 2) {
          err("decision-branches", `${vp}.nodes[${n.id}]`, `Decision node "${n.id}" must have at least 2 outgoing branches.`);
        }
        if (labels.some((lbl) => !lbl)) {
          err("decision-branch-label", `${vp}.nodes[${n.id}]`, `Every outgoing branch from decision node "${n.id}" must have a non-empty label.`);
        }
      }
    }
    if (rawView.layout === "flow") {
      const triggers = parsedNodes.filter((n) => n.kind === "trigger" && typeof n.id === "string").map((n) => n.id);
      if (triggers.length < 1) {
        err("flow-trigger-missing", `${vp}.nodes`, "Flow layout requires at least one trigger node.");
      } else {
        const visited = new Set;
        const queue = [...triggers];
        while (queue.length > 0) {
          const cur = queue.shift();
          if (visited.has(cur))
            continue;
          visited.add(cur);
          const nexts = flowAdj.get(cur);
          if (nexts) {
            for (const nxt of nexts) {
              if (!visited.has(nxt))
                queue.push(nxt);
            }
          }
        }
        for (const id of nodeIds) {
          if (!visited.has(id)) {
            err("flow-unreachable", `${vp}.nodes[${id}]`, `Node "${id}" is not reachable from any trigger.`);
          }
        }
      }
      const color = new Map;
      let hasCycle = false;
      const dfs = (u) => {
        color.set(u, 1);
        const nexts = flowAdj.get(u);
        if (nexts) {
          for (const v of nexts) {
            const c = color.get(v) ?? 0;
            if (c === 1) {
              hasCycle = true;
              return;
            }
            if (c === 0)
              dfs(v);
            if (hasCycle)
              return;
          }
        }
        color.set(u, 2);
      };
      for (const id of nodeIds) {
        if ((color.get(id) ?? 0) === 0)
          dfs(id);
        if (hasCycle)
          break;
      }
      if (hasCycle) {
        err("flow-cycle", `${vp}.edges`, 'Flow layout contains a cycle outside kind="loop" edges.');
      }
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}
function assertValidDocument(input, opts) {
  const res = validateDocument(input, opts);
  if (!res.valid) {
    const first = res.errors[0];
    throw new Error(`Invalid workflow document: ${first.path}: ${first.message}`);
  }
  return input;
}
// src/schema/diff.ts
function stableNodeSignature(node) {
  return JSON.stringify({
    kind: node.kind,
    zone_id: node.zone_id ?? null,
    actor: node.actor ?? null,
    tone: node.tone ?? null,
    label: node.label,
    summary: node.summary ?? null,
    standby: !!node.standby,
    badges: node.badges ?? [],
    members: node.members ?? [],
    notify: node.notify ?? null,
    binds: node.binds ?? null
  });
}
function diffView(viewId, before, after) {
  const changes = [];
  const beforeNodes = new Map(before.nodes.map((n) => [n.id, n]));
  const afterNodes = new Map(after.nodes.map((n) => [n.id, n]));
  const renamedFrom = new Map;
  for (const n of after.nodes) {
    if (!beforeNodes.has(n.id) && n.was) {
      const matchedOld = n.was.find((oldId) => beforeNodes.has(oldId) && !afterNodes.has(oldId));
      if (matchedOld) {
        renamedFrom.set(matchedOld, n.id);
        changes.push({
          kind: "node-renamed",
          viewId,
          id: n.id,
          previousId: matchedOld,
          summary: `Renamed node "${matchedOld}" to "${n.id}" (${n.label}).`
        });
      }
    }
  }
  const renamedTargets = new Set(renamedFrom.values());
  for (const n of after.nodes) {
    if (renamedTargets.has(n.id))
      continue;
    const prev = beforeNodes.get(n.id);
    if (!prev) {
      changes.push({
        kind: "node-added",
        viewId,
        id: n.id,
        summary: `Added ${n.kind} "${n.label}" (${n.id}).`
      });
    } else if (stableNodeSignature(prev) !== stableNodeSignature(n)) {
      changes.push({
        kind: "node-updated",
        viewId,
        id: n.id,
        summary: `Updated ${n.kind} "${n.label}" (${n.id}).`
      });
    }
  }
  for (const n of before.nodes) {
    if (!afterNodes.has(n.id) && !renamedFrom.has(n.id)) {
      changes.push({
        kind: "node-removed",
        viewId,
        id: n.id,
        summary: `Removed ${n.kind} "${n.label}" (${n.id}).`
      });
    }
  }
  const normalizeEndpoint = (id) => renamedFrom.get(id) ?? id;
  const edgeKey = (e) => `${e.from}->${e.to}:${e.kind ?? "flow"}`;
  const beforeEdges = new Map(before.edges.map((e) => [
    edgeKey({ from: normalizeEndpoint(e.from), to: normalizeEndpoint(e.to), kind: e.kind }),
    e
  ]));
  const afterEdges = new Map(after.edges.map((e) => [edgeKey(e), e]));
  for (const [k, e] of afterEdges) {
    const prev = beforeEdges.get(k);
    if (!prev) {
      changes.push({
        kind: "edge-added",
        viewId,
        id: e.id,
        summary: `Added edge ${e.from} -> ${e.to}${e.label ? ` (${e.label})` : ""}.`
      });
    } else if ((prev.label ?? "") !== (e.label ?? "") || (prev.tone ?? "") !== (e.tone ?? "")) {
      changes.push({
        kind: "edge-updated",
        viewId,
        id: e.id,
        summary: `Updated edge ${e.from} -> ${e.to}.`
      });
    }
  }
  for (const [k, e] of beforeEdges) {
    if (!afterEdges.has(k)) {
      changes.push({
        kind: "edge-removed",
        viewId,
        id: e.id,
        summary: `Removed edge ${e.from} -> ${e.to}.`
      });
    }
  }
  const beforeBuses = new Map((before.buses ?? []).map((b) => [b.id, b]));
  const afterBuses = new Map((after.buses ?? []).map((b) => [b.id, b]));
  for (const b of after.buses ?? []) {
    if (!beforeBuses.has(b.id)) {
      changes.push({ kind: "bus-added", viewId, id: b.id, summary: `Added bus "${b.id}".` });
    }
  }
  for (const b of before.buses ?? []) {
    if (!afterBuses.has(b.id)) {
      changes.push({ kind: "bus-removed", viewId, id: b.id, summary: `Removed bus "${b.id}".` });
    }
  }
  const beforeStrips = new Map((before.strips ?? []).map((s) => [s.id, s]));
  const afterStrips = new Map((after.strips ?? []).map((s) => [s.id, s]));
  for (const s of after.strips ?? []) {
    if (!beforeStrips.has(s.id)) {
      changes.push({ kind: "strip-added", viewId, id: s.id, summary: `Added ${s.kind} strip "${s.label}".` });
    }
  }
  for (const s of before.strips ?? []) {
    if (!afterStrips.has(s.id)) {
      changes.push({ kind: "strip-removed", viewId, id: s.id, summary: `Removed ${s.kind} strip "${s.label}".` });
    }
  }
  const beforeIx = new Map((before.intersections ?? []).map((x) => [x.id, x]));
  const afterIx = new Map((after.intersections ?? []).map((x) => [x.id, x]));
  for (const x of after.intersections ?? []) {
    if (!beforeIx.has(x.id)) {
      changes.push({
        kind: "intersection-added",
        viewId,
        id: x.id,
        summary: `Added intersection "${x.label}" (${x.signal}).`
      });
    }
  }
  for (const x of before.intersections ?? []) {
    if (!afterIx.has(x.id)) {
      changes.push({
        kind: "intersection-removed",
        viewId,
        id: x.id,
        summary: `Removed intersection "${x.label}" (${x.signal}).`
      });
    }
  }
  return changes;
}
function diffDocuments(before, after) {
  const changes = [];
  const allViewIds = new Set([...Object.keys(before.views), ...Object.keys(after.views)]);
  for (const viewId of allViewIds) {
    const bv = before.views[viewId];
    const av = after.views[viewId];
    if (!bv && av) {
      changes.push({
        kind: "view-added",
        viewId,
        id: viewId,
        summary: `Added view "${av.title}" (${viewId}).`
      });
    } else if (bv && !av) {
      changes.push({
        kind: "view-removed",
        viewId,
        id: viewId,
        summary: `Removed view "${bv.title}" (${viewId}).`
      });
    } else if (bv && av) {
      changes.push(...diffView(viewId, bv, av));
    }
  }
  return changes;
}
export {
  assertValidDocument,
  diffDocuments,
  validateDocument
};
