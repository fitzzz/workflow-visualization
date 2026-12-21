import type {
  LayoutScene,
  PlacedGuard,
  PlacedNode,
  PlacedStrip,
  PlacedZone,
  SizeClass,
  WorkflowCatalog,
  WorkflowDocumentV1,
  WorkflowIntersectionV1,
  WorkflowStripV1,
  WorkflowViewV1,
} from '../schema/types.ts';
import { buildFlowLayout } from './layout-flow.ts';
import { buildHubLayout } from './layout-hub.ts';
import { buildTiersLayout } from './layout-tiers.ts';
import { buildTopologyLayout } from './layout-topology.ts';
import { routeSceneEdges } from './router.ts';
import { zoneHeaderWidth } from './text.ts';

export function composeCatalog(docs: WorkflowDocumentV1[]): WorkflowCatalog {
  const map = new Map<string, WorkflowDocumentV1>();
  const order: string[] = [];
  const entityIndex = new Map<string, { docId: string; viewId: string; nodeId: string }[]>();

  for (const doc of docs) {
    map.set(doc.id, doc);
    order.push(doc.id);
    for (const [viewId, view] of Object.entries(doc.views)) {
      for (const node of view.nodes) {
        if (node.entity_id) {
          const list = entityIndex.get(node.entity_id) ?? [];
          list.push({ docId: doc.id, viewId, nodeId: node.id });
          entityIndex.set(node.entity_id, list);
        }
      }
    }
  }

  const resolveTarget = (
    target: string,
    fallbackDocId?: string
  ): { docId: string; viewId: string; focusNodeId?: string } | null => {
    const [rawDocPart, hashPart] = target.split('#');
    const docPart = rawDocPart.trim();

    // Direct doc id match
    if (map.has(docPart)) {
      const doc = map.get(docPart)!;
      if (hashPart && doc.views[hashPart]) {
        return { docId: doc.id, viewId: hashPart };
      }
      if (hashPart) {
        // hashPart might be a node id inside root_view or any view
        for (const [vId, v] of Object.entries(doc.views)) {
          if (v.nodes.some((n) => n.id === hashPart)) {
            return { docId: doc.id, viewId: vId, focusNodeId: hashPart };
          }
        }
      }
      return { docId: doc.id, viewId: doc.root_view };
    }

    // View id inside fallback document
    if (fallbackDocId && map.has(fallbackDocId)) {
      const curDoc = map.get(fallbackDocId)!;
      if (curDoc.views[docPart]) {
        return { docId: curDoc.id, viewId: docPart, focusNodeId: hashPart };
      }
    }

    // Prefix / slug segment fallback (e.g., "ops/stage-1" -> doc id containing segment)
    const normalized = docPart.replace(/\//g, '-');
    for (const doc of map.values()) {
      if (doc.id === normalized || doc.id.includes(normalized)) {
        return { docId: doc.id, viewId: doc.root_view, focusNodeId: hashPart };
      }
    }

    return null;
  };

  return { docs: map, order, entityIndex, resolveTarget };
}

export function layoutView(
  view: WorkflowViewV1,
  opts: { sizeClass: SizeClass; containerWidth: number; showIntersections?: boolean }
): LayoutScene {
  const showIntersections = opts.showIntersections !== false;
  let zones: PlacedZone[] = [];
  let nodes: PlacedNode[] = [];
  let guards: PlacedGuard[] = [];
  let strips: PlacedStrip[] = [];
  let globalStrips: WorkflowStripV1[] = [];
  let centerOrigin: { x: number; y: number } | null = null;
  let intersectionBindings: Array<{
    portalNodeId: string;
    localNodeId: string;
    intersection: WorkflowIntersectionV1;
    bundledCount?: number;
  }> = [];

  if (view.layout === 'hub') {
    const res = buildHubLayout(view, opts.sizeClass, showIntersections);
    nodes = res.nodes;
    centerOrigin = res.centerOrigin;
    intersectionBindings = res.intersectionBindings;
    globalStrips = (view.strips ?? []).filter((s) => !s.zone_id);
  } else if (view.layout === 'tiers') {
    const res = buildTiersLayout(view, opts.sizeClass);
    zones = res.zones;
    nodes = res.nodes;
    globalStrips = res.globalStrips;
  } else if (view.layout === 'topology') {
    const res = buildTopologyLayout(view, opts.sizeClass);
    zones = res.zones;
    nodes = res.nodes;
    strips = res.strips;
    globalStrips = res.globalStrips;
  } else {
    const res = buildFlowLayout(view, opts.sizeClass, showIntersections);
    zones = res.zones;
    nodes = res.nodes;
    guards = res.guards;
    strips = res.strips;
    globalStrips = res.globalStrips;
    intersectionBindings = res.intersectionBindings;
  }

  const edges = routeSceneEdges({
    view,
    zones,
    nodes,
    guards,
    strips,
    intersectionBindings,
  });

  // Compute exact scene bounds including zones, nodes, guards, strips, and routed wire elbows
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includeRect = (r: { x: number; y: number; w: number; h: number }) => {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  };
  const includePt = (p: { x: number; y: number }) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };

  for (const z of zones) {
    includeRect(z.rect);
    if (z.zone.label) {
      const hw = zoneHeaderWidth(z.zone.label);
      const hx = z.zone.surface === 'focal' ? z.rect.x + (z.rect.w - hw) / 2 : z.rect.x + 14;
      includePt({ x: hx + hw + 14, y: z.rect.y });
    }
  }
  for (const n of nodes) includeRect(n.rect);
  for (const g of guards) includeRect(g.rect);
  for (const s of strips) includeRect(s.rect);
  for (const e of edges) {
    for (const p of e.points) includePt(p);
    if (e.label) {
      includeRect({
        x: e.label.x - e.label.w / 2,
        y: e.label.y - e.label.h / 2,
        w: e.label.w,
        h: e.label.h,
      });
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 320;
    maxY = 200;
  }

  const pad = 24;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;

  return {
    view,
    sizeClass: opts.sizeClass,
    bounds: {
      minX,
      minY,
      maxX,
      maxY,
      width: maxX - minX,
      height: maxY - minY,
    },
    centerOrigin,
    zones,
    nodes,
    guards,
    strips,
    edges,
    globalStrips,
  };
}

export function computeTraceHighlight(
  view: WorkflowViewV1,
  targetNodeId: string,
  direction: 'backward' | 'forward' | 'both' = 'backward'
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>([targetNodeId]);
  const edgeIds = new Set<string>();

  const nodesByZone = new Map<string, string[]>();
  for (const n of view.nodes) {
    if (n.zone_id) {
      const list = nodesByZone.get(n.zone_id) ?? [];
      list.push(n.id);
      nodesByZone.set(n.zone_id, list);
    }
  }
  const expandEndpoint = (id: string): string[] => nodesByZone.get(id) ?? [id];

  interface Link {
    edgeId: string;
    from: string;
    to: string;
  }
  const links: Link[] = [];
  for (const e of view.edges) {
    for (const f of expandEndpoint(e.from)) {
      for (const t of expandEndpoint(e.to)) {
        links.push({ edgeId: e.id, from: f, to: t });
      }
    }
  }
  for (const b of view.buses ?? []) {
    let idx = 0;
    for (const s of b.sources) {
      for (const t of b.targets) {
        const legId = `${b.id}-leg-${idx++}`;
        for (const f of expandEndpoint(s)) {
          for (const dst of expandEndpoint(t.id)) {
            links.push({ edgeId: legId, from: f, to: dst });
          }
        }
      }
    }
  }

  const walk = (mode: 'backward' | 'forward') => {
    const queue = [targetNodeId];
    const seen = new Set<string>([targetNodeId]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const link of links) {
        if (mode === 'backward' && link.to === cur) {
          edgeIds.add(link.edgeId);
          nodeIds.add(link.from);
          if (!seen.has(link.from)) {
            seen.add(link.from);
            queue.push(link.from);
          }
        } else if (mode === 'forward' && link.from === cur) {
          edgeIds.add(link.edgeId);
          nodeIds.add(link.to);
          if (!seen.has(link.to)) {
            seen.add(link.to);
            queue.push(link.to);
          }
        }
      }
    }
  };

  if (direction === 'backward' || direction === 'both') walk('backward');
  if (direction === 'forward' || direction === 'both') walk('forward');

  return { nodeIds, edgeIds };
}
