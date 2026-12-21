import type {
  PlacedGuard,
  PlacedNode,
  PlacedStrip,
  PlacedZone,
  SizeClass,
  WorkflowIntersectionV1,
  WorkflowNodeV1,
  WorkflowStripV1,
  WorkflowViewV1,
  WorkflowZoneV1,
} from '../schema/types.ts';
import { artworkSize, estimateGuardSize, estimateNodeSize, snap8 } from './metrics.ts';
import { edgeLabelWidth } from './text.ts';

export interface FlowLayoutResult {
  zones: PlacedZone[];
  nodes: PlacedNode[];
  guards: PlacedGuard[];
  strips: PlacedStrip[];
  globalStrips: WorkflowStripV1[];
  intersectionBindings: Array<{
    portalNodeId: string;
    localNodeId: string;
    intersection: WorkflowIntersectionV1;
  }>;
}

interface InternalZoneBlock {
  zone: WorkflowZoneV1;
  width: number;
  height: number;
  headerHeight: number;
  localNodes: Array<{ node: WorkflowNodeV1; x: number; y: number; w: number; h: number }>;
  localGuards: Array<{ hostNodeId: string; label: string; items: string[]; x: number; y: number; w: number; h: number }>;
  localStrips: Array<{ strip: WorkflowStripV1; x: number; y: number; w: number; h: number }>;
}

