import type {
  WorkflowDocumentV1,
  WorkflowEdgeV1,
  WorkflowNodeV1,
  WorkflowZoneV1,
} from '../schema/types.ts';

export interface LegacyPlanDiagramNodeV1 {
  id: string;
  title: string;
  sub: string;
  border: 'plain' | 'strong' | 'dotted';
}

export interface LegacyPlanDiagramLaneV1 {
  id: string;
  label: string;
  flow: 'row' | 'column';
  nodes: LegacyPlanDiagramNodeV1[];
}

export interface LegacyPlanDiagramEdgeV1 {
  from: string;
  to: string;
  style: 'solid' | 'dotted';
}

export interface LegacyPlanDiagramV1 {
  description: string;
  lanes: LegacyPlanDiagramLaneV1[];
  edges: LegacyPlanDiagramEdgeV1[];
}

function sanitizeId(raw: string, fallback: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 79);
  return cleaned || fallback;
}

export function fromPlanDiagramV1(
  legacy: LegacyPlanDiagramV1,
  opts?: { id?: string; title?: string }
): WorkflowDocumentV1 {
  const docId = sanitizeId(opts?.id ?? 'plan-diagram', 'plan-diagram');
  const title = opts?.title ?? 'Architecture Flow';
  const viewId = 'tiers';

  const zones: WorkflowZoneV1[] = [];
  const nodes: WorkflowNodeV1[] = [];
  const usedZoneIds = new Set<string>();

  legacy.lanes.forEach((lane, idx) => {
    let zoneId = `lane-${sanitizeId(lane.id, String(idx))}`;
    while (usedZoneIds.has(zoneId)) {
      zoneId = `${zoneId}-${idx}`;
    }
    usedZoneIds.add(zoneId);

    zones.push({
      id: zoneId,
      kind: 'lane',
      label: lane.label,
      order: idx,
      arrange: lane.flow === 'row' ? 'row' : 'column',
      border: 'none',
    });

    for (const node of lane.nodes) {
      const mapped: WorkflowNodeV1 = {
        id: node.id, // Exact node.id untouched for data-note-anchor parity
        kind: 'step',
        zone_id: zoneId,
        label: node.title,
        border: node.border,
      };
      if (node.sub && node.sub.trim().length > 0) {
        mapped.summary = node.sub;
      }
      nodes.push(mapped);
    }
  });

  const edges: WorkflowEdgeV1[] = legacy.edges.map((edge, idx) => ({
    id: `e-${idx}`,
    from: edge.from,
    to: edge.to,
    kind: edge.style === 'dotted' ? 'relation' : 'flow',
    style: edge.style,
  }));

  return {
    schema_version: 'workflow.v1',
    id: docId,
    title,
    subtitle: legacy.description,
    root_view: viewId,
    views: {
      [viewId]: {
        id: viewId,
        title,
        summary: legacy.description,
        layout: 'tiers',
        direction: 'LR',
        zones,
        nodes,
        edges,
      },
    },
    ext: {
      profile: 'legacy-plan-v1',
    },
  };
}

export function toPlanDiagramV1(
  doc: WorkflowDocumentV1,
  viewId?: string
): LegacyPlanDiagramV1 {
  const view = doc.views[viewId ?? doc.root_view] ?? Object.values(doc.views)[0];
  if (!view) {
    return {
      description: doc.subtitle ?? doc.title,
      lanes: [],
      edges: [],
    };
  }

  const zones = [...(view.zones ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const lanes: LegacyPlanDiagramLaneV1[] = [];

  if (zones.length > 0) {
    for (const z of zones) {
      const laneNodes = view.nodes
        .filter((n) => n.zone_id === z.id)
        .map<LegacyPlanDiagramNodeV1>((n) => ({
          id: n.id,
          title: n.label,
          sub: n.summary ?? '',
          border:
            n.border === 'strong'
              ? 'strong'
              : n.border === 'dotted' || n.border === 'dashed' || n.standby
                ? 'dotted'
                : 'plain',
        }));
      if (laneNodes.length === 0) continue;
      const rawLaneId = z.id.startsWith('lane-') ? z.id.slice(5) : z.id;
      lanes.push({
        id: rawLaneId || z.id,
        label: z.label,
        flow: z.arrange === 'row' ? 'row' : 'column',
        nodes: laneNodes,
      });
    }
  }

  // Catch any unassigned nodes in a default lane
  const assigned = new Set(lanes.flatMap((l) => l.nodes.map((n) => n.id)));
  const orphans = view.nodes.filter((n) => !assigned.has(n.id));
  if (orphans.length > 0) {
    lanes.push({
      id: 'default',
      label: view.title,
      flow: 'column',
      nodes: orphans.map((n) => ({
        id: n.id,
        title: n.label,
        sub: n.summary ?? '',
        border:
          n.border === 'strong'
            ? 'strong'
            : n.border === 'dotted' || n.border === 'dashed' || n.standby
              ? 'dotted'
              : 'plain',
      })),
    });
  }

  const nodeSet = new Set(view.nodes.map((n) => n.id));
  const edges: LegacyPlanDiagramEdgeV1[] = [];
  for (const e of view.edges) {
    if (!nodeSet.has(e.from) || !nodeSet.has(e.to)) continue;
    edges.push({
      from: e.from,
      to: e.to,
      style: e.style === 'dotted' || e.style === 'dashed' || e.kind === 'relation' || e.kind === 'fallback'
        ? 'dotted'
        : 'solid',
    });
  }
  for (const b of view.buses ?? []) {
    for (const s of b.sources) {
      if (!nodeSet.has(s)) continue;
      for (const t of b.targets) {
        if (!nodeSet.has(t.id)) continue;
        edges.push({ from: s, to: t.id, style: 'solid' });
      }
    }
  }

  return {
    description: view.summary ?? doc.subtitle ?? doc.title,
    lanes,
    edges,
  };
}
