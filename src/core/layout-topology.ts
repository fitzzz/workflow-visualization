import type {
  PlacedNode,
  PlacedStrip,
  PlacedZone,
  SizeClass,
  WorkflowNodeV1,
  WorkflowStripV1,
  WorkflowViewV1,
  WorkflowZoneV1,
  ZoneColumn,
} from '../schema/types.ts';
import { estimateNodeSize, snap8 } from './metrics.ts';

export interface TopologyLayoutResult {
  zones: PlacedZone[];
  nodes: PlacedNode[];
  strips: PlacedStrip[];
  globalStrips: WorkflowStripV1[];
}

interface TopologyZoneBlock {
  zone: WorkflowZoneV1;
  width: number;
  height: number;
  headerHeight: number;
  nodeGap: number;
  localNodes: Array<{ node: WorkflowNodeV1; x: number; y: number; w: number; h: number }>;
  localStrips: Array<{ strip: WorkflowStripV1; x: number; y: number; w: number; h: number }>;
}

function resolveZoneColumn(zone: WorkflowZoneV1, index: number): ZoneColumn {
  if (zone.column) return zone.column;
  if (zone.surface === 'focal') return 'center';
  if (index === 0) return 'left';
  if (index === 1) return 'center';
  return 'right';
}

function layoutTopologyZone(
  zone: WorkflowZoneV1,
  nodes: WorkflowNodeV1[],
  zoneStrips: WorkflowStripV1[],
  colWidth: number,
  compact: boolean,
  hasIntraEdge: boolean
): TopologyZoneBlock {
  // Match the 8px grid so snapping the card width keeps both insets equal.
  const padX = 16;
  const headerHeight = zone.kind === 'boundary' ? 44 : 38;
  const padTop = headerHeight + 12;
  const padBottom = 18;
  const nodeGap = hasIntraEdge ? 44 : 12;
  const innerW = snap8(colWidth - padX * 2);

  const localNodes: TopologyZoneBlock['localNodes'] = [];
  const localStrips: TopologyZoneBlock['localStrips'] = [];
  let curY = padTop;

  for (const n of nodes) {
    const sz = estimateNodeSize(n, { compact, fixedWidth: innerW });
    localNodes.push({ node: n, x: padX, y: curY, w: sz.w, h: sz.h });
    curY += sz.h + nodeGap;
  }

  let contentH = nodes.length > 0 ? curY - nodeGap + padBottom : padTop + 56 + padBottom;
  for (const st of zoneStrips) {
    const stripH = 52;
    localStrips.push({
      strip: st,
      x: padX,
      y: contentH - padBottom + 12,
      w: innerW,
      h: stripH,
    });
    contentH += stripH + 12;
  }

  return {
    zone,
    width: snap8(colWidth),
    height: snap8(contentH),
    headerHeight,
    nodeGap,
    localNodes,
    localStrips,
  };
}