function layoutZoneContents(
  zone: WorkflowZoneV1,
  nodes: WorkflowNodeV1[],
  view: WorkflowViewV1,
  zoneStrips: WorkflowStripV1[],
  compact: boolean
): InternalZoneBlock {
  const padX = 24;
  const headerHeight = 36;
  const padTop = headerHeight + 16;
  const padBottom = 24;
  const gapX = compact ? 32 : 56;
  const gapY = 32;

  const nodeSet = new Set(nodes.map((n) => n.id));
  // Labels sit above straight spans, with space at each end for the arrow and corners.
  const gapAfter = new Map<string, number>();
  for (const { from, to, label } of view.edges) {
    if (label && nodeSet.has(from) && nodeSet.has(to)) {
      const pillWidth = edgeLabelWidth(label);
      gapAfter.set(from, Math.max(gapX, gapAfter.get(from) ?? 0, pillWidth + 20));
    }
  }
  for (const bus of view.buses ?? []) {
    for (const id of bus.sources) {
      for (const target of bus.targets) {
        if (target.label && nodeSet.has(id) && nodeSet.has(target.id)) {
          const pillWidth = edgeLabelWidth(target.label);
          gapAfter.set(id, Math.max(gapAfter.get(id) ?? 0, pillWidth + 48));
        }
      }
    }
  }
  const authoredIndex = new Map(nodes.map((n, i) => [n.id, i]));
  const sizes = new Map<string, { w: number; h: number }>();
  const guardSizes = new Map<string, { w: number; h: number }>();

  const linked = nodes.some(artworkSize);
  for (const n of nodes) {
    const fixedWidth = compact && linked && n.presentation === 'incoming' ? 112 : undefined;
    const sz = estimateNodeSize(n, { compact, fixedWidth });
    sizes.set(n.id, sz);
    if (n.guards && n.guards.items.length > 0) {
      guardSizes.set(n.id, estimateGuardSize(n.guards.label, n.guards.items, sz.w));
    }
  }

  const localNodes: InternalZoneBlock['localNodes'] = [];
  const localGuards: InternalZoneBlock['localGuards'] = [];
  const localStrips: InternalZoneBlock['localStrips'] = [];

  const arrange = zone.arrange ?? 'flow';

  // Guard boxes travel with their card and participate in the same row height.
  const placeCard = (node: WorkflowNodeV1, x: number, y: number) => {
    const { w, h } = sizes.get(node.id)!;
    localNodes.push({ node, x, y, w, h });
    const guard = guardSizes.get(node.id);
    if (!guard || !node.guards) return h;
    localGuards.push({
      hostNodeId: node.id, label: node.guards.label, items: node.guards.items,
      x, y: y + h + 12, w: guard.w, h: guard.h,
    });
    return h + 12 + guard.h;
  };

  const finishZone = (width: number, bottom: number) => {
    for (const strip of zoneStrips) {
      const h = 56;
      localStrips.push({ strip, x: padX, y: bottom + 16, w: width - padX * 2, h });
      bottom += h + 16;
    }
    return { zone, width: snap8(width), height: snap8(bottom + padBottom), headerHeight, localNodes, localGuards, localStrips };
  };

  if (arrange === 'row') {
    const maxCols = compact ? 2 : Math.max(1, nodes.length);
    let curY = padTop;
    let maxRowW = 0;

    for (let i = 0; i < nodes.length; i += maxCols) {
      const slice = nodes.slice(i, i + maxCols);
      let curX = padX;
      let rowH = 0;
      for (const n of slice) {
        const sz = sizes.get(n.id)!;
        const slotH = placeCard(n, curX, curY);
        curX += sz.w + (n === slice.at(-1) ? gapX : gapAfter.get(n.id) ?? gapX);
        if (slotH > rowH) rowH = slotH;
      }
      const rowW = curX - gapX + padX;
      if (rowW > maxRowW) maxRowW = rowW;
      curY += rowH + gapY;
    }

    return finishZone(Math.max(280, maxRowW), curY - gapY);
  }

  if (arrange === 'column') {
    let curY = padTop;
    let maxColW = 208;
    for (const n of nodes) {
      const sz = sizes.get(n.id)!;
      if (sz.w > maxColW) maxColW = sz.w;
    }
    for (const n of nodes) {
      const sz = sizes.get(n.id)!;
      const x = padX + (maxColW - sz.w) / 2;
      curY += placeCard(n, x, curY) + gapY;
    }
    return finishZone(Math.max(260, maxColW + padX * 2), curY - gapY);
  }

  if (arrange === 'tracks' && !compact && nodes.length >= 3) {
    // Multi-track 1-to-N labeled fan-out manifold + optional right-side terminal sink
    const fwd = new Map<string, string[]>();
    const rev = new Map<string, string[]>();
    for (const n of nodes) {
      fwd.set(n.id, []);
      rev.set(n.id, []);
    }
    const addTrackLink = (u: string, v: string) => {
      if (u === v || !nodeSet.has(u) || !nodeSet.has(v)) return;
      if (!fwd.get(u)!.includes(v)) fwd.get(u)!.push(v);
      if (!rev.get(v)!.includes(u)) rev.get(v)!.push(u);
    };
    for (const e of view.edges) {
      if (e.kind === 'loop') continue;
      addTrackLink(e.from, e.to);
    }
    for (const b of view.buses ?? []) {
      for (const s of b.sources) {
        for (const t of b.targets) addTrackLink(s, t.id);
      }
    }

    const manifoldBus = (view.buses ?? []).find(
      (b) =>
        (b.kind === 'manifold' || b.kind === 'splitter') &&
        b.sources.length === 1 &&
        nodeSet.has(b.sources[0]) &&
        b.targets.some((t) => nodeSet.has(t.id))
    );
    const collectorBus = (view.buses ?? []).find(
      (b) =>
        b.kind === 'collector' &&
        b.targets.length === 1 &&
        nodeSet.has(b.targets[0].id) &&
        b.sources.some((s) => nodeSet.has(s))
    );

    const routerId =
      manifoldBus?.sources[0] ??
      nodes
        .filter((n) => (rev.get(n.id)?.length ?? 0) === 0 && (fwd.get(n.id)?.length ?? 0) >= 2)
        .sort((a, b) => (fwd.get(b.id)?.length ?? 0) - (fwd.get(a.id)?.length ?? 0))[0]?.id;

    const sinkId =
      collectorBus?.targets[0].id ??
      nodes.find((n) => n.id !== routerId && n.kind === 'terminal')?.id ??
      nodes.find(
        (n) => n.id !== routerId && (fwd.get(n.id)?.length ?? 0) === 0 && (rev.get(n.id)?.length ?? 0) >= 2
      )?.id;

    if (routerId) {
      const nodeMap = new Map(nodes.map((n) => [n.id, n]));
      const visited = new Set<string>([routerId]);
      if (sinkId) visited.add(sinkId);

      const orderedRoots = manifoldBus
        ? manifoldBus.targets.map((t) => t.id).filter((id) => nodeSet.has(id) && id !== sinkId)
        : (fwd.get(routerId) ?? []).filter((id) => id !== sinkId);

      const tracks: string[][] = [];
      for (const rootId of orderedRoots) {
        if (visited.has(rootId)) continue;
        const chain: string[] = [];
        const q = [rootId];
        visited.add(rootId);
        while (q.length > 0) {
          const cur = q.shift()!;
          chain.push(cur);
          for (const nxt of fwd.get(cur) ?? []) {
            if (!visited.has(nxt) && nxt !== sinkId) {
              visited.add(nxt);
              q.push(nxt);
            }
          }
        }
        if (chain.length > 0) tracks.push(chain);
      }

      // Append any remaining unassigned zone nodes as their own track so none are lost
      for (const n of nodes) {
        if (!visited.has(n.id)) {
          visited.add(n.id);
          tracks.push([n.id]);
        }
      }

      const trackGapX = Math.max(48, ...tracks.flat().map((id) => gapAfter.get(id) ?? 0));
      const trackGapY = 20;
      const manifoldGapX = Math.max(184, gapAfter.get(routerId) ?? 0);
      const collectorGapX = 64;

      const trackNaturalWidths = tracks.map((chain) =>
        chain.reduce((sum, id, idx) => sum + sizes.get(id)!.w + (idx > 0 ? trackGapX : 0), 0)
      );
      const maxTrackW = snap8(Math.max(360, ...trackNaturalWidths));

      // Stretch single-node non-decision/non-terminal tracks to align flush across the manifold span
      const trackSizes = new Map<string, { w: number; h: number }>(sizes);
      for (const chain of tracks) {
        if (chain.length === 1) {
          const onlyNode = nodeMap.get(chain[0])!;
          if (onlyNode.kind !== 'decision' && onlyNode.kind !== 'terminal') {
            trackSizes.set(onlyNode.id, estimateNodeSize(onlyNode, { compact: false, fixedWidth: maxTrackW }));
          }
        }
      }

      const routerNode = nodeMap.get(routerId)!;
      const baseRouterSz = trackSizes.get(routerId)!;
      const routerSz = {
        w: baseRouterSz.w,
        h: snap8(Math.max(baseRouterSz.h, tracks.length >= 3 ? 112 : baseRouterSz.h)),
      };

      const tracksStartX = padX + routerSz.w + manifoldGapX;
      let curTrackY = padTop;
      const trackBounds: Array<{ y: number; h: number; feedsSink: boolean }> = [];

      for (const chain of tracks) {
        const rowH = Math.max(...chain.map((id) => trackSizes.get(id)!.h));
        let cx = tracksStartX;
        for (const id of chain) {
          const n = nodeMap.get(id)!;
          const sz = trackSizes.get(id)!;
          const ny = curTrackY + (rowH - sz.h) / 2;
          localNodes.push({ node: n, x: cx, y: ny, w: sz.w, h: sz.h });
          cx += sz.w + trackGapX;
        }
        const feedsSink = sinkId ? chain.some((id) => (fwd.get(id) ?? []).includes(sinkId)) : false;
        trackBounds.push({ y: curTrackY, h: rowH, feedsSink });
        curTrackY += rowH + trackGapY;
      }

      const totalTracksH = Math.max(routerSz.h, curTrackY - trackGapY - padTop);
      const routerY = padTop + (totalTracksH - routerSz.h) / 2;
      localNodes.push({ node: routerNode, x: padX, y: routerY, w: routerSz.w, h: routerSz.h });

      let rightEdgeX = tracksStartX + maxTrackW;
      if (sinkId) {
        const sinkNode = nodeMap.get(sinkId)!;
        const sinkSz = trackSizes.get(sinkId)!;
        const sinkX = tracksStartX + maxTrackW + collectorGapX;
        const feeding = trackBounds.filter((tb) => tb.feedsSink);
        const spanMinY = feeding.length > 0 ? feeding[0].y : padTop;
        const spanMaxY =
          feeding.length > 0
            ? feeding[feeding.length - 1].y + feeding[feeding.length - 1].h
            : padTop + totalTracksH;
        const sinkY = spanMinY + (spanMaxY - spanMinY - sinkSz.h) / 2;
        localNodes.push({ node: sinkNode, x: sinkX, y: sinkY, w: sinkSz.w, h: sinkSz.h });
        rightEdgeX = sinkX + sinkSz.w;
      }

      return finishZone(Math.max(360, rightEdgeX + padX), padTop + totalTracksH);
    }
  }

  // arrange === 'flow': longest-path rank assignment + 4 barycenter sweeps
  const fwd = new Map<string, string[]>();
  const rev = new Map<string, string[]>();
  for (const n of nodes) {
    fwd.set(n.id, []);
    rev.set(n.id, []);
  }
  const addLink = (u: string, v: string) => {
    if (u === v || !nodeSet.has(u) || !nodeSet.has(v)) return;
    if (!fwd.get(u)!.includes(v)) fwd.get(u)!.push(v);
    if (!rev.get(v)!.includes(u)) rev.get(v)!.push(u);
  };

  for (const e of view.edges) {
    if (e.kind === 'loop') continue;
    addLink(e.from, e.to);
  }
  for (const b of view.buses ?? []) {
    for (const s of b.sources) {
      for (const t of b.targets) {
        addLink(s, t.id);
      }
    }
  }

  // Topological longest-path ranks (cycle-safe fallback)
  const indeg = new Map<string, number>();
  for (const n of nodes) indeg.set(n.id, rev.get(n.id)!.length);
  const rank = new Map<string, number>();
  for (const n of nodes) rank.set(n.id, 0);

  const queue: string[] = [];
  for (const n of nodes) {
    if (indeg.get(n.id) === 0) queue.push(n.id);
  }
  const processed = new Set<string>();
  while (queue.length > 0) {
    const u = queue.shift()!;
    processed.add(u);
    const ru = rank.get(u) ?? 0;
    for (const v of fwd.get(u) ?? []) {
      if ((rank.get(v) ?? 0) < ru + 1) rank.set(v, ru + 1);
      const nextDeg = (indeg.get(v) ?? 1) - 1;
      indeg.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }

  // Group into rank columns
  let maxRank = 0;
  for (const r of rank.values()) if (r > maxRank) maxRank = r;
  const cols: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const n of nodes) {
    cols[rank.get(n.id) ?? 0].push(n.id);
  }

  // In a single path, keep a terminal fallback beside its decision instead of
  // pushing the rest of the path off-axis. Fold the path in pairs on compact screens.
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  if (!view.zones?.length && !view.buses?.length && !guardSizes.size && cols[0].length === 1) {
    const primary = [cols[0][0]];
    const branches = new Map<string, string>();
    for (const col of cols.slice(1)) {
      const prev = primary.at(-1)!;
      if (col.length > 2 || col.some((id) => rev.get(id)!.length !== 1 || rev.get(id)![0] !== prev)) break;
      if (col.length === 2) {
        if (nodeMap.get(prev)!.kind !== 'decision') break;
        const alt = col.find((id) => !fwd.get(id)!.length && (
          nodeMap.get(id)!.standby || nodeMap.get(id)!.tone === 'negative' ||
          view.edges.some((e) => e.from === prev && e.to === id && (e.kind === 'fallback' || e.tone === 'negative'))
        ));
        if (!alt) break;
        branches.set(prev, alt);
        primary.push(col.find((id) => id !== alt)!);
      } else primary.push(col[0]);
    }

    if (primary.length + branches.size === nodes.length && (compact || branches.size)) {
      const cellW = Math.max(...nodes.map((n) => sizes.get(n.id)!.w));
      const gutter = Math.max(compact ? 56 : 88, ...gapAfter.values());
      const place = (id: string, col: number, cy: number) => {
        const { w, h } = sizes.get(id)!;
        const x = padX + col * (cellW + gutter) + (cellW - w) / 2;
        localNodes.push({ node: nodeMap.get(id)!, x, y: cy - h / 2, w, h });
      };
      if (compact) {
        let col = 0;
        let y = padTop;
        for (let i = 0; i < primary.length; i++) {
          const id = primary[i];
          const paired = !branches.has(id) && primary[i + 1] && !branches.has(primary[i + 1]);
          const other = branches.get(id) ?? (paired ? primary[++i] : null);
          const rowH = Math.max(sizes.get(id)!.h, other ? sizes.get(other)!.h : 0);
          place(id, col, y + rowH / 2);
          if (other) place(other, 1 - col, y + rowH / 2);
          if (paired) col = 1 - col;
          y += rowH + gapY;
        }
      } else {
        const cy = padTop + Math.max(...primary.map((id) => sizes.get(id)!.h)) / 2;
        primary.forEach((id, i) => {
          place(id, i, cy);
          const alt = branches.get(id);
          if (alt) place(alt, i, cy + (sizes.get(id)!.h + sizes.get(alt)!.h) / 2 + 40);
        });
      }
      const width = Math.max(...localNodes.map((n) => n.x + n.w)) + padX;
      const height = Math.max(...localNodes.map((n) => n.y + n.h)) + padBottom;
      return { zone, width, height, headerHeight, localNodes, localGuards, localStrips };
    }
  }

  // 4 barycenter sweeps with authored-order tie breaking
  const posInCol = new Map<string, number>();
  const syncPositions = () => {
    cols.forEach((col) => col.forEach((id, idx) => posInCol.set(id, idx)));
  };
  syncPositions();

  for (let sweep = 0; sweep < 4; sweep++) {
    const forward = sweep % 2 === 0;
    const start = forward ? 1 : cols.length - 2;
    const end = forward ? cols.length : -1;
    const step = forward ? 1 : -1;
    for (let c = start; c !== end; c += step) {
      const col = cols[c];
      const average = (id: string) => {
        const neighbors = (forward ? rev : fwd).get(id)!;
        return neighbors.length
          ? neighbors.reduce((sum, n) => sum + posInCol.get(n)!, 0) / neighbors.length
          : posInCol.get(id)!;
      };
      col.sort((a, b) => {
        const diff = average(a) - average(b);
        return Math.abs(diff) > 0.01 ? diff : authoredIndex.get(a)! - authoredIndex.get(b)!;
      });
      syncPositions();
    }
  }

  // Linked flows align sources, triggers and handoffs by their visible centers.
  // Turn ranks into rows on narrow screens without rotating the artwork or text.
  if (linked && !guardSizes.size && !zoneStrips.length) {
    // Preserve source order within each group of clocks feeding a common target.
    const groups = new Map<string, string[]>();
    if (!compact) {
      for (const id of cols[0]) {
        const targets = fwd.get(id)!;
        const key = nodeMap.get(id)!.presentation === 'schedule' && targets.length === 1 ? targets[0] : `__self_${id}`;
        const group = groups.get(key) ?? [];
        group.push(id);
        groups.set(key, group);
      }
    }
    const clustered = !compact && groups.size < cols[0].length;
    const centers = new Map<string, number>();
    const port = (id: string) => (artworkSize(nodeMap.get(id)!) || sizes.get(id)!.h) / 2;
    if (clustered) {
      cols[0] = [...groups.values()].flat();
      let y = 0;
      let previousHeight = 0;
      let previousMid = 0;
      for (const [key, group] of groups) {
        const height = sizes.get(key)?.h ?? 0;
        if (previousHeight && height) {
          // Separate adjacent groups enough to fit their receiving cards.
          y = Math.max(y, Math.round(previousMid + (height + previousHeight) / 2 + gapY - port(group[0])));
        }
        for (const id of group) {
          centers.set(id, y + port(id));
          y += sizes.get(id)!.h + 12;
        }
        previousHeight = height;
        previousMid = (centers.get(group[0])! + centers.get(group.at(-1)!)!) / 2;
        y += 24; // 36px between groups, 12px within a group.
      }

      // Align to upstream ports. Merge colliding runs symmetrically about their mean.
      for (const col of cols.slice(1)) {
        const items = col.map((id, i) => {
          const parents = rev.get(id)!.filter(p => centers.has(p));
          const ideal = parents.length
            ? parents.reduce((sum, p) => sum + centers.get(p)!, 0) / parents.length
            : i * (64 + gapY);
          return { id, ideal, h: sizes.get(id)!.h };
        }).sort((a, b) => Math.abs(a.ideal - b.ideal) > 0.5 ? a.ideal - b.ideal : 0);
        const blocks: { items: typeof items; center: number; height: number }[] = [];
        for (const item of items) {
          const block = { items: [item], center: item.ideal, height: item.h };
          while (blocks.length) {
            const prev = blocks.at(-1)!;
            if (prev.center + (prev.height + block.height) / 2 + gapY <= block.center + 0.5) break;
            blocks.pop();
            block.items.unshift(...prev.items);
            block.height += gapY + prev.height;
            block.center = block.items.reduce((sum, it) => sum + it.ideal, 0) / block.items.length;
          }
          blocks.push(block);
        }
        col.length = 0;
        for (const block of blocks) {
          let top = block.center - block.height / 2;
          for (const { id, h } of block.items) {
            col.push(id);
            centers.set(id, top + port(id));
            top += h + gapY;
          }
        }
      }
    }

    const cell = Math.max(...nodes.map(n => compact ? sizes.get(n.id)!.w + 16 : sizes.get(n.id)!.h + gapY));
    const span = cell * Math.max(...cols.map(col => col.length));
    let offset = 0;
    for (const col of cols) {
      const depth = Math.max(...col.map(id => compact ? sizes.get(id)!.h : sizes.get(id)!.w));
      col.forEach((id, i) => {
        const node = nodeMap.get(id)!;
        const { w, h } = sizes.get(id)!;
        const across = centers.get(id) ?? span / 2 + (i - (col.length - 1) / 2) * cell;
        const along = offset + depth / 2;
        const x = padX + (compact ? across : along) - w / 2;
        const y = padTop + (compact ? along - h / 2 : across - port(id));
        localNodes.push({ node, x, y, w, h });
      });
      offset += depth + Math.max(56, ...col.map(id => gapAfter.get(id) ?? 0));
    }
    if (clustered) {
      const shift = padTop - Math.min(...localNodes.map(n => n.y));
      for (const n of localNodes) n.y = Math.round(n.y + shift);
    }
    const width = Math.max(...localNodes.map(n => n.x + n.w)) + padX;
    const height = Math.max(...localNodes.map(n => n.y + n.h)) + padBottom;
    return { zone, width, height, headerHeight, localNodes, localGuards, localStrips };
  }

  // Compute column widths and heights
  const colWidths = cols.map((col) =>
    col.reduce((max, id) => Math.max(max, sizes.get(id)!.w), 160)
  );
  const colHeights = cols.map((col) => {
    let h = 0;
    col.forEach((id, idx) => {
      const sz = sizes.get(id)!;
      const gSz = guardSizes.get(id);
      h += sz.h + (gSz ? 12 + gSz.h : 0) + (idx > 0 ? gapY : 0);
    });
    return h;
  });

  const maxColH = Math.max(88, ...colHeights);
  let curX = padX;

  cols.forEach((col, cIdx) => {
    const cw = colWidths[cIdx];
    const ch = colHeights[cIdx];
    // Preserve exact vertical midline across single-node columns and exact column center axis within columns.
    let curY = padTop + (maxColH - ch) / 2;
    for (const id of col) {
      const n = nodeMap.get(id)!;
      const sz = sizes.get(id)!;
      const x = curX + (cw - sz.w) / 2;
      curY += placeCard(n, x, curY) + gapY;
    }
    curX += cw + (cIdx === cols.length - 1 ? gapX : Math.max(gapX, ...col.map((id) => gapAfter.get(id) ?? 0)));
  });

  return finishZone(Math.max(300, curX - gapX + padX), padTop + maxColH);
}

