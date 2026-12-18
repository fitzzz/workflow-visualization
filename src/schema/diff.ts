import type { SemanticChange, WorkflowDocumentV1, WorkflowNodeV1, WorkflowViewV1 } from './types.ts';

function stableNodeSignature(node: WorkflowNodeV1): string {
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
    binds: node.binds ?? null,
  });
}

function diffView(viewId: string, before: WorkflowViewV1, after: WorkflowViewV1): SemanticChange[] {
  const changes: SemanticChange[] = [];

  const beforeNodes = new Map(before.nodes.map((n) => [n.id, n]));
  const afterNodes = new Map(after.nodes.map((n) => [n.id, n]));
  const renamedFrom = new Map<string, string>(); // oldId -> newId

  for (const n of after.nodes) {
    if (!beforeNodes.has(n.id) && n.was) {
      const matchedOld = n.was.find((oldId) => beforeNodes.has(oldId) && !afterNodes.has(oldId));
      if (matchedOld) {
        renamedFrom.set(matchedOld, n.id);
        changes.push({
          kind: 'node-renamed',
          viewId,
          id: n.id,
          previousId: matchedOld,
          summary: `Renamed node "${matchedOld}" to "${n.id}" (${n.label}).`,
        });
      }
    }
  }

  const renamedTargets = new Set(renamedFrom.values());

  for (const n of after.nodes) {
    if (renamedTargets.has(n.id)) continue;
    const prev = beforeNodes.get(n.id);
    if (!prev) {
      changes.push({
        kind: 'node-added',
        viewId,
        id: n.id,
        summary: `Added ${n.kind} "${n.label}" (${n.id}).`,
      });
    } else if (stableNodeSignature(prev) !== stableNodeSignature(n)) {
      changes.push({
        kind: 'node-updated',
        viewId,
        id: n.id,
        summary: `Updated ${n.kind} "${n.label}" (${n.id}).`,
      });
    }
  }

  for (const n of before.nodes) {
    if (!afterNodes.has(n.id) && !renamedFrom.has(n.id)) {
      changes.push({
        kind: 'node-removed',
        viewId,
        id: n.id,
        summary: `Removed ${n.kind} "${n.label}" (${n.id}).`,
      });
    }
  }

  const normalizeEndpoint = (id: string) => renamedFrom.get(id) ?? id;
  const edgeKey = (e: { from: string; to: string; kind?: string }) =>
    `${e.from}->${e.to}:${e.kind ?? 'flow'}`;

  const beforeEdges = new Map(
    before.edges.map((e) => [
      edgeKey({ from: normalizeEndpoint(e.from), to: normalizeEndpoint(e.to), kind: e.kind }),
      e,
    ])
  );
  const afterEdges = new Map(after.edges.map((e) => [edgeKey(e), e]));

  for (const [k, e] of afterEdges) {
    const prev = beforeEdges.get(k);
    if (!prev) {
      changes.push({
        kind: 'edge-added',
        viewId,
        id: e.id,
        summary: `Added edge ${e.from} -> ${e.to}${e.label ? ` (${e.label})` : ''}.`,
      });
    } else if ((prev.label ?? '') !== (e.label ?? '') || (prev.tone ?? '') !== (e.tone ?? '')) {
      changes.push({
        kind: 'edge-updated',
        viewId,
        id: e.id,
        summary: `Updated edge ${e.from} -> ${e.to}.`,
      });
    }
  }

  for (const [k, e] of beforeEdges) {
    if (!afterEdges.has(k)) {
      changes.push({
        kind: 'edge-removed',
        viewId,
        id: e.id,
        summary: `Removed edge ${e.from} -> ${e.to}.`,
      });
    }
  }

  const beforeBuses = new Map((before.buses ?? []).map((b) => [b.id, b]));
  const afterBuses = new Map((after.buses ?? []).map((b) => [b.id, b]));
  for (const b of after.buses ?? []) {
    if (!beforeBuses.has(b.id)) {
      changes.push({ kind: 'bus-added', viewId, id: b.id, summary: `Added bus "${b.id}".` });
    }
  }
  for (const b of before.buses ?? []) {
    if (!afterBuses.has(b.id)) {
      changes.push({ kind: 'bus-removed', viewId, id: b.id, summary: `Removed bus "${b.id}".` });
    }
  }

  const beforeStrips = new Map((before.strips ?? []).map((s) => [s.id, s]));
  const afterStrips = new Map((after.strips ?? []).map((s) => [s.id, s]));
  for (const s of after.strips ?? []) {
    if (!beforeStrips.has(s.id)) {
      changes.push({ kind: 'strip-added', viewId, id: s.id, summary: `Added ${s.kind} strip "${s.label}".` });
    }
  }
  for (const s of before.strips ?? []) {
    if (!afterStrips.has(s.id)) {
      changes.push({ kind: 'strip-removed', viewId, id: s.id, summary: `Removed ${s.kind} strip "${s.label}".` });
    }
  }

  const beforeIx = new Map((before.intersections ?? []).map((x) => [x.id, x]));
  const afterIx = new Map((after.intersections ?? []).map((x) => [x.id, x]));
  for (const x of after.intersections ?? []) {
    if (!beforeIx.has(x.id)) {
      changes.push({
        kind: 'intersection-added',
        viewId,
        id: x.id,
        summary: `Added intersection "${x.label}" (${x.signal}).`,
      });
    }
  }
  for (const x of before.intersections ?? []) {
    if (!afterIx.has(x.id)) {
      changes.push({
        kind: 'intersection-removed',
        viewId,
        id: x.id,
        summary: `Removed intersection "${x.label}" (${x.signal}).`,
      });
    }
  }

  return changes;
}

export function diffDocuments(
  before: WorkflowDocumentV1,
  after: WorkflowDocumentV1
): SemanticChange[] {
  const changes: SemanticChange[] = [];
  const allViewIds = new Set([...Object.keys(before.views), ...Object.keys(after.views)]);
  for (const viewId of allViewIds) {
    const bv = before.views[viewId];
    const av = after.views[viewId];
    if (!bv && av) {
      changes.push({
        kind: 'view-added',
        viewId,
        id: viewId,
        summary: `Added view "${av.title}" (${viewId}).`,
      });
    } else if (bv && !av) {
      changes.push({
        kind: 'view-removed',
        viewId,
        id: viewId,
        summary: `Removed view "${bv.title}" (${viewId}).`,
      });
    } else if (bv && av) {
      changes.push(...diffView(viewId, bv, av));
    }
  }
  return changes;
}