export function buildTopologyLayout(
  view: WorkflowViewV1,
  sizeClass: SizeClass
): TopologyLayoutResult {
  const compact = sizeClass === 'compact';
  const rawZones = [...(view.zones ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const strips = view.strips ?? [];
  const globalStrips = strips.filter((s) => !s.zone_id);

  const zonesToPlace: WorkflowZoneV1[] =
    rawZones.length > 0
      ? rawZones
      : [
          {
            id: '__default_topology',
            kind: 'stage',
            label: view.title,
            column: 'center',
            arrange: 'column',
          },
        ];

  const nodesByZone = new Map<string, WorkflowNodeV1[]>();
  for (const z of zonesToPlace) nodesByZone.set(z.id, []);
  for (const n of view.nodes) {
    const zId = n.zone_id && nodesByZone.has(n.zone_id) ? n.zone_id : zonesToPlace[0].id;
    nodesByZone.get(zId)!.push(n);
  }

  const columns: Record<ZoneColumn, WorkflowZoneV1[]> = {
    left: [],
    center: [],
    right: [],
  };
  zonesToPlace.forEach((z, idx) => {
    columns[resolveZoneColumn(z, idx)].push(z);
  });

  const colWidths: Record<ZoneColumn, number> = compact
    ? { left: 320, center: 320, right: 320 }
    // Keep a uniform column for centered routine titles and schedule eyebrows.
    : { left: 360, center: 376, right: 408 };

  const zoneGapY = 24;
  const colGapX = 104;
  const colOrder: ZoneColumn[] = ['left', 'center', 'right'];
  const activeCols = colOrder.filter((c) => columns[c].length > 0);

  const blocksByCol = new Map<ZoneColumn, TopologyZoneBlock[]>();
  const colNaturalHeights = new Map<ZoneColumn, number>();

  for (const col of activeCols) {
    const zList = columns[col];
    const blks = zList.map((z) => {
      const zNodes = nodesByZone.get(z.id) ?? [];
      const zIds = new Set(zNodes.map((n) => n.id));
      const hasIntraEdge = view.edges.some((e) => zIds.has(e.from) && zIds.has(e.to));
      return layoutTopologyZone(
        z,
        zNodes,
        strips.filter((s) => s.zone_id === z.id),
        colWidths[col],
        compact,
        hasIntraEdge
      );
    });
    blocksByCol.set(col, blks);
    const totalH = blks.reduce((sum, b, idx) => sum + b.height + (idx > 0 ? zoneGapY : 0), 0);
    colNaturalHeights.set(col, totalH);
  }

  const maxColH = Math.max(240, ...Array.from(colNaturalHeights.values()));

  const placedZones: PlacedZone[] = [];
  const placedNodes: PlacedNode[] = [];
  const placedStrips: PlacedStrip[] = [];

  if (compact) {
    let curY = 24;
    for (const col of activeCols) {
      for (const blk of blocksByCol.get(col) ?? []) {
        placedZones.push({
          id: blk.zone.id,
          zone: blk.zone,
          rect: { x: 24, y: curY, w: blk.width, h: blk.height },
          headerHeight: blk.headerHeight,
        });
        for (const ln of blk.localNodes) {
          const rect = { x: 24 + ln.x, y: curY + ln.y, w: ln.w, h: ln.h };
          placedNodes.push({
            id: ln.node.id,
            node: ln.node,
            rect,
            cx: rect.x + rect.w / 2,
            cy: rect.y + rect.h / 2,
          });
        }
        for (const ls of blk.localStrips) {
          placedStrips.push({
            id: ls.strip.id,
            strip: ls.strip,
            rect: { x: 24 + ls.x, y: curY + ls.y, w: ls.w, h: ls.h },
          });
        }
        curY += blk.height + 36;
      }
    }
    return { zones: placedZones, nodes: placedNodes, strips: placedStrips, globalStrips };
  }

  // Regular / wide: 3-column horizontal topology aligned cleanly top-to-bottom
  let curX = 24;
  for (const col of activeCols) {
    const blks = blocksByCol.get(col) ?? [];
    const naturalH = colNaturalHeights.get(col) ?? 0;
    const extraH = Math.max(0, maxColH - naturalH);
    let curY = 24;

    blks.forEach((blk, idx) => {
      // Stretch single-zone column (or last zone in column) so all columns align cleanly at bottom
      const zoneExtraH = blks.length === 1 ? extraH : idx === blks.length - 1 ? extraH : 0;
      const finalH = snap8(blk.height + zoneExtraH);

      // Share surplus height between the cards and their gaps. This aligns
      // the bottoms of unequal stacks without stretching decision diamonds.
      const count = blk.localNodes.length;
      const spread = blks.length === 1 && count > 1 && !blk.localNodes.some((n) => n.node.kind === 'decision');
      const extraPerCard = spread ? Math.floor(zoneExtraH / (count * 2 - 1)) : 0;
      const extraPerGap = spread ? (zoneExtraH - count * extraPerCard) / (count - 1) : 0;

      placedZones.push({
        id: blk.zone.id,
        zone: blk.zone,
        rect: { x: curX, y: curY, w: blk.width, h: finalH },
        headerHeight: blk.headerHeight,
      });

      blk.localNodes.forEach((ln, nIdx) => {
        const yOff = Math.round(nIdx * (extraPerCard + extraPerGap));
        const rect = { x: curX + ln.x, y: curY + ln.y + yOff, w: ln.w, h: ln.h + extraPerCard };
        placedNodes.push({
          id: ln.node.id,
          node: ln.node,
          rect,
          cx: rect.x + rect.w / 2,
          cy: rect.y + rect.h / 2,
        });
      });

      const stripShift = spread ? zoneExtraH : 0;
      for (const ls of blk.localStrips) {
        placedStrips.push({
          id: ls.strip.id,
          strip: ls.strip,
          rect: { x: curX + ls.x, y: curY + ls.y + stripShift, w: ls.w, h: ls.h },
        });
      }

      curY += finalH + zoneGapY;
    });

    curX += colWidths[col] + colGapX;
  }

  return {
    zones: placedZones,
    nodes: placedNodes,
    strips: placedStrips,
    globalStrips,
  };
}
