import type {
  PlacedNode,
  PlacedZone,
  SizeClass,
  WorkflowNodeV1,
  WorkflowStripV1,
  WorkflowViewV1,
  WorkflowZoneV1,
} from '../schema/types.ts';
import { estimateNodeSize, snap8 } from './metrics.ts';

export interface TiersLayoutResult {
  zones: PlacedZone[];
  nodes: PlacedNode[];
  globalStrips: WorkflowStripV1[];
}

export function buildTiersLayout(view: WorkflowViewV1, sizeClass: SizeClass): TiersLayoutResult {
  const compact = sizeClass === 'compact';
  const rawZones = [...(view.zones ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const lanes: WorkflowZoneV1[] =
    rawZones.length > 0
      ? rawZones
      : [{ id: '__lane_0', kind: 'lane', label: view.title, arrange: 'column' }];

  const nodesByLane = new Map<string, WorkflowNodeV1[]>();
  for (const lane of lanes) nodesByLane.set(lane.id, []);
  for (const n of view.nodes) {
    const zId = n.zone_id && nodesByLane.has(n.zone_id) ? n.zone_id : lanes[0].id;
    nodesByLane.get(zId)!.push(n);
  }

  const laneOf = new Map<string, WorkflowZoneV1>();
  for (const lane of lanes) {
    for (const n of nodesByLane.get(lane.id) ?? []) laneOf.set(n.id, lane);
  }
  let hasColEdge = false;
  let hasRowEdge = false;
  for (const e of view.edges) {
    const lane = laneOf.get(e.from);
    if (lane && lane === laneOf.get(e.to)) {
      if (lane.arrange === 'row') hasRowEdge = true;
      else hasColEdge = true;
    }
  }

  const lanePadX = 16;
  const headerH = 30;
  const lanePadTop = headerH + 12;
  const lanePadBottom = 16;
  const descriptive = view.nodes.some((n) => n.presentation === 'description');
  // Connected stacked cards need >=44px vertical room so arrow shafts, arrowheads, and animated balls stay legible.
  const nodeGapY = hasColEdge ? 44 : descriptive ? 10 : 20;
  const nodeGapX = hasRowEdge ? 48 : 28;
  const laneGutterX = hasColEdge ? 64 : 56;

  const laneBlocks = lanes.map((lane) => {
    const lNodes = nodesByLane.get(lane.id) ?? [];
    const arrange = lane.arrange ?? 'column';
    const sizes = lNodes.map((n) => estimateNodeSize(n, { compact: false }));
    const local: Array<{ node: WorkflowNodeV1; x: number; y: number; w: number; h: number }> = [];

    if (arrange === 'row') {
      let cx = lanePadX;
      let maxH = 64;
      lNodes.forEach((n, i) => {
        const sz = sizes[i];
        local.push({ node: n, x: cx, y: lanePadTop, w: sz.w, h: sz.h });
        cx += sz.w + nodeGapX;
        if (sz.h > maxH) maxH = sz.h;
      });
      // Center nodes vertically inside row without introducing 4px midline drift.
      for (const item of local) {
        item.y = lanePadTop + (maxH - item.h) / 2;
      }
      const w = snap8(Math.max(200, cx - nodeGapX + lanePadX));
      const h = snap8(lanePadTop + maxH + lanePadBottom);
      return { lane, w, h, local };
    }

    // column
    const maxW = Math.max(184, ...sizes.map((s) => s.w));
    let cy = lanePadTop;
    lNodes.forEach((n, i) => {
      const sz = sizes[i];
      local.push({ node: n, x: lanePadX + (maxW - sz.w) / 2, y: cy, w: sz.w, h: sz.h });
      cy += sz.h + nodeGapY;
    });
    const w = snap8(maxW + lanePadX * 2);
    const h = snap8(Math.max(96, cy - nodeGapY + lanePadBottom));
    return { lane, w, h, local };
  });

  const placedZones: PlacedZone[] = [];
  const placedNodes: PlacedNode[] = [];

  if (view.direction === 'TB' && compact) {
    let curY = 24;
    const maxW = Math.max(...laneBlocks.map((b) => b.w));
    for (const blk of laneBlocks) {
      const x = 24 + (maxW - blk.w) / 2;
      if (blk.lane.id !== '__lane_0') {
        placedZones.push({
          id: blk.lane.id,
          zone: blk.lane,
          rect: { x, y: curY, w: blk.w, h: blk.h },
          headerHeight: headerH,
        });
      }
      for (const item of blk.local) {
        const rect = { x: x + item.x, y: curY + item.y, w: item.w, h: item.h };
        placedNodes.push({
          id: item.node.id,
          node: item.node,
          rect,
          cx: rect.x + rect.w / 2,
          cy: rect.y + rect.h / 2,
        });
      }
      curY += blk.h + 44;
    }
  } else {
    const tallest = Math.max(...laneBlocks.map((b) => b.h));
    let curX = 24;
    for (const blk of laneBlocks) {
      const y = 24 + (descriptive ? (tallest - blk.h) / 2 : 0);
      if (blk.lane.id !== '__lane_0') {
        placedZones.push({
          id: blk.lane.id,
          zone: blk.lane,
          rect: { x: curX, y, w: blk.w, h: blk.h },
          headerHeight: headerH,
        });
      }
      for (const item of blk.local) {
        const rect = { x: curX + item.x, y: y + item.y, w: item.w, h: item.h };
        placedNodes.push({
          id: item.node.id,
          node: item.node,
          rect,
          cx: rect.x + rect.w / 2,
          cy: rect.y + rect.h / 2,
        });
      }
      curX += blk.w + laneGutterX;
    }
  }

  return {
    zones: placedZones,
    nodes: placedNodes,
    globalStrips: (view.strips ?? []).filter((s) => !s.zone_id),
  };
}