export function buildFlowLayout(
  view: WorkflowViewV1,
  sizeClass: SizeClass,
  showIntersections = true
): FlowLayoutResult {
  const compact = sizeClass === 'compact';
  const rawZones = [...(view.zones ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const strips = view.strips ?? [];
  const globalStrips = strips.filter((s) => !s.zone_id);

  // If no zones declared, create one synthetic stage zone so layout stays unified
  const zonesToPlace: WorkflowZoneV1[] =
    rawZones.length > 0
      ? rawZones
      : [
          {
            id: '__default_stage',
            kind: 'stage',
            label: view.title,
            border: 'none',
            arrange: 'flow',
          },
        ];

  const nodesByZone = new Map<string, WorkflowNodeV1[]>();
  for (const z of zonesToPlace) nodesByZone.set(z.id, []);
  for (const n of view.nodes) {
    const zId = n.zone_id && nodesByZone.has(n.zone_id) ? n.zone_id : zonesToPlace[0].id;
    nodesByZone.get(zId)!.push(n);
  }

  const blocks = new Map<string, InternalZoneBlock>();
  for (const z of zonesToPlace) {
    const zNodes = nodesByZone.get(z.id) ?? [];
    const zStrips = strips.filter((s) => s.zone_id === z.id);
    blocks.set(z.id, layoutZoneContents(z, zNodes, view, zStrips, compact));
  }

  // Group into macro rows: stack zones vertically; beside zones dock right across 72px bridge channel
  const besideByHost = new Map<string, WorkflowZoneV1[]>();
  const primaryZones: WorkflowZoneV1[] = [];
  for (const z of zonesToPlace) {
    if (!compact && z.placement === 'beside' && z.beside_zone_id && blocks.has(z.beside_zone_id)) {
      const list = besideByHost.get(z.beside_zone_id) ?? [];
      list.push(z);
      besideByHost.set(z.beside_zone_id, list);
    } else {
      primaryZones.push(z);
    }
  }

  const macroRows: WorkflowZoneV1[][] = primaryZones.map((pz) => [pz, ...(besideByHost.get(pz.id) ?? [])]);
  const bridgeGap = 72;
  const stageGapY = 44;

  // Compute maximum macro row width so single-stage rows stretch cleanly to align visually
  const rowNaturalWidths = macroRows.map((row) =>
    row.reduce((sum, z, idx) => sum + blocks.get(z.id)!.width + (idx > 0 ? bridgeGap : 0), 0)
  );
  const fullWidth = snap8(Math.max(320, ...rowNaturalWidths));

  const placedZones: PlacedZone[] = [];
  const placedNodes: PlacedNode[] = [];
  const placedGuards: PlacedGuard[] = [];
  const placedStrips: PlacedStrip[] = [];

  let curY = 24;
  macroRows.forEach((row, rIdx) => {
    const rowMaxH = Math.max(...row.map((z) => blocks.get(z.id)!.height));
    const extraW = Math.max(0, fullWidth - rowNaturalWidths[rIdx]);
    let curX = 24;

    row.forEach((z, zIdx) => {
      const blk = blocks.get(z.id)!;
      // Align single-zone and multi-zone bands cleanly to fullWidth by expanding the primary zone
      const zoneExtraW = zIdx === 0 ? extraW : 0;
      const finalW = row.length === 1 ? fullWidth : snap8(blk.width + zoneExtraW);
      const finalH = rowMaxH;

      // Center nodes horizontally inside expanded primary zone
      const shiftX = zoneExtraW > 0 ? snap8(zoneExtraW / 2) : 0;

      if (z.id !== '__default_stage') {
        placedZones.push({
          id: z.id,
          zone: z,
          rect: { x: curX, y: curY, w: finalW, h: finalH },
          headerHeight: blk.headerHeight,
        });
      }

      for (const ln of blk.localNodes) {
        const rect = { x: curX + ln.x + shiftX, y: curY + ln.y, w: ln.w, h: ln.h };
        placedNodes.push({
          id: ln.node.id,
          node: ln.node,
          rect,
          cx: rect.x + rect.w / 2,
          cy: rect.y + rect.h / 2,
        });
      }
      for (const lg of blk.localGuards) {
        placedGuards.push({
          hostNodeId: lg.hostNodeId,
          label: lg.label,
          items: lg.items,
          rect: { x: curX + lg.x + shiftX, y: curY + lg.y, w: lg.w, h: lg.h },
        });
      }
      for (const ls of blk.localStrips) {
        placedStrips.push({
          id: ls.strip.id,
          strip: ls.strip,
          rect: { x: curX + ls.x, y: curY + ls.y, w: finalW - 48, h: ls.h },
        });
      }

      curX += finalW + bridgeGap;
    });

    curY += rowMaxH + stageGapY;
  });

  // Optional intersection portals on flow views: dock cleanly on aligned perimeter rails
  const intersectionBindings: FlowLayoutResult['intersectionBindings'] = [];
  if (showIntersections && view.intersections && view.intersections.length > 0) {
    const byId = new Map(placedNodes.map((n) => [n.id, n]));
    const portalItems = view.intersections.map((ix) => {
      const pNode: WorkflowNodeV1 = {
        id: `portal-${ix.id}`,
        kind: 'portal',
        label: `${ix.remote_group_label}: ${ix.remote_unit_label}`,
        summary: ix.label,
        tone: ix.tone ?? 'neutral',
        drill_to: { target: ix.remote_ref },
        detail: ix.detail,
      };
      return { ix, pNode, rawW: estimateNodeSize(pNode, { compact }).w };
    });
    const uniformPortalW = Math.ceil(Math.max(192, ...portalItems.map((p) => p.rawW)) / 16) * 16;
    const rightX = snap8(24 + fullWidth + 64);
    const leftX = snap8(24 - 64 - uniformPortalW);
    let nextLeft = 0;
    let nextRight = compact ? curY : 0;

    for (const { ix, pNode } of portalItems) {
      const local = byId.get(ix.local_node_id);
      const isLeft = !compact && ix.direction === 'inbound';
      const sz = estimateNodeSize(pNode, { compact, fixedWidth: uniformPortalW });
      const px = compact ? 24 : isLeft ? leftX : rightX;
      const targetY = compact ? nextRight : (local?.cy ?? 80) - sz.h / 2;
      const py = Math.max(targetY, isLeft ? nextLeft : nextRight);
      if (isLeft) nextLeft = py + sz.h + 24;
      else nextRight = py + sz.h + 24;
      const rect = { x: px, y: py, w: sz.w, h: sz.h };
      placedNodes.push({
        id: pNode.id,
        node: pNode,
        rect,
        cx: rect.x + rect.w / 2,
        cy: rect.y + rect.h / 2,
        isPortal: true,
        portalMeta: {
          direction: ix.direction,
          remoteRef: ix.remote_ref,
          remoteGroupLabel: ix.remote_group_label,
          remoteUnitLabel: ix.remote_unit_label,
          intersections: [ix],
        },
      });
      intersectionBindings.push({
        portalNodeId: pNode.id,
        localNodeId: ix.local_node_id,
        intersection: ix,
      });
    }
  }

  return {
    zones: placedZones,
    nodes: placedNodes,
    guards: placedGuards,
    strips: placedStrips,
    globalStrips,
    intersectionBindings,
  };
}
