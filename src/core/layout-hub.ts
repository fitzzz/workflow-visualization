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
  const rawSatSizes = satellites.map((node) => estimateNodeSize(node, { compact }));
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

  // Leave a generous label and multi-lane routing channel between adjacent cards and rows.
  const sizes = satellites.length > 0 ? satellites.map(getSatSize) : rawSatSizes;
  const labelGap = Math.max(48, ...view.edges.map((e) => edgeLabelWidth(e.label ?? '') + 20));
  const maxSatH = Math.max(80, ...sizes.map((sz) => sz.h));
  const colGap = snap16Up(Math.max(compact ? 224 : 248, ...sizes.map((sz) => sz.w + (compact ? 48 : labelGap))));
  const rowStep = snap16Up(Math.max(compact ? 112 : 128, maxSatH + (compact ? 36 : 40)));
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

    if (n <= 4) {
      // Bilateral left/right
      const leftCount = Math.ceil(n / 2);
      const rightCount = n - leftCount;
      for (let i = 0; i < leftCount; i++) {
        const y = (i - (leftCount - 1) / 2) * rowStep;
        placeAtCenter(satellites[i], -flankX, y);
      }
      for (let i = 0; i < rightCount; i++) {
        const y = (i - (rightCount - 1) / 2) * rowStep;
        placeAtCenter(satellites[leftCount + i], flankX, y);
      }
    } else if (n <= 8) {
      // Mirrored top/bottom rows of up to 4 cols
      const topCount = Math.ceil(n / 2);
      const botCount = n - topCount;
      for (let i = 0; i < topCount; i++) {
        const x = (i - (topCount - 1) / 2) * colGap;
        placeAtCenter(satellites[i], x, -rowGapY);
      }
      for (let i = 0; i < botCount; i++) {
        const x = (i - (botCount - 1) / 2) * colGap;
        placeAtCenter(satellites[topCount + i], x, rowGapY);
      }
    } else {
      // Illustrated maps can fit five across. Reserve one middle spoke on each side.
      const rows = centerNode.presentation === 'illustration' ? Math.max(8, Math.min(10, n - 2)) : 8;
      const topRow = satellites.slice(0, Math.ceil(rows / 2));
      const botRow = satellites.slice(topRow.length, rows);
      const midFlanks = satellites.slice(rows, 12);
      const overflow = satellites.slice(12);

      topRow.forEach((sat, i) => {
        const x = (i - (topRow.length - 1) / 2) * colGap;
        placeAtCenter(sat, x, -rowGapY);
      });
      botRow.forEach((sat, i) => {
        const x = (i - (botRow.length - 1) / 2) * colGap;
        placeAtCenter(sat, x, rowGapY);
      });

      const leftFlank: WorkflowNodeV1[] = [];
      const rightFlank: WorkflowNodeV1[] = [];
      midFlanks.forEach((sat, i) => {
        if (i % 2 === 0) leftFlank.push(sat);
        else rightFlank.push(sat);
      });
      const outerFlankX = Math.max(flankX, 1.5 * colGap + 128);
      leftFlank.forEach((sat, i) => {
        const y = (i - (leftFlank.length - 1) / 2) * rowStep;
        placeAtCenter(sat, -outerFlankX, y);
      });
      rightFlank.forEach((sat, i) => {
        const y = (i - (rightFlank.length - 1) / 2) * rowStep;
        placeAtCenter(sat, outerFlankX, y);
      });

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

    for (const [remoteRef, list] of groupedByRemote) {
      const distinctLocals = new Set(list.map((x) => x.local_node_id));
      const isSharedCore = list.length > 1 && distinctLocals.size >= satThreshold;
      if (isSharedCore) {
        const rep = list[0];
        const meanY =
          list.reduce((acc, x) => acc + (byId.get(x.local_node_id)?.cy ?? 0), 0) / list.length;
        const localCx =
          list.reduce((acc, x) => acc + (byId.get(x.local_node_id)?.cx ?? 0), 0) / list.length;
        const entry = {
          id: `portal-bundle-${rep.id}`,
          label: `${rep.remote_group_label} (${distinctLocals.size})`,
          summary: rep.remote_unit_label,
          intersections: list,
          meanY,
          localCx,
          bundledCount: distinctLocals.size,
        };
        if (rep.direction === 'inbound') leftItems.push(entry);
        else rightItems.push(entry);
      } else {
        for (const ix of list) {
          const local = byId.get(ix.local_node_id);
          const entry = {
            id: `portal-${ix.id}`,
            label: `${ix.remote_group_label}: ${ix.remote_unit_label}`,
            summary: ix.label,
            intersections: [ix],
            meanY: local?.cy ?? 0,
            localCx: local?.cx ?? 0,
          };
          if (ix.direction === 'inbound') leftItems.push(entry);
          else rightItems.push(entry);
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
      const extraIxs = extra.flatMap((e) => e.intersections);
      kept.push({
        id: `portal-more-${side}`,
        label: `+${extra.length} more intersections`,
        summary: extra.map((e) => e.intersections[0].remote_group_label).slice(0, 3).join(', '),
        intersections: extraIxs,
        meanY: extra.reduce((a, b) => a + b.meanY, 0) / extra.length,
        localCx: extra.reduce((a, b) => a + b.localCx, 0) / extra.length,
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

      if (compact) {
        const railHeight = cards.reduce((sum, card) => sum + card.h + 24, -24);
        let y = side === 'left' ? minY - railHeight - 48 : maxY + 48;
        for (const { item, rep, pNode, w, h } of cards) {
          const rect = { x: railLeftX, y: snap8(y), w, h };
          y += h + 24;
          placed.push({
            id: pNode.id,
            node: pNode,
            rect,
            cx: rect.x + rect.w / 2,
            cy: rect.y + rect.h / 2,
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
          const targetLocal = item.bundledCount ? centerNode.id : rep.local_node_id;
          intersectionBindings.push({
            portalNodeId: pNode.id,
            localNodeId: targetLocal,
            intersection: rep,
            bundledCount: item.bundledCount,
          });
        }
        return;
      }

      // Desktop rail: snap each portal vertically to its target's hub row centerline without overlap.
      let prevBottom = -Infinity;
      for (const { item, rep, pNode, w, h } of cards) {
        const minAllowedCy = prevBottom === -Infinity ? -Infinity : prevBottom + 24 + h / 2;
        const desiredCy = snap8(item.meanY);
        let chosenCy = desiredCy;

        if (chosenCy < minAllowedCy) {
          // Prefer the next available hub row centerline that clears the previous portal cleanly.
          const nextRowCy = rowYs.find((ry) => ry >= minAllowedCy);
          chosenCy = nextRowCy !== undefined ? nextRowCy : snap8(minAllowedCy);
        } else {
          // Snap onto a nearby hub row centerline if within 16px.
          const nearRow = rowYs.find((ry) => Math.abs(ry - desiredCy) <= 16 && ry >= minAllowedCy);
          if (nearRow !== undefined) chosenCy = nearRow;
        }

        const rect = { x: railLeftX, y: chosenCy - h / 2, w, h };
        prevBottom = rect.y + rect.h;
        placed.push({
          id: pNode.id,
          node: pNode,
          rect,
          cx: rect.x + rect.w / 2,
          cy: chosenCy,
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
