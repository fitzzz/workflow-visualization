import type {
  PlacedNode,
  SizeClass,
  WorkflowIntersectionV1,
  WorkflowNodeV1,
  WorkflowViewV1,
} from '../schema/types.ts';
import { estimateNodeSize, snap8 } from './metrics.ts';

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

  const placeAtCenter = (node: WorkflowNodeV1, cx: number, cy: number) => {
    const sz = estimateNodeSize(node, { compact });
    const pn: PlacedNode = {
      id: node.id,
      node,
      rect: {
        x: snap8(cx - sz.w / 2),
        y: snap8(cy - sz.h / 2),
        w: sz.w,
        h: sz.h,
      },
      cx: 0,
      cy: 0,
    };
    pn.cx = pn.rect.x + pn.rect.w / 2;
    pn.cy = pn.rect.y + pn.rect.h / 2;
    placed.push(pn);
    byId.set(pn.id, pn);
  };

  if (compact) {
    // Compact (< 640px): center at (0, 0), children in 2-column vertical spine below
    const colOffset = 104;
    const startY = cSize.h / 2 + 88;
    const rowStep = 112;
    satellites.forEach((sat, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const isLastSingle = idx === satellites.length - 1 && satellites.length % 2 === 1;
      const cx = isLastSingle ? 0 : col === 0 ? -colOffset : colOffset;
      const cy = startY + row * rowStep;
      placeAtCenter(sat, cx, cy);
    });
  } else {
    // Desktop: symmetric wings/rows around (0, 0) leaving clear center corridor
    const n = satellites.length;
    const colGap = 232;
    const rowGapY = 176;
    const flankX = 336;

    if (n <= 4) {
      // Bilateral left/right
      const leftCount = Math.ceil(n / 2);
      const rightCount = n - leftCount;
      for (let i = 0; i < leftCount; i++) {
        const y = (i - (leftCount - 1) / 2) * 120;
        placeAtCenter(satellites[i], -flankX, y);
      }
      for (let i = 0; i < rightCount; i++) {
        const y = (i - (rightCount - 1) / 2) * 120;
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
      // 9..12+: top row (4), bottom row (4), middle left/right flanks, then outer ring if > 12
      const topRow = satellites.slice(0, 4);
      const botRow = satellites.slice(4, 8);
      const midFlanks = satellites.slice(8, 12);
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
        const y = (i - (leftFlank.length - 1) / 2) * 116;
        placeAtCenter(sat, -outerFlankX, y);
      });
      rightFlank.forEach((sat, i) => {
        const y = (i - (rightFlank.length - 1) / 2) * 116;
        placeAtCenter(sat, outerFlankX, y);
      });

      overflow.forEach((sat, i) => {
        const rowSign = i % 2 === 0 ? -1 : 1;
        const idxInRow = Math.floor(i / 2);
        const x = (idxInRow - Math.floor((overflow.length - 1) / 4)) * colGap;
        placeAtCenter(sat, x, rowSign * (rowGapY + 128));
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
        const entry = {
          id: `portal-bundle-${rep.id}`,
          label: `${rep.remote_group_label} (${distinctLocals.size})`,
          summary: rep.remote_unit_label,
          intersections: list,
          meanY,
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
          };
          if (ix.direction === 'inbound') leftItems.push(entry);
          else rightItems.push(entry);
        }
      }
    }

    leftItems.sort((a, b) => a.meanY - b.meanY);
    rightItems.sort((a, b) => a.meanY - b.meanY);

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
        bundledCount: extra.length,
      });
      return kept;
    };

    const finalLeft = collapseSide(leftItems, 'left');
    const finalRight = collapseSide(rightItems, 'right');

    let minX = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of placed) {
      if (p.rect.x < minX) minX = p.rect.x;
      if (p.rect.x + p.rect.w > maxX) maxX = p.rect.x + p.rect.w;
      if (p.rect.y + p.rect.h > maxY) maxY = p.rect.y + p.rect.h;
    }

    const placeRail = (items: typeof leftItems, side: 'left' | 'right') => {
      if (items.length === 0) return;
      if (compact) {
        // Place portals cleanly below satellites on compact screens
        const baseY = maxY + 64 + (side === 'right' && finalLeft.length > 0 ? finalLeft.length * 64 + 16 : 0);
        items.forEach((item, idx) => {
          const rep = item.intersections[0];
          const pNode: WorkflowNodeV1 = {
            id: item.id,
            kind: 'portal',
            label: item.label,
            summary: item.summary,
            tone: rep.tone ?? 'neutral',
            drill_to: { target: rep.remote_ref },
            detail: rep.detail,
          };
          const sz = estimateNodeSize(pNode, { compact: true });
          const rect = {
            x: snap8(-sz.w / 2),
            y: snap8(baseY + idx * 64),
            w: sz.w,
            h: sz.h,
          };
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
        });
        return;
      }

      const railX = side === 'left' ? minX - 184 : maxX + 184;
      const stepY = 76;
      items.forEach((item, idx) => {
        const rep = item.intersections[0];
        const pNode: WorkflowNodeV1 = {
          id: item.id,
          kind: 'portal',
          label: item.label,
          summary: item.summary,
          tone: rep.tone ?? 'neutral',
          drill_to: { target: rep.remote_ref },
          detail: rep.detail,
        };
        const sz = estimateNodeSize(pNode, { compact: false });
        const cy = (idx - (items.length - 1) / 2) * stepY;
        const rect = {
          x: snap8(railX - sz.w / 2),
          y: snap8(cy - sz.h / 2),
          w: sz.w,
          h: sz.h,
        };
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
        // Shared-core bundled portals attach quietly to hub center so >60% fan-in collapses to 1 wire
        const targetLocal = item.bundledCount ? centerNode.id : rep.local_node_id;
        intersectionBindings.push({
          portalNodeId: pNode.id,
          localNodeId: targetLocal,
          intersection: rep,
          bundledCount: item.bundledCount,
        });
      });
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
