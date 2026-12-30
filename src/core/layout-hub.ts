import type {
  PlacedNode,
  SizeClass,
  WorkflowIntersectionV1,
  WorkflowNodeV1,
  WorkflowViewV1,
} from '../schema/types.ts';
import { estimateNodeSize, snap8 } from './metrics.ts';
import { edgeLabelWidth } from './text.ts';

export interface HubLayoutResult {
  nodes: PlacedNode[];
  centerOrigin: { x: number; y: number };
  intersectionBindings: Array<{
    portalNodeId: string;
    localNodeId: string;
    intersection: WorkflowIntersectionV1;
    bundledCount?: number;
  }>;
}

export function buildHubLayout(
  view: WorkflowViewV1,
  sizeClass: SizeClass,
  showIntersections = true
): HubLayoutResult {
  const compact = sizeClass === 'compact';
  const centerId = view.center_node_id ?? view.nodes[0].id;
  const centerNode = view.nodes.find((n) => n.id === centerId) ?? view.nodes[0];
  const satellites = view.nodes.filter((n) => n.id !== centerNode.id);

  const placed: PlacedNode[] = [];
  const byId = new Map<string, PlacedNode>();

  const snap16Up = (value: number) => Math.ceil(value / 16) * 16;

  // Place center node at exact world (0, 0)
  const cSize = estimateNodeSize(centerNode, { compact, isHubCenter: true });
  const centerPlaced: PlacedNode = {
    id: centerNode.id,
    node: centerNode,
    rect: {
      x: -cSize.w / 2,
      y: -cSize.h / 2,
      w: cSize.w,
      h: cSize.h,
    },
    cx: 0,
    cy: 0,
  };
  placed.push(centerPlaced);
  byId.set(centerPlaced.id, centerPlaced);

  // Use a uniform 16px-snapped column width for non-decision desktop satellites so columns align flush.
  const uniformSatW =
    !compact && satellites.length > 0
      ? snap16Up(
          Math.max(
            192,
            ...satellites
              .filter((n) => n.kind !== 'decision')
              .map((n) => estimateNodeSize(n, { compact: false }).w)
          )
        )
      : undefined;

  const getSatSize = (node: WorkflowNodeV1) =>
    estimateNodeSize(node, {
      compact,
      fixedWidth: !compact && node.kind !== 'decision' ? uniformSatW : undefined,
    });

  const placeAtCenter = (node: WorkflowNodeV1, cx: number, cy: number) => {
    const sz = getSatSize(node);
    const snappedCx = snap8(cx);
    const snappedCy = snap8(cy);
    const pn: PlacedNode = {
      id: node.id,
      node,
      rect: {
        x: snappedCx - sz.w / 2,
        y: snappedCy - sz.h / 2,
        w: sz.w,
        h: sz.h,
      },
      cx: snappedCx,
      cy: snappedCy,
    };
    placed.push(pn);
    byId.set(pn.id, pn);
  };

  // Leave a generous label and multi-lane routing channel for resting hub edges without letting hidden or handoff signals inflate column spacing.
  const sizes = satellites.map(getSatSize);
  const isIll = centerNode.presentation === 'illustration';
  const labelGap = Math.max(
    48,
    ...view.edges.map((e) =>
      e.visibility === 'active' ||
      e.kind === 'handoff' ||
      (e.from !== centerNode.id && e.to !== centerNode.id && (isIll || e.kind !== 'flow'))
        ? 0
        : edgeLabelWidth(e.label ?? '') + 20
    )
  );
  const maxSatH = Math.max(80, ...sizes.map((sz) => sz.h));
  const colGap = snap16Up(Math.max(compact ? 240 : 248, ...sizes.map((sz) => sz.w + (compact ? 48 : labelGap))));
  const rowStep = snap16Up(Math.max(compact ? 112 : 128, maxSatH + (compact ? 48 : 40)));
  const rowGapY = snap16Up(
    Math.max(compact ? 128 : 192, (cSize.h + maxSatH) / 2 + (compact ? 48 : 72))
  );
  if (compact) {
    // Balance two-column rows around the fixed origin to use both halves of the screen.
    const topRows = Math.ceil(satellites.length / 4);
    satellites.forEach((sat, idx) => {
      const row = Math.floor(idx / 2) - topRows;
      const cx = idx % 2 ? colGap / 2 : idx + 1 === satellites.length ? 0 : -colGap / 2;
      const cy = row < 0 ? -rowGapY + (row + 1) * rowStep : rowGapY + row * rowStep;
      placeAtCenter(sat, cx, cy);
    });
  } else {
    const n = satellites.length;
    const flankX = Math.max(336, colGap);

    const placeColumn = (column: WorkflowNodeV1[], x: number) =>
      column.forEach((sat, i) => placeAtCenter(sat, x, (i - (column.length - 1) / 2) * rowStep));
    const placeRow = (row: WorkflowNodeV1[], y: number) =>
      row.forEach((sat, i) => placeAtCenter(sat, (i - (row.length - 1) / 2) * colGap, y));

    if (n <= 4) {
      const split = Math.ceil(n / 2);
      placeColumn(satellites.slice(0, split), -flankX);
      placeColumn(satellites.slice(split), flankX);
    } else {
      // Illustrated maps can fit five across. Reserve one middle spoke on each side.
      const rows = n <= 8 ? n : isIll ? Math.max(8, Math.min(10, n - 2)) : 8;
      const split = Math.ceil(rows / 2);
      placeRow(satellites.slice(0, split), -rowGapY);
      placeRow(satellites.slice(split, rows), rowGapY);

      const flanks = satellites.slice(rows, 12);
      const outerFlankX = Math.max(flankX, 1.5 * colGap + 128);
      placeColumn(flanks.filter((_, i) => i % 2 === 0), -outerFlankX);
      placeColumn(flanks.filter((_, i) => i % 2 === 1), outerFlankX);

      const overflow = satellites.slice(12);
      overflow.forEach((sat, i) => {
        const rowSign = i % 2 === 0 ? -1 : 1;
        const idxInRow = Math.floor(i / 2);
        const x = (idxInRow - Math.floor((overflow.length - 1) / 4)) * colGap;
        placeAtCenter(sat, x, rowSign * (rowGapY + rowStep));
      });
    }
  }

  // Intersection perimeter rails + shared-core bundling (>60% neighbor fan-in)
  const intersectionBindings: HubLayoutResult['intersectionBindings'] = [];
  const rawIntersections = showIntersections ? view.intersections ?? [] : [];

  if (rawIntersections.length > 0) {
    // Group by remote_ref to detect shared cores (> 60% of satellites or >= 3 distinct local nodes)
    const groupedByRemote = new Map<string, WorkflowIntersectionV1[]>();
    for (const ix of rawIntersections) {
      const list = groupedByRemote.get(ix.remote_ref) ?? [];
      list.push(ix);
      groupedByRemote.set(ix.remote_ref, list);
    }

    const leftItems: Array<{
      id: string;
      label: string;
      summary: string;
      intersections: WorkflowIntersectionV1[];
      meanY: number;
      localCx: number;
      bundledCount?: number;
    }> = [];
    const rightItems: typeof leftItems = [];

    const satThreshold = Math.max(2, Math.ceil(satellites.length * 0.6));
    const avg = (vals: number[]) => vals.reduce((a, b) => a + b, 0) / vals.length;
    const pushItem = (dir: WorkflowIntersectionV1['direction'], item: typeof leftItems[number]) =>
      (dir === 'inbound' ? leftItems : rightItems).push(item);

    for (const [, list] of groupedByRemote) {
      const distinctLocals = new Set(list.map((x) => x.local_node_id));
      if (list.length > 1 && distinctLocals.size >= satThreshold) {
        const rep = list[0];
        pushItem(rep.direction, {
          id: `portal-bundle-${rep.id}`,
          label: `${rep.remote_group_label} (${distinctLocals.size})`,
          summary: rep.remote_unit_label,
          intersections: list,
          meanY: avg(list.map((x) => byId.get(x.local_node_id)?.cy ?? 0)),
          localCx: avg(list.map((x) => byId.get(x.local_node_id)?.cx ?? 0)),
          bundledCount: distinctLocals.size,
        });
      } else {
        for (const ix of list) {
          const local = byId.get(ix.local_node_id);
          pushItem(ix.direction, {
            id: `portal-${ix.id}`,
            label: `${ix.remote_group_label}: ${ix.remote_unit_label}`,
            summary: ix.label,
            intersections: [ix],
            meanY: local?.cy ?? 0,
            localCx: local?.cx ?? 0,
          });
        }
      }
    }

    // Order portals top-to-bottom; on ties, place the portal targeting the nearer satellite first.
    leftItems.sort((a, b) => a.meanY - b.meanY || a.localCx - b.localCx);
    rightItems.sort((a, b) => a.meanY - b.meanY || b.localCx - a.localCx);

    // Cap excess > 6 per side into "+N more"
    const collapseSide = (items: typeof leftItems, side: 'left' | 'right') => {
      if (items.length <= 6) return items;
      const kept = items.slice(0, 5);
      const extra = items.slice(5);
      kept.push({
        id: `portal-more-${side}`,
        label: `+${extra.length} more intersections`,
        summary: extra.map((e) => e.intersections[0].remote_group_label).slice(0, 3).join(', '),
        intersections: extra.flatMap((e) => e.intersections),
        meanY: avg(extra.map((e) => e.meanY)),
        localCx: avg(extra.map((e) => e.localCx)),
        bundledCount: extra.length,
      });
      return kept;
    };

    const finalLeft = collapseSide(leftItems, 'left');
    const finalRight = collapseSide(rightItems, 'right');

    const minX = Math.min(...placed.map((p) => p.rect.x));
    const maxX = Math.max(...placed.map((p) => p.rect.x + p.rect.w));
    const minY = Math.min(...placed.map((p) => p.rect.y));
    const maxY = Math.max(...placed.map((p) => p.rect.y + p.rect.h));

    // Distinct hub row centerlines so desktop portals snap cleanly to the hub's row grid.
    const rowYs: number[] = [];
    for (const cy of placed.map((p) => p.cy).sort((a, b) => a - b)) {
      if (rowYs.length === 0 || cy - rowYs[rowYs.length - 1] > 8) rowYs.push(cy);
    }

    const buildPortalNode = (item: typeof leftItems[number]): WorkflowNodeV1 => {
      const rep = item.intersections[0];
      return {
        id: item.id,
        kind: 'portal',
        label: item.label,
        summary: item.summary,
        tone: rep.tone ?? 'neutral',
        drill_to: { target: rep.remote_ref },
        detail: rep.detail,
      };
    };

    const allPortalNodes = [...finalLeft, ...finalRight].map(buildPortalNode);
    const uniformPortalW =
      allPortalNodes.length > 0
        ? snap16Up(Math.max(192, ...allPortalNodes.map((p) => estimateNodeSize(p, { compact }).w)))
        : 208;

    const placeRail = (items: typeof leftItems, side: 'left' | 'right') => {
      if (items.length === 0) return;
      const cards = items.map((item) => {
        const rep = item.intersections[0];
        const pNode = buildPortalNode(item);
        const sz = estimateNodeSize(pNode, { compact, fixedWidth: uniformPortalW });
        return { item, rep, pNode, w: sz.w, h: sz.h };
      });

      const railGap = 72;
      const railLeftX = compact
        ? -uniformPortalW / 2
        : side === 'left'
          ? snap8(minX - railGap - uniformPortalW)
          : snap8(maxX + railGap);

      // Compact portals stack above or below the hub. Desktop portals follow the nearest free hub row.
      let top = -Infinity;
      if (compact) {
        const railHeight = cards.reduce((sum, card) => sum + card.h + 24, -24);
        top = side === 'left' ? minY - railHeight - 48 : maxY + 48;
      }
      for (const { item, rep, pNode, w, h } of cards) {
        let y: number;
        if (compact) {
          y = snap8(top);
        } else {
          const minCy = top + h / 2;
          const desired = snap8(item.meanY);
          const cy = desired < minCy
            ? rowYs.find(row => row >= minCy) ?? snap8(minCy)
            : rowYs.find(row => Math.abs(row - desired) <= 16 && row >= minCy) ?? desired;
          y = cy - h / 2;
        }
        const rect = { x: railLeftX, y, w, h };
        top = (compact ? top : y) + h + 24;
        placed.push({
          id: pNode.id,
          node: pNode,
          rect,
          cx: rect.x + rect.w / 2,
          cy: y + h / 2,
          isPortal: true,
          portalMeta: {
            direction: rep.direction,
            remoteRef: rep.remote_ref,
            remoteGroupLabel: rep.remote_group_label,
            remoteUnitLabel: rep.remote_unit_label,
            intersections: item.intersections,
            bundledCount: item.bundledCount,
          },
        });
        // Shared-core bundled portals attach quietly to hub center so >60% fan-in collapses to 1 wire
        const targetLocal = item.bundledCount ? centerNode.id : rep.local_node_id;
        intersectionBindings.push({
          portalNodeId: pNode.id,
          localNodeId: targetLocal,
          intersection: rep,
          bundledCount: item.bundledCount,
        });
      }
    };

    placeRail(finalLeft, 'left');
    placeRail(finalRight, 'right');
  }

  return {
    nodes: placed,
    centerOrigin: { x: 0, y: 0 },
    intersectionBindings,
  };
}
