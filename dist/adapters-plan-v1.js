// src/adapters/plan-v1.ts
function sanitizeId(raw, fallback) {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+/, "").slice(0, 79);
  return cleaned || fallback;
}
function fromPlanDiagramV1(legacy, opts) {
  const docId = sanitizeId(opts?.id ?? "plan-diagram", "plan-diagram");
  const title = opts?.title ?? "Architecture Flow";
  const viewId = "tiers";
  const zones = [];
  const nodes = [];
  const usedZoneIds = new Set;
  legacy.lanes.forEach((lane, idx) => {
    let zoneId = `lane-${sanitizeId(lane.id, String(idx))}`;
    while (usedZoneIds.has(zoneId)) {
      zoneId = `${zoneId}-${idx}`;
    }
    usedZoneIds.add(zoneId);
    zones.push({
      id: zoneId,
      kind: "lane",
      label: lane.label,
      order: idx,
      arrange: lane.flow === "row" ? "row" : "column",
      border: "none"
    });
    for (const node of lane.nodes) {
      const mapped = {
        id: node.id,
        kind: "step",
        zone_id: zoneId,
        label: node.title,
        border: node.border
      };
      if (node.sub && node.sub.trim().length > 0) {
        mapped.summary = node.sub;
      }
      nodes.push(mapped);
    }
  });
  const edges = legacy.edges.map((edge, idx) => ({
    id: `e-${idx}`,
    from: edge.from,
    to: edge.to,
    kind: edge.style === "dotted" ? "relation" : "flow",
    style: edge.style
  }));
  return {
    schema_version: "workflow.v1",
    id: docId,
    title,
    subtitle: legacy.description,
    root_view: viewId,
    views: {
      [viewId]: {
        id: viewId,
        title,
        summary: legacy.description,
        layout: "tiers",
        direction: "LR",
        zones,
        nodes,
        edges
      }
    },
    ext: {
      profile: "legacy-plan-v1"
    }
  };
}
function toPlanDiagramV1(doc, viewId) {
  const view = doc.views[viewId ?? doc.root_view] ?? Object.values(doc.views)[0];
  if (!view) {
    return {
      description: doc.subtitle ?? doc.title,
      lanes: [],
      edges: []
    };
  }
  const zones = [...view.zones ?? []].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const lanes = [];
  if (zones.length > 0) {
    for (const z of zones) {
      const laneNodes = view.nodes.filter((n) => n.zone_id === z.id).map((n) => ({
        id: n.id,
        title: n.label,
        sub: n.summary ?? "",
        border: n.border === "strong" ? "strong" : n.border === "dotted" || n.border === "dashed" || n.standby ? "dotted" : "plain"
      }));
      if (laneNodes.length === 0)
        continue;
      const rawLaneId = z.id.startsWith("lane-") ? z.id.slice(5) : z.id;
      lanes.push({
        id: rawLaneId || z.id,
        label: z.label,
        flow: z.arrange === "row" ? "row" : "column",
        nodes: laneNodes
      });
    }
  }
  const assigned = new Set(lanes.flatMap((l) => l.nodes.map((n) => n.id)));
  const orphans = view.nodes.filter((n) => !assigned.has(n.id));
  if (orphans.length > 0) {
    lanes.push({
      id: "default",
      label: view.title,
      flow: "column",
      nodes: orphans.map((n) => ({
        id: n.id,
        title: n.label,
        sub: n.summary ?? "",
        border: n.border === "strong" ? "strong" : n.border === "dotted" || n.border === "dashed" || n.standby ? "dotted" : "plain"
      }))
    });
  }
  const nodeSet = new Set(view.nodes.map((n) => n.id));
  const edges = [];
  for (const e of view.edges) {
    if (!nodeSet.has(e.from) || !nodeSet.has(e.to))
      continue;
    edges.push({
      from: e.from,
      to: e.to,
      style: e.style === "dotted" || e.style === "dashed" || e.kind === "relation" || e.kind === "fallback" ? "dotted" : "solid"
    });
  }
  for (const b of view.buses ?? []) {
    for (const s of b.sources) {
      if (!nodeSet.has(s))
        continue;
      for (const t of b.targets) {
        if (!nodeSet.has(t.id))
          continue;
        edges.push({ from: s, to: t.id, style: "solid" });
      }
    }
  }
  return {
    description: view.summary ?? doc.subtitle ?? doc.title,
    lanes,
    edges
  };
}
export {
  fromPlanDiagramV1,
  toPlanDiagramV1
};
