// src/schema/validate.ts
var ARTWORK_RE = /^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/;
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
var PRESENTATIONS = new Set(["illustration", "schedule", "link", "incoming", "description"]);
var NODE_BORDERS = new Set(["plain", "strong", "dashed", "dotted"]);
var QUORUMS = new Set(["all", "majority", "any"]);
var NOTIFY_MODES = new Set(["silent", "brief", "alert", "summary"]);
var EDGE_KINDS = new Set(["flow", "branch", "handoff", "return", "fallback", "loop", "relation"]);
var EDGE_STYLES = new Set(["solid", "dashed", "dotted"]);
var EDGE_VISIBILITIES = new Set(["always", "active"]);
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
  const checkEnum = (value, path, allowed, required = false) => {
    if ((required || value !== undefined) && (typeof value !== "string" || !allowed.has(value))) {
      err("enum", path, "Expected one of " + [...allowed].join(", ") + ".");
    }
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
      if (val.includes(";") && !val.startsWith("data:") && /\.(summary|subtitle|recovery|fallback|explanation)$/.test(path)) {
        warn("semicolon-prose", path, "Use periods instead of semicolons in workflow descriptions.");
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
      checkEnum(input.status.state, "$.status.state", STATUS_STATES, true);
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
        checkEnum(actor.kind, `${aPath}.kind`, ACTOR_KINDS, true);
        checkEnum(actor.tone, `${aPath}.tone`, TONES);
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
            checkEnum(p.node_kind, `${pPath}.node_kind`, PARITY_NODE_KINDS, true);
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
    const limits = { bullets: 6, effects: 5, rules: 8, facts: 6, links: 6, source: 6 };
    for (const [key, limit] of Object.entries(limits)) {
      const rows = detail[key];
      if (rows === undefined)
        continue;
      const field = `${path}.${key}`;
      if (!Array.isArray(rows)) {
        err("type", field, "Expected an array.");
        continue;
      }
      if (strict && rows.length > limit)
        err("max-items", field, `Max ${limit} ${key}.`);
      rows.forEach((row, i) => {
        const p = `${field}[${i}]`;
        if (key === "bullets" || key === "effects") {
          checkString(row, p, { min: 1, max: key === "bullets" ? 130 : 110, relaxMax: true });
        } else if (!isPlainObject(row)) {
          err("type", p, "Expected an object.");
        } else if (key === "source") {
          checkAllowedKeys(row, new Set(["path", "symbol", "constant", "equals"]), p);
          checkString(row.path, `${p}.path`, { required: true, min: 1, max: 200 });
          checkString(row.symbol, `${p}.symbol`, { min: 1, max: 96 });
          checkString(row.constant, `${p}.constant`, { min: 1, max: 96 });
          if (row.equals !== undefined && !["string", "number", "boolean"].includes(typeof row.equals)) {
            err("type", `${p}.equals`, "equals must be string, number, or boolean.");
          }
        } else if (key === "rules") {
          checkAllowedKeys(row, new Set(["label", "ref", "binds"]), p);
          checkString(row.label, `${p}.label`, { required: true, min: 1, max: 36, relaxMax: true });
          checkString(row.ref, `${p}.ref`, { max: 120 });
          checkString(row.binds, `${p}.binds`, { max: 64 });
        } else if (key === "facts") {
          checkAllowedKeys(row, new Set(["label", "value"]), p);
          checkString(row.label, `${p}.label`, { required: true, min: 1, max: 32, relaxMax: true });
          checkString(row.value, `${p}.value`, { required: true, min: 1, max: 64, relaxMax: true });
        } else {
          checkAllowedKeys(row, new Set(["label", "ref"]), p);
          checkString(row.label, `${p}.label`, { required: true, min: 1, max: 40 });
          checkString(row.ref, `${p}.ref`, { required: true, min: 1, max: 160 });
        }
      });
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
    checkEnum(rawView.layout, `${vp}.layout`, LAYOUT_MODES, true);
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
      checkEnum(z.kind, `${zp}.kind`, ZONE_KINDS, true);
      checkString(z.label, `${zp}.label`, { required: true, min: 1, max: 48, relaxMax: true });
      checkString(z.note, `${zp}.note`, { max: 48, relaxMax: true });
      if (z.actor !== undefined && (typeof z.actor !== "string" || !actorIds.has(z.actor))) {
        err("unknown-actor", `${zp}.actor`, `Actor "${String(z.actor)}" is not declared in doc.actors.`);
      }
      checkEnum(z.tone, `${zp}.tone`, TONES);
      checkEnum(z.border, `${zp}.border`, ZONE_BORDERS);
      checkEnum(z.arrange, `${zp}.arrange`, ZONE_ARRANGES);
      checkEnum(z.placement, `${zp}.placement`, ZONE_PLACEMENTS);
      checkEnum(z.column, `${zp}.column`, ZONE_COLUMNS);
      checkEnum(z.surface, `${zp}.surface`, ZONE_SURFACES);
      checkEnum(z.hue, `${zp}.hue`, ZONE_HUES);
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
        "presentation",
        "caption",
        "artwork",
        "hue",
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
      checkEnum(n.kind, `${np}.kind`, NODE_KINDS, true);
      checkString(n.label, `${np}.label`, { required: true, min: 1, max: 40, relaxMax: true });
      checkString(n.summary, `${np}.summary`, { max: 64, relaxMax: true });
      checkString(n.schedule, `${np}.schedule`, { min: 1, max: 32 });
      checkString(n.entity_id, `${np}.entity_id`, { min: 1, max: 96 });
      checkString(n.artwork, `${np}.artwork`, { pattern: ARTWORK_RE });
      checkString(n.caption, `${np}.caption`, { min: 1, max: 48 });
      checkEnum(n.presentation, `${np}.presentation`, PRESENTATIONS);
      checkEnum(n.hue, `${np}.hue`, ZONE_HUES);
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
      checkEnum(n.tone, `${np}.tone`, TONES);
      checkEnum(n.border, `${np}.border`, NODE_BORDERS);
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
      checkEnum(n.quorum, `${np}.quorum`, QUORUMS);
      checkEnum(n.notify, `${np}.notify`, NOTIFY_MODES);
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
      checkAllowedKeys(e, new Set(["id", "from", "to", "kind", "label", "tone", "style", "visibility", "port_hint", "bidirectional", "detail"]), ep);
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
      checkEnum(e.kind, `${ep}.kind`, EDGE_KINDS);
      checkString(e.label, `${ep}.label`, { max: 32, relaxMax: true });
      checkEnum(e.tone, `${ep}.tone`, TONES);
      checkEnum(e.style, `${ep}.style`, EDGE_STYLES);
      checkEnum(e.visibility, `${ep}.visibility`, EDGE_VISIBILITIES);
      checkEnum(e.port_hint, `${ep}.port_hint`, PORT_HINTS);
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
      checkEnum(b.kind, `${bp}.kind`, BUS_KINDS, true);
      checkString(b.trunk_label, `${bp}.trunk_label`, { max: 40 });
      checkEnum(b.tone, `${bp}.tone`, TONES);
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
          checkEnum(t.tone, `${tp}.tone`, TONES);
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
      checkEnum(ix.direction, `${ip}.direction`, INTERSECTION_DIRS, true);
      if (typeof ix.local_node_id !== "string" || !nodeIds.has(ix.local_node_id)) {
        err("missing-ref", `${ip}.local_node_id`, `local_node_id "${String(ix.local_node_id)}" not found.`);
      }
      checkString(ix.signal, `${ip}.signal`, { required: true, pattern: SIGNAL_RE });
      checkString(ix.remote_ref, `${ip}.remote_ref`, { required: true, pattern: TARGET_REF_RE });
      checkString(ix.remote_group_label, `${ip}.remote_group_label`, { required: true, min: 1, max: 28 });
      checkString(ix.remote_unit_label, `${ip}.remote_unit_label`, { required: true, min: 1, max: 36 });
      checkString(ix.label, `${ip}.label`, { required: true, min: 1, max: 48 });
      checkEnum(ix.tone, `${ip}.tone`, TONES);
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
      checkEnum(st.kind, `${sp}.kind`, STRIP_KINDS, true);
      checkString(st.label, `${sp}.label`, { required: true, min: 1, max: 64 });
      checkString(st.summary, `${sp}.summary`, { max: 140 });
      checkString(st.cadence, `${sp}.cadence`, { max: 32 });
      if (st.zone_id !== undefined && (typeof st.zone_id !== "string" || !zoneIds.has(st.zone_id))) {
        err("missing-ref", `${sp}.zone_id`, `strip.zone_id "${String(st.zone_id)}" not found.`);
      }
      checkEnum(st.tone, `${sp}.tone`, TONES);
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
        const limits = { tabs: Infinity, kpis: 8, controls: 4, limits: 6 };
        for (const [key, limit] of Object.entries(limits)) {
          const entries = panel[key];
          const path = `${pp}.${key}`;
          if (key === "kpis" && (!Array.isArray(entries) || !entries.length)) {
            err("required", path, "panel.kpis must have at least 1 entry.");
            continue;
          }
          if (entries === undefined)
            continue;
          if (!Array.isArray(entries)) {
            err("type", path, "Expected an array.");
            continue;
          }
          if (strict && entries.length > limit)
            err("max-items", path, `Max ${limit} ${key}.`);
          entries.forEach((entry, idx) => {
            const path = `${pp}.${key}[${idx}]`;
            if (!isPlainObject(entry)) {
              err("type", path, "Expected an object.");
              return;
            }
            checkString(entry.id, `${path}.id`, { required: true, pattern: ID_RE });
            const max = key === "tabs" ? 24 : key === "kpis" ? 32 : 36;
            checkString(entry.label, `${path}.label`, { required: true, min: 1, max });
            if (key === "tabs") {
              checkAllowedKeys(entry, new Set(["id", "label"]), path);
              return;
            }
            if (key === "kpis") {
              checkAllowedKeys(entry, new Set(["id", "label", "unit", "window", "good", "floor", "ceiling", "targets", "default_display"]), path);
              checkEnum(entry.unit, `${path}.unit`, KPI_UNITS, true);
              checkString(entry.window, `${path}.window`, { max: 24 });
              checkEnum(entry.good, `${path}.good`, KPI_GOOD);
              checkString(entry.default_display, `${path}.default_display`, { max: 24 });
            } else if (key === "controls") {
              checkAllowedKeys(entry, new Set(["id", "kind", "label", "confirm_prompt", "targets"]), path);
              checkEnum(entry.kind, `${path}.kind`, CONTROL_KINDS, true);
              checkString(entry.confirm_prompt, `${path}.confirm_prompt`, { required: true, min: 1, max: 180 });
            } else {
              checkAllowedKeys(entry, new Set(["id", "label", "unit", "default_value", "targets"]), path);
              checkString(entry.unit, `${path}.unit`, { required: true, min: 1, max: 24 });
              checkString(entry.default_value, `${path}.default_value`, { max: 32 });
            }
            if (entry.targets === undefined)
              return;
            if (!Array.isArray(entry.targets)) {
              err("type", `${path}.targets`, "targets must be an array.");
              return;
            }
            entry.targets.forEach((id, i) => {
              if (typeof id !== "string" || !endpointIds.has(id)) {
                err("missing-ref", `${path}.targets[${i}]`, `Target "${String(id)}" not found.`);
              }
            });
          });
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
    presentation: node.presentation,
    artwork: node.artwork,
    caption: node.caption,
    hue: node.hue,
    schedule: node.schedule,
    visual_key: node.visual_key,
    target: node.drill_to?.target,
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
  ARTWORK_RE,
  assertValidDocument,
  diffDocuments,
  validateDocument
};
