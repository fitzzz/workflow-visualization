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
// src/core/camera.ts
function getFitScaleCap(_sizeClass) {
  return 1;
}
function getZoomBounds(fitScale) {
  return {
    minScale: Math.min(fitScale * 0.65, 0.25),
    maxScale: 3
  };
}
function clampScale(scale, bounds) {
  return Math.max(bounds.minScale, Math.min(bounds.maxScale, scale));
}
function computeCameraFit(scene, viewport, sizeClass) {
  const topInset = viewport.topInset ?? 0;
  const bottomInset = viewport.bottomInset ?? 0;
  const padX = sizeClass === "compact" ? 16 : 32;
  const padY = sizeClass === "compact" ? 16 : 28;
  const usableW = Math.max(120, viewport.width - padX * 2);
  const usableH = Math.max(120, viewport.height - topInset - bottomInset - padY * 2);
  const centerScreenX = viewport.width / 2;
  const centerScreenY = topInset + (viewport.height - topInset - bottomInset) / 2;
  const fitCap = getFitScaleCap(sizeClass);
  if (scene.centerOrigin) {
    const ox = scene.centerOrigin.x;
    const oy = scene.centerOrigin.y;
    const halfW = Math.max(Math.abs(scene.bounds.minX - ox), Math.abs(scene.bounds.maxX - ox), 80);
    const halfH = Math.max(Math.abs(scene.bounds.minY - oy), Math.abs(scene.bounds.maxY - oy), 60);
    const rawScale = Math.min(usableW / (halfW * 2), usableH / (halfH * 2));
    const scale = Math.max(0.2, Math.min(fitCap, rawScale));
    return {
      tx: centerScreenX - ox * scale,
      ty: centerScreenY - oy * scale,
      scale
    };
  }
  const sceneW = Math.max(160, scene.bounds.width);
  const sceneH = Math.max(120, scene.bounds.height);
  const rawScale = Math.min(usableW / sceneW, usableH / sceneH);
  const scale = Math.max(0.2, Math.min(fitCap, rawScale));
  const worldCenterX = scene.bounds.minX + sceneW / 2;
  const worldCenterY = scene.bounds.minY + sceneH / 2;
  return {
    tx: centerScreenX - worldCenterX * scale,
    ty: centerScreenY - worldCenterY * scale,
    scale
  };
}
function zoomAboutPoint(camera, screenPoint, wheelDeltaPx, bounds) {
  const nextScale = clampScale(camera.scale * Math.exp(-0.0015 * wheelDeltaPx), bounds);
  const ratio = nextScale / camera.scale;
  return {
    tx: screenPoint.x - (screenPoint.x - camera.tx) * ratio,
    ty: screenPoint.y - (screenPoint.y - camera.ty) * ratio,
    scale: nextScale
  };
}
function centerCameraOnPoint(worldPoint, scale, viewport) {
  const topInset = viewport.topInset ?? 0;
  const bottomInset = viewport.bottomInset ?? 0;
  const cx = viewport.width / 2;
  const cy = topInset + (viewport.height - topInset - bottomInset) / 2;
  return {
    tx: cx - worldPoint.x * scale,
    ty: cy - worldPoint.y * scale,
    scale
  };
}
// src/core/text.ts
var EYEBROW_SIZE = 10;
var BODY_SIZE = 12;
var TITLE_SIZE = 14;
var HUB_SIZE = 16;
var NARROW = new Set(["i", "l", "I", "!", ".", ",", ":", ";", "|", "'", "`", "j", "t", "f", "r"]);
var WIDE = new Set(["m", "w", "M", "@", "%", "&", "Q", "O", "G", "D", "H", "N", "U"]);
function measureTextWidth(text, fontSize = TITLE_SIZE, mono = false, trackingEm = 0) {
  if (!text)
    return 0;
  let units = 0;
  for (const ch of text) {
    units += trackingEm;
    if (ch >= "⺀")
      units += 1;
    else if (mono)
      units += 0.6;
    else if (ch === "W")
      units += 1;
    else if (ch === " ")
      units += 0.3;
    else if (NARROW.has(ch))
      units += 0.36;
    else if (WIDE.has(ch))
      units += 0.84;
    else if (ch >= "A" && ch <= "Z")
      units += 0.7;
    else
      units += 0.56;
  }
  return Math.ceil(units * fontSize);
}
function edgeLabelWidth(text) {
  return measureTextWidth(text.toUpperCase(), EYEBROW_SIZE, true, 0.05) + 8;
}
function zoneHeaderWidth(text) {
  return measureTextWidth(text.toUpperCase(), BODY_SIZE, true, 0.06);
}
function isHandoff(node) {
  return node.kind !== "decision" && (!!node.drill_to || node.kind === "portal" || node.tone === "external");
}

// src/core/metrics.ts
var BODY_LINE_HEIGHT = BODY_SIZE * 1.38;
function snap8(value) {
  return Math.round(value / 8) * 8;
}
function wrapTextLines(text, maxWidth, fontSize = TITLE_SIZE, mono = false, trackingEm = 0) {
  const lines = [];
  let current = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureTextWidth(candidate, fontSize, mono, trackingEm) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current)
      lines.push(current);
    current = "";
    for (const ch of word) {
      if (current && measureTextWidth(current + ch, fontSize, mono, trackingEm) > maxWidth) {
        lines.push(current);
        current = "";
      }
      current += ch;
    }
  }
  if (current)
    lines.push(current);
  return lines;
}
function estimateNodeSize(node, opts) {
  const compact = !!opts?.compact;
  const hub = node.kind === "hub" || opts?.isHubCenter;
  const decision = node.kind === "decision";
  const labelSize = node.kind === "hub" ? HUB_SIZE : TITLE_SIZE;
  const tracking = node.kind === "hub" ? -0.015 : -0.01;
  const labelLineHeight = labelSize * (node.kind === "hub" ? 1.25 : decision ? 1.32 : 1.28);
  const labelW = measureTextWidth(node.label, labelSize, false, tracking);
  const visualW = (node.visual_key ? 26 : 0) + (isHandoff(node) ? 20 : 0);
  const scheduleW = node.schedule ? measureTextWidth(node.schedule, BODY_SIZE, true) : 0;
  let w;
  if (decision) {
    w = snap8(Math.max(compact ? 160 : 200, Math.min(224, labelW + 72)));
  } else if (opts?.fixedWidth) {
    w = snap8(opts.fixedWidth);
  } else if (hub) {
    w = compact ? 184 : 208;
  } else if (node.kind === "portal") {
    w = snap8(Math.max(176, Math.min(272, labelW + visualW + 32)));
  } else if (node.kind === "routine" || node.schedule) {
    w = snap8(Math.max(compact ? 248 : 288, Math.min(compact ? 312 : 360, labelW + visualW + scheduleW + 40)));
  } else if (node.kind === "ensemble") {
    w = compact ? 200 : 224;
  } else {
    w = snap8(Math.max(compact ? 160 : 192, Math.min(compact ? 184 : 232, labelW + visualW + 32)));
  }
  const innerW = decision ? Math.floor(w * 0.66) : w - (compact ? 20 : 28);
  const headW = innerW - visualW;
  const schedule = Math.min(scheduleW, innerW * 0.48);
  const titleW = headW - (schedule ? schedule + 6 : 0);
  const labelLines = wrapTextLines(node.label, titleW, labelSize, false, tracking);
  const scheduleLines = node.schedule ? wrapTextLines(node.schedule, schedule, BODY_SIZE, true).length : 0;
  let contentH = Math.max(labelLines.length * labelLineHeight, scheduleLines * BODY_LINE_HEIGHT, node.visual_key ? 20 : 0);
  const gap = compact ? 2 : 4;
  if (node.kind === "ensemble" && node.members?.length) {
    contentH += gap + wrapTextLines(node.members.join(" + "), innerW, BODY_SIZE).length * BODY_LINE_HEIGHT;
  }
  const h = decision ? Math.max(compact ? 96 : 112, 3 * contentH) : Math.max((compact ? 56 : 64) + (hub ? 8 : 0), (compact ? 12 : 18) + EYEBROW_SIZE * 1.4 + gap + contentH);
  return { w, h: Math.ceil(h / 8) * 8 };
}
function estimateGuardSize(label, items, width) {
  const title = wrapTextLines(`${label.toUpperCase()} (${items.length})`, width - 20, EYEBROW_SIZE, true, 0.06).length;
  const lines = items.reduce((n, item) => n + wrapTextLines(item, width - 33, BODY_SIZE).length, 0);
  return { w: snap8(width), h: Math.ceil((17 + title * EYEBROW_SIZE * 1.4 + lines * BODY_LINE_HEIGHT) / 8) * 8 };
}

// src/core/layout-flow.ts
function layoutZoneContents(zone, nodes, view, zoneStrips, compact) {
  const padX = 24;
  const headerHeight = 36;
  const padTop = headerHeight + 16;
  const padBottom = 24;
  const gapX = compact ? 32 : 56;
  const gapY = 32;
  const nodeSet = new Set(nodes.map((n) => n.id));
  const gapAfter = new Map;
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
  const sizes = new Map;
  const guardSizes = new Map;
  for (const n of nodes) {
    const sz = estimateNodeSize(n, { compact });
    sizes.set(n.id, sz);
    if (n.guards && n.guards.items.length > 0) {
      guardSizes.set(n.id, estimateGuardSize(n.guards.label, n.guards.items, sz.w));
    }
  }
  const localNodes = [];
  const localGuards = [];
  const localStrips = [];
  const arrange = zone.arrange ?? "flow";
  if (arrange === "row") {
    const maxCols = compact ? 2 : Math.max(1, nodes.length);
    let curY = padTop;
    let maxRowW = 0;
    for (let i = 0;i < nodes.length; i += maxCols) {
      const slice = nodes.slice(i, i + maxCols);
      let curX = padX;
      let rowH = 0;
      for (const n of slice) {
        const sz = sizes.get(n.id);
        const gSz = guardSizes.get(n.id);
        localNodes.push({ node: n, x: curX, y: curY, w: sz.w, h: sz.h });
        let slotH = sz.h;
        if (gSz && n.guards) {
          localGuards.push({
            hostNodeId: n.id,
            label: n.guards.label,
            items: n.guards.items,
            x: curX,
            y: curY + sz.h + 12,
            w: gSz.w,
            h: gSz.h
          });
          slotH += 12 + gSz.h;
        }
        curX += sz.w + (n === slice.at(-1) ? gapX : gapAfter.get(n.id) ?? gapX);
        if (slotH > rowH)
          rowH = slotH;
      }
      const rowW = curX - gapX + padX;
      if (rowW > maxRowW)
        maxRowW = rowW;
      curY += rowH + gapY;
    }
    let contentW = Math.max(280, maxRowW);
    let contentH = curY - gapY + padBottom;
    for (const st of zoneStrips) {
      const stripH = st.summary ? 56 : 40;
      localStrips.push({ strip: st, x: padX, y: contentH - padBottom + 16, w: contentW - padX * 2, h: stripH });
      contentH += stripH + 16;
    }
    return { zone, width: snap8(contentW), height: snap8(contentH), headerHeight, localNodes, localGuards, localStrips };
  }
  if (arrange === "column") {
    let curY = padTop;
    let maxColW = 208;
    for (const n of nodes) {
      const sz = sizes.get(n.id);
      if (sz.w > maxColW)
        maxColW = sz.w;
    }
    for (const n of nodes) {
      const sz = sizes.get(n.id);
      const x = padX + (maxColW - sz.w) / 2;
      localNodes.push({ node: n, x, y: curY, w: sz.w, h: sz.h });
      curY += sz.h;
      const gSz = guardSizes.get(n.id);
      if (gSz && n.guards) {
        localGuards.push({
          hostNodeId: n.id,
          label: n.guards.label,
          items: n.guards.items,
          x,
          y: curY + 12,
          w: gSz.w,
          h: gSz.h
        });
        curY += 12 + gSz.h;
      }
      curY += gapY;
    }
    const contentW = Math.max(260, maxColW + padX * 2);
    let contentH = curY - gapY + padBottom;
    for (const st of zoneStrips) {
      const stripH = st.summary ? 56 : 40;
      localStrips.push({ strip: st, x: padX, y: contentH - padBottom + 16, w: contentW - padX * 2, h: stripH });
      contentH += stripH + 16;
    }
    return { zone, width: snap8(contentW), height: snap8(contentH), headerHeight, localNodes, localGuards, localStrips };
  }
  if (arrange === "tracks" && !compact && nodes.length >= 3) {
    const fwd = new Map;
    const rev = new Map;
    for (const n of nodes) {
      fwd.set(n.id, []);
      rev.set(n.id, []);
    }
    const addTrackLink = (u, v) => {
      if (u === v || !nodeSet.has(u) || !nodeSet.has(v))
        return;
      if (!fwd.get(u).includes(v))
        fwd.get(u).push(v);
      if (!rev.get(v).includes(u))
        rev.get(v).push(u);
    };
    for (const e of view.edges) {
      if (e.kind === "loop")
        continue;
      addTrackLink(e.from, e.to);
    }
    for (const b of view.buses ?? []) {
      for (const s of b.sources) {
        for (const t of b.targets)
          addTrackLink(s, t.id);
      }
    }
    const manifoldBus = (view.buses ?? []).find((b) => (b.kind === "manifold" || b.kind === "splitter") && b.sources.length === 1 && nodeSet.has(b.sources[0]) && b.targets.some((t) => nodeSet.has(t.id)));
    const collectorBus = (view.buses ?? []).find((b) => b.kind === "collector" && b.targets.length === 1 && nodeSet.has(b.targets[0].id) && b.sources.some((s) => nodeSet.has(s)));
    const routerId = manifoldBus?.sources[0] ?? nodes.filter((n) => (rev.get(n.id)?.length ?? 0) === 0 && (fwd.get(n.id)?.length ?? 0) >= 2).sort((a, b) => (fwd.get(b.id)?.length ?? 0) - (fwd.get(a.id)?.length ?? 0))[0]?.id;
    const sinkId = collectorBus?.targets[0].id ?? nodes.find((n) => n.id !== routerId && n.kind === "terminal")?.id ?? nodes.find((n) => n.id !== routerId && (fwd.get(n.id)?.length ?? 0) === 0 && (rev.get(n.id)?.length ?? 0) >= 2)?.id;
    if (routerId) {
      const nodeMap = new Map(nodes.map((n) => [n.id, n]));
      const visited = new Set([routerId]);
      if (sinkId)
        visited.add(sinkId);
      const orderedRoots = manifoldBus ? manifoldBus.targets.map((t) => t.id).filter((id) => nodeSet.has(id) && id !== sinkId) : (fwd.get(routerId) ?? []).filter((id) => id !== sinkId);
      const tracks = [];
      for (const rootId of orderedRoots) {
        if (visited.has(rootId))
          continue;
        const chain = [];
        const q = [rootId];
        visited.add(rootId);
        while (q.length > 0) {
          const cur = q.shift();
          chain.push(cur);
          for (const nxt of fwd.get(cur) ?? []) {
            if (!visited.has(nxt) && nxt !== sinkId) {
              visited.add(nxt);
              q.push(nxt);
            }
          }
        }
        if (chain.length > 0)
          tracks.push(chain);
      }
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
      const trackNaturalWidths = tracks.map((chain) => chain.reduce((sum, id, idx) => sum + sizes.get(id).w + (idx > 0 ? trackGapX : 0), 0));
      const maxTrackW = snap8(Math.max(360, ...trackNaturalWidths));
      const trackSizes = new Map(sizes);
      for (const chain of tracks) {
        if (chain.length === 1) {
          const onlyNode = nodeMap.get(chain[0]);
          if (onlyNode.kind !== "decision" && onlyNode.kind !== "terminal") {
            trackSizes.set(onlyNode.id, estimateNodeSize(onlyNode, { compact: false, fixedWidth: maxTrackW }));
          }
        }
      }
      const routerNode = nodeMap.get(routerId);
      const baseRouterSz = trackSizes.get(routerId);
      const routerSz = {
        w: baseRouterSz.w,
        h: snap8(Math.max(baseRouterSz.h, tracks.length >= 3 ? 112 : baseRouterSz.h))
      };
      const tracksStartX = padX + routerSz.w + manifoldGapX;
      let curTrackY = padTop;
      const trackBounds = [];
      for (const chain of tracks) {
        const rowH = Math.max(...chain.map((id) => trackSizes.get(id).h));
        let cx = tracksStartX;
        for (const id of chain) {
          const n = nodeMap.get(id);
          const sz = trackSizes.get(id);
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
        const sinkNode = nodeMap.get(sinkId);
        const sinkSz = trackSizes.get(sinkId);
        const sinkX = tracksStartX + maxTrackW + collectorGapX;
        const feeding = trackBounds.filter((tb) => tb.feedsSink);
        const spanMinY = feeding.length > 0 ? feeding[0].y : padTop;
        const spanMaxY = feeding.length > 0 ? feeding[feeding.length - 1].y + feeding[feeding.length - 1].h : padTop + totalTracksH;
        const sinkY = spanMinY + (spanMaxY - spanMinY - sinkSz.h) / 2;
        localNodes.push({ node: sinkNode, x: sinkX, y: sinkY, w: sinkSz.w, h: sinkSz.h });
        rightEdgeX = sinkX + sinkSz.w;
      }
      const contentW = Math.max(360, rightEdgeX + padX);
      let contentH = padTop + totalTracksH + padBottom;
      for (const st of zoneStrips) {
        const stripH = st.summary ? 56 : 40;
        localStrips.push({ strip: st, x: padX, y: contentH - padBottom + 16, w: contentW - padX * 2, h: stripH });
        contentH += stripH + 16;
      }
      return {
        zone,
        width: snap8(contentW),
        height: snap8(contentH),
        headerHeight,
        localNodes,
        localGuards,
        localStrips
      };
    }
  }
  const fwd = new Map;
  const rev = new Map;
  for (const n of nodes) {
    fwd.set(n.id, []);
    rev.set(n.id, []);
  }
  const addLink = (u, v) => {
    if (u === v || !nodeSet.has(u) || !nodeSet.has(v))
      return;
    if (!fwd.get(u).includes(v))
      fwd.get(u).push(v);
    if (!rev.get(v).includes(u))
      rev.get(v).push(u);
  };
  for (const e of view.edges) {
    if (e.kind === "loop")
      continue;
    addLink(e.from, e.to);
  }
  for (const b of view.buses ?? []) {
    for (const s of b.sources) {
      for (const t of b.targets) {
        addLink(s, t.id);
      }
    }
  }
  const indeg = new Map;
  for (const n of nodes)
    indeg.set(n.id, rev.get(n.id).length);
  const rank = new Map;
  for (const n of nodes)
    rank.set(n.id, 0);
  const queue = [];
  for (const n of nodes) {
    if (indeg.get(n.id) === 0)
      queue.push(n.id);
  }
  const processed = new Set;
  while (queue.length > 0) {
    const u = queue.shift();
    processed.add(u);
    const ru = rank.get(u) ?? 0;
    for (const v of fwd.get(u) ?? []) {
      if ((rank.get(v) ?? 0) < ru + 1)
        rank.set(v, ru + 1);
      const nextDeg = (indeg.get(v) ?? 1) - 1;
      indeg.set(v, nextDeg);
      if (nextDeg === 0)
        queue.push(v);
    }
  }
  let maxRank = 0;
  for (const r of rank.values())
    if (r > maxRank)
      maxRank = r;
  const cols = Array.from({ length: maxRank + 1 }, () => []);
  for (const n of nodes) {
    cols[rank.get(n.id) ?? 0].push(n.id);
  }
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  if (!view.zones?.length && !view.buses?.length && !guardSizes.size && cols[0].length === 1) {
    const primary = [cols[0][0]];
    const branches = new Map;
    for (const col of cols.slice(1)) {
      const prev = primary.at(-1);
      if (col.length > 2 || col.some((id) => rev.get(id).length !== 1 || rev.get(id)[0] !== prev))
        break;
      if (col.length === 2) {
        if (nodeMap.get(prev).kind !== "decision")
          break;
        const alt = col.find((id) => !fwd.get(id).length && (nodeMap.get(id).standby || nodeMap.get(id).tone === "negative" || view.edges.some((e) => e.from === prev && e.to === id && (e.kind === "fallback" || e.tone === "negative"))));
        if (!alt)
          break;
        branches.set(prev, alt);
        primary.push(col.find((id) => id !== alt));
      } else
        primary.push(col[0]);
    }
    if (primary.length + branches.size === nodes.length && (compact || branches.size)) {
      const cellW = Math.max(...nodes.map((n) => sizes.get(n.id).w));
      const gutter = Math.max(compact ? 56 : 88, ...gapAfter.values());
      const place = (id, col, cy) => {
        const { w, h } = sizes.get(id);
        const x = padX + col * (cellW + gutter) + (cellW - w) / 2;
        localNodes.push({ node: nodeMap.get(id), x, y: cy - h / 2, w, h });
      };
      if (compact) {
        let col = 0;
        let y = padTop;
        for (let i = 0;i < primary.length; i++) {
          const id = primary[i];
          const paired = !branches.has(id) && primary[i + 1] && !branches.has(primary[i + 1]);
          const other = branches.get(id) ?? (paired ? primary[++i] : null);
          const rowH = Math.max(sizes.get(id).h, other ? sizes.get(other).h : 0);
          place(id, col, y + rowH / 2);
          if (other)
            place(other, 1 - col, y + rowH / 2);
          if (paired)
            col = 1 - col;
          y += rowH + gapY;
        }
      } else {
        const cy = padTop + Math.max(...primary.map((id) => sizes.get(id).h)) / 2;
        primary.forEach((id, i) => {
          place(id, i, cy);
          const alt = branches.get(id);
          if (alt)
            place(alt, i, cy + (sizes.get(id).h + sizes.get(alt).h) / 2 + 40);
        });
      }
      const width = Math.max(...localNodes.map((n) => n.x + n.w)) + padX;
      const height = Math.max(...localNodes.map((n) => n.y + n.h)) + padBottom;
      return { zone, width, height, headerHeight, localNodes, localGuards, localStrips };
    }
  }
  const posInCol = new Map;
  const syncPositions = () => {
    cols.forEach((col) => col.forEach((id, idx) => posInCol.set(id, idx)));
  };
  syncPositions();
  for (let sweep = 0;sweep < 4; sweep++) {
    const forward = sweep % 2 === 0;
    const start = forward ? 1 : cols.length - 2;
    const end = forward ? cols.length : -1;
    const step = forward ? 1 : -1;
    for (let c = start;c !== end; c += step) {
      const col = cols[c];
      col.sort((a, b) => {
        const nbrsA = (forward ? rev.get(a) : fwd.get(a)) ?? [];
        const nbrsB = (forward ? rev.get(b) : fwd.get(b)) ?? [];
        const avgA = nbrsA.length > 0 ? nbrsA.reduce((sum, x) => sum + (posInCol.get(x) ?? 0), 0) / nbrsA.length : posInCol.get(a) ?? 0;
        const avgB = nbrsB.length > 0 ? nbrsB.reduce((sum, x) => sum + (posInCol.get(x) ?? 0), 0) / nbrsB.length : posInCol.get(b) ?? 0;
        if (Math.abs(avgA - avgB) > 0.01)
          return avgA - avgB;
        return (authoredIndex.get(a) ?? 0) - (authoredIndex.get(b) ?? 0);
      });
      syncPositions();
    }
  }
  const colWidths = cols.map((col) => col.reduce((max, id) => Math.max(max, sizes.get(id).w), 160));
  const colHeights = cols.map((col) => {
    let h = 0;
    col.forEach((id, idx) => {
      const sz = sizes.get(id);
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
    let curY = padTop + (maxColH - ch) / 2;
    for (const id of col) {
      const n = nodeMap.get(id);
      const sz = sizes.get(id);
      const x = curX + (cw - sz.w) / 2;
      localNodes.push({ node: n, x, y: curY, w: sz.w, h: sz.h });
      curY += sz.h;
      const gSz = guardSizes.get(id);
      if (gSz && n.guards) {
        localGuards.push({
          hostNodeId: id,
          label: n.guards.label,
          items: n.guards.items,
          x,
          y: curY + 12,
          w: gSz.w,
          h: gSz.h
        });
        curY += 12 + gSz.h;
      }
      curY += gapY;
    }
    curX += cw + (cIdx === cols.length - 1 ? gapX : Math.max(gapX, ...col.map((id) => gapAfter.get(id) ?? 0)));
  });
  const contentW = Math.max(300, curX - gapX + padX);
  let contentH = padTop + maxColH + padBottom;
  for (const st of zoneStrips) {
    const stripH = st.summary ? 56 : 40;
    localStrips.push({ strip: st, x: padX, y: contentH - padBottom + 16, w: contentW - padX * 2, h: stripH });
    contentH += stripH + 16;
  }
  return {
    zone,
    width: snap8(contentW),
    height: snap8(contentH),
    headerHeight,
    localNodes,
    localGuards,
    localStrips
  };
}
function buildFlowLayout(view, sizeClass, showIntersections = true) {
  const compact = sizeClass === "compact";
  const rawZones = [...view.zones ?? []].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const strips = view.strips ?? [];
  const globalStrips = strips.filter((s) => !s.zone_id);
  const zonesToPlace = rawZones.length > 0 ? rawZones : [
    {
      id: "__default_stage",
      kind: "stage",
      label: view.title,
      border: "none",
      arrange: "flow"
    }
  ];
  const nodesByZone = new Map;
  for (const z of zonesToPlace)
    nodesByZone.set(z.id, []);
  for (const n of view.nodes) {
    const zId = n.zone_id && nodesByZone.has(n.zone_id) ? n.zone_id : zonesToPlace[0].id;
    nodesByZone.get(zId).push(n);
  }
  const blocks = new Map;
  for (const z of zonesToPlace) {
    const zNodes = nodesByZone.get(z.id) ?? [];
    const zStrips = strips.filter((s) => s.zone_id === z.id);
    blocks.set(z.id, layoutZoneContents(z, zNodes, view, zStrips, compact));
  }
  const besideByHost = new Map;
  const primaryZones = [];
  for (const z of zonesToPlace) {
    if (!compact && z.placement === "beside" && z.beside_zone_id && blocks.has(z.beside_zone_id)) {
      const list = besideByHost.get(z.beside_zone_id) ?? [];
      list.push(z);
      besideByHost.set(z.beside_zone_id, list);
    } else {
      primaryZones.push(z);
    }
  }
  const macroRows = primaryZones.map((pz) => [pz, ...besideByHost.get(pz.id) ?? []]);
  const bridgeGap = 72;
  const stageGapY = 44;
  const rowNaturalWidths = macroRows.map((row) => row.reduce((sum, z, idx) => sum + blocks.get(z.id).width + (idx > 0 ? bridgeGap : 0), 0));
  const fullWidth = snap8(Math.max(320, ...rowNaturalWidths));
  const placedZones = [];
  const placedNodes = [];
  const placedGuards = [];
  const placedStrips = [];
  let curY = 24;
  macroRows.forEach((row, rIdx) => {
    const rowMaxH = Math.max(...row.map((z) => blocks.get(z.id).height));
    const extraW = Math.max(0, fullWidth - rowNaturalWidths[rIdx]);
    let curX = 24;
    row.forEach((z, zIdx) => {
      const blk = blocks.get(z.id);
      const zoneExtraW = zIdx === 0 ? extraW : 0;
      const finalW = row.length === 1 ? fullWidth : snap8(blk.width + zoneExtraW);
      const finalH = rowMaxH;
      const shiftX = zoneExtraW > 0 ? snap8(zoneExtraW / 2) : 0;
      if (z.id !== "__default_stage") {
        placedZones.push({
          id: z.id,
          zone: z,
          rect: { x: curX, y: curY, w: finalW, h: finalH },
          headerHeight: blk.headerHeight
        });
      }
      for (const ln of blk.localNodes) {
        const rect = { x: curX + ln.x + shiftX, y: curY + ln.y, w: ln.w, h: ln.h };
        placedNodes.push({
          id: ln.node.id,
          node: ln.node,
          rect,
          cx: rect.x + rect.w / 2,
          cy: rect.y + rect.h / 2
        });
      }
      for (const lg of blk.localGuards) {
        placedGuards.push({
          hostNodeId: lg.hostNodeId,
          label: lg.label,
          items: lg.items,
          rect: { x: curX + lg.x + shiftX, y: curY + lg.y, w: lg.w, h: lg.h }
        });
      }
      for (const ls of blk.localStrips) {
        placedStrips.push({
          id: ls.strip.id,
          strip: ls.strip,
          rect: { x: curX + ls.x, y: curY + ls.y, w: finalW - 48, h: ls.h }
        });
      }
      curX += finalW + bridgeGap;
    });
    curY += rowMaxH + stageGapY;
  });
  const intersectionBindings = [];
  if (showIntersections && view.intersections && view.intersections.length > 0) {
    const byId = new Map(placedNodes.map((n) => [n.id, n]));
    const portalItems = view.intersections.map((ix) => {
      const pNode = {
        id: `portal-${ix.id}`,
        kind: "portal",
        label: `${ix.remote_group_label}: ${ix.remote_unit_label}`,
        summary: ix.label,
        tone: ix.tone ?? "neutral",
        drill_to: { target: ix.remote_ref },
        detail: ix.detail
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
      const isLeft = !compact && ix.direction === "inbound";
      const sz = estimateNodeSize(pNode, { compact, fixedWidth: uniformPortalW });
      const px = compact ? 24 : isLeft ? leftX : rightX;
      const targetY = compact ? nextRight : (local?.cy ?? 80) - sz.h / 2;
      const py = Math.max(targetY, isLeft ? nextLeft : nextRight);
      if (isLeft)
        nextLeft = py + sz.h + 24;
      else
        nextRight = py + sz.h + 24;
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
          intersections: [ix]
        }
      });
      intersectionBindings.push({
        portalNodeId: pNode.id,
        localNodeId: ix.local_node_id,
        intersection: ix
      });
    }
  }
  return {
    zones: placedZones,
    nodes: placedNodes,
    guards: placedGuards,
    strips: placedStrips,
    globalStrips,
    intersectionBindings
  };
}

// src/core/layout-hub.ts
function buildHubLayout(view, sizeClass, showIntersections = true) {
  const compact = sizeClass === "compact";
  const centerId = view.center_node_id ?? view.nodes[0].id;
  const centerNode = view.nodes.find((n) => n.id === centerId) ?? view.nodes[0];
  const satellites = view.nodes.filter((n) => n.id !== centerNode.id);
  const placed = [];
  const byId = new Map;
  const snap16Up = (value) => Math.ceil(value / 16) * 16;
  const cSize = estimateNodeSize(centerNode, { compact, isHubCenter: true });
  const centerPlaced = {
    id: centerNode.id,
    node: centerNode,
    rect: {
      x: -cSize.w / 2,
      y: -cSize.h / 2,
      w: cSize.w,
      h: cSize.h
    },
    cx: 0,
    cy: 0
  };
  placed.push(centerPlaced);
  byId.set(centerPlaced.id, centerPlaced);
  const rawSatSizes = satellites.map((node) => estimateNodeSize(node, { compact }));
  const uniformSatW = !compact && satellites.length > 0 ? snap16Up(Math.max(192, ...satellites.filter((n) => n.kind !== "decision").map((n) => estimateNodeSize(n, { compact: false }).w))) : undefined;
  const getSatSize = (node) => estimateNodeSize(node, {
    compact,
    fixedWidth: !compact && node.kind !== "decision" ? uniformSatW : undefined
  });
  const placeAtCenter = (node, cx, cy) => {
    const sz = getSatSize(node);
    const snappedCx = snap8(cx);
    const snappedCy = snap8(cy);
    const pn = {
      id: node.id,
      node,
      rect: {
        x: snappedCx - sz.w / 2,
        y: snappedCy - sz.h / 2,
        w: sz.w,
        h: sz.h
      },
      cx: snappedCx,
      cy: snappedCy
    };
    placed.push(pn);
    byId.set(pn.id, pn);
  };
  const sizes = satellites.length > 0 ? satellites.map(getSatSize) : rawSatSizes;
  const labelGap = Math.max(48, ...view.edges.map((e) => edgeLabelWidth(e.label ?? "") + 20));
  const maxSatH = Math.max(80, ...sizes.map((sz) => sz.h));
  const colGap = snap16Up(Math.max(compact ? 224 : 248, ...sizes.map((sz) => sz.w + (compact ? 48 : labelGap))));
  const rowStep = snap16Up(Math.max(compact ? 112 : 128, maxSatH + (compact ? 36 : 40)));
  const rowGapY = snap16Up(Math.max(compact ? 128 : 192, (cSize.h + maxSatH) / 2 + (compact ? 48 : 72)));
  if (compact) {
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
      const leftCount = Math.ceil(n / 2);
      const rightCount = n - leftCount;
      for (let i = 0;i < leftCount; i++) {
        const y = (i - (leftCount - 1) / 2) * rowStep;
        placeAtCenter(satellites[i], -flankX, y);
      }
      for (let i = 0;i < rightCount; i++) {
        const y = (i - (rightCount - 1) / 2) * rowStep;
        placeAtCenter(satellites[leftCount + i], flankX, y);
      }
    } else if (n <= 8) {
      const topCount = Math.ceil(n / 2);
      const botCount = n - topCount;
      for (let i = 0;i < topCount; i++) {
        const x = (i - (topCount - 1) / 2) * colGap;
        placeAtCenter(satellites[i], x, -rowGapY);
      }
      for (let i = 0;i < botCount; i++) {
        const x = (i - (botCount - 1) / 2) * colGap;
        placeAtCenter(satellites[topCount + i], x, rowGapY);
      }
    } else {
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
      const leftFlank = [];
      const rightFlank = [];
      midFlanks.forEach((sat, i) => {
        if (i % 2 === 0)
          leftFlank.push(sat);
        else
          rightFlank.push(sat);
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
  const intersectionBindings = [];
  const rawIntersections = showIntersections ? view.intersections ?? [] : [];
  if (rawIntersections.length > 0) {
    const groupedByRemote = new Map;
    for (const ix of rawIntersections) {
      const list = groupedByRemote.get(ix.remote_ref) ?? [];
      list.push(ix);
      groupedByRemote.set(ix.remote_ref, list);
    }
    const leftItems = [];
    const rightItems = [];
    const satThreshold = Math.max(2, Math.ceil(satellites.length * 0.6));
    for (const [remoteRef, list] of groupedByRemote) {
      const distinctLocals = new Set(list.map((x) => x.local_node_id));
      const isSharedCore = list.length > 1 && distinctLocals.size >= satThreshold;
      if (isSharedCore) {
        const rep = list[0];
        const meanY = list.reduce((acc, x) => acc + (byId.get(x.local_node_id)?.cy ?? 0), 0) / list.length;
        const localCx = list.reduce((acc, x) => acc + (byId.get(x.local_node_id)?.cx ?? 0), 0) / list.length;
        const entry = {
          id: `portal-bundle-${rep.id}`,
          label: `${rep.remote_group_label} (${distinctLocals.size})`,
          summary: rep.remote_unit_label,
          intersections: list,
          meanY,
          localCx,
          bundledCount: distinctLocals.size
        };
        if (rep.direction === "inbound")
          leftItems.push(entry);
        else
          rightItems.push(entry);
      } else {
        for (const ix of list) {
          const local = byId.get(ix.local_node_id);
          const entry = {
            id: `portal-${ix.id}`,
            label: `${ix.remote_group_label}: ${ix.remote_unit_label}`,
            summary: ix.label,
            intersections: [ix],
            meanY: local?.cy ?? 0,
            localCx: local?.cx ?? 0
          };
          if (ix.direction === "inbound")
            leftItems.push(entry);
          else
            rightItems.push(entry);
        }
      }
    }
    leftItems.sort((a, b) => a.meanY - b.meanY || a.localCx - b.localCx);
    rightItems.sort((a, b) => a.meanY - b.meanY || b.localCx - a.localCx);
    const collapseSide = (items, side) => {
      if (items.length <= 6)
        return items;
      const kept = items.slice(0, 5);
      const extra = items.slice(5);
      const extraIxs = extra.flatMap((e) => e.intersections);
      kept.push({
        id: `portal-more-${side}`,
        label: `+${extra.length} more intersections`,
        summary: extra.map((e) => e.intersections[0].remote_group_label).slice(0, 3).join(", "),
        intersections: extraIxs,
        meanY: extra.reduce((a, b) => a + b.meanY, 0) / extra.length,
        localCx: extra.reduce((a, b) => a + b.localCx, 0) / extra.length,
        bundledCount: extra.length
      });
      return kept;
    };
    const finalLeft = collapseSide(leftItems, "left");
    const finalRight = collapseSide(rightItems, "right");
    const minX = Math.min(...placed.map((p) => p.rect.x));
    const maxX = Math.max(...placed.map((p) => p.rect.x + p.rect.w));
    const minY = Math.min(...placed.map((p) => p.rect.y));
    const maxY = Math.max(...placed.map((p) => p.rect.y + p.rect.h));
    const rowYs = [];
    for (const cy of placed.map((p) => p.cy).sort((a, b) => a - b)) {
      if (rowYs.length === 0 || cy - rowYs[rowYs.length - 1] > 8)
        rowYs.push(cy);
    }
    const buildPortalNode = (item) => {
      const rep = item.intersections[0];
      return {
        id: item.id,
        kind: "portal",
        label: item.label,
        summary: item.summary,
        tone: rep.tone ?? "neutral",
        drill_to: { target: rep.remote_ref },
        detail: rep.detail
      };
    };
    const allPortalNodes = [...finalLeft, ...finalRight].map(buildPortalNode);
    const uniformPortalW = allPortalNodes.length > 0 ? snap16Up(Math.max(192, ...allPortalNodes.map((p) => estimateNodeSize(p, { compact }).w))) : 208;
    const placeRail = (items, side) => {
      if (items.length === 0)
        return;
      const cards = items.map((item) => {
        const rep = item.intersections[0];
        const pNode = buildPortalNode(item);
        const sz = estimateNodeSize(pNode, { compact, fixedWidth: uniformPortalW });
        return { item, rep, pNode, w: sz.w, h: sz.h };
      });
      const railGap = 72;
      const railLeftX = compact ? -uniformPortalW / 2 : side === "left" ? snap8(minX - railGap - uniformPortalW) : snap8(maxX + railGap);
      if (compact) {
        const railHeight = cards.reduce((sum, card) => sum + card.h + 24, -24);
        let y = side === "left" ? minY - railHeight - 48 : maxY + 48;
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
              bundledCount: item.bundledCount
            }
          });
          const targetLocal = item.bundledCount ? centerNode.id : rep.local_node_id;
          intersectionBindings.push({
            portalNodeId: pNode.id,
            localNodeId: targetLocal,
            intersection: rep,
            bundledCount: item.bundledCount
          });
        }
        return;
      }
      let prevBottom = -Infinity;
      for (const { item, rep, pNode, w, h } of cards) {
        const minAllowedCy = prevBottom === -Infinity ? -Infinity : prevBottom + 24 + h / 2;
        const desiredCy = snap8(item.meanY);
        let chosenCy = desiredCy;
        if (chosenCy < minAllowedCy) {
          const nextRowCy = rowYs.find((ry) => ry >= minAllowedCy);
          chosenCy = nextRowCy !== undefined ? nextRowCy : snap8(minAllowedCy);
        } else {
          const nearRow = rowYs.find((ry) => Math.abs(ry - desiredCy) <= 16 && ry >= minAllowedCy);
          if (nearRow !== undefined)
            chosenCy = nearRow;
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
            bundledCount: item.bundledCount
          }
        });
        const targetLocal = item.bundledCount ? centerNode.id : rep.local_node_id;
        intersectionBindings.push({
          portalNodeId: pNode.id,
          localNodeId: targetLocal,
          intersection: rep,
          bundledCount: item.bundledCount
        });
      }
    };
    placeRail(finalLeft, "left");
    placeRail(finalRight, "right");
  }
  return {
    nodes: placed,
    centerOrigin: { x: 0, y: 0 },
    intersectionBindings
  };
}

// src/core/layout-tiers.ts
function buildTiersLayout(view, sizeClass) {
  const compact = sizeClass === "compact";
  const rawZones = [...view.zones ?? []].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const lanes = rawZones.length > 0 ? rawZones : [{ id: "__lane_0", kind: "lane", label: view.title, arrange: "column" }];
  const nodesByLane = new Map;
  for (const lane of lanes)
    nodesByLane.set(lane.id, []);
  for (const n of view.nodes) {
    const zId = n.zone_id && nodesByLane.has(n.zone_id) ? n.zone_id : lanes[0].id;
    nodesByLane.get(zId).push(n);
  }
  const lanePadX = 16;
  const headerH = 30;
  const lanePadTop = headerH + 12;
  const lanePadBottom = 16;
  const nodeGapY = 20;
  const nodeGapX = 28;
  const laneGutterX = 56;
  const laneBlocks = lanes.map((lane) => {
    const lNodes = nodesByLane.get(lane.id) ?? [];
    const arrange = lane.arrange ?? "column";
    const sizes = lNodes.map((n) => estimateNodeSize(n, { compact: false }));
    const local = [];
    if (arrange === "row") {
      let cx = lanePadX;
      let maxH = 64;
      lNodes.forEach((n, i) => {
        const sz = sizes[i];
        local.push({ node: n, x: cx, y: lanePadTop, w: sz.w, h: sz.h });
        cx += sz.w + nodeGapX;
        if (sz.h > maxH)
          maxH = sz.h;
      });
      for (const item of local) {
        item.y = lanePadTop + (maxH - item.h) / 2;
      }
      const w = snap8(Math.max(200, cx - nodeGapX + lanePadX));
      const h = snap8(lanePadTop + maxH + lanePadBottom);
      return { lane, w, h, local };
    }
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
  const placedZones = [];
  const placedNodes = [];
  if (view.direction === "TB" && compact) {
    let curY = 24;
    const maxW = Math.max(...laneBlocks.map((b) => b.w));
    for (const blk of laneBlocks) {
      const x = 24 + (maxW - blk.w) / 2;
      if (blk.lane.id !== "__lane_0") {
        placedZones.push({
          id: blk.lane.id,
          zone: blk.lane,
          rect: { x, y: curY, w: blk.w, h: blk.h },
          headerHeight: headerH
        });
      }
      for (const item of blk.local) {
        const rect = { x: x + item.x, y: curY + item.y, w: item.w, h: item.h };
        placedNodes.push({
          id: item.node.id,
          node: item.node,
          rect,
          cx: rect.x + rect.w / 2,
          cy: rect.y + rect.h / 2
        });
      }
      curY += blk.h + 44;
    }
  } else {
    const y = 24;
    let curX = 24;
    for (const blk of laneBlocks) {
      if (blk.lane.id !== "__lane_0") {
        placedZones.push({
          id: blk.lane.id,
          zone: blk.lane,
          rect: { x: curX, y, w: blk.w, h: blk.h },
          headerHeight: headerH
        });
      }
      for (const item of blk.local) {
        const rect = { x: curX + item.x, y: y + item.y, w: item.w, h: item.h };
        placedNodes.push({
          id: item.node.id,
          node: item.node,
          rect,
          cx: rect.x + rect.w / 2,
          cy: rect.y + rect.h / 2
        });
      }
      curX += blk.w + laneGutterX;
    }
  }
  return {
    zones: placedZones,
    nodes: placedNodes,
    globalStrips: (view.strips ?? []).filter((s) => !s.zone_id)
  };
}

// src/core/layout-topology.ts
function resolveZoneColumn(zone, index) {
  if (zone.column)
    return zone.column;
  if (zone.surface === "focal")
    return "center";
  if (index === 0)
    return "left";
  if (index === 1)
    return "center";
  return "right";
}
function layoutTopologyZone(zone, nodes, zoneStrips, colWidth, compact) {
  const padX = 16;
  const headerHeight = zone.kind === "boundary" ? 44 : 38;
  const padTop = headerHeight + 12;
  const padBottom = 18;
  const nodeGap = 12;
  const innerW = snap8(colWidth - padX * 2);
  const localNodes = [];
  const localStrips = [];
  let curY = padTop;
  for (const n of nodes) {
    const sz = estimateNodeSize(n, { compact, fixedWidth: innerW });
    localNodes.push({ node: n, x: padX, y: curY, w: sz.w, h: sz.h });
    curY += sz.h + nodeGap;
  }
  let contentH = nodes.length > 0 ? curY - nodeGap + padBottom : padTop + 56 + padBottom;
  for (const st of zoneStrips) {
    const stripH = st.summary ? 52 : 38;
    localStrips.push({
      strip: st,
      x: padX,
      y: contentH - padBottom + 12,
      w: innerW,
      h: stripH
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
    localStrips
  };
}
function buildTopologyLayout(view, sizeClass) {
  const compact = sizeClass === "compact";
  const rawZones = [...view.zones ?? []].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const strips = view.strips ?? [];
  const globalStrips = strips.filter((s) => !s.zone_id);
  const zonesToPlace = rawZones.length > 0 ? rawZones : [
    {
      id: "__default_topology",
      kind: "stage",
      label: view.title,
      column: "center",
      arrange: "column"
    }
  ];
  const nodesByZone = new Map;
  for (const z of zonesToPlace)
    nodesByZone.set(z.id, []);
  for (const n of view.nodes) {
    const zId = n.zone_id && nodesByZone.has(n.zone_id) ? n.zone_id : zonesToPlace[0].id;
    nodesByZone.get(zId).push(n);
  }
  const columns = {
    left: [],
    center: [],
    right: []
  };
  zonesToPlace.forEach((z, idx) => {
    columns[resolveZoneColumn(z, idx)].push(z);
  });
  const colWidths = compact ? { left: 320, center: 320, right: 320 } : { left: 360, center: 376, right: 408 };
  const zoneGapY = 24;
  const colGapX = 104;
  const colOrder = ["left", "center", "right"];
  const activeCols = colOrder.filter((c) => columns[c].length > 0);
  const blocksByCol = new Map;
  const colNaturalHeights = new Map;
  for (const col of activeCols) {
    const zList = columns[col];
    const blks = zList.map((z) => layoutTopologyZone(z, nodesByZone.get(z.id) ?? [], strips.filter((s) => s.zone_id === z.id), colWidths[col], compact));
    blocksByCol.set(col, blks);
    const totalH = blks.reduce((sum, b, idx) => sum + b.height + (idx > 0 ? zoneGapY : 0), 0);
    colNaturalHeights.set(col, totalH);
  }
  const maxColH = Math.max(240, ...Array.from(colNaturalHeights.values()));
  const placedZones = [];
  const placedNodes = [];
  const placedStrips = [];
  if (compact) {
    let curY = 24;
    for (const col of activeCols) {
      for (const blk of blocksByCol.get(col) ?? []) {
        placedZones.push({
          id: blk.zone.id,
          zone: blk.zone,
          rect: { x: 24, y: curY, w: blk.width, h: blk.height },
          headerHeight: blk.headerHeight
        });
        for (const ln of blk.localNodes) {
          const rect = { x: 24 + ln.x, y: curY + ln.y, w: ln.w, h: ln.h };
          placedNodes.push({
            id: ln.node.id,
            node: ln.node,
            rect,
            cx: rect.x + rect.w / 2,
            cy: rect.y + rect.h / 2
          });
        }
        for (const ls of blk.localStrips) {
          placedStrips.push({
            id: ls.strip.id,
            strip: ls.strip,
            rect: { x: 24 + ls.x, y: curY + ls.y, w: ls.w, h: ls.h }
          });
        }
        curY += blk.height + 36;
      }
    }
    return { zones: placedZones, nodes: placedNodes, strips: placedStrips, globalStrips };
  }
  let curX = 24;
  for (const col of activeCols) {
    const blks = blocksByCol.get(col) ?? [];
    const naturalH = colNaturalHeights.get(col) ?? 0;
    const extraH = Math.max(0, maxColH - naturalH);
    let curY = 24;
    blks.forEach((blk, idx) => {
      const zoneExtraH = blks.length === 1 ? extraH : idx === blks.length - 1 ? extraH : 0;
      const finalH = snap8(blk.height + zoneExtraH);
      const count = blk.localNodes.length;
      const spread = blks.length === 1 && count > 1 && !blk.localNodes.some((n) => n.node.kind === "decision");
      const extraPerCard = spread ? Math.floor(zoneExtraH / (count * 2 - 1)) : 0;
      const extraPerGap = spread ? (zoneExtraH - count * extraPerCard) / (count - 1) : 0;
      placedZones.push({
        id: blk.zone.id,
        zone: blk.zone,
        rect: { x: curX, y: curY, w: blk.width, h: finalH },
        headerHeight: blk.headerHeight
      });
      blk.localNodes.forEach((ln, nIdx) => {
        const yOff = Math.round(nIdx * (extraPerCard + extraPerGap));
        const rect = { x: curX + ln.x, y: curY + ln.y + yOff, w: ln.w, h: ln.h + extraPerCard };
        placedNodes.push({
          id: ln.node.id,
          node: ln.node,
          rect,
          cx: rect.x + rect.w / 2,
          cy: rect.y + rect.h / 2
        });
      });
      const stripShift = spread ? zoneExtraH : 0;
      for (const ls of blk.localStrips) {
        placedStrips.push({
          id: ls.strip.id,
          strip: ls.strip,
          rect: { x: curX + ls.x, y: curY + ls.y + stripShift, w: ls.w, h: ls.h }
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
    globalStrips
  };
}

// src/core/router.ts
class UsedTrackIndex {
  horiz = [];
  vert = [];
  overlapCount(a, b, edgeId, busId, minSep = 6) {
    let count = 0;
    if (Math.abs(a.y - b.y) < 0.5) {
      const y = (a.y + b.y) / 2;
      const lo = Math.min(a.x, b.x);
      const hi = Math.max(a.x, b.x);
      if (hi - lo < 1)
        return 0;
      for (const s of this.horiz) {
        if (s.edgeId === edgeId)
          continue;
        if (busId && s.busId === busId)
          continue;
        if (Math.abs(s.coord - y) < minSep && Math.min(hi, s.max) - Math.max(lo, s.min) > 2) {
          count++;
        }
      }
    } else if (Math.abs(a.x - b.x) < 0.5) {
      const x = (a.x + b.x) / 2;
      const lo = Math.min(a.y, b.y);
      const hi = Math.max(a.y, b.y);
      if (hi - lo < 1)
        return 0;
      for (const s of this.vert) {
        if (s.edgeId === edgeId)
          continue;
        if (busId && s.busId === busId)
          continue;
        if (Math.abs(s.coord - x) < minSep && Math.min(hi, s.max) - Math.max(lo, s.min) > 2) {
          count++;
        }
      }
    }
    return count;
  }
  crossingCount(a, b, edgeId, busId) {
    let count = 0;
    if (Math.abs(a.y - b.y) < 0.5) {
      const y = (a.y + b.y) / 2;
      const lo = Math.min(a.x, b.x);
      const hi = Math.max(a.x, b.x);
      for (const s of this.vert) {
        if (s.edgeId === edgeId)
          continue;
        if (busId && s.busId === busId)
          continue;
        if (s.coord > lo + 1 && s.coord < hi - 1 && y > s.min + 1 && y < s.max - 1) {
          count++;
        }
      }
    } else if (Math.abs(a.x - b.x) < 0.5) {
      const x = (a.x + b.x) / 2;
      const lo = Math.min(a.y, b.y);
      const hi = Math.max(a.y, b.y);
      for (const s of this.horiz) {
        if (s.edgeId === edgeId)
          continue;
        if (busId && s.busId === busId)
          continue;
        if (x > s.min + 1 && x < s.max - 1 && s.coord > lo + 1 && s.coord < hi - 1) {
          count++;
        }
      }
    }
    return count;
  }
  addPath(pts, edgeId, busId) {
    for (let i = 0;i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (Math.abs(a.y - b.y) < 0.5) {
        const lo = Math.min(a.x, b.x);
        const hi = Math.max(a.x, b.x);
        if (hi - lo > 1) {
          this.horiz.push({ coord: (a.y + b.y) / 2, min: lo, max: hi, edgeId, busId });
        }
      } else if (Math.abs(a.x - b.x) < 0.5) {
        const lo = Math.min(a.y, b.y);
        const hi = Math.max(a.y, b.y);
        if (hi - lo > 1) {
          this.vert.push({ coord: (a.x + b.x) / 2, min: lo, max: hi, edgeId, busId });
        }
      }
    }
  }
}
function countMicroJogs(pts) {
  let count = 0;
  for (let i = 1;i < pts.length - 2; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2];
    const prevH = Math.abs(p0.y - p1.y) < 0.5;
    const nextH = Math.abs(p2.y - p3.y) < 0.5;
    const prevV = Math.abs(p0.x - p1.x) < 0.5;
    const nextV = Math.abs(p2.x - p3.x) < 0.5;
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if ((prevH && nextH || prevV && nextV) && len > 0.5 && len < 10) {
      count++;
    }
  }
  return count;
}
function dedupeSorted(vals, eps = 1.5) {
  const sorted = [...vals].sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) {
    if (out.length === 0 || v - out[out.length - 1] > eps) {
      out.push(v);
    }
  }
  return out;
}
function rectContainsPoint(r, x, y, pad = 0) {
  return x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;
}
function segmentIntersectsRect(a, b, r, pad = 0) {
  const rx1 = r.x - pad;
  const ry1 = r.y - pad;
  const rx2 = r.x + r.w + pad;
  const ry2 = r.y + r.h + pad;
  if (Math.abs(a.y - b.y) < 0.01) {
    const y = a.y;
    if (y <= ry1 || y >= ry2)
      return false;
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    return maxX > rx1 && minX < rx2;
  }
  if (Math.abs(a.x - b.x) < 0.01) {
    const x = a.x;
    if (x <= rx1 || x >= rx2)
      return false;
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    return maxY > ry1 && minY < ry2;
  }
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return maxX > rx1 && minX < rx2 && maxY > ry1 && minY < ry2;
}
function segmentBlocked(a, b, obstacles, pad, ignoreIds) {
  for (const obs of obstacles) {
    if (ignoreIds && ignoreIds.has(obs.id))
      continue;
    if (segmentIntersectsRect(a, b, obs.rect, pad))
      return true;
  }
  return false;
}
function simplifyOrthogonal(pts) {
  if (pts.length <= 2)
    return pts;
  const deduped = [pts[0]];
  for (let i = 1;i < pts.length; i++) {
    const prev = deduped[deduped.length - 1];
    if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) > 0.5) {
      deduped.push(pts[i]);
    }
  }
  if (deduped.length <= 2)
    return deduped;
  const out = [deduped[0]];
  for (let i = 1;i < deduped.length - 1; i++) {
    const p0 = out[out.length - 1];
    const p1 = deduped[i];
    const p2 = deduped[i + 1];
    const colX = Math.abs(p0.x - p1.x) < 0.5 && Math.abs(p1.x - p2.x) < 0.5;
    const colY = Math.abs(p0.y - p1.y) < 0.5 && Math.abs(p1.y - p2.y) < 0.5;
    if (!colX && !colY) {
      out.push(p1);
    }
  }
  out.push(deduped[deduped.length - 1]);
  return out;
}
function pointsToRoundedSvgPath(pts, radius = 10) {
  if (pts.length === 0)
    return "";
  if (pts.length === 1)
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1;i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    const d1 = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const d2 = Math.hypot(next.x - cur.x, next.y - cur.y);
    const r = Math.min(radius, d1 / 2, d2 / 2);
    if (r < 1) {
      d += ` L ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`;
      continue;
    }
    const pInX = cur.x - (cur.x - prev.x) / d1 * r;
    const pInY = cur.y - (cur.y - prev.y) / d1 * r;
    const pOutX = cur.x + (next.x - cur.x) / d2 * r;
    const pOutY = cur.y + (next.y - cur.y) / d2 * r;
    d += ` L ${pInX.toFixed(1)} ${pInY.toFixed(1)} Q ${cur.x.toFixed(1)} ${cur.y.toFixed(1)} ${pOutX.toFixed(1)} ${pOutY.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}
function zoneBorderGrazeCount(a, b, visibleZones, minGap = 15, minLen = 14) {
  let grazes = 0;
  const horiz = Math.abs(a.y - b.y) < 0.5;
  const vert = Math.abs(a.x - b.x) < 0.5;
  const minOv = Math.min(8, minLen);
  if (horiz) {
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    if (x2 - x1 < minLen)
      return 0;
    for (const z of visibleZones) {
      const r = z.rect;
      if (Math.min(x2, r.x + r.w) - Math.max(x1, r.x) <= minOv)
        continue;
      if (Math.abs(a.y - r.y) < minGap || Math.abs(a.y - (r.y + r.h)) < minGap) {
        grazes++;
      }
    }
  } else if (vert) {
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    if (y2 - y1 < minLen)
      return 0;
    for (const z of visibleZones) {
      const r = z.rect;
      if (Math.min(y2, r.y + r.h) - Math.max(y1, r.y) <= minOv)
        continue;
      if (Math.abs(a.x - r.x) < minGap || Math.abs(a.x - (r.x + r.w)) < minGap) {
        grazes++;
      }
    }
  }
  return grazes;
}
function pickSides(src, dst, edge, busOccupiedSides, ctx) {
  const sCx = src.rect.x + src.rect.w / 2;
  const sCy = src.rect.y + src.rect.h / 2;
  const dCx = dst.rect.x + dst.rect.w / 2;
  const dCy = dst.rect.y + dst.rect.h / 2;
  const dx = dCx - sCx;
  const dy = dCy - sCy;
  const fromZoneId = !src.isZone ? ctx?.nodeZoneMap?.get(src.id) : undefined;
  const toZoneId = !dst.isZone ? ctx?.nodeZoneMap?.get(dst.id) : undefined;
  const fromZone = fromZoneId ? ctx?.zoneById?.get(fromZoneId) : undefined;
  const toZone = toZoneId ? ctx?.zoneById?.get(toZoneId) : undefined;
  const crossStageDown = !!(fromZone && toZone && fromZone.id !== toZone.id && fromZone.rect.y + fromZone.rect.h <= toZone.rect.y + 8);
  const crossStageUp = !!(fromZone && toZone && fromZone.id !== toZone.id && toZone.rect.y + toZone.rect.h <= fromZone.rect.y + 8);
  if ((!edge.port_hint || edge.port_hint === "auto") && edge.kind !== "loop" && !src.isZone && !dst.isZone && (src.isHub || dst.isHub)) {
    const vertGap = Math.abs(dy) - (src.rect.h + dst.rect.h) / 2;
    if (vertGap >= 24) {
      return dy < 0 ? { fromSide: "north", toSide: "south" } : { fromSide: "south", toSide: "north" };
    }
  }
  let fromSide;
  if (edge.port_hint && edge.port_hint !== "auto") {
    fromSide = edge.port_hint;
  } else if (src.isDecision) {
    if (edge.kind === "loop") {
      fromSide = "west";
    } else if (dy > src.rect.h * 0.65 && Math.abs(dy) >= Math.abs(dx) * 0.55) {
      fromSide = "south";
    } else if (dy < -src.rect.h * 0.55 && Math.abs(dy) >= Math.abs(dx) * 0.45) {
      fromSide = "north";
    } else if (edge.tone === "negative" && dy > 0) {
      fromSide = "south";
    } else if (edge.tone === "decision" && dx > 0 && dy <= 0) {
      fromSide = "north";
    } else if (dx < -40) {
      fromSide = "west";
    } else {
      fromSide = "east";
    }
  } else if (src.isZone) {
    if (dst.rect.y >= src.rect.y + src.rect.h - 4 && dCx >= src.rect.x && dCx <= src.rect.x + src.rect.w) {
      fromSide = "south";
    } else if (dst.rect.y + dst.rect.h <= src.rect.y + 4 && dCx >= src.rect.x && dCx <= src.rect.x + src.rect.w) {
      fromSide = "north";
    } else {
      fromSide = Math.abs(dy) >= Math.abs(dx) ? dy >= 0 ? "south" : "north" : dx >= 0 ? "east" : "west";
    }
  } else if (edge.kind === "loop") {
    fromSide = crossStageUp ? "south" : dy <= 0 ? "north" : "south";
  } else if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
    fromSide = dx >= 0 ? "east" : "west";
  } else {
    fromSide = dy >= 0 ? "south" : "north";
  }
  let toSide;
  if (edge.kind === "loop") {
    toSide = "west";
  } else if (dst.isDecision && src.isZone && dy > 0) {
    toSide = Math.abs(dx) > dst.rect.w * 1.5 && dx > 0 ? "west" : "north";
  } else if (crossStageDown && (!edge.port_hint || edge.port_hint === "auto")) {
    toSide = "north";
  } else if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
    toSide = dx >= 0 ? "west" : "east";
  } else {
    toSide = dy >= 0 ? "north" : "south";
  }
  if (!src.isZone && !src.isDecision && (!edge.port_hint || edge.port_hint === "auto") && fromSide === "north" && ctx?.headerObstacles?.some((h) => h.rect.x < src.rect.x + src.rect.w && h.rect.x + h.rect.w > src.rect.x && src.rect.y >= h.rect.y && src.rect.y - (h.rect.y + h.rect.h) < 36)) {
    fromSide = dx < -src.rect.w * 1.2 ? "west" : "east";
  }
  if (busOccupiedSides && (!edge.port_hint || edge.port_hint === "auto")) {
    if (!src.isDecision && busOccupiedSides.has(`${src.id}:${fromSide}`)) {
      if ((fromSide === "east" || fromSide === "west") && Math.abs(dy) > 16) {
        fromSide = dy >= 0 ? "south" : "north";
      } else if ((fromSide === "north" || fromSide === "south") && Math.abs(dx) > 16) {
        fromSide = dx >= 0 ? "east" : "west";
      }
    }
    if (!dst.isDecision && busOccupiedSides.has(`${dst.id}:${toSide}`)) {
      if ((toSide === "east" || toSide === "west") && Math.abs(dy) > 16) {
        toSide = dy >= 0 ? "north" : "south";
      } else if ((toSide === "north" || toSide === "south") && Math.abs(dx) > 16) {
        toSide = dx >= 0 ? "west" : "east";
      }
    }
  }
  return { fromSide, toSide };
}
function getPortPoint(target, side, frac) {
  const { x, y, w, h } = target.rect;
  const f = target.isDecision ? 0.5 : frac;
  if (side === "east")
    return { x: x + w, y: y + h * f };
  if (side === "west")
    return { x, y: y + h * f };
  if (side === "north")
    return { x: x + w * f, y };
  return { x: x + w * f, y: y + h };
}
function computePortFractions(target, side, otherCenters) {
  const n = otherCenters.length;
  if (n <= 1 || target.isDecision)
    return otherCenters.map(() => 0.5);
  const selfCenter = side === "north" || side === "south" ? target.rect.x + target.rect.w / 2 : target.rect.y + target.rect.h / 2;
  if (n === 2) {
    const d0 = otherCenters[0] - selfCenter;
    const d1 = otherCenters[1] - selfCenter;
    if (Math.abs(d0) < 1 && Math.abs(d1) < 1) {
      return [0.5, 0.76];
    }
    if (Math.abs(d0) < 1 && Math.abs(d1) >= 8) {
      return [0.5, d1 > 0 ? 0.76 : 0.24];
    }
    if (Math.abs(d1) < 1 && Math.abs(d0) >= 8) {
      return [d0 < 0 ? 0.24 : 0.76, 0.5];
    }
    return [0.3, 0.7];
  }
  return otherCenters.map((_, idx) => 0.18 + 0.64 * idx / (n - 1));
}
function stepOut(pt, side, dist) {
  if (side === "east")
    return { x: pt.x + dist, y: pt.y };
  if (side === "west")
    return { x: pt.x - dist, y: pt.y };
  if (side === "north")
    return { x: pt.x, y: pt.y - dist };
  return { x: pt.x, y: pt.y + dist };
}
function safeStub(port, side, obstacles, selfId, isZone = false) {
  const ignore = new Set([selfId]);
  const tries = isZone ? [[22, 8], [18, 6], [14, 4], [8, 2]] : [[16, 8], [14, 2], [10, 4], [6, 2]];
  for (const [d, pad] of tries) {
    const cand = stepOut(port, side, d);
    const hits = obstacles.some((o) => !ignore.has(o.id) && (rectContainsPoint(o.rect, cand.x, cand.y, pad) || segmentIntersectsRect(port, cand, o.rect, 1)));
    if (!hits)
      return cand;
  }
  return stepOut(port, side, 6);
}

class MinHeap {
  items = [];
  get size() {
    return this.items.length;
  }
  push(key, val) {
    this.items.push({ key, val });
    let i = this.items.length - 1;
    while (i > 0) {
      const p = i - 1 >> 1;
      if (this.items[p].key <= this.items[i].key)
        break;
      const tmp = this.items[p];
      this.items[p] = this.items[i];
      this.items[i] = tmp;
      i = p;
    }
  }
  pop() {
    if (this.items.length === 0)
      return;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      while (true) {
        let smallest = i;
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        if (l < n && this.items[l].key < this.items[smallest].key)
          smallest = l;
        if (r < n && this.items[r].key < this.items[smallest].key)
          smallest = r;
        if (smallest === i)
          break;
        const tmp = this.items[i];
        this.items[i] = this.items[smallest];
        this.items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}
function buildBaseGridCoords(obstacles, zones, visibleZones) {
  const rawX = [];
  const rawY = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const obs of obstacles) {
    const r = obs.rect;
    rawX.push(r.x - 16, r.x + r.w + 16);
    rawY.push(r.y - 16, r.y + r.h + 16);
    if (r.x < minX)
      minX = r.x;
    if (r.x + r.w > maxX)
      maxX = r.x + r.w;
    if (r.y < minY)
      minY = r.y;
    if (r.y + r.h > maxY)
      maxY = r.y + r.h;
  }
  for (const z of zones) {
    const r = z.rect;
    rawX.push(r.x - 24, r.x + r.w + 24);
    rawY.push(r.y - 24, r.y + r.h + 24);
    if (r.x < minX)
      minX = r.x;
    if (r.x + r.w > maxX)
      maxX = r.x + r.w;
    if (r.y < minY)
      minY = r.y;
    if (r.y + r.h > maxY)
      maxY = r.y + r.h;
  }
  for (let i = 0;i < visibleZones.length; i++) {
    const a = visibleZones[i].rect;
    for (let j = i + 1;j < visibleZones.length; j++) {
      const b = visibleZones[j].rect;
      const vGap1 = b.y - (a.y + a.h);
      const vGap2 = a.y - (b.y + b.h);
      if (vGap1 >= 24 && vGap1 <= 120) {
        const mid = (a.y + a.h + b.y) / 2;
        rawY.push(mid);
        if (vGap1 >= 42)
          rawY.push(mid - 7, mid + 7);
      } else if (vGap2 >= 24 && vGap2 <= 120) {
        const mid = (b.y + b.h + a.y) / 2;
        rawY.push(mid);
        if (vGap2 >= 42)
          rawY.push(mid - 7, mid + 7);
      }
      const hGap1 = b.x - (a.x + a.w);
      const hGap2 = a.x - (b.x + b.w);
      if (hGap1 >= 24 && hGap1 <= 120) {
        const mid = (a.x + a.w + b.x) / 2;
        rawX.push(mid);
        if (hGap1 >= 42)
          rawX.push(mid - 7, mid + 7);
      } else if (hGap2 >= 24 && hGap2 <= 120) {
        const mid = (b.x + b.w + a.x) / 2;
        rawX.push(mid);
        if (hGap2 >= 42)
          rawX.push(mid - 7, mid + 7);
      }
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 400;
    minY = 0;
    maxY = 300;
  }
  rawX.push(minX - 24, minX - 40, minX - 56, minX - 72, maxX + 24, maxX + 40, maxX + 56, maxX + 72);
  rawY.push(minY - 24, minY - 40, minY - 56, minY - 72, maxY + 24, maxY + 40, maxY + 56, maxY + 72);
  const nearZoneBorderX = (x) => visibleZones.some((z) => Math.abs(x - z.rect.x) < 16 || Math.abs(x - (z.rect.x + z.rect.w)) < 16);
  const nearZoneBorderY = (y) => visibleZones.some((z) => Math.abs(y - z.rect.y) < 16 || Math.abs(y - (z.rect.y + z.rect.h)) < 16);
  const xs1 = dedupeSorted(rawX, 5);
  const ys1 = dedupeSorted(rawY, 5);
  const extraX = [];
  const extraY = [];
  const addGutterLanes = (vals, out, isNearBorder) => {
    for (let i = 0;i < vals.length - 1; i++) {
      const a = vals[i];
      const b = vals[i + 1];
      const gap = b - a;
      if (gap > 16) {
        const mid = (a + b) / 2;
        if (!isNearBorder(mid))
          out.push(mid);
        for (const step of [12, 24, 36]) {
          if (mid - step >= a + 8 && mid + step <= b - 8) {
            if (!isNearBorder(mid - step))
              out.push(mid - step);
            if (!isNearBorder(mid + step))
              out.push(mid + step);
          }
        }
      }
    }
  };
  addGutterLanes(xs1, extraX, nearZoneBorderX);
  addGutterLanes(ys1, extraY, nearZoneBorderY);
  return {
    xs: dedupeSorted([...xs1, ...extraX], 4),
    ys: dedupeSorted([...ys1, ...extraY], 4)
  };
}
function routeOrthogonalAStar(startPort, startStub, endStub, endPort, fromSide, toSide, baseXs, baseYs, obstacles, visibleZones, trackIndex, edgeId, srcId, dstId, busId) {
  const evalDirect = (pts) => {
    const clean = simplifyOrthogonal(pts);
    if (countMicroJogs(clean) > 0)
      return null;
    let crossings = 0;
    for (let i = 0;i < clean.length - 1; i++) {
      const ignore = new Set;
      if (i === 0)
        ignore.add(srcId);
      if (i === clean.length - 2)
        ignore.add(dstId);
      if (segmentBlocked(clean[i], clean[i + 1], obstacles, 6, ignore))
        return null;
      if (i === 0 && segmentBlocked(clean[i], clean[i + 1], obstacles.filter((o) => o.id === srcId), -1))
        return null;
      if (i === clean.length - 2 && segmentBlocked(clean[i], clean[i + 1], obstacles.filter((o) => o.id === dstId), -1))
        return null;
      if (trackIndex.overlapCount(clean[i], clean[i + 1], edgeId, busId, 6) > 0)
        return null;
      if (zoneBorderGrazeCount(clean[i], clean[i + 1], visibleZones, 15) > 0)
        return null;
      crossings += trackIndex.crossingCount(clean[i], clean[i + 1], edgeId, busId);
    }
    return { path: clean, crossings, bends: Math.max(0, clean.length - 2) };
  };
  if (Math.abs(startPort.x - endPort.x) < 1 || Math.abs(startPort.y - endPort.y) < 1) {
    const straight = evalDirect([startPort, endPort]);
    if (straight)
      return straight.path;
  }
  const candidates = [];
  const fromHoriz = fromSide === "east" || fromSide === "west";
  const toHoriz = toSide === "east" || toSide === "west";
  const fromVert = !fromHoriz;
  const toVert = !toHoriz;
  if (fromHoriz !== toHoriz) {
    const l1 = evalDirect([startPort, startStub, { x: endStub.x, y: startStub.y }, endStub, endPort]);
    if (l1)
      candidates.push({ path: l1.path, score: l1.crossings * 500 + l1.bends * 40 });
    const l2 = evalDirect([startPort, startStub, { x: startStub.x, y: endStub.y }, endStub, endPort]);
    if (l2)
      candidates.push({ path: l2.path, score: l2.crossings * 500 + l2.bends * 40 });
  }
  const laneOffsets = [0, -14, 14, -28, 28, -42, 42, -56, 56];
  if (fromHoriz && toHoriz) {
    const midX = (startStub.x + endStub.x) / 2;
    const minSpanX = Math.min(startStub.x, endStub.x);
    const maxSpanX = Math.max(startStub.x, endStub.x);
    for (const off of laneOffsets) {
      const mx = midX + off;
      if (off !== 0 && (mx < minSpanX - 4 || mx > maxSpanX + 4))
        continue;
      const cand = evalDirect([
        startPort,
        startStub,
        { x: mx, y: startStub.y },
        { x: mx, y: endStub.y },
        endStub,
        endPort
      ]);
      if (cand) {
        candidates.push({
          path: cand.path,
          score: cand.crossings * 500 + cand.bends * 40 + Math.abs(off)
        });
      }
    }
  }
  if (fromVert && toVert) {
    const midY = (startStub.y + endStub.y) / 2;
    const minSpanY = Math.min(startStub.y, endStub.y);
    const maxSpanY = Math.max(startStub.y, endStub.y);
    for (const off of laneOffsets) {
      const my = midY + off;
      if (off !== 0 && (my < minSpanY - 4 || my > maxSpanY + 4))
        continue;
      const cand = evalDirect([
        startPort,
        startStub,
        { x: startStub.x, y: my },
        { x: endStub.x, y: my },
        endStub,
        endPort
      ]);
      if (cand) {
        candidates.push({
          path: cand.path,
          score: cand.crossings * 500 + cand.bends * 40 + Math.abs(off)
        });
      }
    }
  }
  if (candidates.length > 0) {
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0].path;
  }
  const xs = dedupeSorted([...baseXs, startStub.x, endStub.x], 1);
  const ys = dedupeSorted([...baseYs, startStub.y, endStub.y], 1);
  const nx = xs.length;
  const ny = ys.length;
  const findNearest = (arr, target) => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0;i < arr.length; i++) {
      const d = Math.abs(arr[i] - target);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  const sxi = findNearest(xs, startStub.x);
  const syi = findNearest(ys, startStub.y);
  const exi = findNearest(xs, endStub.x);
  const eyi = findNearest(ys, endStub.y);
  const runSearch = (pad, allowOverlap, minSep) => {
    const total = nx * ny * 2;
    const dist = new Float64Array(total);
    dist.fill(Infinity);
    const parent = new Int32Array(total);
    parent.fill(-1);
    const stateId = (xi, yi, dir) => (yi * nx + xi) * 2 + dir;
    const heap = new MinHeap;
    const h0 = Math.abs(xs[exi] - xs[sxi]) + Math.abs(ys[eyi] - ys[syi]);
    const initDir = fromHoriz ? 0 : 1;
    for (const d of [0, 1]) {
      const sid = stateId(sxi, syi, d);
      const initCost = d === initDir ? 0 : 48;
      dist[sid] = initCost;
      heap.push(h0 + initCost, sid);
    }
    const dirs = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 1],
      [0, -1, 1]
    ];
    let goalState = -1;
    while (heap.size > 0) {
      const cur = heap.pop();
      const u = cur.val;
      const uDir = u & 1;
      const cell = u >> 1;
      const uxi = cell % nx;
      const uyi = Math.floor(cell / nx);
      if (uxi === exi && uyi === eyi) {
        goalState = u;
        break;
      }
      const gU = dist[u];
      if (cur.key > gU + Math.abs(xs[exi] - xs[uxi]) + Math.abs(ys[eyi] - ys[uyi]) + 0.000001) {
        continue;
      }
      const pA = { x: xs[uxi], y: ys[uyi] };
      for (const [dx, dy, nDir] of dirs) {
        const vxi = uxi + dx;
        const vyi = uyi + dy;
        if (vxi < 0 || vxi >= nx || vyi < 0 || vyi >= ny)
          continue;
        const pB = { x: xs[vxi], y: ys[vyi] };
        if (segmentBlocked(pA, pB, obstacles, pad))
          continue;
        const ov = trackIndex.overlapCount(pA, pB, edgeId, busId, minSep);
        if (!allowOverlap && ov > 0)
          continue;
        const segLen = Math.abs(pB.x - pA.x) + Math.abs(pB.y - pA.y);
        const bend = nDir !== uDir ? 48 : 0;
        const cr = trackIndex.crossingCount(pA, pB, edgeId, busId);
        const gz = zoneBorderGrazeCount(pA, pB, visibleZones, 15, 1);
        const v = stateId(vxi, vyi, nDir);
        const nd = gU + segLen + bend + ov * 2500 + cr * 64 + gz * 1200;
        if (nd < dist[v]) {
          dist[v] = nd;
          parent[v] = u;
          const h = Math.abs(xs[exi] - xs[vxi]) + Math.abs(ys[eyi] - ys[vyi]);
          heap.push(nd + h, v);
        }
      }
    }
    if (goalState === -1)
      return null;
    const path = [];
    let cur = goalState;
    while (cur !== -1) {
      const cell = cur >> 1;
      const xi = cell % nx;
      const yi = Math.floor(cell / nx);
      path.push({ x: xs[xi], y: ys[yi] });
      cur = parent[cur];
    }
    path.reverse();
    return simplifyOrthogonal([startPort, startStub, ...path, endStub, endPort]);
  };
  return runSearch(12, false, 6) ?? runSearch(6, false, 6) ?? runSearch(4, false, 5) ?? runSearch(2, false, 4) ?? runSearch(2, true, 4) ?? simplifyOrthogonal([
    startPort,
    startStub,
    { x: xs[0], y: startStub.y },
    { x: xs[0], y: ys[0] },
    { x: endStub.x, y: ys[0] },
    endStub,
    endPort
  ]);
}
function placeEdgeLabel({ text, tone, pts }, placedLabels, obstacles, visibleZones, routes) {
  const w = edgeLabelWidth(text);
  const h = 16;
  const segs = [];
  for (let i = 0;i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= 20)
      segs.push({ a, b, len });
  }
  for (let i = 3;i < pts.length; i++) {
    const a = pts[i - 3];
    const b = pts[i];
    if (a.y === pts[i - 2].y && Math.abs(a.y - b.y) < h) {
      segs.push({ a, b: { x: b.x, y: a.y }, len: Math.abs(a.x - b.x) });
    }
  }
  segs.sort((x, y) => y.len - x.len);
  const overlaps = (cx, cy) => {
    const r = { x: cx - w / 2, y: cy - h / 2, w, h };
    for (const pl of placedLabels) {
      if (r.x < pl.x + pl.w + 4 && r.x + r.w + 4 > pl.x && r.y < pl.y + pl.h + 4 && r.y + r.h + 4 > pl.y) {
        return true;
      }
    }
    for (const obs of obstacles) {
      const o = obs.rect;
      if (r.x < o.x + o.w + 2 && r.x + r.w + 2 > o.x && r.y < o.y + o.h + 2 && r.y + r.h + 2 > o.y) {
        return true;
      }
    }
    return false;
  };
  const place = (x, y) => {
    placedLabels.push({ x: x - w / 2, y: y - h / 2, w, h });
    return { text, x, y, w, h, tone };
  };
  const touchesZoneBorder = (box) => {
    for (const z of visibleZones) {
      const r = z.rect;
      const hOverlap = box.x < r.x + r.w + 4 && box.x + box.w + 4 > r.x;
      const vOverlap = box.y < r.y + r.h + 4 && box.y + box.h + 4 > r.y;
      if (hOverlap && (box.y < r.y + 4 && box.y + box.h + 4 > r.y))
        return true;
      if (hOverlap && (box.y < r.y + r.h + 4 && box.y + box.h + 4 > r.y + r.h))
        return true;
      if (vOverlap && (box.x < r.x + 4 && box.x + box.w + 4 > r.x))
        return true;
      if (vOverlap && (box.x < r.x + r.w + 4 && box.x + box.w + 4 > r.x + r.w))
        return true;
    }
    return false;
  };
  let fallback;
  for (const seg of segs) {
    const horizontal = seg.a.y === seg.b.y;
    for (const f of [0.5, 0.35, 0.65, 0.25, 0.75, 1, 0]) {
      const mx = seg.a.x + (seg.b.x - seg.a.x) * f;
      const my = seg.a.y + (seg.b.y - seg.a.y) * f;
      const offset = horizontal ? -13 : w / 2 + 5;
      for (const d of [offset, -offset, 0]) {
        const x = horizontal ? mx : mx + d;
        const y = horizontal ? my + d : my;
        if (overlaps(x, y))
          continue;
        const box = { x: x - w / 2, y: y - h / 2, w, h };
        const onBorder = touchesZoneBorder(box);
        if (!onBorder)
          fallback ??= { x, y };
        const coversWire = routes.some(({ points }) => points.some((p, i) => i > 0 && segmentIntersectsRect(points[i - 1], p, box, 4)));
        if (!coversWire && !onBorder)
          return place(x, y);
      }
    }
  }
  if (fallback)
    return place(fallback.x, fallback.y);
  const { a, b } = segs[0] ?? { a: pts[0], b: pts[pts.length - 1] };
  const x = (a.x + b.x) / 2;
  const y = (a.y + b.y) / 2;
  const rows = [...placedLabels, ...obstacles.map((o) => o.rect)].flatMap((r) => [r.y - h / 2 - 4, r.y + r.h + h / 2 + 4]).sort((a, b) => Math.abs(a - y) - Math.abs(b - y));
  return place(x, rows.find((cy) => !overlaps(x, cy)) ?? y);
}
function inferEdgeTone(edge, target) {
  if (edge.tone)
    return edge.tone;
  if (edge.kind === "handoff")
    return "external";
  if (edge.kind === "return")
    return "anchor";
  if (edge.kind === "loop")
    return "internal";
  if (target?.tone && target.tone !== "neutral")
    return target.tone;
  return "neutral";
}
function inferEdgeStyle(edge, tone) {
  if (edge.style)
    return edge.style;
  if (tone === "negative" || edge.kind === "fallback" || edge.kind === "loop" || edge.kind === "relation")
    return "dashed";
  return "solid";
}
function routeSceneEdges(params) {
  const { view, zones, nodes, guards, strips, intersectionBindings } = params;
  const endpoints = new Map;
  for (const n of nodes) {
    endpoints.set(n.id, {
      id: n.id,
      rect: n.rect,
      isZone: false,
      isDecision: n.node.kind === "decision",
      isHub: n.node.kind === "hub",
      tone: n.node.tone
    });
  }
  for (const z of zones) {
    endpoints.set(z.id, {
      id: z.id,
      rect: z.rect,
      isZone: true,
      isDecision: false,
      isHub: false,
      tone: z.zone.tone
    });
  }
  const obstacles = [
    ...nodes.map((n) => ({ id: n.id, rect: n.rect })),
    ...guards.map((g, i) => ({ id: `__guard_${i}`, rect: g.rect })),
    ...strips.map((s) => ({ id: `__strip_${s.id}`, rect: s.rect }))
  ];
  for (const { id, zone, rect } of zones) {
    const w = Math.min(rect.w - 20, zoneHeaderWidth(zone.label) + 24);
    const x = rect.x + (zone.surface === "focal" ? (rect.w - w) / 2 : 10);
    obstacles.push({ id: `__header_${id}`, rect: { x, y: rect.y + 8, w, h: 24 } });
    if (zone.note) {
      const noteW = measureTextWidth(zone.note, BODY_SIZE) + 8;
      obstacles.push({
        id: `__note_${id}`,
        rect: { x: rect.x + rect.w - noteW - 10, y: rect.y + 10, w: noteW, h: 20 }
      });
    }
  }
  const visibleZones = zones.filter((z) => z.zone.border !== "none");
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const nodeZoneMap = new Map(nodes.map((n) => [n.id, n.node.zone_id]));
  const headerObstacles = obstacles.filter((o) => o.id.startsWith("__header_"));
  const pickCtx = { nodeZoneMap, zoneById, headerObstacles };
  const { xs: baseXs, ys: baseYs } = buildBaseGridCoords(obstacles, zones, visibleZones);
  const trackIndex = new UsedTrackIndex;
  const busOccupiedSides = new Set;
  const routed = [];
  for (const bus of view.buses ?? []) {
    routeBus(bus, endpoints, obstacles, visibleZones, baseXs, baseYs, trackIndex, busOccupiedSides, routed, pickCtx);
  }
  const boundaryZones = zones.filter((z) => z.zone.kind === "boundary");
  const pending = [];
  for (const e of view.edges) {
    const src = endpoints.get(e.from);
    const dst = endpoints.get(e.to);
    if (!src || !dst)
      continue;
    const tone = inferEdgeTone(e, dst);
    const style = inferEdgeStyle(e, tone);
    const { fromSide, toSide } = pickSides(src, dst, {
      kind: e.kind,
      port_hint: e.port_hint,
      tone,
      label: e.label
    }, busOccupiedSides, pickCtx);
    pending.push({
      id: e.id,
      from: e.from,
      to: e.to,
      kind: e.kind ?? "flow",
      tone,
      style,
      label: e.label,
      bidirectional: e.bidirectional,
      fromSide,
      toSide,
      sourceEdge: e
    });
  }
  for (const binding of intersectionBindings) {
    const ix = binding.intersection;
    const fromId = ix.direction === "inbound" ? binding.portalNodeId : binding.localNodeId;
    const toId = ix.direction === "inbound" ? binding.localNodeId : binding.portalNodeId;
    const src = endpoints.get(fromId);
    const dst = endpoints.get(toId);
    if (!src || !dst)
      continue;
    const { fromSide, toSide } = pickSides(src, dst, { kind: "relation" }, busOccupiedSides, pickCtx);
    pending.push({
      id: `ix-wire-${ix.id}`,
      from: fromId,
      to: toId,
      kind: "relation",
      tone: ix.tone ?? "neutral",
      style: "dashed",
      label: binding.bundledCount ? `x${binding.bundledCount}` : undefined,
      bidirectional: ix.direction === "bidirectional",
      fromSide,
      toSide,
      intersectionId: ix.id
    });
  }
  const sideGroups = new Map;
  const addSlot = (entry) => {
    const key = `${entry.nodeId}:${entry.side}`;
    const list = sideGroups.get(key) ?? [];
    list.push(entry);
    sideGroups.set(key, list);
  };
  for (const w of pending) {
    const src = endpoints.get(w.from);
    const dst = endpoints.get(w.to);
    const sHoriz = w.fromSide === "north" || w.fromSide === "south";
    const dHoriz = w.toSide === "north" || w.toSide === "south";
    addSlot({
      wireId: w.id,
      role: "out",
      nodeId: w.from,
      side: w.fromSide,
      peerPrimary: sHoriz ? dst.rect.x + dst.rect.w / 2 : dst.rect.y + dst.rect.h / 2,
      peerSecondary: sHoriz ? dst.rect.y + dst.rect.h / 2 : dst.rect.x + dst.rect.w / 2
    });
    addSlot({
      wireId: w.id,
      role: "in",
      nodeId: w.to,
      side: w.toSide,
      peerPrimary: dHoriz ? src.rect.x + src.rect.w / 2 : src.rect.y + src.rect.h / 2,
      peerSecondary: dHoriz ? src.rect.y + src.rect.h / 2 : src.rect.x + src.rect.w / 2
    });
  }
  for (const occupied of busOccupiedSides) {
    const list = sideGroups.get(occupied);
    if (!list || list.length === 0)
      continue;
    const splitIdx = occupied.lastIndexOf(":");
    const nodeId = occupied.slice(0, splitIdx);
    const side = occupied.slice(splitIdx + 1);
    const ep = endpoints.get(nodeId);
    if (!ep)
      continue;
    const horiz = side === "north" || side === "south";
    list.push({
      wireId: `__bus_${occupied}`,
      role: "bus",
      nodeId,
      side,
      peerPrimary: horiz ? ep.rect.x + ep.rect.w / 2 : ep.rect.y + ep.rect.h / 2,
      peerSecondary: horiz ? ep.rect.y + ep.rect.h / 2 : ep.rect.x + ep.rect.w / 2
    });
  }
  const outPortMap = new Map;
  const inPortMap = new Map;
  for (const [, list] of sideGroups) {
    const side = list[0].side;
    const ep = endpoints.get(list[0].nodeId);
    const selfSecondary = side === "north" || side === "south" ? ep.rect.y + ep.rect.h / 2 : ep.rect.x + ep.rect.w / 2;
    const sorted = [...list].sort((a, b) => {
      if (Math.abs(a.peerPrimary - b.peerPrimary) > 0.5)
        return a.peerPrimary - b.peerPrimary;
      const dA = Math.abs(a.peerSecondary - selfSecondary);
      const dB = Math.abs(b.peerSecondary - selfSecondary);
      if (Math.abs(dA - dB) > 0.5)
        return dA - dB;
      return a.wireId.localeCompare(b.wireId);
    });
    const fracs = computePortFractions(ep, side, sorted.map((s) => s.peerPrimary));
    sorted.forEach((slot, idx) => {
      if (slot.role === "bus")
        return;
      const pt = getPortPoint(ep, side, fracs[idx]);
      if (slot.role === "out")
        outPortMap.set(slot.wireId, pt);
      else
        inPortMap.set(slot.wireId, pt);
    });
  }
  const orderedPending = [...pending].sort((a, b) => {
    const rankOf = (w) => {
      const sp = outPortMap.get(w.id);
      const ep = inPortMap.get(w.id);
      const aligned = Math.abs(sp.x - ep.x) < 1 || Math.abs(sp.y - ep.y) < 1;
      const dist = Math.abs(sp.x - ep.x) + Math.abs(sp.y - ep.y);
      const tier = w.kind === "loop" ? 3 : w.intersectionId ? 2 : aligned ? 0 : 1;
      return tier * 1e5 + dist;
    };
    return rankOf(a) - rankOf(b);
  });
  for (const w of orderedPending) {
    const src = endpoints.get(w.from);
    const dst = endpoints.get(w.to);
    let pts = null;
    if (src.isZone && dst.isZone) {
      const srcRight = src.rect.x + src.rect.w;
      const dstRight = dst.rect.x + dst.rect.w;
      const horizLR = srcRight + 16 < dst.rect.x;
      const horizRL = dstRight + 16 < src.rect.x;
      if (horizLR || horizRL) {
        const overlapTop = Math.max(src.rect.y + 28, dst.rect.y + 28);
        const overlapBottom = Math.min(src.rect.y + src.rect.h - 28, dst.rect.y + dst.rect.h - 28);
        if (overlapBottom >= overlapTop) {
          const anchorRect = src.rect.h <= dst.rect.h ? src.rect : dst.rect;
          const desiredY = anchorRect.y + anchorRect.h / 2;
          const bridgeY = Math.max(overlapTop, Math.min(overlapBottom, desiredY));
          const pStart = { x: horizLR ? srcRight : src.rect.x, y: bridgeY };
          const pEnd = { x: horizLR ? dst.rect.x : dstRight, y: bridgeY };
          if (!segmentBlocked(pStart, pEnd, obstacles, 4) && trackIndex.overlapCount(pStart, pEnd, w.id, w.busId, 6) === 0) {
            pts = [pStart, pEnd];
          }
        }
      }
    }
    if (!pts) {
      const startPort = outPortMap.get(w.id);
      const endPort = inPortMap.get(w.id);
      const startStub = safeStub(startPort, w.fromSide, obstacles, src.isZone ? "__none__" : src.id, src.isZone);
      const endStub = safeStub(endPort, w.toSide, obstacles, dst.isZone ? "__none__" : dst.id, dst.isZone);
      pts = routeOrthogonalAStar(startPort, startStub, endStub, endPort, w.fromSide, w.toSide, baseXs, baseYs, obstacles, visibleZones, trackIndex, w.id, src.isZone ? "__none__" : src.id, dst.isZone ? "__none__" : dst.id, w.busId);
    }
    trackIndex.addPath(pts, w.id, w.busId);
    const fromZ = nodeZoneMap.get(w.from);
    const toZ = nodeZoneMap.get(w.to);
    const crossesBoundary = w.kind === "handoff" || w.kind === "return" || boundaryZones.some((bz) => fromZ === bz.id !== (toZ === bz.id));
    routed.push({
      id: w.id,
      from: w.from,
      to: w.to,
      kind: w.kind,
      tone: w.tone,
      style: w.style,
      bidirectional: w.bidirectional,
      points: pts,
      svgPath: pointsToRoundedSvgPath(pts, 10),
      label: w.label ? { text: w.label, tone: w.tone, pts } : undefined,
      sourceEdge: w.sourceEdge,
      intersectionId: w.intersectionId,
      crossesBoundary
    });
  }
  const placedLabels = [];
  return routed.map(({ label, ...edge }) => ({
    ...edge,
    label: label && placeEdgeLabel(label, placedLabels, obstacles, visibleZones, routed)
  }));
}
function routeBus(bus, endpoints, obstacles, visibleZones, baseXs, baseYs, trackIndex, busOccupiedSides, out, pickCtx) {
  const srcs = bus.sources.map((id) => endpoints.get(id)).filter((x) => !!x);
  const tgts = bus.targets.map((t) => ({ spec: t, ep: endpoints.get(t.id) })).filter((x) => !!x.ep);
  if (srcs.length === 0 || tgts.length === 0)
    return;
  const busTone = bus.tone ?? (bus.kind === "outcome-bar" || bus.kind === "collector" ? "anchor" : "neutral");
  if (bus.kind === "outcome-bar" && srcs.length === 1) {
    const src = srcs[0];
    const srcBottom = src.rect.y + src.rect.h;
    const minTgtTop = Math.min(...tgts.map((t) => t.ep.rect.y));
    let railY = srcBottom + (minTgtTop - srcBottom) * 0.55;
    const tgtZoneTop = visibleZones.map((z) => z.rect.y).find((zy) => zy > srcBottom + 12 && zy < minTgtTop - 8);
    if (tgtZoneTop !== undefined) {
      const upperZoneBottom = visibleZones.map((z) => z.rect.y + z.rect.h).filter((zb) => zb >= srcBottom && zb < tgtZoneTop - 20).sort((a, b) => b - a)[0];
      if (upperZoneBottom !== undefined) {
        railY = (upperZoneBottom + tgtZoneTop) / 2;
      } else if (Math.abs(railY - tgtZoneTop) < 16) {
        railY = Math.max(srcBottom + 16, tgtZoneTop - 20);
      }
    }
    const allBelow = minTgtTop > srcBottom + 24;
    if (allBelow) {
      const trunkStart = { x: src.rect.x + src.rect.w / 2, y: srcBottom };
      const trunkEnd = { x: trunkStart.x, y: railY };
      const trunkClean = !segmentBlocked(trunkStart, trunkEnd, obstacles, 4, new Set([src.id]));
      let allDropsClean = trunkClean;
      const dropPaths = [];
      for (const t of tgts) {
        const tx = t.ep.rect.x + t.ep.rect.w / 2;
        const ty = t.ep.rect.y;
        const pts = simplifyOrthogonal([trunkStart, trunkEnd, { x: tx, y: railY }, { x: tx, y: ty }]);
        const ignore = new Set([src.id, t.ep.id]);
        let clean = true;
        for (let i = 0;i < pts.length - 1; i++) {
          if (segmentBlocked(pts[i], pts[i + 1], obstacles, 4, ignore)) {
            clean = false;
            break;
          }
        }
        if (!clean)
          allDropsClean = false;
        dropPaths.push({ pts, target: t });
      }
      if (allDropsClean) {
        busOccupiedSides.add(`${src.id}:south`);
        dropPaths.forEach(({ pts, target }, idx) => {
          busOccupiedSides.add(`${target.ep.id}:north`);
          const legId = `${bus.id}-leg-${idx}`;
          trackIndex.addPath(pts, legId, bus.id);
          const legTone = target.spec.tone ?? target.ep.tone ?? busTone;
          const label = idx === 0 && bus.trunk_label ? { text: bus.trunk_label, tone: busTone, pts } : target.spec.label ? { text: target.spec.label, tone: legTone, pts } : undefined;
          out.push({
            id: legId,
            from: src.id,
            to: target.ep.id,
            kind: "flow",
            tone: legTone,
            style: legTone === "negative" ? "dashed" : "solid",
            points: pts,
            svgPath: pointsToRoundedSvgPath(pts, 8),
            label,
            busId: bus.id
          });
        });
        return;
      }
    }
  }
  if ((bus.kind === "splitter" || bus.kind === "manifold") && srcs.length === 1) {
    const src = srcs[0];
    const srcRight = src.rect.x + src.rect.w;
    const minTgtLeft = Math.min(...tgts.map((t) => t.ep.rect.x));
    if (minTgtLeft > srcRight + 24) {
      const gap = minTgtLeft - srcRight;
      const hasTrackLabels = bus.kind === "manifold" || tgts.some((t) => !!t.spec.label);
      const railX = hasTrackLabels ? srcRight + Math.min(28, Math.max(16, gap * 0.22)) : srcRight + gap / 2;
      const srcMidY = src.rect.y + src.rect.h / 2;
      const alignedTarget = tgts.find((t) => {
        const ty = t.ep.rect.y + t.ep.rect.h / 2;
        return Math.abs(ty - srcMidY) <= 8 && ty >= src.rect.y + 10 && ty <= src.rect.y + src.rect.h - 10;
      });
      const startPt = { x: srcRight, y: alignedTarget ? alignedTarget.ep.rect.y + alignedTarget.ep.rect.h / 2 : srcMidY };
      const dropPaths = [];
      let allClean = true;
      for (const t of tgts) {
        const ty = t.ep.rect.y + t.ep.rect.h / 2;
        const railPt = { x: railX, y: ty };
        const endPt = { x: t.ep.rect.x, y: ty };
        const pts = simplifyOrthogonal([startPt, { x: railX, y: startPt.y }, railPt, endPt]);
        const ignore = new Set([src.id, t.ep.id]);
        for (let i = 0;i < pts.length - 1; i++) {
          if (segmentBlocked(pts[i], pts[i + 1], obstacles, 4, ignore)) {
            allClean = false;
            break;
          }
        }
        dropPaths.push({ pts, target: t, horizSeg: [railPt, endPt] });
      }
      if (allClean) {
        busOccupiedSides.add(`${src.id}:east`);
        dropPaths.forEach(({ pts, target, horizSeg }, idx) => {
          busOccupiedSides.add(`${target.ep.id}:west`);
          const legId = `${bus.id}-leg-${idx}`;
          trackIndex.addPath(pts, legId, bus.id);
          const legTone = target.spec.tone ?? target.ep.tone ?? busTone;
          const label = idx === 0 && bus.trunk_label ? { text: bus.trunk_label, tone: busTone, pts } : target.spec.label ? { text: target.spec.label, tone: legTone, pts: horizSeg } : undefined;
          out.push({
            id: legId,
            from: src.id,
            to: target.ep.id,
            kind: bus.kind === "manifold" ? "branch" : "flow",
            tone: legTone,
            style: legTone === "negative" ? "dashed" : "solid",
            points: pts,
            svgPath: pointsToRoundedSvgPath(pts, 8),
            label,
            busId: bus.id
          });
        });
        return;
      }
    }
  }
  if (bus.kind === "collector" && tgts.length === 1 && srcs.length >= 2) {
    const tgt = tgts[0];
    const maxSrcRight = Math.max(...srcs.map((s) => s.rect.x + s.rect.w));
    if (tgt.ep.rect.x > maxSrcRight + 20) {
      const railX = maxSrcRight + (tgt.ep.rect.x - maxSrcRight) * 0.52;
      const endPt = { x: tgt.ep.rect.x, y: tgt.ep.rect.y + tgt.ep.rect.h / 2 };
      const legs = [];
      let allClean = true;
      for (const s of srcs) {
        const sy = s.rect.y + s.rect.h / 2;
        const startPt = { x: s.rect.x + s.rect.w, y: sy };
        const pts = simplifyOrthogonal([startPt, { x: railX, y: sy }, { x: railX, y: endPt.y }, endPt]);
        const ignore = new Set([s.id, tgt.ep.id]);
        for (let i = 0;i < pts.length - 1; i++) {
          if (segmentBlocked(pts[i], pts[i + 1], obstacles, 4, ignore)) {
            allClean = false;
            break;
          }
        }
        legs.push({ pts, src: s });
      }
      if (allClean) {
        busOccupiedSides.add(`${tgt.ep.id}:west`);
        legs.forEach(({ pts, src }, idx) => {
          busOccupiedSides.add(`${src.id}:east`);
          const legId = `${bus.id}-leg-${idx}`;
          trackIndex.addPath(pts, legId, bus.id);
          const legTone = tgt.spec.tone ?? busTone;
          const label = idx === 0 && bus.trunk_label ? { text: bus.trunk_label, tone: busTone, pts } : undefined;
          out.push({
            id: legId,
            from: src.id,
            to: tgt.ep.id,
            kind: "flow",
            tone: legTone,
            style: legTone === "negative" ? "dashed" : "solid",
            points: pts,
            svgPath: pointsToRoundedSvgPath(pts, 8),
            label,
            busId: bus.id
          });
        });
        return;
      }
    }
  }
  let trunkLabelPlaced = false;
  let legIdx = 0;
  for (const src of srcs) {
    for (const t of tgts) {
      const legId = `${bus.id}-leg-${legIdx++}`;
      const legTone = t.spec.tone ?? (bus.kind === "collector" ? busTone : t.ep.tone ?? busTone);
      const { fromSide, toSide } = bus.kind === "outcome-bar" ? { fromSide: "south", toSide: "north" } : pickSides(src, t.ep, { kind: "flow", tone: legTone }, busOccupiedSides, pickCtx);
      busOccupiedSides.add(`${src.id}:${fromSide}`);
      busOccupiedSides.add(`${t.ep.id}:${toSide}`);
      const startPort = getPortPoint(src, fromSide, 0.5);
      const endPort = getPortPoint(t.ep, toSide, 0.5);
      const startStub = safeStub(startPort, fromSide, obstacles, src.isZone ? "__none__" : src.id, src.isZone);
      const endStub = safeStub(endPort, toSide, obstacles, t.ep.isZone ? "__none__" : t.ep.id, t.ep.isZone);
      const pts = routeOrthogonalAStar(startPort, startStub, endStub, endPort, fromSide, toSide, baseXs, baseYs, obstacles, visibleZones, trackIndex, legId, src.isZone ? "__none__" : src.id, t.ep.isZone ? "__none__" : t.ep.id, bus.id);
      trackIndex.addPath(pts, legId, bus.id);
      let label;
      if (!trunkLabelPlaced && bus.trunk_label) {
        label = { text: bus.trunk_label, tone: busTone, pts };
        trunkLabelPlaced = true;
      } else if (t.spec.label) {
        label = { text: t.spec.label, tone: legTone, pts };
      }
      out.push({
        id: legId,
        from: src.id,
        to: t.ep.id,
        kind: bus.kind === "collector" ? "return" : "flow",
        tone: legTone,
        style: legTone === "negative" ? "dashed" : "solid",
        points: pts,
        svgPath: pointsToRoundedSvgPath(pts, 10),
        label,
        busId: bus.id
      });
    }
  }
}
function reportScene(scene) {
  let wiresThroughNodes = 0;
  let overlappingSegments = 0;
  let microJogs = 0;
  let zoneBorderGrazes = 0;
  let bends = 0;
  let crossings = 0;
  const visibleZones = scene.zones.filter((z) => z.zone.border !== "none");
  const segments = [];
  for (const edge of scene.edges) {
    const pts = edge.points;
    if (pts.length > 2)
      bends += pts.length - 2;
    microJogs += countMicroJogs(pts);
    for (let i = 0;i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      segments.push({ edgeId: edge.id, busId: edge.busId, from: edge.from, to: edge.to, a, b });
      zoneBorderGrazes += zoneBorderGrazeCount(a, b, visibleZones, 15);
      for (const n of scene.nodes) {
        const inset = n.id === edge.from || n.id === edge.to ? -1.5 : -0.5;
        if (segmentIntersectsRect(a, b, n.rect, inset)) {
          wiresThroughNodes++;
        }
      }
    }
  }
  for (let i = 0;i < segments.length; i++) {
    const s1 = segments[i];
    const s1H = Math.abs(s1.a.y - s1.b.y) < 0.5;
    const s1V = Math.abs(s1.a.x - s1.b.x) < 0.5;
    for (let j = i + 1;j < segments.length; j++) {
      const s2 = segments[j];
      if (s1.edgeId === s2.edgeId)
        continue;
      if (s1.from === s2.from && s1.to === s2.to)
        continue;
      const s2H = Math.abs(s2.a.y - s2.b.y) < 0.5;
      const s2V = Math.abs(s2.a.x - s2.b.x) < 0.5;
      const sharedBus = !!(s1.busId && s1.busId === s2.busId);
      if (s1H && s2H && !sharedBus) {
        if (Math.abs(s1.a.y - s2.a.y) < 4) {
          const overlap = Math.min(Math.max(s1.a.x, s1.b.x), Math.max(s2.a.x, s2.b.x)) - Math.max(Math.min(s1.a.x, s1.b.x), Math.min(s2.a.x, s2.b.x));
          if (overlap > 4)
            overlappingSegments++;
        }
      } else if (s1V && s2V && !sharedBus) {
        if (Math.abs(s1.a.x - s2.a.x) < 4) {
          const overlap = Math.min(Math.max(s1.a.y, s1.b.y), Math.max(s2.a.y, s2.b.y)) - Math.max(Math.min(s1.a.y, s1.b.y), Math.min(s2.a.y, s2.b.y));
          if (overlap > 4)
            overlappingSegments++;
        }
      } else if (s1H && s2V) {
        const y = s1.a.y;
        const x = s2.a.x;
        const minX = Math.min(s1.a.x, s1.b.x);
        const maxX = Math.max(s1.a.x, s1.b.x);
        const minY = Math.min(s2.a.y, s2.b.y);
        const maxY = Math.max(s2.a.y, s2.b.y);
        if (x > minX + 1 && x < maxX - 1 && y > minY + 1 && y < maxY - 1)
          crossings++;
      } else if (s1V && s2H) {
        const x = s1.a.x;
        const y = s2.a.y;
        const minY = Math.min(s1.a.y, s1.b.y);
        const maxY = Math.max(s1.a.y, s1.b.y);
        const minX = Math.min(s2.a.x, s2.b.x);
        const maxX = Math.max(s2.a.x, s2.b.x);
        if (x > minX + 1 && x < maxX - 1 && y > minY + 1 && y < maxY - 1)
          crossings++;
      }
    }
  }
  let centerErrorPx = 0;
  if (scene.centerOrigin) {
    const vp = { width: 1440, height: 900, topInset: 44, bottomInset: 0 };
    const cam = computeCameraFit(scene, vp, scene.sizeClass);
    const sx = scene.centerOrigin.x * cam.scale + cam.tx;
    const sy = scene.centerOrigin.y * cam.scale + cam.ty;
    const targetX = vp.width / 2;
    const targetY = vp.topInset + (vp.height - vp.topInset - vp.bottomInset) / 2;
    centerErrorPx = Math.hypot(sx - targetX, sy - targetY);
  }
  return {
    width: Math.round(scene.bounds.width),
    height: Math.round(scene.bounds.height),
    nodeCount: scene.nodes.length,
    edgeCount: scene.edges.length,
    crossings,
    wiresThroughNodes,
    overlappingSegments,
    microJogs,
    zoneBorderGrazes,
    bends,
    centerErrorPx: Number(centerErrorPx.toFixed(4))
  };
}

// src/core/layout.ts
function composeCatalog(docs) {
  const map = new Map;
  const order = [];
  const entityIndex = new Map;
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
  const resolveTarget = (target, fallbackDocId) => {
    const [rawDocPart, hashPart] = target.split("#");
    const docPart = rawDocPart.trim();
    if (map.has(docPart)) {
      const doc = map.get(docPart);
      if (hashPart && doc.views[hashPart]) {
        return { docId: doc.id, viewId: hashPart };
      }
      if (hashPart) {
        for (const [vId, v] of Object.entries(doc.views)) {
          if (v.nodes.some((n) => n.id === hashPart)) {
            return { docId: doc.id, viewId: vId, focusNodeId: hashPart };
          }
        }
      }
      return { docId: doc.id, viewId: doc.root_view };
    }
    if (fallbackDocId && map.has(fallbackDocId)) {
      const curDoc = map.get(fallbackDocId);
      if (curDoc.views[docPart]) {
        return { docId: curDoc.id, viewId: docPart, focusNodeId: hashPart };
      }
    }
    const normalized = docPart.replace(/\//g, "-");
    for (const doc of map.values()) {
      if (doc.id === normalized || doc.id.includes(normalized)) {
        return { docId: doc.id, viewId: doc.root_view, focusNodeId: hashPart };
      }
    }
    return null;
  };
  return { docs: map, order, entityIndex, resolveTarget };
}
function layoutView(view, opts) {
  const showIntersections = opts.showIntersections !== false;
  let zones = [];
  let nodes = [];
  let guards = [];
  let strips = [];
  let globalStrips = [];
  let centerOrigin = null;
  let intersectionBindings = [];
  if (view.layout === "hub") {
    const res = buildHubLayout(view, opts.sizeClass, showIntersections);
    nodes = res.nodes;
    centerOrigin = res.centerOrigin;
    intersectionBindings = res.intersectionBindings;
    globalStrips = (view.strips ?? []).filter((s) => !s.zone_id);
  } else if (view.layout === "tiers") {
    const res = buildTiersLayout(view, opts.sizeClass);
    zones = res.zones;
    nodes = res.nodes;
    globalStrips = res.globalStrips;
  } else if (view.layout === "topology") {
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
    intersectionBindings
  });
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const includeRect = (r) => {
    if (r.x < minX)
      minX = r.x;
    if (r.y < minY)
      minY = r.y;
    if (r.x + r.w > maxX)
      maxX = r.x + r.w;
    if (r.y + r.h > maxY)
      maxY = r.y + r.h;
  };
  const includePt = (p) => {
    if (p.x < minX)
      minX = p.x;
    if (p.y < minY)
      minY = p.y;
    if (p.x > maxX)
      maxX = p.x;
    if (p.y > maxY)
      maxY = p.y;
  };
  for (const z of zones)
    includeRect(z.rect);
  for (const n of nodes)
    includeRect(n.rect);
  for (const g of guards)
    includeRect(g.rect);
  for (const s of strips)
    includeRect(s.rect);
  for (const e of edges) {
    for (const p of e.points)
      includePt(p);
    if (e.label) {
      includeRect({
        x: e.label.x - e.label.w / 2,
        y: e.label.y - e.label.h / 2,
        w: e.label.w,
        h: e.label.h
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
      height: maxY - minY
    },
    centerOrigin,
    zones,
    nodes,
    guards,
    strips,
    edges,
    globalStrips
  };
}
function computeTraceHighlight(view, targetNodeId, direction = "backward") {
  const nodeIds = new Set([targetNodeId]);
  const edgeIds = new Set;
  const nodesByZone = new Map;
  for (const n of view.nodes) {
    if (n.zone_id) {
      const list = nodesByZone.get(n.zone_id) ?? [];
      list.push(n.id);
      nodesByZone.set(n.zone_id, list);
    }
  }
  const expandEndpoint = (id) => nodesByZone.get(id) ?? [id];
  const links = [];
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
  const walk = (mode) => {
    const queue = [targetNodeId];
    const seen = new Set([targetNodeId]);
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const link of links) {
        if (mode === "backward" && link.to === cur) {
          edgeIds.add(link.edgeId);
          nodeIds.add(link.from);
          if (!seen.has(link.from)) {
            seen.add(link.from);
            queue.push(link.from);
          }
        } else if (mode === "forward" && link.from === cur) {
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
  if (direction === "backward" || direction === "both")
    walk("backward");
  if (direction === "forward" || direction === "both")
    walk("forward");
  return { nodeIds, edgeIds };
}
// src/dom/export-html.ts
function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function safeJsonForScript(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
function renderStandaloneHtml(doc, opts) {
  const theme = opts?.theme ?? "light";
  const title = escapeHtml(doc.title);
  const css = opts?.cssText ?? "";
  const script = (opts?.embedScript ?? "").replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${title}</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: ${theme === "dark" ? "#0b1120" : "#ffffff"}; }
    #wv-app { width: 100%; height: 100%; }
    ${css}
  </style>
</head>
<body>
  <div id="wv-app"></div>
  <script id="wv-data" type="application/json">${safeJsonForScript(doc)}</script>
  <script>${script}</script>
  <script>
    (function () {
      var raw = document.getElementById('wv-data');
      var el = document.getElementById('wv-app');
      if (!raw || !el || !window.WorkflowViewer) return;
      var doc = JSON.parse(raw.textContent || '{}');
      window.WorkflowViewer.mountWorkflowViewer(el, {
        document: doc,
        theme: ${JSON.stringify(theme)},
        interaction: 'full'
      });
    })();
  </script>
</body>
</html>`;
}
// src/dom/dot-grid.ts
function createDotGrid() {
  const wrap = document.createElement("div");
  wrap.className = "wv-dot-grid";
  wrap.setAttribute("aria-hidden", "true");
  const layer = (color) => {
    const el = document.createElement("div");
    el.className = "wv-dot-layer";
    el.style.backgroundImage = `radial-gradient(circle, var(${color}) 0.85px, transparent 1.08px)`;
    wrap.appendChild(el);
    return el;
  };
  const minor = layer("--wv-dot-color");
  const major = layer("--wv-dot-major");
  const update = ({ scale, tx, ty }) => {
    const step = 16 * Math.max(0.1, scale);
    const paint = (el, pitch, alpha) => {
      el.style.backgroundSize = `${pitch}px ${pitch}px`;
      el.style.backgroundPosition = `${tx % pitch - pitch / 2}px ${ty % pitch - pitch / 2}px`;
      el.style.opacity = alpha.toFixed(3);
    };
    const fade = Math.max(0, Math.min(1, (step - 6) / 7));
    paint(minor, step, fade * Math.min(1, 28 / step));
    paint(major, step * 4, 1 - fade);
  };
  return { el: wrap, update };
}

// src/dom/gestures.ts
function attachGestures(opts) {
  const { viewport, stage } = opts;
  let guardedActive = opts.mode === "full";
  let settleTimer = null;
  const markGesturing = () => {
    stage.setAttribute("data-gesturing", "true");
    if (settleTimer !== null)
      window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      stage.removeAttribute("data-gesturing");
      settleTimer = null;
    }, 120);
  };
  const syncGuardedAttr = () => {
    if (opts.mode === "guarded") {
      viewport.setAttribute("data-guarded", "true");
      viewport.setAttribute("data-active", guardedActive ? "true" : "false");
    } else {
      viewport.removeAttribute("data-guarded");
      viewport.removeAttribute("data-active");
    }
  };
  syncGuardedAttr();
  const isInteractive = () => opts.mode === "full" || opts.mode === "guarded" && guardedActive;
  const onWheel = (e) => {
    if (opts.mode === "static")
      return;
    if (opts.mode === "guarded" && !guardedActive && !e.ctrlKey && !e.metaKey) {
      return;
    }
    e.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    let dy = e.deltaY;
    if (e.deltaMode === 1)
      dy *= 16;
    else if (e.deltaMode === 2)
      dy *= 400;
    const next = zoomAboutPoint(opts.getCamera(), pt, dy, opts.getBounds());
    markGesturing();
    opts.onCameraChange(next);
  };
  const activePointers = new Map;
  let dragStart = null;
  let pinchStart = null;
  let longPressTimer = null;
  let longPressNodeId = null;
  const clearLongPress = () => {
    if (longPressTimer !== null) {
      window.clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    longPressNodeId = null;
  };
  const onPointerDown = (e) => {
    if (opts.mode === "static")
      return;
    if (e.pointerType === "mouse" && e.button !== 0)
      return;
    const target = e.target;
    if (target?.closest(".wv-inspector, .wv-example-bar, .wv-guard-badge"))
      return;
    const nodeEl = target?.closest("[data-wv-node]");
    if (nodeEl && opts.onLongPress) {
      const nId = nodeEl.getAttribute("data-wv-node");
      if (nId) {
        longPressNodeId = nId;
        longPressTimer = window.setTimeout(() => {
          if (longPressNodeId)
            opts.onLongPress?.(longPressNodeId);
          longPressTimer = null;
        }, 520);
      }
    }
    if (opts.mode === "guarded" && !guardedActive) {
      if (e.pointerType === "mouse") {
        guardedActive = true;
        syncGuardedAttr();
      } else if (activePointers.size === 0) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        return;
      }
    }
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      clearLongPress();
      guardedActive = true;
      syncGuardedAttr();
      const [p1, p2] = Array.from(activePointers.values());
      const rect = viewport.getBoundingClientRect();
      pinchStart = {
        dist: Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        midX: (p1.x + p2.x) / 2 - rect.left,
        midY: (p1.y + p2.y) / 2 - rect.top,
        cam: { ...opts.getCamera() }
      };
      dragStart = null;
      return;
    }
    if (activePointers.size === 1 && isInteractive()) {
      const cam = opts.getCamera();
      dragStart = { x: e.clientX, y: e.clientY, tx: cam.tx, ty: cam.ty, moved: false };
    }
  };
  const onPointerMove = (e) => {
    if (!activePointers.has(e.pointerId))
      return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2 && pinchStart) {
      e.preventDefault();
      const [p1, p2] = Array.from(activePointers.values());
      const rect = viewport.getBoundingClientRect();
      const dist = Math.max(10, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const midX = (p1.x + p2.x) / 2 - rect.left;
      const midY = (p1.y + p2.y) / 2 - rect.top;
      const scaleFactor = dist / pinchStart.dist;
      const nextScale = clampScale(pinchStart.cam.scale * scaleFactor, opts.getBounds());
      const ratio = nextScale / pinchStart.cam.scale;
      const tx = midX - (pinchStart.midX - pinchStart.cam.tx) * ratio;
      const ty = midY - (pinchStart.midY - pinchStart.cam.ty) * ratio;
      markGesturing();
      opts.onCameraChange({ tx, ty, scale: nextScale });
      return;
    }
    if (dragStart && activePointers.size === 1 && isInteractive()) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (!dragStart.moved && Math.hypot(dx, dy) < 4)
        return;
      if (!dragStart.moved) {
        dragStart.moved = true;
        clearLongPress();
        viewport.setAttribute("data-dragging", "true");
        try {
          viewport.setPointerCapture(e.pointerId);
        } catch {}
      }
      e.preventDefault();
      markGesturing();
      opts.onCameraChange({
        tx: dragStart.tx + dx,
        ty: dragStart.ty + dy,
        scale: opts.getCamera().scale
      });
    }
  };
  const onPointerUp = (e) => {
    clearLongPress();
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2)
      pinchStart = null;
    if (dragStart) {
      const wasDrag = dragStart.moved;
      dragStart = null;
      viewport.removeAttribute("data-dragging");
      if (wasDrag) {
        const suppress = (ce) => {
          ce.stopPropagation();
          ce.preventDefault();
        };
        viewport.addEventListener("click", suppress, { capture: true, once: true });
        window.setTimeout(() => viewport.removeEventListener("click", suppress, { capture: true }), 40);
      }
    }
  };
  const onDoubleClick = (e) => {
    if (opts.mode === "static")
      return;
    const target = e.target;
    if (target?.closest("[data-wv-node], .wv-inspector, .wv-example-bar, button"))
      return;
    opts.onFit();
  };
  const onGestureStart = (e) => {
    if (opts.mode !== "static")
      e.preventDefault();
  };
  const onDocPointerDown = (e) => {
    if (opts.mode === "guarded" && guardedActive) {
      if (!viewport.contains(e.target)) {
        guardedActive = false;
        syncGuardedAttr();
      }
    }
  };
  const onKeyDown = (e) => {
    if (opts.mode === "static")
      return;
    const active = document.activeElement;
    if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA"))
      return;
    if (e.key === "Escape") {
      if (opts.mode === "guarded" && guardedActive && !opts.getSelectedId()) {
        guardedActive = false;
        syncGuardedAttr();
        return;
      }
      opts.onEscape();
      return;
    }
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const next = zoomAboutPoint(opts.getCamera(), { x: rect.width / 2, y: rect.height / 2 }, -120, opts.getBounds());
      opts.onCameraChange(next);
      return;
    }
    if (e.key === "-") {
      e.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const next = zoomAboutPoint(opts.getCamera(), { x: rect.width / 2, y: rect.height / 2 }, 120, opts.getBounds());
      opts.onCameraChange(next);
      return;
    }
    if (e.key === "0") {
      e.preventDefault();
      opts.onFit();
      return;
    }
    if (e.key === "i" || e.key === "I") {
      opts.onToggleIntersections();
      return;
    }
    if (e.key === "t" || e.key === "T") {
      opts.onToggleTrace();
      return;
    }
    if (e.key === "Enter") {
      const sel = opts.getSelectedId();
      if (sel) {
        e.preventDefault();
        opts.onActivateNode(sel);
      }
      return;
    }
    if (["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)) {
      const scene = opts.getScene();
      if (!scene || scene.nodes.length === 0)
        return;
      e.preventDefault();
      const curId = opts.getSelectedId();
      if (!curId) {
        opts.onSelect(scene.nodes[0].id);
        return;
      }
      const cur = scene.nodes.find((n) => n.id === curId);
      if (!cur)
        return;
      const dirX = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      const dirY = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      const connectedIds = new Set;
      for (const edge of scene.edges) {
        if (edge.from === cur.id)
          connectedIds.add(edge.to);
        if (edge.to === cur.id)
          connectedIds.add(edge.from);
      }
      const pickBest = (candidates) => {
        let bestId = null;
        let bestScore = Infinity;
        for (const cand of candidates) {
          if (cand.id === cur.id)
            continue;
          const dx = cand.cx - cur.cx;
          const dy = cand.cy - cur.cy;
          const dot = dx * dirX + dy * dirY;
          if (dot <= 8)
            continue;
          const perp = Math.abs(dx * dirY - dy * dirX);
          const score = dot + perp * 2.2;
          if (score < bestScore) {
            bestScore = score;
            bestId = cand.id;
          }
        }
        return bestId;
      };
      const connectedNodes = scene.nodes.filter((n) => connectedIds.has(n.id));
      const nextId = pickBest(connectedNodes) ?? pickBest(scene.nodes);
      if (nextId)
        opts.onSelect(nextId);
    }
  };
  viewport.addEventListener("wheel", onWheel, { passive: false });
  viewport.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove, { passive: false });
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  viewport.addEventListener("dblclick", onDoubleClick);
  viewport.addEventListener("gesturestart", onGestureStart);
  viewport.addEventListener("keydown", onKeyDown);
  document.addEventListener("pointerdown", onDocPointerDown);
  return {
    setGuardedActive(active) {
      guardedActive = active;
      syncGuardedAttr();
    },
    isGuardedActive() {
      return guardedActive;
    },
    destroy() {
      clearLongPress();
      if (settleTimer !== null)
        window.clearTimeout(settleTimer);
      viewport.removeEventListener("wheel", onWheel);
      viewport.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      viewport.removeEventListener("dblclick", onDoubleClick);
      viewport.removeEventListener("gesturestart", onGestureStart);
      viewport.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onDocPointerDown);
    }
  };
}

// src/dom/painter.ts
var SVG_NS = "http://www.w3.org/2000/svg";
var WIRE_COLORS = {
  normal: "var(--wv-wire)",
  exception: "var(--wv-exception-wire)",
  highlighted: "var(--wv-tone-internal)",
  blocked: "var(--wv-tone-negative)",
  active: "var(--wv-wire-active)"
};
function eyebrow(node) {
  if (node.standby)
    return "STANDBY";
  if (isHandoff(node))
    return "HANDOFF";
  if (node.kind === "group")
    return "SUBSYSTEM";
  if (node.kind === "unit")
    return "WORKER";
  return node.kind.toUpperCase();
}
function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}
function icon(d) {
  const svg = svgEl("svg", {
    viewBox: "0 0 16 16",
    width: 15,
    height: 15,
    "aria-hidden": "true",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.25,
    "stroke-linecap": "round",
    "stroke-linejoin": "round"
  });
  svg.appendChild(svgEl("path", { d }));
  return svg;
}
function zoneReflection(id) {
  const gradient = svgEl("linearGradient", { id, x2: 1, y2: 1 });
  const stops = [[0, 0.78], [0.21, 0.12], [0.35, 0.68], [0.365, 0.08], [0.68, 0], [1, 0.32]];
  for (const [offset, opacity] of stops) {
    gradient.appendChild(svgEl("stop", {
      offset,
      "stop-color": "var(--wv-zone-reflection)",
      "stop-opacity": opacity
    }));
  }
  return gradient;
}
function paintWorld(params) {
  const {
    scene,
    svgLayer,
    nodesLayer,
    pillsLayer,
    markerPrefix,
    live,
    selectedNodeId,
    highlightedNodeIds,
    highlightedEdgeIds,
    getNodeAttributes,
    renderNodeVisual,
    onNodeClick,
    onStripClick,
    visualCleanups
  } = params;
  for (const fn of visualCleanups) {
    try {
      fn();
    } catch {}
  }
  visualCleanups.length = 0;
  svgLayer.textContent = "";
  nodesLayer.textContent = "";
  pillsLayer.textContent = "";
  const hasFilter = highlightedNodeIds !== null && highlightedNodeIds.size > 0;
  const defs = svgEl("defs");
  const arrows = new Map;
  function arrowFor(state, hue) {
    const key = hue ?? state;
    const existing = arrows.get(key);
    if (existing)
      return existing;
    const id = `${markerPrefix}-arr-${arrows.size}`;
    const marker = svgEl("marker", {
      id,
      viewBox: "0 0 10 10",
      refX: 9.5,
      refY: 5,
      markerWidth: 5.5,
      markerHeight: 5.5,
      orient: "auto-start-reverse"
    });
    if (hue)
      marker.setAttribute("data-hue", hue);
    const path = svgEl("path", { d: "M 0 1.2 L 9.5 5 L 0 8.8 z", fill: WIRE_COLORS[state] });
    marker.appendChild(path);
    defs.appendChild(marker);
    const ref = `url(#${id})`;
    arrows.set(key, ref);
    return ref;
  }
  svgLayer.appendChild(defs);
  const palettes = new Map;
  const zonesGroup = svgEl("g", { "data-wv-layer": "zones" });
  let sheen;
  for (const pz of scene.zones) {
    const { x, y, w, h } = pz.rect;
    const isBoundary = pz.zone.kind === "boundary";
    const isFocal = pz.zone.surface === "focal";
    const sidecar = !isBoundary && !isFocal && pz.zone.placement === "beside";
    const hue = pz.zone.hue ?? (isFocal ? "sapphire" : undefined);
    const attrs = {};
    if (isFocal)
      attrs["data-surface"] = "focal";
    if (hue) {
      attrs["data-hue"] = hue;
      palettes.set(pz.id, attrs);
    }
    const group = svgEl("g", { "data-wv-zone": pz.id, ...attrs });
    zonesGroup.appendChild(group);
    const border = pz.zone.border ?? (isBoundary ? "dashed" : "solid");
    const surface = isBoundary ? "boundary" : "zone";
    const stroke = hue ? "var(--wv-hue-line)" : `var(--wv-${surface}-border)`;
    if (border !== "none" || hue) {
      const rect = svgEl("rect", {
        ...attrs,
        x,
        y,
        width: w,
        height: h,
        rx: 7,
        fill: hue ? "var(--wv-hue-bed)" : `var(--wv-surface-${surface})`,
        stroke: border === "none" ? "none" : stroke,
        "stroke-width": isFocal || isBoundary ? 1.25 : 1
      });
      if (border === "dashed")
        rect.setAttribute("stroke-dasharray", "5 4");
      group.appendChild(rect);
      if (!hue) {
        if (!sheen) {
          sheen = zoneReflection(`${markerPrefix}-sheen`);
          defs.appendChild(sheen);
        }
        group.append(svgEl("rect", {
          class: "wv-zone-sheen",
          x: x + 1,
          y: y + 1,
          width: w - 2,
          height: h - 2,
          rx: 6,
          fill: `url(#${sheen.id})`
        }), svgEl("path", {
          class: "wv-zone-rim",
          fill: "none",
          stroke: "var(--wv-zone-rim)",
          "stroke-width": 1,
          d: `M${x + 1.5} ${y + 7.5}a6 6 0 0 1 6-6h${w - 15}a6 6 0 0 1 6 6`
        }));
      }
    }
    const tag = !isFocal && (isBoundary || sidecar);
    const text = pz.zone.label.toUpperCase();
    if (tag) {
      group.appendChild(svgEl("rect", {
        ...attrs,
        x: x + 14,
        y: y + 10,
        width: Math.min(w - 28, zoneHeaderWidth(text) + 18),
        height: 22,
        rx: 5,
        fill: "var(--wv-surface)",
        stroke: hue ? "var(--wv-card-border)" : "var(--wv-zone-border)"
      }));
    }
    const header = svgEl("text", {
      ...attrs,
      class: "wv-zone-header",
      x: isFocal ? x + w / 2 : x + (tag ? 23 : 14),
      y: y + (tag ? 25 : 23),
      "text-anchor": isFocal ? "middle" : "start",
      fill: hue ? "var(--wv-hue-ink)" : sidecar ? "var(--wv-handoff)" : "var(--wv-zone-ink)",
      "font-size": "var(--wv-fs-body)",
      "font-weight": 550,
      "font-family": "var(--wv-font-mono)",
      "letter-spacing": "0.06em"
    });
    header.textContent = text;
    group.appendChild(header);
    if (pz.zone.note) {
      const note = svgEl("text", {
        ...attrs,
        class: "wv-zone-note",
        x: x + w - 14,
        y: y + (tag ? 25 : 23),
        "text-anchor": "end",
        fill: "var(--wv-ink-muted)",
        "font-size": "var(--wv-fs-body)",
        "font-family": "var(--wv-font-sans)"
      });
      note.textContent = pz.zone.note;
      group.appendChild(note);
    }
  }
  svgLayer.appendChild(zonesGroup);
  if (palettes.size) {
    for (const { node, cx, cy } of scene.nodes) {
      const zoneId = node.zone_id ?? scene.zones.find(({ rect }) => cx >= rect.x && cx <= rect.x + rect.w && cy >= rect.y && cy <= rect.y + rect.h)?.id;
      const palette = zoneId && palettes.get(zoneId);
      if (palette)
        palettes.set(node.id, palette);
    }
  }
  const exceptions = new Set(scene.nodes.filter(({ node }) => node.tone === "negative").map(({ id }) => id));
  const buses = new Map;
  for (const edge of scene.edges) {
    if (edge.kind === "fallback" || edge.tone === "negative")
      exceptions.add(edge.to);
    if (edge.busId) {
      const bus = buses.get(edge.busId) ?? { count: 0, next: 0, halos: svgEl("g") };
      bus.count++;
      buses.set(edge.busId, bus);
    }
  }
  const edgesGroup = svgEl("g", { "data-wv-layer": "edges" });
  const balls = svgEl("g", { "data-wv-layer": "balls" });
  for (const [idx, edge] of scene.edges.entries()) {
    const isHighlighted = highlightedEdgeIds !== null ? highlightedEdgeIds.has(edge.id) : hasFilter ? highlightedNodeIds.has(edge.from) && highlightedNodeIds.has(edge.to) : false;
    const isDimmed = hasFilter && !isHighlighted;
    const liveEdge = live?.edges?.[edge.id];
    const exception = exceptions.has(edge.to);
    const state = liveEdge?.blocked ? "blocked" : liveEdge?.active || params.tracing && isHighlighted ? "active" : isHighlighted ? "highlighted" : exception ? "exception" : "normal";
    const from = palettes.get(edge.from);
    const to = palettes.get(edge.to);
    const palette = to?.["data-surface"] ? to : from ?? to;
    const hue = state === "normal" ? palette?.["data-hue"] : undefined;
    const arrow = arrowFor(state, hue);
    const g = svgEl("g", {
      "data-wv-edge": edge.id,
      opacity: isDimmed ? 0.16 : 1
    });
    if (hue)
      g.setAttribute("data-hue", hue);
    const pathId = `${markerPrefix}-wire-${idx}`;
    const href = `#${pathId}`;
    const stroke = WIRE_COLORS[state];
    const glow = state === "active" || state === "highlighted";
    const wire = svgEl("g", {
      stroke,
      "stroke-width": glow ? 2.4 : 1.6,
      opacity: glow ? 1 : 0.64,
      "marker-end": arrow
    });
    wire.appendChild(svgEl("path", {
      id: pathId,
      d: edge.svgPath,
      fill: "none",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "vector-effect": "non-scaling-stroke"
    }));
    if (edge.bidirectional)
      wire.setAttribute("marker-start", arrow);
    if (exception || edge.style === "dashed" || liveEdge?.blocked) {
      wire.setAttribute("stroke-dasharray", "5 4");
    } else if (edge.style === "dotted") {
      wire.setAttribute("stroke-dasharray", "2.5 3.5");
    }
    const bus = edge.busId ? buses.get(edge.busId) : undefined;
    const halo = svgEl("use", { class: "wv-wire-halo", href });
    if (bus) {
      if (!bus.next)
        edgesGroup.appendChild(bus.halos);
      bus.halos.appendChild(halo);
    } else {
      g.appendChild(halo);
    }
    g.appendChild(wire);
    edgesGroup.appendChild(g);
    let phase = (0.17 + idx * 0.382) % 1;
    if (bus) {
      const leg = bus.next++;
      const slot = Math.floor(leg / 2) + leg % 2 * Math.ceil(bus.count / 2);
      phase = (slot + 0.5) / bus.count;
    }
    if (!liveEdge?.blocked) {
      const ball = svgEl("circle", {
        class: "wv-wire-ball",
        "data-wv-ball": edge.id,
        r: 3,
        fill: stroke,
        opacity: isDimmed ? 0.16 : 1
      });
      if (hue)
        ball.setAttribute("data-hue", hue);
      const motion = svgEl("animateMotion", {
        dur: "4s",
        begin: `-${(phase * 4).toFixed(4)}s`,
        repeatCount: "indefinite",
        calcMode: "paced"
      });
      motion.appendChild(svgEl("mpath", { href }));
      ball.appendChild(motion);
      balls.appendChild(ball);
    }
    if (edge.label) {
      const pill = document.createElement("div");
      pill.className = "wv-edge-pill";
      if (hue)
        pill.setAttribute("data-hue", hue);
      pill.setAttribute("data-tone", liveEdge?.blocked ? "negative" : exception ? "exception" : edge.label.tone);
      if (isDimmed)
        pill.setAttribute("data-dimmed", "true");
      pill.style.left = `${edge.label.x.toFixed(1)}px`;
      pill.style.top = `${edge.label.y.toFixed(1)}px`;
      pill.textContent = edge.label.text;
      pillsLayer.appendChild(pill);
    }
  }
  svgLayer.append(edgesGroup, balls);
  if (balls.childElementCount)
    svgLayer.setCurrentTime(svgLayer.getCurrentTime());
  for (const pn of scene.nodes) {
    const n = pn.node;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "wv-node";
    btn.setAttribute("data-wv-node", n.id);
    btn.setAttribute("data-diagram-node", n.id);
    btn.setAttribute("data-kind", n.kind);
    if (n.tone)
      btn.setAttribute("data-tone", n.tone);
    if (n.border)
      btn.setAttribute("data-border", n.border);
    if (n.standby)
      btn.setAttribute("data-standby", "true");
    if (n.notify === "alert")
      btn.setAttribute("data-alert", "true");
    const exception = exceptions.has(n.id);
    const handoff = isHandoff(n);
    if (exception)
      btn.setAttribute("data-fallback", "true");
    if (handoff)
      btn.setAttribute("data-handoff", "true");
    const palette = palettes.get(n.id);
    if (palette) {
      for (const [key, value] of Object.entries(palette))
        btn.setAttribute(key, value);
    }
    if (n.change_mark)
      btn.setAttribute("data-change-mark", n.change_mark.kind);
    if (pn.isPortal)
      btn.setAttribute("data-wv-portal", "true");
    if (selectedNodeId === n.id)
      btn.setAttribute("data-selected", "true");
    if (hasFilter) {
      if (highlightedNodeIds.has(n.id))
        btn.setAttribute("data-highlighted", "true");
      else
        btn.setAttribute("data-dimmed", "true");
    }
    if (getNodeAttributes && !pn.isPortal) {
      const attrs = getNodeAttributes(n);
      for (const [k, v] of Object.entries(attrs)) {
        btn.setAttribute(k, v);
      }
    }
    btn.style.left = `${pn.rect.x}px`;
    btn.style.top = `${pn.rect.y}px`;
    btn.style.width = `${pn.rect.w}px`;
    btn.style.height = `${pn.rect.h}px`;
    const liveNode = live?.nodes?.[n.id];
    if (n.kind === "decision") {
      const diamond = svgEl("svg", {
        class: "wv-diamond",
        viewBox: "0 0 180 114",
        preserveAspectRatio: "none",
        "aria-hidden": "true"
      });
      diamond.appendChild(svgEl("path", {
        d: "M86 3 Q90 0 94 3 L176 53 Q182 57 176 61 L94 111 Q90 114 86 111 L4 61 Q-2 57 4 53Z",
        fill: "var(--wv-tone-decision-bg)",
        stroke: "var(--wv-tone-decision-stroke)",
        "stroke-width": 1.35,
        "vector-effect": "non-scaling-stroke"
      }));
      btn.appendChild(diamond);
    } else {
      const cap = document.createElement("div");
      cap.className = "wv-node-eyebrow";
      cap.textContent = exception ? "EXCEPTION" : eyebrow(n);
      if (scene.view.layout === "hub" && n.drill_to && n.id !== scene.view.center_node_id) {
        cap.title = "Inspect details";
        cap.addEventListener("click", (e) => {
          e.stopPropagation();
          onNodeClick(pn, btn, true);
        });
      }
      btn.appendChild(cap);
    }
    const head = document.createElement("div");
    head.className = "wv-node-head";
    if (n.visual_key && renderNodeVisual) {
      const visEl = document.createElement("div");
      visEl.className = "wv-node-visual";
      const cleanup = renderNodeVisual(n, visEl);
      if (typeof cleanup === "function")
        visualCleanups.push(cleanup);
      head.appendChild(visEl);
    }
    const labelEl = document.createElement("div");
    labelEl.className = "wv-node-label";
    labelEl.textContent = n.label;
    head.appendChild(labelEl);
    if (handoff) {
      const arrow = document.createElement("span");
      arrow.className = "wv-node-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "↗";
      head.appendChild(arrow);
    }
    if (n.schedule) {
      head.classList.add("wv-node-title-row");
      const schedEl = document.createElement("span");
      schedEl.className = "wv-node-schedule";
      schedEl.textContent = n.schedule;
      head.appendChild(schedEl);
    }
    btn.appendChild(head);
    if (n.kind === "ensemble" && n.members?.length) {
      const row = document.createElement("div");
      row.className = "wv-ensemble-row";
      row.textContent = n.members.join(" + ");
      btn.appendChild(row);
    }
    if (liveNode?.status) {
      const dot = document.createElement("span");
      dot.className = "wv-live-dot";
      dot.setAttribute("data-live-status", liveNode.status);
      dot.setAttribute("aria-label", `Status: ${liveNode.status}`);
      btn.appendChild(dot);
    }
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      onNodeClick(pn, btn);
    });
    nodesLayer.appendChild(btn);
  }
  for (const g of scene.guards) {
    const box = document.createElement("div");
    box.className = "wv-guard-box";
    box.setAttribute("role", "button");
    box.setAttribute("tabindex", "0");
    box.style.left = `${g.rect.x}px`;
    box.style.top = `${g.rect.y}px`;
    box.style.width = `${g.rect.w}px`;
    box.style.minHeight = `${g.rect.h}px`;
    const title = document.createElement("div");
    title.className = "wv-guard-title";
    title.textContent = `${g.label} (${g.items.length})`;
    box.appendChild(title);
    const ul = document.createElement("ul");
    ul.className = "wv-guard-list";
    for (const item of g.items) {
      const li = document.createElement("li");
      li.textContent = item;
      ul.appendChild(li);
    }
    box.appendChild(ul);
    const hostPlaced = scene.nodes.find((n) => n.id === g.hostNodeId);
    if (hostPlaced) {
      box.addEventListener("click", (e) => {
        e.stopPropagation();
        onNodeClick(hostPlaced, box);
      });
    }
    nodesLayer.appendChild(box);
  }
  for (const ps of scene.strips) {
    const el = document.createElement("div");
    el.className = "wv-world-strip";
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("data-kind", ps.strip.kind);
    el.setAttribute("data-wv-strip", ps.id);
    el.style.left = `${ps.rect.x}px`;
    el.style.top = `${ps.rect.y}px`;
    el.style.width = `${ps.rect.w}px`;
    el.style.minHeight = `${ps.rect.h}px`;
    const left = document.createElement("div");
    const lbl = document.createElement("div");
    lbl.className = "wv-world-strip-label";
    lbl.textContent = ps.strip.label;
    left.appendChild(lbl);
    if (ps.strip.summary) {
      const sub = document.createElement("div");
      sub.className = "wv-world-strip-sub";
      sub.textContent = ps.strip.summary;
      left.appendChild(sub);
    }
    el.appendChild(left);
    if (ps.strip.cadence) {
      const cad = document.createElement("span");
      cad.className = "wv-world-strip-cadence";
      cad.textContent = ps.strip.cadence;
      el.appendChild(cad);
    }
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      onStripClick(ps.strip);
    });
    nodesLayer.appendChild(el);
  }
}
function renderToolbar(p) {
  const { toolbar, doc, scene, stack } = p;
  toolbar.textContent = "";
  const left = document.createElement("div");
  left.className = "wv-toolbar-left";
  if (p.showBreadcrumbs) {
    const nav = document.createElement("nav");
    nav.className = "wv-breadcrumbs";
    nav.setAttribute("aria-label", "Workflow navigation");
    nav.appendChild(icon("M5 3.5h6a2.25 2.25 0 0 1 0 4.5H4.5a2.25 2.25 0 0 0 0 4.5H13m-2-2 2 2-2 2M5 3.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0"));
    stack.forEach((crumb, idx) => {
      if (idx > 0) {
        const sep = document.createElement("span");
        sep.className = "wv-crumb-sep";
        sep.textContent = "/";
        nav.appendChild(sep);
      }
      if (idx < stack.length - 1) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "wv-crumb-btn";
        btn.textContent = crumb.label;
        btn.addEventListener("click", () => p.onCrumbClick(idx));
        nav.appendChild(btn);
      } else {
        const cur = document.createElement("span");
        cur.className = "wv-crumb-current";
        cur.textContent = crumb.label;
        nav.appendChild(cur);
      }
    });
    left.appendChild(nav);
  }
  if (doc.status || doc.cadence) {
    const meta = document.createElement("div");
    meta.className = "wv-doc-meta";
    if (doc.status) {
      const pill = document.createElement("span");
      pill.className = "wv-status-pill";
      pill.setAttribute("data-state", doc.status.state);
      const dot = document.createElement("span");
      dot.className = "wv-status-dot";
      pill.appendChild(dot);
      pill.appendChild(document.createTextNode(doc.status.label));
      meta.appendChild(pill);
    }
    if (doc.cadence) {
      const cad = document.createElement("span");
      cad.className = "wv-cadence-text";
      cad.textContent = doc.cadence;
      meta.appendChild(cad);
    }
    left.appendChild(meta);
  }
  if (doc.tabs && doc.tabs.length > 1) {
    const tabs = document.createElement("div");
    tabs.className = "wv-tabs";
    tabs.setAttribute("role", "tablist");
    for (const tab of doc.tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wv-tab-btn";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", tab.view_id === scene.view.id ? "true" : "false");
      btn.textContent = tab.label;
      btn.addEventListener("click", () => p.onTabClick(tab.view_id));
      tabs.appendChild(btn);
    }
    left.appendChild(tabs);
  }
  const right = document.createElement("div");
  right.className = "wv-toolbar-right";
  const zoomGroup = document.createElement("div");
  zoomGroup.className = "wv-btn-group";
  const zOut = document.createElement("button");
  zOut.type = "button";
  zOut.className = "wv-btn";
  zOut.setAttribute("aria-label", "Zoom out");
  zOut.appendChild(icon("M2.5 8h11"));
  zOut.addEventListener("click", p.onZoomOut);
  const zRead = document.createElement("button");
  zRead.type = "button";
  zRead.className = "wv-btn wv-zoom-readout";
  zRead.setAttribute("data-wv-zoom-readout", "");
  zRead.setAttribute("aria-label", "Reset zoom to fit");
  zRead.textContent = `${Math.round(p.camera.scale * 100)}%`;
  zRead.addEventListener("click", p.onFit);
  const zIn = document.createElement("button");
  zIn.type = "button";
  zIn.className = "wv-btn";
  zIn.setAttribute("aria-label", "Zoom in");
  zIn.appendChild(icon("M2.5 8h11M8 2.5v11"));
  zIn.addEventListener("click", p.onZoomIn);
  const fitBtn = document.createElement("button");
  fitBtn.type = "button";
  fitBtn.className = "wv-btn";
  fitBtn.setAttribute("aria-label", "Fit");
  fitBtn.title = "Fit to canvas";
  fitBtn.appendChild(icon("M2.5 6V2.5H6m4 0h3.5V6m0 4v3.5H10m-4 0H2.5V10"));
  fitBtn.addEventListener("click", p.onFit);
  zoomGroup.appendChild(zOut);
  zoomGroup.appendChild(zRead);
  zoomGroup.appendChild(zIn);
  right.append(zoomGroup, fitBtn);
  const setToolLabel = (button, label, path) => {
    if (scene.sizeClass === "compact") {
      button.setAttribute("aria-label", label);
      button.title = label;
      button.appendChild(icon(path));
    } else {
      button.textContent = label;
    }
  };
  if (scene.view.intersections && scene.view.intersections.length > 0) {
    const ixBtn = document.createElement("button");
    ixBtn.type = "button";
    ixBtn.className = "wv-btn";
    ixBtn.setAttribute("aria-pressed", p.showIntersections ? "true" : "false");
    ixBtn.textContent = "Intersections";
    ixBtn.addEventListener("click", p.onToggleIntersections);
    right.appendChild(ixBtn);
  }
  if (scene.view.layout === "flow") {
    const trBtn = document.createElement("button");
    trBtn.type = "button";
    trBtn.className = "wv-btn";
    trBtn.setAttribute("aria-pressed", p.traceActive ? "true" : "false");
    trBtn.textContent = "Trace";
    trBtn.addEventListener("click", p.onToggleTrace);
    right.appendChild(trBtn);
  }
  if (scene.view.examples && scene.view.examples.length > 0) {
    const exBtn = document.createElement("button");
    exBtn.type = "button";
    exBtn.className = "wv-btn";
    exBtn.setAttribute("data-wv-example-btn", "");
    exBtn.setAttribute("aria-pressed", p.activeExampleId ? "true" : "false");
    setToolLabel(exBtn, p.activeExampleId ? "Stop example" : "Show example", p.activeExampleId ? "M3 3h10v10H3Z" : "M4 2.5 13 8l-9 5.5Z");
    exBtn.addEventListener("click", () => {
      if (p.activeExampleId)
        p.onPlayExample(null);
      else
        p.onPlayExample(scene.view.examples[0].id);
    });
    right.appendChild(exBtn);
  }
  if (p.hasSplitPanel) {
    const panBtn = document.createElement("button");
    panBtn.type = "button";
    panBtn.className = "wv-btn";
    setToolLabel(panBtn, p.panelExpanded ? "Expand canvas" : "Show panel", p.panelExpanded ? "M2 7V2h5m2 12h5V9M2 2l4 4m8 8-4-4" : "M2 2h12v12H2ZM2 9h12");
    panBtn.addEventListener("click", p.onTogglePanel);
    right.appendChild(panBtn);
  }
  const printBtn = document.createElement("button");
  printBtn.type = "button";
  printBtn.className = "wv-btn";
  setToolLabel(printBtn, "Print", "M4 5V2h8v3M4 11H1.5V5h13v6H12M4 9h8v5H4ZM12 7h.25");
  printBtn.addEventListener("click", p.onPrint);
  right.appendChild(printBtn);
  toolbar.appendChild(left);
  toolbar.appendChild(right);
}
function renderBottomRail(params) {
  const { container, scene, showLegend, activeSafetyItemId, onSafetyItemClick } = params;
  const offsets = new Map(Array.from(container.querySelectorAll("[data-wv-safety-rail]"), (el) => [el.getAttribute("data-wv-safety-rail"), el.scrollLeft]));
  container.textContent = "";
  const safetyStrips = scene.globalStrips.filter((s) => s.kind === "safety");
  const noticeStrips = scene.globalStrips.filter((s) => s.kind === "notice");
  const controlStrips = scene.globalStrips.filter((s) => s.kind === "control");
  for (const st of controlStrips) {
    const bar = document.createElement("div");
    bar.className = "wv-notice-footer";
    const lbl = document.createElement("strong");
    lbl.textContent = st.label;
    bar.appendChild(lbl);
    if (st.cadence) {
      const cad = document.createElement("span");
      cad.className = "wv-cadence-text";
      cad.textContent = st.cadence;
      bar.appendChild(cad);
    }
    container.appendChild(bar);
  }
  for (const st of safetyStrips) {
    const rail = document.createElement("div");
    rail.className = "wv-safety-rail";
    rail.setAttribute("data-wv-safety-rail", st.id);
    const title = document.createElement("span");
    title.className = "wv-safety-title";
    title.append(icon("M8 1.5 13.5 4v4c0 3-2.5 5-5.5 6.5C5 13 2.5 11 2.5 8V4L8 1.5ZM5.5 8l1.75 1.75L10.5 6.5"), st.label);
    rail.appendChild(title);
    for (const item of st.items ?? []) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "wv-safety-chip";
      chip.setAttribute("data-wv-safety-item", item.id);
      chip.setAttribute("aria-pressed", activeSafetyItemId === item.id ? "true" : "false");
      chip.textContent = item.label;
      chip.addEventListener("click", () => onSafetyItemClick(st, item));
      rail.appendChild(chip);
    }
    container.appendChild(rail);
    if (offsets.has(st.id))
      rail.scrollLeft = offsets.get(st.id);
  }
  const hasTrigger = scene.nodes.some((n) => n.node.kind === "trigger");
  const hasBoundary = scene.zones.some((z) => z.zone.kind === "boundary");
  const hasDecision = scene.nodes.some((n) => n.node.kind === "decision");
  const hasHandoff = scene.nodes.some((n) => isHandoff(n.node));
  const hasRoutine = scene.nodes.some((n) => n.node.kind === "routine" || !!n.node.schedule);
  const hasInternal = scene.nodes.some((n) => n.node.kind === "step");
  if (showLegend || noticeStrips.length > 0) {
    const foot = document.createElement("div");
    foot.className = "wv-notice-footer";
    if (showLegend) {
      const leg = document.createElement("div");
      leg.className = "wv-legend";
      const addItem = (kind, label) => {
        const it = document.createElement("span");
        it.className = "wv-legend-item";
        const sw = document.createElement("span");
        sw.className = "wv-legend-swatch";
        sw.setAttribute("data-kind", kind);
        it.appendChild(sw);
        it.appendChild(document.createTextNode(label));
        leg.appendChild(it);
      };
      if (hasTrigger)
        addItem("trigger", "Trigger");
      if (hasInternal)
        addItem("internal", "Primary Step");
      if (hasBoundary)
        addItem("external", "External Boundary");
      if (hasHandoff)
        addItem("portal", "Handoff");
      if (hasDecision)
        addItem("decision", "Decision Gate");
      if (hasRoutine)
        addItem("routine", "Scheduled Routine");
      if (leg.childNodes.length > 0)
        foot.appendChild(leg);
    }
    for (const nt of noticeStrips) {
      const span = document.createElement("span");
      span.setAttribute("data-wv-notice", nt.id);
      span.textContent = nt.summary ? `${nt.label}: ${nt.summary}` : nt.label;
      foot.appendChild(span);
    }
    if (foot.childNodes.length > 0)
      container.appendChild(foot);
  }
}
function renderInspector(params) {
  const { container, viewport, payload, doc } = params;
  container.textContent = "";
  if (!payload) {
    container.style.display = "none";
    return;
  }
  container.style.display = "flex";
  const head = document.createElement("div");
  head.className = "wv-inspector-head";
  const headLeft = document.createElement("div");
  const title = document.createElement("div");
  title.className = "wv-inspector-title";
  title.textContent = payload.title;
  headLeft.appendChild(title);
  const meta = document.createElement("div");
  meta.className = "wv-inspector-meta";
  const badges = [...payload.badges ?? []];
  const node = payload.node;
  if (node) {
    badges.push(node.kind, ...node.badges ?? []);
    const liveBadge = params.live?.nodes?.[node.id]?.badge;
    if (liveBadge)
      badges.push(liveBadge);
    if (node.notify)
      badges.push(`notify: ${node.notify}`);
    if (node.standby)
      badges.push("standby");
    if (node.schedule)
      badges.push(node.schedule);
    if (node.actor && doc.actors?.[node.actor])
      badges.push(doc.actors[node.actor].label);
  }
  for (const b of new Set(badges)) {
    const chip = document.createElement("span");
    chip.className = "wv-badge";
    chip.textContent = b;
    meta.appendChild(chip);
  }
  if (meta.childNodes.length > 0)
    headLeft.appendChild(meta);
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "wv-inspector-close";
  closeBtn.setAttribute("aria-label", "Close details");
  closeBtn.appendChild(icon("M4 4l8 8M12 4l-8 8"));
  closeBtn.addEventListener("click", params.onClose);
  head.appendChild(headLeft);
  head.appendChild(closeBtn);
  container.appendChild(head);
  const detail = payload.node?.detail ?? payload.safetyItem?.detail ?? payload.strip?.detail;
  for (const summary of new Set([payload.subtitle, detail?.summary])) {
    if (!summary)
      continue;
    const p = document.createElement("div");
    p.style.color = "var(--wv-ink-muted)";
    p.textContent = summary;
    container.appendChild(p);
  }
  if (payload.safetyItem) {
    const sec = document.createElement("div");
    sec.className = "wv-inspector-section";
    const grid = document.createElement("div");
    grid.className = "wv-facts-grid";
    if (payload.safetyItem.trigger) {
      const l = document.createElement("span");
      l.className = "wv-fact-label";
      l.textContent = "Trigger";
      const v = document.createElement("span");
      v.className = "wv-fact-value";
      v.textContent = payload.safetyItem.trigger;
      grid.appendChild(l);
      grid.appendChild(v);
    }
    if (payload.safetyItem.recovery) {
      const l = document.createElement("span");
      l.className = "wv-fact-label";
      l.textContent = "Recovery";
      const v = document.createElement("span");
      v.className = "wv-fact-value";
      v.textContent = payload.safetyItem.recovery;
      grid.appendChild(l);
      grid.appendChild(v);
    }
    sec.appendChild(grid);
    container.appendChild(sec);
  }
  if (payload.node?.change_mark) {
    const sec = document.createElement("div");
    sec.className = "wv-inspector-section";
    const h = document.createElement("div");
    h.className = "wv-inspector-heading";
    h.textContent = `Plan Change (${payload.node.change_mark.kind})`;
    const txt = document.createElement("div");
    txt.textContent = payload.node.change_mark.explanation;
    sec.appendChild(h);
    sec.appendChild(txt);
    container.appendChild(sec);
  }
  if (payload.node?.inline_fallback || detail?.fallback) {
    const sec = document.createElement("div");
    sec.className = "wv-inspector-section";
    const h = document.createElement("div");
    h.className = "wv-inspector-heading";
    h.textContent = "Backup Plan";
    sec.appendChild(h);
    const inline = node?.inline_fallback;
    for (const fallback of new Set([inline && `${inline.label}: ${inline.summary}`, detail?.fallback])) {
      if (!fallback)
        continue;
      const txt = document.createElement("div");
      txt.textContent = fallback;
      sec.appendChild(txt);
    }
    container.appendChild(sec);
  }
  if (detail?.bullets && detail.bullets.length > 0) {
    const sec = document.createElement("div");
    sec.className = "wv-inspector-section";
    const h = document.createElement("div");
    h.className = "wv-inspector-heading";
    h.textContent = "How It Runs";
    const ul = document.createElement("ul");
    ul.className = "wv-inspector-list";
    for (const b of detail.bullets) {
      const li = document.createElement("li");
      li.textContent = b;
      ul.appendChild(li);
    }
    sec.appendChild(h);
    sec.appendChild(ul);
    container.appendChild(sec);
  }
  if (detail?.rules && detail.rules.length > 0) {
    const sec = document.createElement("div");
    sec.className = "wv-inspector-section";
    const h = document.createElement("div");
    h.className = "wv-inspector-heading";
    h.textContent = "Rules Evaluated";
    const ul = document.createElement("ul");
    ul.className = "wv-inspector-list";
    for (const r of detail.rules) {
      const li = document.createElement("li");
      li.textContent = r.binds ? `${r.label} (${r.binds})` : r.label;
      ul.appendChild(li);
    }
    sec.appendChild(h);
    sec.appendChild(ul);
    container.appendChild(sec);
  }
  if (detail?.effects && detail.effects.length > 0) {
    const sec = document.createElement("div");
    sec.className = "wv-inspector-section";
    const h = document.createElement("div");
    h.className = "wv-inspector-heading";
    h.textContent = "Effects & Writes";
    const ul = document.createElement("ul");
    ul.className = "wv-inspector-list";
    for (const ef of detail.effects) {
      const li = document.createElement("li");
      li.textContent = ef;
      ul.appendChild(li);
    }
    sec.appendChild(h);
    sec.appendChild(ul);
    container.appendChild(sec);
  }
  if (detail?.facts && detail.facts.length > 0) {
    const sec = document.createElement("div");
    sec.className = "wv-inspector-section";
    const h = document.createElement("div");
    h.className = "wv-inspector-heading";
    h.textContent = "Facts";
    const grid = document.createElement("div");
    grid.className = "wv-facts-grid";
    for (const f of detail.facts) {
      const fl = document.createElement("span");
      fl.className = "wv-fact-label";
      fl.textContent = f.label;
      const fv = document.createElement("span");
      fv.className = "wv-fact-value";
      fv.textContent = f.value;
      grid.appendChild(fl);
      grid.appendChild(fv);
    }
    sec.appendChild(h);
    sec.appendChild(grid);
    container.appendChild(sec);
  }
  if (detail?.source && detail.source.length > 0) {
    const sec = document.createElement("div");
    sec.className = "wv-inspector-section";
    const h = document.createElement("div");
    h.className = "wv-inspector-heading";
    h.textContent = "Code Anchors";
    const ul = document.createElement("ul");
    ul.className = "wv-inspector-list";
    for (const s of detail.source) {
      const li = document.createElement("li");
      li.style.fontFamily = "var(--wv-font-mono)";
      li.style.fontSize = "var(--wv-fs-body)";
      li.style.fontWeight = "500";
      li.textContent = s.symbol ? `${s.path} :: ${s.symbol}` : s.path;
      ul.appendChild(li);
    }
    sec.appendChild(h);
    sec.appendChild(ul);
    container.appendChild(sec);
  }
  if (detail?.links && detail.links.length > 0) {
    const sec = document.createElement("div");
    sec.className = "wv-inspector-section";
    const h = document.createElement("div");
    h.className = "wv-inspector-heading";
    h.textContent = "References";
    const row = document.createElement("div");
    row.style.display = "flex";
    row.style.flexWrap = "wrap";
    row.style.gap = "6px";
    for (const lnk of detail.links) {
      const resolved = params.resolveRef?.(lnk.ref);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wv-btn";
      btn.textContent = resolved?.label ?? lnk.label;
      btn.addEventListener("click", () => params.onOpenRef(lnk.ref, payload.node?.id));
      row.appendChild(btn);
    }
    sec.appendChild(h);
    sec.appendChild(row);
    container.appendChild(sec);
  }
  if (payload.node && params.renderDetailExtras) {
    const extras = document.createElement("div");
    extras.className = "wv-inspector-section";
    params.renderDetailExtras(payload.node, extras);
    if (extras.childNodes.length > 0)
      container.appendChild(extras);
  }
  const actions = document.createElement("div");
  actions.className = "wv-inspector-actions";
  if (payload.node?.drill_to) {
    const drillBtn = document.createElement("button");
    drillBtn.type = "button";
    drillBtn.className = "wv-btn wv-btn-primary";
    drillBtn.textContent = "Open Workflow";
    drillBtn.addEventListener("click", () => {
      const d = payload.node.drill_to;
      params.onDrill(d.target, d.view_id, d.focus_node_id);
    });
    actions.appendChild(drillBtn);
  }
  if (payload.node && !payload.placedNode?.isPortal) {
    const traceBtn = document.createElement("button");
    traceBtn.type = "button";
    traceBtn.className = "wv-btn";
    traceBtn.textContent = "Trace Paths";
    traceBtn.addEventListener("click", () => params.onTrace(payload.node.id));
    actions.appendChild(traceBtn);
  }
  if (actions.childNodes.length > 0) {
    container.appendChild(actions);
  }
  const vpBox = viewport.getBoundingClientRect();
  const cardW = container.offsetWidth;
  let left = vpBox.width - cardW - 14;
  let top = 14;
  if (payload.anchorRect) {
    const relRight = payload.anchorRect.right - vpBox.left;
    const relLeft = payload.anchorRect.left - vpBox.left;
    const relTop = payload.anchorRect.top - vpBox.top;
    if (relRight + 12 + cardW <= vpBox.width - 8) {
      left = relRight + 12;
    } else if (relLeft - 12 - cardW >= 8) {
      left = relLeft - 12 - cardW;
    } else {
      left = Math.max(12, Math.min(vpBox.width - cardW - 12, relLeft));
    }
    top = Math.max(12, Math.min(vpBox.height - container.offsetHeight - 12, relTop));
  }
  container.style.left = `${Math.round(left)}px`;
  container.style.top = `${Math.round(top)}px`;
}

// src/dom/split-view.ts
function formatKpiValue(kpi, live) {
  const liveItem = live?.kpis?.[kpi.id];
  if (liveItem?.unavailable) {
    return { text: "Unavailable", tag: "Telemetry offline", statusClass: "" };
  }
  if (liveItem && liveItem.value !== undefined) {
    let valStr = String(liveItem.value);
    if (typeof liveItem.value === "number") {
      if (kpi.unit === "percent")
        valStr = `${liveItem.value}%`;
      else if (kpi.unit === "currency")
        valStr = `$${liveItem.value.toLocaleString("en-US")}`;
      else if (kpi.unit === "count")
        valStr = liveItem.value.toLocaleString("en-US");
    }
    const statusClass = liveItem.status === "ok" ? "wv-kpi-status-ok" : liveItem.status === "warn" ? "wv-kpi-status-warn" : liveItem.status === "bad" ? "wv-kpi-status-bad" : "";
    return { text: valStr, tag: liveItem.delta ?? "Live", statusClass };
  }
  if (kpi.default_display) {
    return { text: kpi.default_display, tag: "Example", statusClass: "" };
  }
  return { text: "Unavailable", tag: "No live feed", statusClass: "" };
}
function createFallbackPanelSlot(ctx) {
  let state = {
    doc: ctx.doc,
    view: ctx.view,
    panel: ctx.panel,
    live: ctx.live,
    selectedNodeId: ctx.selectedNodeId
  };
  let activeConfirmId = null;
  let activeKpiId = null;
  let activeTabId = ctx.panel.tabs?.[0]?.id ?? null;
  const render = () => {
    const { container } = ctx;
    container.textContent = "";
    const { panel, live, selectedNodeId } = state;
    const head = document.createElement("div");
    head.className = "wv-panel-header";
    const titleWrap = document.createElement("div");
    titleWrap.className = "wv-panel-title-wrap";
    const eyebrow = document.createElement("span");
    eyebrow.className = "wv-panel-eyebrow";
    eyebrow.textContent = `Panel · ${panel.entity_ref}`;
    titleWrap.appendChild(eyebrow);
    if (panel.rule_scope) {
      const scopeBadge = document.createElement("span");
      scopeBadge.className = "wv-badge";
      scopeBadge.textContent = `Rules: ${panel.rule_scope}`;
      titleWrap.appendChild(scopeBadge);
    }
    if (live?.trust) {
      const trust = document.createElement("span");
      trust.className = "wv-badge";
      trust.textContent = `Sync: ${live.trust.state}`;
      titleWrap.appendChild(trust);
    }
    head.appendChild(titleWrap);
    if (panel.tabs && panel.tabs.length > 0) {
      const tabs = document.createElement("div");
      tabs.className = "wv-tabs";
      tabs.setAttribute("role", "tablist");
      for (const tab of panel.tabs) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "wv-tab-btn";
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", tab.id === activeTabId ? "true" : "false");
        btn.textContent = tab.label;
        btn.addEventListener("click", () => {
          activeTabId = tab.id;
          render();
        });
        tabs.appendChild(btn);
      }
      head.appendChild(tabs);
    }
    container.appendChild(head);
    const grid = document.createElement("div");
    grid.className = "wv-kpi-grid";
    grid.setAttribute("data-wv-kpi-grid", "");
    for (const kpi of panel.kpis) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "wv-kpi-card";
      card.setAttribute("data-wv-kpi", kpi.id);
      const isLinked = activeKpiId === kpi.id || !!selectedNodeId && !!kpi.targets && kpi.targets.includes(selectedNodeId);
      card.setAttribute("aria-pressed", String(kpi.id === activeKpiId));
      if (isLinked)
        card.setAttribute("data-linked", "true");
      const lbl = document.createElement("div");
      lbl.className = "wv-kpi-label";
      lbl.textContent = kpi.label;
      card.appendChild(lbl);
      const formatted = formatKpiValue(kpi, live);
      const val = document.createElement("div");
      val.className = "wv-kpi-value";
      val.textContent = formatted.text;
      card.appendChild(val);
      const meta = document.createElement("div");
      meta.className = "wv-kpi-meta";
      const leftMeta = document.createElement("span");
      const rangeParts = [];
      if (kpi.window)
        rangeParts.push(kpi.window);
      if (kpi.floor !== undefined)
        rangeParts.push(`min ${kpi.floor}`);
      if (kpi.ceiling !== undefined)
        rangeParts.push(`max ${kpi.ceiling}`);
      leftMeta.textContent = rangeParts.join(" · ") || kpi.unit;
      const rightMeta = document.createElement("span");
      rightMeta.className = formatted.statusClass;
      rightMeta.textContent = formatted.tag;
      meta.appendChild(leftMeta);
      meta.appendChild(rightMeta);
      card.appendChild(meta);
      const targets = kpi.targets ?? [];
      card.addEventListener("mouseenter", () => {
        if (targets.length > 0 && !activeKpiId)
          ctx.onHighlight(targets);
      });
      card.addEventListener("mouseleave", () => {
        if (!activeKpiId)
          ctx.onHighlight(null);
      });
      card.addEventListener("click", () => {
        if (activeKpiId === kpi.id) {
          activeKpiId = null;
          ctx.onHighlight(null);
        } else {
          activeKpiId = kpi.id;
          ctx.onHighlight(targets.length > 0 ? targets : null);
        }
        render();
      });
      grid.appendChild(card);
    }
    container.appendChild(grid);
    const hasControls = panel.controls && panel.controls.length > 0;
    const hasLimits = panel.limits && panel.limits.length > 0;
    if (hasControls || hasLimits) {
      const sectionRow = document.createElement("div");
      sectionRow.className = "wv-panel-section-row";
      if (hasControls && panel.controls) {
        const block = document.createElement("div");
        block.className = "wv-panel-block";
        const title = document.createElement("div");
        title.className = "wv-panel-block-title";
        title.textContent = "Localized Controls";
        block.appendChild(title);
        const list = document.createElement("div");
        list.className = "wv-controls-list";
        for (const ctrl of panel.controls) {
          const row = document.createElement("div");
          row.className = "wv-control-row";
          row.setAttribute("data-wv-control", ctrl.id);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = ctrl.kind === "stop-resume" ? "wv-btn wv-btn-danger" : "wv-btn";
          btn.textContent = ctrl.label;
          btn.setAttribute("aria-expanded", String(activeConfirmId === ctrl.id));
          btn.addEventListener("mouseenter", () => {
            if (ctrl.targets?.length)
              ctx.onHighlight(ctrl.targets);
          });
          btn.addEventListener("mouseleave", () => {
            if (!activeKpiId)
              ctx.onHighlight(null);
          });
          btn.addEventListener("click", () => {
            activeConfirmId = activeConfirmId === ctrl.id ? null : ctrl.id;
            render();
          });
          row.appendChild(btn);
          if (activeConfirmId === ctrl.id) {
            const confirmBox = document.createElement("div");
            confirmBox.className = "wv-confirm-box";
            const promptEl = document.createElement("div");
            promptEl.textContent = ctrl.confirm_prompt;
            confirmBox.appendChild(promptEl);
            const actions = document.createElement("div");
            actions.className = "wv-confirm-actions";
            const yesBtn = document.createElement("button");
            yesBtn.type = "button";
            yesBtn.className = ctrl.kind === "stop-resume" ? "wv-btn wv-btn-danger" : "wv-btn wv-btn-primary";
            yesBtn.textContent = "Confirm";
            yesBtn.addEventListener("click", () => {
              activeConfirmId = null;
              ctx.onAction({
                controlId: ctrl.id,
                kind: ctrl.kind,
                entityRef: panel.entity_ref,
                confirmed: true
              });
              render();
            });
            const cancelBtn = document.createElement("button");
            cancelBtn.type = "button";
            cancelBtn.className = "wv-btn";
            cancelBtn.textContent = "Cancel";
            cancelBtn.addEventListener("click", () => {
              activeConfirmId = null;
              render();
            });
            actions.appendChild(yesBtn);
            actions.appendChild(cancelBtn);
            confirmBox.appendChild(actions);
            row.appendChild(confirmBox);
          }
          list.appendChild(row);
        }
        block.appendChild(list);
        sectionRow.appendChild(block);
      }
      if (hasLimits && panel.limits) {
        const block = document.createElement("div");
        block.className = "wv-panel-block";
        const title = document.createElement("div");
        title.className = "wv-panel-block-title";
        title.textContent = "Guardrail Limits";
        block.appendChild(title);
        const table = document.createElement("table");
        table.className = "wv-limits-table";
        const tbody = document.createElement("tbody");
        for (const lim of panel.limits) {
          const tr = document.createElement("tr");
          const td1 = document.createElement("td");
          td1.textContent = lim.label;
          const td2 = document.createElement("td");
          td2.className = "wv-limits-val";
          td2.textContent = lim.default_value ? `${lim.default_value} (${lim.unit})` : lim.unit;
          tr.appendChild(td1);
          tr.appendChild(td2);
          if (lim.targets?.length) {
            tr.style.cursor = "pointer";
            tr.addEventListener("mouseenter", () => ctx.onHighlight(lim.targets));
            tr.addEventListener("mouseleave", () => {
              if (!activeKpiId)
                ctx.onHighlight(null);
            });
          }
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        block.appendChild(table);
        sectionRow.appendChild(block);
      }
      container.appendChild(sectionRow);
    }
  };
  render();
  return {
    update(next) {
      state = next;
      render();
    },
    destroy() {
      ctx.container.textContent = "";
    }
  };
}
function createSplitDivider(splitContainer, canvasPane, initialRatio, onResize) {
  const divider = document.createElement("div");
  divider.className = "wv-split-divider";
  divider.setAttribute("role", "separator");
  divider.setAttribute("aria-orientation", "horizontal");
  divider.setAttribute("aria-label", "Resize workflow and panel split");
  let ratio = Math.max(0.35, Math.min(0.75, initialRatio));
  const applyRatio = () => {
    canvasPane.style.height = `${(ratio * 100).toFixed(1)}%`;
    onResize();
  };
  let dragging = false;
  const onPointerDown = (e) => {
    dragging = true;
    try {
      divider.setPointerCapture(e.pointerId);
    } catch {}
    e.preventDefault();
  };
  const onPointerMove = (e) => {
    if (!dragging)
      return;
    const box = splitContainer.getBoundingClientRect();
    if (box.height <= 0)
      return;
    const next = (e.clientY - box.top) / box.height;
    ratio = Math.max(0.35, Math.min(0.75, next));
    applyRatio();
  };
  const onPointerUp = () => {
    dragging = false;
  };
  divider.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  applyRatio();
  return {
    el: divider,
    setRatio(next) {
      ratio = Math.max(0.35, Math.min(0.75, next));
      applyRatio();
    },
    getRatio() {
      return ratio;
    },
    destroy() {
      divider.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    }
  };
}

// src/dom/mount.ts
var mountCounter = 0;
function computeSizeClass(width) {
  if (width < 640)
    return "compact";
  if (width >= 1600)
    return "wide";
  return "regular";
}
function mountWorkflowViewer(container, options) {
  const markerPrefix = `wv-${++mountCounter}`;
  const interaction = options.interaction ?? "full";
  const wheelMode = options.wheelMode ?? "zoom";
  const showToolbar = options.showToolbar !== false;
  const showBreadcrumbs = options.showBreadcrumbs !== false;
  const showLegend = options.showLegend !== false;
  const allowSplit = options.splitView !== false;
  let catalog = composeCatalog(options.catalog ?? (options.document ? [options.document] : []));
  let activeDocId = options.initialDocId ?? catalog.order[0] ?? "";
  let activeDoc = catalog.docs.get(activeDocId);
  let activeViewId = options.initialViewId ?? activeDoc?.root_view ?? "";
  let liveState = options.live;
  let theme = options.theme ?? "light";
  let sizeClass = computeSizeClass(container.clientWidth || 1024);
  let scene = null;
  let camera = { tx: 0, ty: 0, scale: 1 };
  let fitScale = 1;
  let showIntersections = true;
  let traceMode = false;
  let tracedNodeId = null;
  let selectedNodeId = null;
  let inspectorPayload = null;
  let activeSafetyItemId = null;
  let externalHighlightIds = null;
  let activeExampleId = null;
  let exampleStepIdx = 0;
  let panelExpanded = true;
  const visualCleanups = [];
  let navStack = [];
  const initStack = () => {
    if (!activeDoc)
      return;
    const view = activeDoc.views[activeViewId];
    navStack = [{ docId: activeDoc.id, viewId: activeViewId, label: view?.title ?? activeDoc.title }];
  };
  initStack();
  container.textContent = "";
  const root = document.createElement("div");
  root.className = "wv-root";
  root.setAttribute("data-size", sizeClass);
  const applyTheme = () => {
    let resolved = theme;
    if (theme === "auto") {
      resolved = typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    root.setAttribute("data-wv-theme", resolved);
  };
  applyTheme();
  const splitEl = document.createElement("div");
  splitEl.className = "wv-split";
  const canvasPane = document.createElement("div");
  canvasPane.className = "wv-canvas-pane";
  const toolbarEl = document.createElement("div");
  toolbarEl.className = "wv-toolbar";
  if (!showToolbar)
    toolbarEl.style.display = "none";
  canvasPane.appendChild(toolbarEl);
  const viewportEl = document.createElement("div");
  viewportEl.className = "wv-viewport";
  viewportEl.setAttribute("tabindex", "0");
  viewportEl.setAttribute("role", "region");
  const dotGrid = createDotGrid();
  viewportEl.appendChild(dotGrid.el);
  const stageEl = document.createElement("div");
  stageEl.className = "wv-stage";
  const svgLayer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svgLayer.setAttribute("class", "wv-svg-layer");
  svgLayer.setAttribute("aria-hidden", "true");
  stageEl.appendChild(svgLayer);
  const nodesLayer = document.createElement("div");
  nodesLayer.className = "wv-nodes-layer";
  stageEl.appendChild(nodesLayer);
  const pillsLayer = document.createElement("div");
  pillsLayer.className = "wv-pills-layer";
  stageEl.appendChild(pillsLayer);
  viewportEl.appendChild(stageEl);
  const exampleBarEl = document.createElement("div");
  exampleBarEl.className = "wv-example-bar";
  exampleBarEl.style.display = "none";
  viewportEl.appendChild(exampleBarEl);
  const inspectorEl = document.createElement("div");
  inspectorEl.className = "wv-inspector";
  inspectorEl.style.display = "none";
  inspectorEl.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
  viewportEl.appendChild(inspectorEl);
  let guardBadgeEl = null;
  if (interaction === "guarded") {
    guardBadgeEl = document.createElement("button");
    guardBadgeEl.type = "button";
    guardBadgeEl.className = "wv-guard-badge";
    guardBadgeEl.textContent = "Explore canvas";
    viewportEl.appendChild(guardBadgeEl);
  }
  canvasPane.appendChild(viewportEl);
  const bottomRailEl = document.createElement("div");
  bottomRailEl.className = "wv-bottom-rail";
  canvasPane.appendChild(bottomRailEl);
  splitEl.appendChild(canvasPane);
  const panelPane = document.createElement("div");
  panelPane.className = "wv-panel-pane";
  panelPane.style.display = "none";
  root.appendChild(splitEl);
  container.appendChild(root);
  let splitDivider = null;
  let panelHandle = null;
  const getActiveView = () => activeDoc?.views[activeViewId];
  const getEffectiveHighlight = () => {
    if (activeExampleId && scene) {
      const ex = scene.view.examples?.find((e) => e.id === activeExampleId);
      if (ex && ex.batches.length > 0) {
        const activeNodes = new Set;
        for (let i = 0;i <= Math.min(exampleStepIdx, ex.batches.length - 1); i++) {
          for (const id of ex.batches[i])
            activeNodes.add(id);
        }
        return { nodes: activeNodes, edges: null };
      }
    }
    if (tracedNodeId && scene) {
      const tr = computeTraceHighlight(scene.view, tracedNodeId, "both");
      return { nodes: tr.nodeIds, edges: tr.edgeIds };
    }
    if (externalHighlightIds && externalHighlightIds.size > 0) {
      return { nodes: externalHighlightIds, edges: null };
    }
    return { nodes: null, edges: null };
  };
  const applyCameraTransform = () => {
    stageEl.style.transform = `translate3d(${camera.tx.toFixed(2)}px, ${camera.ty.toFixed(2)}px, 0) scale(${camera.scale.toFixed(4)})`;
    svgLayer.style.setProperty("--wv-ball-radius", `${3 / camera.scale}px`);
    dotGrid.update(camera);
    const readout = root.querySelector("[data-wv-zoom-readout]");
    if (readout)
      readout.textContent = `${Math.round(camera.scale * 100)}%`;
  };
  const fitCamera = () => {
    if (!scene)
      return;
    const rect = viewportEl.getBoundingClientRect();
    const w = rect.width || container.clientWidth || 960;
    const h = rect.height || container.clientHeight || 520;
    const fitted = computeCameraFit(scene, { width: w, height: h, topInset: 0, bottomInset: 0 }, sizeClass);
    fitScale = fitted.scale;
    camera = fitted;
    applyCameraTransform();
  };
  const updateExampleBar = () => {
    exampleBarEl.textContent = "";
    if (!activeExampleId || !scene) {
      exampleBarEl.style.display = "none";
      return;
    }
    const ex = scene.view.examples?.find((e) => e.id === activeExampleId);
    if (!ex) {
      exampleBarEl.style.display = "none";
      return;
    }
    exampleBarEl.style.display = "inline-flex";
    const lbl = document.createElement("span");
    lbl.textContent = ex.label;
    const step = document.createElement("span");
    step.className = "wv-example-step";
    step.textContent = `Step ${exampleStepIdx + 1}/${ex.batches.length}`;
    exampleBarEl.append(lbl, step);
    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "wv-btn";
    prevBtn.textContent = "Prev";
    prevBtn.disabled = exampleStepIdx <= 0;
    prevBtn.addEventListener("click", () => {
      if (exampleStepIdx > 0) {
        exampleStepIdx--;
        repaintOverlays();
      }
    });
    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "wv-btn wv-btn-primary";
    nextBtn.textContent = "Next";
    nextBtn.disabled = exampleStepIdx >= ex.batches.length - 1;
    nextBtn.addEventListener("click", () => {
      if (exampleStepIdx < ex.batches.length - 1) {
        exampleStepIdx++;
        repaintOverlays();
      }
    });
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "wv-btn";
    closeBtn.textContent = "Done";
    closeBtn.addEventListener("click", () => {
      activeExampleId = null;
      exampleStepIdx = 0;
      repaintOverlays();
    });
    exampleBarEl.appendChild(prevBtn);
    exampleBarEl.appendChild(nextBtn);
    exampleBarEl.appendChild(closeBtn);
  };
  const syncPanelSlot = () => {
    const view = getActiveView();
    const shouldShow = !!(allowSplit && activeDoc && view?.panel && panelExpanded);
    if (!shouldShow) {
      splitEl.classList.remove("wv-split-active");
      canvasPane.style.height = "";
      if (splitDivider) {
        splitDivider.destroy();
        splitDivider.el.remove();
        splitDivider = null;
      }
      if (panelHandle) {
        panelHandle.destroy();
        panelHandle = null;
      }
      panelPane.style.display = "none";
      if (panelPane.parentElement === splitEl)
        panelPane.remove();
      return;
    }
    const panel = view.panel;
    splitEl.classList.add("wv-split-active");
    panelPane.style.display = "flex";
    if (!splitDivider) {
      const ratio = panel.default_canvas_ratio ?? (sizeClass === "compact" ? 0.58 : 0.56);
      splitDivider = createSplitDivider(splitEl, canvasPane, ratio, () => {
        fitCamera();
      });
      splitEl.appendChild(splitDivider.el);
      splitEl.appendChild(panelPane);
    }
    if (!panelHandle) {
      const factory = options.slots?.renderPanel ?? createFallbackPanelSlot;
      panelHandle = factory({
        container: panelPane,
        doc: activeDoc,
        view,
        panel,
        live: liveState,
        selectedNodeId,
        onHighlight: (ids) => {
          externalHighlightIds = ids && ids.length > 0 ? new Set(ids) : null;
          repaintOverlays();
        },
        onAction: (evt) => {
          options.onAction?.(evt);
        }
      });
    } else {
      panelHandle.update({
        doc: activeDoc,
        view,
        panel,
        live: liveState,
        selectedNodeId
      });
    }
  };
  const handleDrill = (target, viewId, focusNodeId) => {
    const resolved = catalog.resolveTarget(target, activeDocId);
    if (!resolved)
      return;
    const nextDocId = resolved.docId;
    const nextViewId = viewId ?? resolved.viewId;
    const nextFocus = focusNodeId ?? resolved.focusNodeId;
    controller.setView(nextDocId, nextViewId, { focusNodeId: nextFocus, pushHistory: true });
  };
  const inspectNode = (pn, el) => {
    const { node } = pn;
    selectedNodeId = node.id;
    activeSafetyItemId = null;
    options.onSelect?.({ nodeId: node.id, node });
    inspectorPayload = {
      kind: "node",
      title: node.label,
      subtitle: node.summary,
      node,
      placedNode: pn,
      anchorRect: el?.getBoundingClientRect()
    };
    repaintOverlays();
    syncPanelSlot();
  };
  const handleNodeClick = (pn, el, inspectOnly = false) => {
    const node = pn.node;
    if (!inspectOnly && scene?.view.layout === "hub" && node.drill_to && pn.id !== scene.view.center_node_id) {
      const resolved = catalog.resolveTarget(node.drill_to.target, activeDocId);
      if (resolved) {
        handleDrill(node.drill_to.target, node.drill_to.view_id, node.drill_to.focus_node_id);
        return;
      }
    }
    if (traceMode && !pn.isPortal) {
      tracedNodeId = tracedNodeId === node.id ? null : node.id;
      selectedNodeId = node.id;
      inspectorPayload = null;
      repaintOverlays();
      return;
    }
    inspectNode(pn, el);
  };
  const handleSafetyItemClick = (strip, item) => {
    if (activeSafetyItemId === item.id) {
      activeSafetyItemId = null;
      externalHighlightIds = null;
      inspectorPayload = null;
    } else {
      activeSafetyItemId = item.id;
      selectedNodeId = null;
      externalHighlightIds = item.targets?.length ? new Set(item.targets) : null;
      inspectorPayload = {
        kind: "safety",
        title: item.label,
        subtitle: item.summary,
        badges: ["Safety Net"],
        safetyItem: item,
        strip
      };
    }
    repaintOverlays();
  };
  const handleStripClick = (strip) => {
    selectedNodeId = null;
    activeSafetyItemId = null;
    inspectorPayload = {
      kind: "strip",
      title: strip.label,
      subtitle: strip.summary,
      badges: [strip.kind, ...strip.cadence ? [strip.cadence] : []],
      strip
    };
    repaintOverlays();
  };
  const repaintOverlays = () => {
    if (!scene || !activeDoc)
      return;
    const eff = getEffectiveHighlight();
    paintWorld({
      tracing: !!(activeExampleId || tracedNodeId),
      scene,
      svgLayer,
      nodesLayer,
      pillsLayer,
      markerPrefix,
      live: liveState,
      selectedNodeId,
      highlightedNodeIds: eff.nodes,
      highlightedEdgeIds: eff.edges,
      getNodeAttributes: options.getNodeAttributes,
      renderNodeVisual: options.slots?.renderNodeVisual,
      onNodeClick: handleNodeClick,
      onStripClick: handleStripClick,
      visualCleanups
    });
    if (showToolbar) {
      renderToolbar({
        toolbar: toolbarEl,
        doc: activeDoc,
        scene,
        stack: navStack,
        camera,
        showBreadcrumbs,
        showIntersections,
        traceActive: traceMode || tracedNodeId !== null,
        activeExampleId,
        hasSplitPanel: !!(allowSplit && scene.view.panel),
        panelExpanded,
        onCrumbClick: (idx) => {
          const crumb = navStack[idx];
          if (!crumb)
            return;
          navStack = navStack.slice(0, idx + 1);
          controller.setView(crumb.docId, crumb.viewId, { pushHistory: false });
        },
        onTabClick: (viewId) => {
          controller.setView(activeDocId, viewId, { pushHistory: false });
        },
        onZoomIn: () => controller.zoomBy(1.22),
        onZoomOut: () => controller.zoomBy(1 / 1.22),
        onFit: () => controller.fit(false),
        onToggleIntersections: () => {
          showIntersections = !showIntersections;
          rebuildScene(true);
        },
        onToggleTrace: () => {
          traceMode = !traceMode;
          if (!traceMode)
            tracedNodeId = null;
          repaintOverlays();
        },
        onPlayExample: (exId) => controller.playExample(exId),
        onTogglePanel: () => {
          panelExpanded = !panelExpanded;
          syncPanelSlot();
          fitCamera();
          repaintOverlays();
        },
        onPrint: () => {
          if (typeof window !== "undefined" && window.print)
            window.print();
        }
      });
    }
    renderBottomRail({
      container: bottomRailEl,
      scene,
      showLegend,
      activeSafetyItemId,
      onSafetyItemClick: handleSafetyItemClick
    });
    renderInspector({
      container: inspectorEl,
      viewport: viewportEl,
      payload: inspectorPayload,
      live: liveState,
      doc: activeDoc,
      resolveRef: options.resolveRef,
      renderDetailExtras: options.slots?.renderDetailExtras,
      onClose: () => {
        selectedNodeId = null;
        activeSafetyItemId = null;
        inspectorPayload = null;
        externalHighlightIds = null;
        options.onSelect?.({ nodeId: null, node: null });
        repaintOverlays();
        syncPanelSlot();
      },
      onDrill: handleDrill,
      onTrace: (nId) => {
        controller.traceOutcome(tracedNodeId === nId ? null : nId);
      },
      onOpenRef: (ref, nId) => {
        options.onOpenRef?.({ ref, nodeId: nId });
      }
    });
    updateExampleBar();
  };
  const rebuildScene = (shouldFit, focusNodeId) => {
    const view = getActiveView();
    if (!activeDoc || !view)
      return;
    viewportEl.setAttribute("aria-label", view.summary ?? activeDoc.subtitle ?? view.title);
    const width = container.clientWidth || 1024;
    sizeClass = computeSizeClass(width);
    root.setAttribute("data-size", sizeClass);
    if (scene && scene.view !== view) {
      for (const animation of stageEl.getAnimations?.() ?? []) {
        if (animation instanceof CSSAnimation && animation.animationName === "wv-arrive") {
          animation.currentTime = 0;
          animation.play();
        }
      }
    }
    scene = layoutView(view, {
      sizeClass,
      containerWidth: width,
      showIntersections
    });
    if (panelHandle) {
      panelHandle.destroy();
      panelHandle = null;
    }
    if (splitDivider) {
      splitDivider.destroy();
      splitDivider.el.remove();
      splitDivider = null;
    }
    syncPanelSlot();
    repaintOverlays();
    if (focusNodeId) {
      fitCamera();
      controller.centerOn(focusNodeId, false);
    } else if (shouldFit) {
      fitCamera();
    } else {
      applyCameraTransform();
    }
  };
  viewportEl.addEventListener("click", (e) => {
    const target = e.target;
    if (target?.closest("[data-wv-node], .wv-guard-box, .wv-world-strip, .wv-inspector, .wv-example-bar, .wv-guard-badge")) {
      return;
    }
    if (inspectorPayload || selectedNodeId || tracedNodeId) {
      selectedNodeId = null;
      activeSafetyItemId = null;
      inspectorPayload = null;
      tracedNodeId = null;
      externalHighlightIds = null;
      options.onSelect?.({ nodeId: null, node: null });
      repaintOverlays();
      syncPanelSlot();
    }
  });
  const gestures = attachGestures({
    viewport: viewportEl,
    stage: stageEl,
    mode: interaction,
    wheelMode,
    getCamera: () => camera,
    getBounds: () => getZoomBounds(fitScale),
    getScene: () => scene,
    getSelectedId: () => selectedNodeId,
    onCameraChange: (next) => {
      camera = next;
      applyCameraTransform();
    },
    onFit: () => fitCamera(),
    onSelect: (nodeId) => controller.select(nodeId),
    onActivateNode: (nodeId) => {
      const pn = scene?.nodes.find((n) => n.id === nodeId);
      if (!pn)
        return;
      if (pn.node.drill_to) {
        handleDrill(pn.node.drill_to.target, pn.node.drill_to.view_id, pn.node.drill_to.focus_node_id);
      } else {
        const el = nodesLayer.querySelector(`[data-wv-node="${CSS.escape(nodeId)}"]`);
        if (el)
          handleNodeClick(pn, el);
      }
    },
    onEscape: () => {
      if (inspectorPayload || selectedNodeId || activeExampleId || tracedNodeId) {
        selectedNodeId = null;
        activeSafetyItemId = null;
        inspectorPayload = null;
        activeExampleId = null;
        tracedNodeId = null;
        externalHighlightIds = null;
        repaintOverlays();
        syncPanelSlot();
        return;
      }
      controller.goBack();
    },
    onToggleIntersections: () => {
      if (scene?.view.intersections?.length) {
        showIntersections = !showIntersections;
        rebuildScene(true);
      }
    },
    onToggleTrace: () => {
      if (scene?.view.layout === "flow") {
        traceMode = !traceMode;
        if (!traceMode)
          tracedNodeId = null;
        repaintOverlays();
      }
    },
    onLongPress: options.onNodeLongPress ? (nodeId) => {
      const pn = scene?.nodes.find((n) => n.id === nodeId);
      if (!pn)
        return;
      const attrs = options.getNodeAttributes?.(pn.node) ?? {};
      options.onNodeLongPress?.({
        nodeId,
        anchor: attrs["data-note-anchor"] ?? `diagram:${nodeId}`,
        label: attrs["data-note-label"] ?? pn.node.label
      });
    } : undefined
  });
  if (guardBadgeEl) {
    guardBadgeEl.addEventListener("click", () => {
      const next = !gestures.isGuardedActive();
      gestures.setGuardedActive(next);
      guardBadgeEl.textContent = next ? "Interactive (Esc to release)" : "Explore canvas";
    });
  }
  let resizeTimer = null;
  let lastWidth = container.clientWidth || 0;
  let lastHeight = container.clientHeight || 0;
  const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (Math.abs(w - lastWidth) < 2 && Math.abs(h - lastHeight) < 2)
      return;
    const nextClass = computeSizeClass(w || 1024);
    lastWidth = w;
    lastHeight = h;
    if (resizeTimer !== null)
      window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (nextClass !== sizeClass) {
        rebuildScene(true);
      } else {
        fitCamera();
      }
    }, 40);
  }) : null;
  resizeObserver?.observe(container);
  const controller = {
    setDocument(doc, viewId) {
      catalog = composeCatalog([doc]);
      activeDocId = doc.id;
      activeDoc = doc;
      activeViewId = viewId ?? doc.root_view;
      selectedNodeId = null;
      inspectorPayload = null;
      tracedNodeId = null;
      activeExampleId = null;
      externalHighlightIds = null;
      initStack();
      rebuildScene(true);
    },
    setCatalog(docs, initialDocId, initialViewId) {
      catalog = composeCatalog(docs);
      activeDocId = initialDocId ?? catalog.order[0] ?? "";
      activeDoc = catalog.docs.get(activeDocId);
      activeViewId = initialViewId ?? activeDoc?.root_view ?? "";
      selectedNodeId = null;
      inspectorPayload = null;
      tracedNodeId = null;
      activeExampleId = null;
      externalHighlightIds = null;
      initStack();
      rebuildScene(true);
    },
    setView(docId, viewId, opts) {
      const nextDoc = catalog.docs.get(docId);
      if (!nextDoc)
        return;
      const nextViewId = viewId ?? nextDoc.root_view;
      const nextView = nextDoc.views[nextViewId];
      if (!nextView)
        return;
      activeDocId = nextDoc.id;
      activeDoc = nextDoc;
      activeViewId = nextViewId;
      selectedNodeId = null;
      inspectorPayload = null;
      activeSafetyItemId = null;
      tracedNodeId = null;
      traceMode = false;
      activeExampleId = null;
      exampleStepIdx = 0;
      externalHighlightIds = null;
      panelExpanded = true;
      if (opts?.pushHistory !== false) {
        const existingIdx = navStack.findIndex((c) => c.docId === docId && c.viewId === nextViewId);
        if (existingIdx >= 0) {
          navStack = navStack.slice(0, existingIdx + 1);
        } else {
          navStack = [...navStack, { docId: nextDoc.id, viewId: nextViewId, label: nextView.title }];
        }
      } else if (navStack.length === 0) {
        initStack();
      } else {
        navStack[navStack.length - 1] = {
          docId: nextDoc.id,
          viewId: nextViewId,
          label: nextView.title
        };
      }
      rebuildScene(true, opts?.focusNodeId);
      options.onNavigate?.({
        docId: nextDoc.id,
        viewId: nextViewId,
        focusNodeId: opts?.focusNodeId,
        stack: [...navStack]
      });
    },
    goBack() {
      if (navStack.length <= 1)
        return false;
      navStack = navStack.slice(0, -1);
      const prev = navStack[navStack.length - 1];
      controller.setView(prev.docId, prev.viewId, { pushHistory: false });
      return true;
    },
    setLive(nextLive) {
      liveState = nextLive;
      repaintOverlays();
      syncPanelSlot();
    },
    setTheme(nextTheme) {
      theme = nextTheme;
      applyTheme();
    },
    select(nodeId) {
      if (!nodeId || !scene) {
        selectedNodeId = null;
        inspectorPayload = null;
        options.onSelect?.({ nodeId: null, node: null });
        repaintOverlays();
        syncPanelSlot();
        return;
      }
      const pn = scene.nodes.find((n) => n.id === nodeId);
      if (!pn)
        return;
      const el = nodesLayer.querySelector(`[data-wv-node="${CSS.escape(nodeId)}"]`);
      inspectNode(pn, el);
    },
    centerOn(nodeId) {
      if (!scene)
        return;
      const pn = scene.nodes.find((n) => n.id === nodeId);
      if (!pn)
        return;
      const rect = viewportEl.getBoundingClientRect();
      camera = centerCameraOnPoint({ x: pn.cx, y: pn.cy }, camera.scale, { width: rect.width || 960, height: rect.height || 520 });
      applyCameraTransform();
    },
    fit() {
      fitCamera();
    },
    zoomBy(factor) {
      const rect = viewportEl.getBoundingClientRect();
      const delta = -Math.log(Math.max(0.1, factor)) / 0.0015;
      camera = zoomAboutPoint(camera, { x: (rect.width || 960) / 2, y: (rect.height || 520) / 2 }, delta, getZoomBounds(fitScale));
      applyCameraTransform();
    },
    highlight(ids) {
      externalHighlightIds = ids && ids.length > 0 ? new Set(ids) : null;
      repaintOverlays();
    },
    traceOutcome(nodeId) {
      tracedNodeId = nodeId;
      traceMode = nodeId !== null;
      repaintOverlays();
    },
    playExample(exampleId) {
      activeExampleId = exampleId;
      exampleStepIdx = 0;
      repaintOverlays();
    },
    getState() {
      const curScene = scene ?? layoutView(getActiveView(), {
        sizeClass,
        containerWidth: container.clientWidth || 1024,
        showIntersections
      });
      return {
        docId: activeDocId,
        viewId: activeViewId,
        camera: { ...camera },
        scene: curScene,
        report: reportScene(curScene)
      };
    },
    destroy() {
      if (resizeTimer !== null)
        window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      gestures.destroy();
      splitDivider?.destroy();
      panelHandle?.destroy();
      for (const fn of visualCleanups) {
        try {
          fn();
        } catch {}
      }
      container.textContent = "";
    }
  };
  if (activeDoc && getActiveView()) {
    rebuildScene(true);
  }
  return controller;
}
// src/schema/diff.ts
function stableNodeSignature(node) {
  return JSON.stringify({
    kind: node.kind,
    zone_id: node.zone_id ?? null,
    actor: node.actor ?? null,
    tone: node.tone ?? null,
    label: node.label,
    summary: node.summary ?? null,
    standby: !!node.standby,
    badges: node.badges ?? [],
    members: node.members ?? [],
    notify: node.notify ?? null,
    binds: node.binds ?? null
  });
}
function diffView(viewId, before, after) {
  const changes = [];
  const beforeNodes = new Map(before.nodes.map((n) => [n.id, n]));
  const afterNodes = new Map(after.nodes.map((n) => [n.id, n]));
  const renamedFrom = new Map;
  for (const n of after.nodes) {
    if (!beforeNodes.has(n.id) && n.was) {
      const matchedOld = n.was.find((oldId) => beforeNodes.has(oldId) && !afterNodes.has(oldId));
      if (matchedOld) {
        renamedFrom.set(matchedOld, n.id);
        changes.push({
          kind: "node-renamed",
          viewId,
          id: n.id,
          previousId: matchedOld,
          summary: `Renamed node "${matchedOld}" to "${n.id}" (${n.label}).`
        });
      }
    }
  }
  const renamedTargets = new Set(renamedFrom.values());
  for (const n of after.nodes) {
    if (renamedTargets.has(n.id))
      continue;
    const prev = beforeNodes.get(n.id);
    if (!prev) {
      changes.push({
        kind: "node-added",
        viewId,
        id: n.id,
        summary: `Added ${n.kind} "${n.label}" (${n.id}).`
      });
    } else if (stableNodeSignature(prev) !== stableNodeSignature(n)) {
      changes.push({
        kind: "node-updated",
        viewId,
        id: n.id,
        summary: `Updated ${n.kind} "${n.label}" (${n.id}).`
      });
    }
  }
  for (const n of before.nodes) {
    if (!afterNodes.has(n.id) && !renamedFrom.has(n.id)) {
      changes.push({
        kind: "node-removed",
        viewId,
        id: n.id,
        summary: `Removed ${n.kind} "${n.label}" (${n.id}).`
      });
    }
  }
  const normalizeEndpoint = (id) => renamedFrom.get(id) ?? id;
  const edgeKey = (e) => `${e.from}->${e.to}:${e.kind ?? "flow"}`;
  const beforeEdges = new Map(before.edges.map((e) => [
    edgeKey({ from: normalizeEndpoint(e.from), to: normalizeEndpoint(e.to), kind: e.kind }),
    e
  ]));
  const afterEdges = new Map(after.edges.map((e) => [edgeKey(e), e]));
  for (const [k, e] of afterEdges) {
    const prev = beforeEdges.get(k);
    if (!prev) {
      changes.push({
        kind: "edge-added",
        viewId,
        id: e.id,
        summary: `Added edge ${e.from} -> ${e.to}${e.label ? ` (${e.label})` : ""}.`
      });
    } else if ((prev.label ?? "") !== (e.label ?? "") || (prev.tone ?? "") !== (e.tone ?? "")) {
      changes.push({
        kind: "edge-updated",
        viewId,
        id: e.id,
        summary: `Updated edge ${e.from} -> ${e.to}.`
      });
    }
  }
  for (const [k, e] of beforeEdges) {
    if (!afterEdges.has(k)) {
      changes.push({
        kind: "edge-removed",
        viewId,
        id: e.id,
        summary: `Removed edge ${e.from} -> ${e.to}.`
      });
    }
  }
  const beforeBuses = new Map((before.buses ?? []).map((b) => [b.id, b]));
  const afterBuses = new Map((after.buses ?? []).map((b) => [b.id, b]));
  for (const b of after.buses ?? []) {
    if (!beforeBuses.has(b.id)) {
      changes.push({ kind: "bus-added", viewId, id: b.id, summary: `Added bus "${b.id}".` });
    }
  }
  for (const b of before.buses ?? []) {
    if (!afterBuses.has(b.id)) {
      changes.push({ kind: "bus-removed", viewId, id: b.id, summary: `Removed bus "${b.id}".` });
    }
  }
  const beforeStrips = new Map((before.strips ?? []).map((s) => [s.id, s]));
  const afterStrips = new Map((after.strips ?? []).map((s) => [s.id, s]));
  for (const s of after.strips ?? []) {
    if (!beforeStrips.has(s.id)) {
      changes.push({ kind: "strip-added", viewId, id: s.id, summary: `Added ${s.kind} strip "${s.label}".` });
    }
  }
  for (const s of before.strips ?? []) {
    if (!afterStrips.has(s.id)) {
      changes.push({ kind: "strip-removed", viewId, id: s.id, summary: `Removed ${s.kind} strip "${s.label}".` });
    }
  }
  const beforeIx = new Map((before.intersections ?? []).map((x) => [x.id, x]));
  const afterIx = new Map((after.intersections ?? []).map((x) => [x.id, x]));
  for (const x of after.intersections ?? []) {
    if (!beforeIx.has(x.id)) {
      changes.push({
        kind: "intersection-added",
        viewId,
        id: x.id,
        summary: `Added intersection "${x.label}" (${x.signal}).`
      });
    }
  }
  for (const x of before.intersections ?? []) {
    if (!afterIx.has(x.id)) {
      changes.push({
        kind: "intersection-removed",
        viewId,
        id: x.id,
        summary: `Removed intersection "${x.label}" (${x.signal}).`
      });
    }
  }
  return changes;
}
function diffDocuments(before, after) {
  const changes = [];
  const allViewIds = new Set([...Object.keys(before.views), ...Object.keys(after.views)]);
  for (const viewId of allViewIds) {
    const bv = before.views[viewId];
    const av = after.views[viewId];
    if (!bv && av) {
      changes.push({
        kind: "view-added",
        viewId,
        id: viewId,
        summary: `Added view "${av.title}" (${viewId}).`
      });
    } else if (bv && !av) {
      changes.push({
        kind: "view-removed",
        viewId,
        id: viewId,
        summary: `Removed view "${bv.title}" (${viewId}).`
      });
    } else if (bv && av) {
      changes.push(...diffView(viewId, bv, av));
    }
  }
  return changes;
}
// src/schema/validate.ts
var ID_RE = /^[a-z0-9][a-z0-9._-]{0,79}$/;
var TARGET_REF_RE = /^[a-z0-9][a-z0-9._/-]{0,120}(#[a-z0-9][a-z0-9._-]{0,79})?$/;
var SIGNAL_RE = /^[a-z0-9][a-z0-9._-]*\.v[1-9][0-9]*$/;
var SECRET_RE = /\b(?:sk-[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{10,}|xoxb-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{12,})/;
var TONES = new Set([
  "neutral",
  "anchor",
  "internal",
  "external",
  "decision",
  "positive",
  "fast",
  "negative",
  "judgment"
]);
var STATUS_STATES = new Set(["live", "pilot", "shadow", "paused", "draft", "closed", "readonly"]);
var ACTOR_KINDS = new Set(["internal", "external", "human", "schedule"]);
var LAYOUT_MODES = new Set(["hub", "flow", "tiers", "topology"]);
var DIRECTIONS = new Set(["TB", "LR"]);
var ZONE_KINDS = new Set(["stage", "boundary", "lane"]);
var ZONE_BORDERS = new Set(["solid", "dashed", "none"]);
var ZONE_ARRANGES = new Set(["flow", "row", "column", "tracks"]);
var ZONE_PLACEMENTS = new Set(["stack", "beside"]);
var ZONE_COLUMNS = new Set(["left", "center", "right"]);
var ZONE_SURFACES = new Set(["default", "focal"]);
var ZONE_HUES = new Set(["sapphire", "indigo", "emerald", "burgundy", "amber", "slate", "obsidian"]);
var NODE_KINDS = new Set([
  "hub",
  "group",
  "unit",
  "trigger",
  "step",
  "decision",
  "ensemble",
  "outcome",
  "terminal",
  "portal",
  "routine"
]);
var NODE_BORDERS = new Set(["plain", "strong", "dashed", "dotted"]);
var QUORUMS = new Set(["all", "majority", "any"]);
var NOTIFY_MODES = new Set(["silent", "brief", "alert", "summary"]);
var EDGE_KINDS = new Set(["flow", "branch", "handoff", "return", "fallback", "loop", "relation"]);
var EDGE_STYLES = new Set(["solid", "dashed", "dotted"]);
var PORT_HINTS = new Set(["auto", "east", "south", "north", "west"]);
var BUS_KINDS = new Set(["splitter", "collector", "outcome-bar", "manifold"]);
var INTERSECTION_DIRS = new Set(["inbound", "outbound", "bidirectional"]);
var STRIP_KINDS = new Set(["control", "safety", "notice"]);
var KPI_UNITS = new Set(["count", "percent", "currency", "duration", "rate", "state"]);
var KPI_GOOD = new Set(["up", "down", "band"]);
var CONTROL_KINDS = new Set(["stop-resume", "mode-switch", "replay"]);
var PARITY_NODE_KINDS = new Set(["outcome", "step", "decision", "unit"]);
function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function validateDocument(input, opts) {
  const errors = [];
  const warnings = [];
  const detectedProfile = opts?.profile ?? (isPlainObject(input) && isPlainObject(input.ext) && input.ext.profile === "legacy-plan-v1" ? "legacy-plan-v1" : "strict");
  const strict = detectedProfile === "strict";
  const err = (code, path, message) => {
    errors.push({ code, path, message, severity: "error" });
  };
  const warn = (code, path, message) => {
    warnings.push({ code, path, message, severity: "warning" });
  };
  const checkAllowedKeys = (obj, allowed, path) => {
    for (const key of Object.keys(obj)) {
      if (!allowed.has(key)) {
        err("additional-property", `${path}.${key}`, `Unexpected property "${key}".`);
      }
    }
  };
  const checkString = (val, path, limits = {}) => {
    if (val === undefined) {
      if (limits.required)
        err("required", path, "Missing required string.");
      return;
    }
    if (typeof val !== "string") {
      err("type", path, "Expected string.");
      return;
    }
    if (limits.min !== undefined && val.length < limits.min) {
      err("min-length", path, `String length ${val.length} is shorter than minimum ${limits.min}.`);
    }
    if (limits.max !== undefined && val.length > limits.max) {
      if (strict || !limits.relaxMax) {
        err("max-length", path, `String length ${val.length} exceeds maximum ${limits.max}.`);
      } else {
        warn("max-length-legacy", path, `String length ${val.length} exceeds strict cap ${limits.max}.`);
      }
    }
    if (limits.pattern && !limits.pattern.test(val)) {
      err("pattern", path, `String "${val}" does not match required pattern.`);
    }
  };
  const EM_DASH = String.fromCharCode(8212);
  const scanStrings = (val, path) => {
    if (typeof val === "string") {
      if (val.includes(EM_DASH)) {
        if (strict) {
          err("em-dash", path, "Unicode U+2014 em dash is disallowed in strict profile.");
        } else {
          warn("em-dash", path, "Unicode U+2014 em dash found in legacy document.");
        }
      }
      if (SECRET_RE.test(val)) {
        err("secret-hygiene", path, "String matches a restricted credential prefix.");
      }
      return;
    }
    if (Array.isArray(val)) {
      for (let i = 0;i < val.length; i++)
        scanStrings(val[i], `${path}[${i}]`);
      return;
    }
    if (isPlainObject(val)) {
      for (const [k, v] of Object.entries(val))
        scanStrings(v, `${path}.${k}`);
    }
  };
  if (!isPlainObject(input)) {
    err("type", "$", "Document root must be an object.");
    return { valid: false, errors, warnings };
  }
  scanStrings(input, "$");
  checkAllowedKeys(input, new Set([
    "schema_version",
    "id",
    "eyebrow",
    "title",
    "subtitle",
    "status",
    "cadence",
    "actors",
    "root_view",
    "views",
    "tabs",
    "sync",
    "ext"
  ]), "$");
  if (input.schema_version !== "workflow.v1") {
    err("schema-version", "$.schema_version", 'schema_version must be "workflow.v1".');
  }
  checkString(input.id, "$.id", { required: true, pattern: ID_RE });
  checkString(input.eyebrow, "$.eyebrow", { min: 1, max: 48 });
  checkString(input.title, "$.title", { required: true, min: 1, max: 72, relaxMax: true });
  checkString(input.subtitle, "$.subtitle", { max: 140, relaxMax: true });
  checkString(input.cadence, "$.cadence", { max: 72 });
  checkString(input.root_view, "$.root_view", { required: true, pattern: ID_RE });
  if (input.status !== undefined) {
    if (!isPlainObject(input.status)) {
      err("type", "$.status", "status must be an object.");
    } else {
      checkAllowedKeys(input.status, new Set(["label", "state"]), "$.status");
      checkString(input.status.label, "$.status.label", { required: true, min: 1, max: 28 });
      if (typeof input.status.state !== "string" || !STATUS_STATES.has(input.status.state)) {
        err("enum", "$.status.state", "Invalid status.state.");
      }
    }
  }
  const actorIds = new Set;
  if (input.actors !== undefined) {
    if (!isPlainObject(input.actors)) {
      err("type", "$.actors", "actors must be an object.");
    } else {
      for (const [aId, actor] of Object.entries(input.actors)) {
        actorIds.add(aId);
        const aPath = `$.actors.${aId}`;
        if (!ID_RE.test(aId))
          err("pattern", aPath, "Invalid actor key.");
        if (!isPlainObject(actor)) {
          err("type", aPath, "Actor must be an object.");
          continue;
        }
        checkAllowedKeys(actor, new Set(["label", "kind", "tone"]), aPath);
        checkString(actor.label, `${aPath}.label`, { required: true, min: 1, max: 36 });
        if (typeof actor.kind !== "string" || !ACTOR_KINDS.has(actor.kind)) {
          err("enum", `${aPath}.kind`, "Invalid actor.kind.");
        }
        if (actor.tone !== undefined && (typeof actor.tone !== "string" || !TONES.has(actor.tone))) {
          err("enum", `${aPath}.tone`, "Invalid actor.tone.");
        }
      }
    }
  }
  if (input.sync !== undefined) {
    if (!isPlainObject(input.sync)) {
      err("type", "$.sync", "sync must be an object.");
    } else {
      checkAllowedKeys(input.sync, new Set(["sources", "inventory_cmd", "parity"]), "$.sync");
      if (!Array.isArray(input.sync.sources) || input.sync.sources.length < 1) {
        err("required", "$.sync.sources", "sync.sources must be a non-empty array.");
      } else {
        input.sync.sources.forEach((s, idx) => checkString(s, `$.sync.sources[${idx}]`, { min: 1, max: 160 }));
      }
      checkString(input.sync.inventory_cmd, "$.sync.inventory_cmd", { max: 160 });
      if (input.sync.parity !== undefined) {
        if (!Array.isArray(input.sync.parity)) {
          err("type", "$.sync.parity", "sync.parity must be an array.");
        } else {
          input.sync.parity.forEach((p, idx) => {
            const pPath = `$.sync.parity[${idx}]`;
            if (!isPlainObject(p)) {
              err("type", pPath, "Parity entry must be an object.");
              return;
            }
            checkAllowedKeys(p, new Set(["file", "symbol", "node_kind"]), pPath);
            checkString(p.file, `${pPath}.file`, { required: true, min: 1, max: 160 });
            checkString(p.symbol, `${pPath}.symbol`, { required: true, min: 1, max: 96 });
            if (typeof p.node_kind !== "string" || !PARITY_NODE_KINDS.has(p.node_kind)) {
              err("enum", `${pPath}.node_kind`, "Invalid parity node_kind.");
            }
          });
        }
      }
    }
  }
  const validateDetail = (detail, path) => {
    if (detail === undefined)
      return;
    if (!isPlainObject(detail)) {
      err("type", path, "detail must be an object.");
      return;
    }
    checkAllowedKeys(detail, new Set(["summary", "bullets", "rules", "fallback", "effects", "facts", "links", "source"]), path);
    checkString(detail.summary, `${path}.summary`, { max: 220, relaxMax: true });
    checkString(detail.fallback, `${path}.fallback`, { max: 220, relaxMax: true });
    if (detail.bullets !== undefined) {
      if (!Array.isArray(detail.bullets))
        err("type", `${path}.bullets`, "bullets must be an array.");
      else {
        if (strict && detail.bullets.length > 6)
          err("max-items", `${path}.bullets`, "Max 6 bullets.");
        detail.bullets.forEach((b, i) => checkString(b, `${path}.bullets[${i}]`, { min: 1, max: 130, relaxMax: true }));
      }
    }
    if (detail.effects !== undefined) {
      if (!Array.isArray(detail.effects))
        err("type", `${path}.effects`, "effects must be an array.");
      else {
        if (strict && detail.effects.length > 5)
          err("max-items", `${path}.effects`, "Max 5 effects.");
        detail.effects.forEach((ef, i) => checkString(ef, `${path}.effects[${i}]`, { min: 1, max: 110, relaxMax: true }));
      }
    }
    if (detail.rules !== undefined) {
      if (!Array.isArray(detail.rules))
        err("type", `${path}.rules`, "rules must be an array.");
      else {
        if (strict && detail.rules.length > 8)
          err("max-items", `${path}.rules`, "Max 8 rules.");
        detail.rules.forEach((r, i) => {
          const rp = `${path}.rules[${i}]`;
          if (!isPlainObject(r)) {
            err("type", rp, "Rule must be an object.");
            return;
          }
          checkAllowedKeys(r, new Set(["label", "ref", "binds"]), rp);
          checkString(r.label, `${rp}.label`, { required: true, min: 1, max: 36, relaxMax: true });
          checkString(r.ref, `${rp}.ref`, { max: 120 });
          checkString(r.binds, `${rp}.binds`, { max: 64 });
        });
      }
    }
    if (detail.facts !== undefined) {
      if (!Array.isArray(detail.facts))
        err("type", `${path}.facts`, "facts must be an array.");
      else {
        if (strict && detail.facts.length > 6)
          err("max-items", `${path}.facts`, "Max 6 facts.");
        detail.facts.forEach((f, i) => {
          const fp = `${path}.facts[${i}]`;
          if (!isPlainObject(f)) {
            err("type", fp, "Fact must be an object.");
            return;
          }
          checkAllowedKeys(f, new Set(["label", "value"]), fp);
          checkString(f.label, `${fp}.label`, { required: true, min: 1, max: 32, relaxMax: true });
          checkString(f.value, `${fp}.value`, { required: true, min: 1, max: 64, relaxMax: true });
        });
      }
    }
    if (detail.links !== undefined) {
      if (!Array.isArray(detail.links))
        err("type", `${path}.links`, "links must be an array.");
      else {
        if (strict && detail.links.length > 6)
          err("max-items", `${path}.links`, "Max 6 links.");
        detail.links.forEach((l, i) => {
          const lp = `${path}.links[${i}]`;
          if (!isPlainObject(l)) {
            err("type", lp, "Link must be an object.");
            return;
          }
          checkAllowedKeys(l, new Set(["label", "ref"]), lp);
          checkString(l.label, `${lp}.label`, { required: true, min: 1, max: 40 });
          checkString(l.ref, `${lp}.ref`, { required: true, min: 1, max: 160 });
        });
      }
    }
    if (detail.source !== undefined) {
      if (!Array.isArray(detail.source))
        err("type", `${path}.source`, "source must be an array.");
      else {
        if (strict && detail.source.length > 6)
          err("max-items", `${path}.source`, "Max 6 source bindings.");
        detail.source.forEach((s, i) => {
          const sp = `${path}.source[${i}]`;
          if (!isPlainObject(s)) {
            err("type", sp, "Source binding must be an object.");
            return;
          }
          checkAllowedKeys(s, new Set(["path", "symbol", "constant", "equals"]), sp);
          checkString(s.path, `${sp}.path`, { required: true, min: 1, max: 200 });
          checkString(s.symbol, `${sp}.symbol`, { min: 1, max: 96 });
          checkString(s.constant, `${sp}.constant`, { min: 1, max: 96 });
          if (s.equals !== undefined && typeof s.equals !== "string" && typeof s.equals !== "number" && typeof s.equals !== "boolean") {
            err("type", `${sp}.equals`, "equals must be string, number, or boolean.");
          }
        });
      }
    }
  };
  if (!isPlainObject(input.views) || Object.keys(input.views).length < 1) {
    err("required", "$.views", "views must be a non-empty object.");
    return { valid: false, errors, warnings };
  }
  if (typeof input.root_view === "string" && !(input.root_view in input.views)) {
    err("root-view-missing", "$.root_view", `root_view "${input.root_view}" not found in views.`);
  }
  if (input.tabs !== undefined) {
    if (!Array.isArray(input.tabs)) {
      err("type", "$.tabs", "tabs must be an array.");
    } else {
      input.tabs.forEach((t, idx) => {
        const tp = `$.tabs[${idx}]`;
        if (!isPlainObject(t)) {
          err("type", tp, "Tab must be an object.");
          return;
        }
        checkAllowedKeys(t, new Set(["id", "label", "view_id"]), tp);
        checkString(t.id, `${tp}.id`, { required: true, pattern: ID_RE });
        checkString(t.label, `${tp}.label`, { required: true, min: 1, max: 36 });
        checkString(t.view_id, `${tp}.view_id`, { required: true, pattern: ID_RE });
        if (typeof t.view_id === "string" && !(t.view_id in input.views)) {
          err("tab-view-missing", `${tp}.view_id`, `Tab view_id "${t.view_id}" does not exist.`);
        }
      });
    }
  }
  for (const [viewKey, rawView] of Object.entries(input.views)) {
    const vp = `$.views.${viewKey}`;
    if (!isPlainObject(rawView)) {
      err("type", vp, "View must be an object.");
      continue;
    }
    checkAllowedKeys(rawView, new Set([
      "id",
      "title",
      "summary",
      "layout",
      "direction",
      "center_node_id",
      "zones",
      "nodes",
      "edges",
      "buses",
      "intersections",
      "strips",
      "panel",
      "examples"
    ]), vp);
    checkString(rawView.id, `${vp}.id`, { required: true, pattern: ID_RE });
    if (rawView.id !== viewKey) {
      err("view-id-mismatch", `${vp}.id`, `View id "${String(rawView.id)}" must match key "${viewKey}".`);
    }
    checkString(rawView.title, `${vp}.title`, { required: true, min: 1, max: 64, relaxMax: true });
    checkString(rawView.summary, `${vp}.summary`, { max: 160, relaxMax: true });
    if (typeof rawView.layout !== "string" || !LAYOUT_MODES.has(rawView.layout)) {
      err("enum", `${vp}.layout`, "Invalid view.layout.");
    }
    if (rawView.direction !== undefined && (typeof rawView.direction !== "string" || !DIRECTIONS.has(rawView.direction))) {
      err("enum", `${vp}.direction`, "Invalid view.direction.");
    }
    const allViewIds = new Set;
    const zoneIds = new Set;
    const nodeIds = new Set;
    const endpointIds = new Set;
    const registerId = (id, path, bucket) => {
      if (typeof id !== "string")
        return;
      if (allViewIds.has(id)) {
        err("duplicate-id", path, `Duplicate id "${id}" within view "${viewKey}".`);
      }
      allViewIds.add(id);
      if (bucket === "zone") {
        zoneIds.add(id);
        endpointIds.add(id);
      } else if (bucket === "node") {
        nodeIds.add(id);
        endpointIds.add(id);
      }
    };
    const rawZones = Array.isArray(rawView.zones) ? rawView.zones : [];
    if (rawView.zones !== undefined && !Array.isArray(rawView.zones)) {
      err("type", `${vp}.zones`, "zones must be an array.");
    }
    if (strict && rawZones.length > 8) {
      err("max-items", `${vp}.zones`, `View has ${rawZones.length} zones; maximum is 8.`);
    }
    rawZones.forEach((z, idx) => {
      const zp = `${vp}.zones[${idx}]`;
      if (!isPlainObject(z)) {
        err("type", zp, "Zone must be an object.");
        return;
      }
      checkAllowedKeys(z, new Set([
        "id",
        "kind",
        "label",
        "note",
        "actor",
        "tone",
        "border",
        "arrange",
        "placement",
        "beside_zone_id",
        "column",
        "surface",
        "hue",
        "order"
      ]), zp);
      checkString(z.id, `${zp}.id`, { required: true, pattern: ID_RE });
      registerId(z.id, `${zp}.id`, "zone");
      if (typeof z.kind !== "string" || !ZONE_KINDS.has(z.kind))
        err("enum", `${zp}.kind`, "Invalid zone.kind.");
      checkString(z.label, `${zp}.label`, { required: true, min: 1, max: 48, relaxMax: true });
      checkString(z.note, `${zp}.note`, { max: 48, relaxMax: true });
      if (z.actor !== undefined && (typeof z.actor !== "string" || !actorIds.has(z.actor))) {
        err("unknown-actor", `${zp}.actor`, `Actor "${String(z.actor)}" is not declared in doc.actors.`);
      }
      if (z.tone !== undefined && (typeof z.tone !== "string" || !TONES.has(z.tone))) {
        err("enum", `${zp}.tone`, "Invalid zone.tone.");
      }
      if (z.border !== undefined && (typeof z.border !== "string" || !ZONE_BORDERS.has(z.border))) {
        err("enum", `${zp}.border`, "Invalid zone.border.");
      }
      if (z.arrange !== undefined && (typeof z.arrange !== "string" || !ZONE_ARRANGES.has(z.arrange))) {
        err("enum", `${zp}.arrange`, "Invalid zone.arrange.");
      }
      if (z.placement !== undefined && (typeof z.placement !== "string" || !ZONE_PLACEMENTS.has(z.placement))) {
        err("enum", `${zp}.placement`, "Invalid zone.placement.");
      }
      if (z.column !== undefined && (typeof z.column !== "string" || !ZONE_COLUMNS.has(z.column))) {
        err("enum", `${zp}.column`, "Invalid zone.column.");
      }
      if (z.surface !== undefined && (typeof z.surface !== "string" || !ZONE_SURFACES.has(z.surface))) {
        err("enum", `${zp}.surface`, "Invalid zone.surface.");
      }
      if (z.hue !== undefined && (typeof z.hue !== "string" || !ZONE_HUES.has(z.hue))) {
        err("enum", `${zp}.hue`, "Invalid zone.hue.");
      }
      if (z.order !== undefined && (!Number.isInteger(z.order) || z.order < 0)) {
        err("type", `${zp}.order`, "zone.order must be a non-negative integer.");
      }
    });
    rawZones.forEach((z, idx) => {
      if (isPlainObject(z) && z.beside_zone_id !== undefined) {
        if (typeof z.beside_zone_id !== "string" || !zoneIds.has(z.beside_zone_id)) {
          err("missing-ref", `${vp}.zones[${idx}].beside_zone_id`, `beside_zone_id "${String(z.beside_zone_id)}" does not resolve to a zone in this view.`);
        }
      }
    });
    const rawNodes = Array.isArray(rawView.nodes) ? rawView.nodes : [];
    if (!Array.isArray(rawView.nodes) || rawNodes.length < 1) {
      err("required", `${vp}.nodes`, "nodes must be a non-empty array.");
    }
    if (strict && rawNodes.length > 40) {
      err("max-items", `${vp}.nodes`, `View has ${rawNodes.length} nodes; maximum is 40.`);
    }
    const nodesByZone = new Map;
    const parsedNodes = [];
    rawNodes.forEach((n, idx) => {
      const np = `${vp}.nodes[${idx}]`;
      if (!isPlainObject(n)) {
        err("type", np, "Node must be an object.");
        return;
      }
      parsedNodes.push(n);
      checkAllowedKeys(n, new Set([
        "id",
        "was",
        "entity_id",
        "kind",
        "zone_id",
        "actor",
        "tone",
        "border",
        "standby",
        "label",
        "summary",
        "schedule",
        "badges",
        "visual_key",
        "members",
        "quorum",
        "inline_fallback",
        "guards",
        "notify",
        "metric_id",
        "binds",
        "drill_to",
        "change_mark",
        "detail"
      ]), np);
      checkString(n.id, `${np}.id`, { required: true, pattern: ID_RE });
      registerId(n.id, `${np}.id`, "node");
      if (typeof n.kind !== "string" || !NODE_KINDS.has(n.kind)) {
        err("enum", `${np}.kind`, "Invalid node.kind.");
      }
      checkString(n.label, `${np}.label`, { required: true, min: 1, max: 40, relaxMax: true });
      checkString(n.summary, `${np}.summary`, { max: 64, relaxMax: true });
      checkString(n.schedule, `${np}.schedule`, { min: 1, max: 32 });
      checkString(n.entity_id, `${np}.entity_id`, { min: 1, max: 96 });
      checkString(n.visual_key, `${np}.visual_key`, { min: 1, max: 48 });
      checkString(n.metric_id, `${np}.metric_id`, { pattern: ID_RE });
      checkString(n.binds, `${np}.binds`, { min: 1, max: 64 });
      if (n.was !== undefined) {
        if (!Array.isArray(n.was))
          err("type", `${np}.was`, "was must be an array.");
        else
          n.was.forEach((w, i) => checkString(w, `${np}.was[${i}]`, { pattern: ID_RE }));
      }
      if (n.zone_id !== undefined) {
        if (typeof n.zone_id !== "string" || !zoneIds.has(n.zone_id)) {
          err("missing-ref", `${np}.zone_id`, `zone_id "${String(n.zone_id)}" not found.`);
        } else if (typeof n.id === "string") {
          const list = nodesByZone.get(n.zone_id) ?? [];
          list.push(n.id);
          nodesByZone.set(n.zone_id, list);
        }
      }
      if (n.actor !== undefined && (typeof n.actor !== "string" || !actorIds.has(n.actor))) {
        err("unknown-actor", `${np}.actor`, `Actor "${String(n.actor)}" not found in doc.actors.`);
      }
      if (n.tone !== undefined && (typeof n.tone !== "string" || !TONES.has(n.tone))) {
        err("enum", `${np}.tone`, "Invalid node.tone.");
      }
      if (n.border !== undefined && (typeof n.border !== "string" || !NODE_BORDERS.has(n.border))) {
        err("enum", `${np}.border`, "Invalid node.border.");
      }
      if (n.standby !== undefined && typeof n.standby !== "boolean") {
        err("type", `${np}.standby`, "standby must be boolean.");
      }
      if (n.badges !== undefined) {
        if (!Array.isArray(n.badges))
          err("type", `${np}.badges`, "badges must be an array.");
        else {
          if (strict && n.badges.length > 2)
            err("max-items", `${np}.badges`, "Max 2 badges per node.");
          n.badges.forEach((b, i) => checkString(b, `${np}.badges[${i}]`, { min: 1, max: 24 }));
        }
      }
      if (n.members !== undefined) {
        if (!Array.isArray(n.members))
          err("type", `${np}.members`, "members must be an array.");
        else {
          if (strict && n.members.length > 4)
            err("max-items", `${np}.members`, "Max 4 members.");
          n.members.forEach((m, i) => checkString(m, `${np}.members[${i}]`, { min: 1, max: 24 }));
        }
      }
      if (n.quorum !== undefined && (typeof n.quorum !== "string" || !QUORUMS.has(n.quorum))) {
        err("enum", `${np}.quorum`, "Invalid quorum.");
      }
      if (n.notify !== undefined && (typeof n.notify !== "string" || !NOTIFY_MODES.has(n.notify))) {
        err("enum", `${np}.notify`, "Invalid notify.");
      }
      if (n.inline_fallback !== undefined) {
        if (!isPlainObject(n.inline_fallback)) {
          err("type", `${np}.inline_fallback`, "inline_fallback must be an object.");
        } else {
          checkAllowedKeys(n.inline_fallback, new Set(["label", "summary"]), `${np}.inline_fallback`);
          checkString(n.inline_fallback.label, `${np}.inline_fallback.label`, { required: true, min: 1, max: 28 });
          checkString(n.inline_fallback.summary, `${np}.inline_fallback.summary`, { required: true, min: 1, max: 56 });
        }
      }
      if (n.guards !== undefined) {
        if (!isPlainObject(n.guards)) {
          err("type", `${np}.guards`, "guards must be an object.");
        } else {
          checkAllowedKeys(n.guards, new Set(["label", "items"]), `${np}.guards`);
          checkString(n.guards.label, `${np}.guards.label`, { required: true, min: 1, max: 24 });
          if (!Array.isArray(n.guards.items) || n.guards.items.length < 1 || n.guards.items.length > 4) {
            err("range", `${np}.guards.items`, "guards.items must have 1 to 4 entries.");
          } else {
            n.guards.items.forEach((gi, i) => checkString(gi, `${np}.guards.items[${i}]`, { min: 1, max: 48 }));
          }
        }
      }
      if (n.drill_to !== undefined) {
        if (!isPlainObject(n.drill_to)) {
          err("type", `${np}.drill_to`, "drill_to must be an object.");
        } else {
          checkAllowedKeys(n.drill_to, new Set(["target", "view_id", "focus_node_id", "presentation"]), `${np}.drill_to`);
          checkString(n.drill_to.target, `${np}.drill_to.target`, { required: true, pattern: TARGET_REF_RE });
          checkString(n.drill_to.view_id, `${np}.drill_to.view_id`, { pattern: ID_RE });
          checkString(n.drill_to.focus_node_id, `${np}.drill_to.focus_node_id`, { pattern: ID_RE });
          if (n.drill_to.presentation !== undefined && n.drill_to.presentation !== "replace" && n.drill_to.presentation !== "split") {
            err("enum", `${np}.drill_to.presentation`, "Invalid presentation.");
          }
        }
      }
      if (n.change_mark !== undefined) {
        if (!isPlainObject(n.change_mark)) {
          err("type", `${np}.change_mark`, "change_mark must be an object.");
        } else {
          checkAllowedKeys(n.change_mark, new Set(["kind", "explanation", "ref_id"]), `${np}.change_mark`);
          if (n.change_mark.kind !== "added" && n.change_mark.kind !== "updated") {
            err("enum", `${np}.change_mark.kind`, "Invalid change_mark.kind.");
          }
          checkString(n.change_mark.explanation, `${np}.change_mark.explanation`, {
            required: true,
            min: 1,
            max: 220
          });
          checkString(n.change_mark.ref_id, `${np}.change_mark.ref_id`, { max: 64 });
        }
      }
      validateDetail(n.detail, `${np}.detail`);
      if (n.kind === "ensemble") {
        if (!Array.isArray(n.members) || n.members.length < 2) {
          err("ensemble-members", `${np}.members`, "Ensemble node must declare at least 2 members.");
        }
      }
      if (n.kind === "decision" && strict && typeof n.label === "string" && n.label.length > 28) {
        err("decision-label-length", `${np}.label`, "Decision label must be <= 28 chars in strict profile.");
      }
    });
    if (rawView.layout === "hub") {
      if (typeof rawView.center_node_id !== "string" || !nodeIds.has(rawView.center_node_id)) {
        err("hub-center-missing", `${vp}.center_node_id`, "Hub layout requires center_node_id referencing an existing node in the view.");
      }
    }
    if (rawView.layout === "topology" && rawZones.length < 1) {
      err("topology-zones-missing", `${vp}.zones`, "Topology layout requires at least one declared zone.");
    }
    const rawEdges = Array.isArray(rawView.edges) ? rawView.edges : [];
    if (!Array.isArray(rawView.edges)) {
      err("required", `${vp}.edges`, "edges must be an array.");
    }
    const decisionOutLabels = new Map;
    const flowAdj = new Map;
    const addAdj = (from, to) => {
      const fromNodes = zoneIds.has(from) ? nodesByZone.get(from) ?? [] : [from];
      const toNodes = zoneIds.has(to) ? nodesByZone.get(to) ?? [] : [to];
      for (const fn of fromNodes) {
        const set = flowAdj.get(fn) ?? new Set;
        for (const tn of toNodes)
          set.add(tn);
        flowAdj.set(fn, set);
      }
    };
    rawEdges.forEach((e, idx) => {
      const ep = `${vp}.edges[${idx}]`;
      if (!isPlainObject(e)) {
        err("type", ep, "Edge must be an object.");
        return;
      }
      checkAllowedKeys(e, new Set(["id", "from", "to", "kind", "label", "tone", "style", "port_hint", "bidirectional", "detail"]), ep);
      checkString(e.id, `${ep}.id`, { required: true, pattern: ID_RE });
      registerId(e.id, `${ep}.id`, "other");
      checkString(e.from, `${ep}.from`, { required: true, pattern: ID_RE });
      checkString(e.to, `${ep}.to`, { required: true, pattern: ID_RE });
      if (typeof e.from === "string" && !endpointIds.has(e.from)) {
        err("missing-ref", `${ep}.from`, `Edge from "${e.from}" does not exist in view.`);
      }
      if (typeof e.to === "string" && !endpointIds.has(e.to)) {
        err("missing-ref", `${ep}.to`, `Edge to "${e.to}" does not exist in view.`);
      }
      if (e.kind !== undefined && (typeof e.kind !== "string" || !EDGE_KINDS.has(e.kind))) {
        err("enum", `${ep}.kind`, "Invalid edge.kind.");
      }
      checkString(e.label, `${ep}.label`, { max: 32, relaxMax: true });
      if (e.tone !== undefined && (typeof e.tone !== "string" || !TONES.has(e.tone))) {
        err("enum", `${ep}.tone`, "Invalid edge.tone.");
      }
      if (e.style !== undefined && (typeof e.style !== "string" || !EDGE_STYLES.has(e.style))) {
        err("enum", `${ep}.style`, "Invalid edge.style.");
      }
      if (e.port_hint !== undefined && (typeof e.port_hint !== "string" || !PORT_HINTS.has(e.port_hint))) {
        err("enum", `${ep}.port_hint`, "Invalid edge.port_hint.");
      }
      if (e.bidirectional !== undefined && typeof e.bidirectional !== "boolean") {
        err("type", `${ep}.bidirectional`, "bidirectional must be boolean.");
      }
      if (e.detail !== undefined) {
        if (!isPlainObject(e.detail))
          err("type", `${ep}.detail`, "Edge detail must be an object.");
        else {
          checkAllowedKeys(e.detail, new Set(["summary", "contract"]), `${ep}.detail`);
          checkString(e.detail.summary, `${ep}.detail.summary`, { max: 180 });
          checkString(e.detail.contract, `${ep}.detail.contract`, { max: 120 });
        }
      }
      if (typeof e.from === "string" && typeof e.to === "string" && endpointIds.has(e.from) && endpointIds.has(e.to)) {
        const labels = decisionOutLabels.get(e.from) ?? [];
        labels.push(typeof e.label === "string" ? e.label.trim() : "");
        decisionOutLabels.set(e.from, labels);
        if (e.kind !== "loop") {
          addAdj(e.from, e.to);
        }
      }
    });
    const rawBuses = Array.isArray(rawView.buses) ? rawView.buses : [];
    if (rawView.buses !== undefined && !Array.isArray(rawView.buses)) {
      err("type", `${vp}.buses`, "buses must be an array.");
    }
    rawBuses.forEach((b, idx) => {
      const bp = `${vp}.buses[${idx}]`;
      if (!isPlainObject(b)) {
        err("type", bp, "Bus must be an object.");
        return;
      }
      checkAllowedKeys(b, new Set(["id", "kind", "sources", "targets", "trunk_label", "tone"]), bp);
      checkString(b.id, `${bp}.id`, { required: true, pattern: ID_RE });
      registerId(b.id, `${bp}.id`, "other");
      if (typeof b.kind !== "string" || !BUS_KINDS.has(b.kind)) {
        err("enum", `${bp}.kind`, "Invalid bus.kind.");
      }
      checkString(b.trunk_label, `${bp}.trunk_label`, { max: 40 });
      if (b.tone !== undefined && (typeof b.tone !== "string" || !TONES.has(b.tone))) {
        err("enum", `${bp}.tone`, "Invalid bus.tone.");
      }
      const srcs = Array.isArray(b.sources) ? b.sources : [];
      if (!Array.isArray(b.sources) || srcs.length < 1) {
        err("required", `${bp}.sources`, "bus.sources must be non-empty.");
      } else {
        srcs.forEach((s, si) => {
          if (typeof s !== "string" || !endpointIds.has(s)) {
            err("missing-ref", `${bp}.sources[${si}]`, `Bus source "${String(s)}" not found.`);
          }
        });
      }
      const tgts = Array.isArray(b.targets) ? b.targets : [];
      if (!Array.isArray(b.targets) || tgts.length < 1) {
        err("required", `${bp}.targets`, "bus.targets must be non-empty.");
      } else {
        tgts.forEach((t, ti) => {
          const tp = `${bp}.targets[${ti}]`;
          if (!isPlainObject(t)) {
            err("type", tp, "Bus target must be an object.");
            return;
          }
          checkAllowedKeys(t, new Set(["id", "label", "tone"]), tp);
          if (typeof t.id !== "string" || !endpointIds.has(t.id)) {
            err("missing-ref", `${tp}.id`, `Bus target "${String(t.id)}" not found.`);
          }
          checkString(t.label, `${tp}.label`, { max: 32 });
          if (t.tone !== undefined && (typeof t.tone !== "string" || !TONES.has(t.tone))) {
            err("enum", `${tp}.tone`, "Invalid bus target tone.");
          }
          for (const s of srcs) {
            if (typeof s === "string" && endpointIds.has(s) && typeof t.id === "string" && endpointIds.has(t.id)) {
              addAdj(s, t.id);
              const labels = decisionOutLabels.get(s) ?? [];
              labels.push(typeof t.label === "string" ? t.label.trim() : "");
              decisionOutLabels.set(s, labels);
            }
          }
        });
      }
      if (b.kind === "manifold" && strict) {
        if (srcs.length !== 1) {
          err("manifold-source", `${bp}.sources`, "Manifold bus must declare exactly 1 source.");
        }
        if (tgts.length < 2) {
          err("manifold-targets", `${bp}.targets`, "Manifold bus must declare at least 2 targets.");
        }
      }
    });
    const rawIntersections = Array.isArray(rawView.intersections) ? rawView.intersections : [];
    if (rawView.intersections !== undefined && !Array.isArray(rawView.intersections)) {
      err("type", `${vp}.intersections`, "intersections must be an array.");
    }
    rawIntersections.forEach((ix, idx) => {
      const ip = `${vp}.intersections[${idx}]`;
      if (!isPlainObject(ix)) {
        err("type", ip, "Intersection must be an object.");
        return;
      }
      checkAllowedKeys(ix, new Set([
        "id",
        "direction",
        "local_node_id",
        "signal",
        "remote_ref",
        "remote_group_label",
        "remote_unit_label",
        "label",
        "tone",
        "detail"
      ]), ip);
      checkString(ix.id, `${ip}.id`, { required: true, pattern: ID_RE });
      registerId(ix.id, `${ip}.id`, "other");
      if (typeof ix.direction !== "string" || !INTERSECTION_DIRS.has(ix.direction)) {
        err("enum", `${ip}.direction`, "Invalid intersection direction.");
      }
      if (typeof ix.local_node_id !== "string" || !nodeIds.has(ix.local_node_id)) {
        err("missing-ref", `${ip}.local_node_id`, `local_node_id "${String(ix.local_node_id)}" not found.`);
      }
      checkString(ix.signal, `${ip}.signal`, { required: true, pattern: SIGNAL_RE });
      checkString(ix.remote_ref, `${ip}.remote_ref`, { required: true, pattern: TARGET_REF_RE });
      checkString(ix.remote_group_label, `${ip}.remote_group_label`, { required: true, min: 1, max: 28 });
      checkString(ix.remote_unit_label, `${ip}.remote_unit_label`, { required: true, min: 1, max: 36 });
      checkString(ix.label, `${ip}.label`, { required: true, min: 1, max: 48 });
      if (ix.tone !== undefined && (typeof ix.tone !== "string" || !TONES.has(ix.tone))) {
        err("enum", `${ip}.tone`, "Invalid intersection tone.");
      }
      validateDetail(ix.detail, `${ip}.detail`);
    });
    const rawStrips = Array.isArray(rawView.strips) ? rawView.strips : [];
    if (rawView.strips !== undefined && !Array.isArray(rawView.strips)) {
      err("type", `${vp}.strips`, "strips must be an array.");
    }
    rawStrips.forEach((st, idx) => {
      const sp = `${vp}.strips[${idx}]`;
      if (!isPlainObject(st)) {
        err("type", sp, "Strip must be an object.");
        return;
      }
      checkAllowedKeys(st, new Set(["id", "kind", "label", "summary", "cadence", "zone_id", "tone", "items", "detail"]), sp);
      checkString(st.id, `${sp}.id`, { required: true, pattern: ID_RE });
      registerId(st.id, `${sp}.id`, "other");
      if (typeof st.kind !== "string" || !STRIP_KINDS.has(st.kind)) {
        err("enum", `${sp}.kind`, "Invalid strip.kind.");
      }
      checkString(st.label, `${sp}.label`, { required: true, min: 1, max: 64 });
      checkString(st.summary, `${sp}.summary`, { max: 140 });
      checkString(st.cadence, `${sp}.cadence`, { max: 32 });
      if (st.zone_id !== undefined && (typeof st.zone_id !== "string" || !zoneIds.has(st.zone_id))) {
        err("missing-ref", `${sp}.zone_id`, `strip.zone_id "${String(st.zone_id)}" not found.`);
      }
      if (st.tone !== undefined && (typeof st.tone !== "string" || !TONES.has(st.tone))) {
        err("enum", `${sp}.tone`, "Invalid strip.tone.");
      }
      if (st.items !== undefined) {
        if (!Array.isArray(st.items))
          err("type", `${sp}.items`, "strip.items must be an array.");
        else {
          if (strict && st.items.length > 8)
            err("max-items", `${sp}.items`, "Max 8 strip items.");
          st.items.forEach((it, ii) => {
            const ip = `${sp}.items[${ii}]`;
            if (!isPlainObject(it)) {
              err("type", ip, "Strip item must be an object.");
              return;
            }
            checkAllowedKeys(it, new Set(["id", "label", "summary", "trigger", "recovery", "targets", "binds", "detail"]), ip);
            checkString(it.id, `${ip}.id`, { required: true, pattern: ID_RE });
            checkString(it.label, `${ip}.label`, { required: true, min: 1, max: 32 });
            checkString(it.summary, `${ip}.summary`, { max: 64 });
            checkString(it.trigger, `${ip}.trigger`, { max: 120 });
            checkString(it.recovery, `${ip}.recovery`, { max: 120 });
            checkString(it.binds, `${ip}.binds`, { max: 64 });
            if (it.targets !== undefined) {
              if (!Array.isArray(it.targets))
                err("type", `${ip}.targets`, "targets must be an array.");
              else {
                it.targets.forEach((tId, ti) => {
                  if (typeof tId !== "string" || !endpointIds.has(tId)) {
                    err("missing-ref", `${ip}.targets[${ti}]`, `Strip target "${String(tId)}" not found.`);
                  }
                });
              }
            }
            validateDetail(it.detail, `${ip}.detail`);
          });
        }
      }
      validateDetail(st.detail, `${sp}.detail`);
    });
    if (rawView.panel !== undefined) {
      const pp = `${vp}.panel`;
      const panel = rawView.panel;
      if (!isPlainObject(panel)) {
        err("type", pp, "panel must be an object.");
      } else {
        checkAllowedKeys(panel, new Set(["slot", "entity_ref", "default_canvas_ratio", "tabs", "kpis", "controls", "limits", "rule_scope"]), pp);
        checkString(panel.slot, `${pp}.slot`, { required: true, pattern: ID_RE });
        checkString(panel.entity_ref, `${pp}.entity_ref`, { required: true, min: 1, max: 96 });
        if (panel.default_canvas_ratio !== undefined && (typeof panel.default_canvas_ratio !== "number" || panel.default_canvas_ratio < 0.35 || panel.default_canvas_ratio > 0.75)) {
          err("range", `${pp}.default_canvas_ratio`, "default_canvas_ratio must be between 0.35 and 0.75.");
        }
        checkString(panel.rule_scope, `${pp}.rule_scope`, { max: 64 });
        if (panel.tabs !== undefined) {
          if (!Array.isArray(panel.tabs))
            err("type", `${pp}.tabs`, "panel.tabs must be an array.");
          else {
            panel.tabs.forEach((t, ti) => {
              const tp = `${pp}.tabs[${ti}]`;
              if (!isPlainObject(t))
                err("type", tp, "Panel tab must be an object.");
              else {
                checkAllowedKeys(t, new Set(["id", "label"]), tp);
                checkString(t.id, `${tp}.id`, { required: true, pattern: ID_RE });
                checkString(t.label, `${tp}.label`, { required: true, min: 1, max: 24 });
              }
            });
          }
        }
        if (!Array.isArray(panel.kpis) || panel.kpis.length < 1) {
          err("required", `${pp}.kpis`, "panel.kpis must have at least 1 entry.");
        } else {
          if (strict && panel.kpis.length > 8)
            err("max-items", `${pp}.kpis`, "Max 8 KPIs.");
          panel.kpis.forEach((k, ki) => {
            const kp = `${pp}.kpis[${ki}]`;
            if (!isPlainObject(k)) {
              err("type", kp, "KPI must be an object.");
              return;
            }
            checkAllowedKeys(k, new Set(["id", "label", "unit", "window", "good", "floor", "ceiling", "targets", "default_display"]), kp);
            checkString(k.id, `${kp}.id`, { required: true, pattern: ID_RE });
            checkString(k.label, `${kp}.label`, { required: true, min: 1, max: 32 });
            if (typeof k.unit !== "string" || !KPI_UNITS.has(k.unit))
              err("enum", `${kp}.unit`, "Invalid KPI unit.");
            checkString(k.window, `${kp}.window`, { max: 24 });
            if (k.good !== undefined && (typeof k.good !== "string" || !KPI_GOOD.has(k.good))) {
              err("enum", `${kp}.good`, "Invalid KPI good direction.");
            }
            checkString(k.default_display, `${kp}.default_display`, { max: 24 });
            if (k.targets !== undefined) {
              if (!Array.isArray(k.targets))
                err("type", `${kp}.targets`, "targets must be an array.");
              else {
                k.targets.forEach((tId, ti) => {
                  if (typeof tId !== "string" || !endpointIds.has(tId)) {
                    err("missing-ref", `${kp}.targets[${ti}]`, `KPI target "${String(tId)}" not found.`);
                  }
                });
              }
            }
          });
        }
        if (panel.controls !== undefined) {
          if (!Array.isArray(panel.controls))
            err("type", `${pp}.controls`, "controls must be an array.");
          else {
            if (strict && panel.controls.length > 4)
              err("max-items", `${pp}.controls`, "Max 4 controls.");
            panel.controls.forEach((c, ci) => {
              const cp = `${pp}.controls[${ci}]`;
              if (!isPlainObject(c)) {
                err("type", cp, "Control must be an object.");
                return;
              }
              checkAllowedKeys(c, new Set(["id", "kind", "label", "confirm_prompt", "targets"]), cp);
              checkString(c.id, `${cp}.id`, { required: true, pattern: ID_RE });
              if (typeof c.kind !== "string" || !CONTROL_KINDS.has(c.kind)) {
                err("enum", `${cp}.kind`, "Invalid control.kind.");
              }
              checkString(c.label, `${cp}.label`, { required: true, min: 1, max: 36 });
              checkString(c.confirm_prompt, `${cp}.confirm_prompt`, { required: true, min: 1, max: 180 });
              if (c.targets !== undefined && Array.isArray(c.targets)) {
                c.targets.forEach((tId, ti) => {
                  if (typeof tId !== "string" || !endpointIds.has(tId)) {
                    err("missing-ref", `${cp}.targets[${ti}]`, `Control target "${String(tId)}" not found.`);
                  }
                });
              }
            });
          }
        }
        if (panel.limits !== undefined) {
          if (!Array.isArray(panel.limits))
            err("type", `${pp}.limits`, "limits must be an array.");
          else {
            if (strict && panel.limits.length > 6)
              err("max-items", `${pp}.limits`, "Max 6 limits.");
            panel.limits.forEach((l, li) => {
              const lp = `${pp}.limits[${li}]`;
              if (!isPlainObject(l)) {
                err("type", lp, "Limit must be an object.");
                return;
              }
              checkAllowedKeys(l, new Set(["id", "label", "unit", "default_value", "targets"]), lp);
              checkString(l.id, `${lp}.id`, { required: true, pattern: ID_RE });
              checkString(l.label, `${lp}.label`, { required: true, min: 1, max: 36 });
              checkString(l.unit, `${lp}.unit`, { required: true, min: 1, max: 24 });
              checkString(l.default_value, `${lp}.default_value`, { max: 32 });
              if (l.targets !== undefined && Array.isArray(l.targets)) {
                l.targets.forEach((tId, ti) => {
                  if (typeof tId !== "string" || !endpointIds.has(tId)) {
                    err("missing-ref", `${lp}.targets[${ti}]`, `Limit target "${String(tId)}" not found.`);
                  }
                });
              }
            });
          }
        }
      }
    }
    const rawExamples = Array.isArray(rawView.examples) ? rawView.examples : [];
    if (rawView.examples !== undefined && !Array.isArray(rawView.examples)) {
      err("type", `${vp}.examples`, "examples must be an array.");
    }
    rawExamples.forEach((ex, idx) => {
      const xp = `${vp}.examples[${idx}]`;
      if (!isPlainObject(ex)) {
        err("type", xp, "Example must be an object.");
        return;
      }
      checkAllowedKeys(ex, new Set(["id", "label", "summary", "batches"]), xp);
      checkString(ex.id, `${xp}.id`, { required: true, pattern: ID_RE });
      checkString(ex.label, `${xp}.label`, { required: true, min: 1, max: 48 });
      checkString(ex.summary, `${xp}.summary`, { max: 140 });
      if (!Array.isArray(ex.batches) || ex.batches.length < 1) {
        err("required", `${xp}.batches`, "example.batches must be non-empty.");
      } else {
        ex.batches.forEach((batch, bi) => {
          if (!Array.isArray(batch) || batch.length < 1) {
            err("required", `${xp}.batches[${bi}]`, "Each batch must be a non-empty array.");
          } else {
            batch.forEach((nId, ni) => {
              if (typeof nId !== "string" || !endpointIds.has(nId)) {
                err("missing-ref", `${xp}.batches[${bi}][${ni}]`, `Example id "${String(nId)}" not found.`);
              }
            });
          }
        });
      }
    });
    for (const n of parsedNodes) {
      if (n.kind === "decision" && typeof n.id === "string") {
        const labels = decisionOutLabels.get(n.id) ?? [];
        if (labels.length < 2) {
          err("decision-branches", `${vp}.nodes[${n.id}]`, `Decision node "${n.id}" must have at least 2 outgoing branches.`);
        }
        if (labels.some((lbl) => !lbl)) {
          err("decision-branch-label", `${vp}.nodes[${n.id}]`, `Every outgoing branch from decision node "${n.id}" must have a non-empty label.`);
        }
      }
    }
    if (rawView.layout === "flow") {
      const triggers = parsedNodes.filter((n) => n.kind === "trigger" && typeof n.id === "string").map((n) => n.id);
      if (triggers.length < 1) {
        err("flow-trigger-missing", `${vp}.nodes`, "Flow layout requires at least one trigger node.");
      } else {
        const visited = new Set;
        const queue = [...triggers];
        while (queue.length > 0) {
          const cur = queue.shift();
          if (visited.has(cur))
            continue;
          visited.add(cur);
          const nexts = flowAdj.get(cur);
          if (nexts) {
            for (const nxt of nexts) {
              if (!visited.has(nxt))
                queue.push(nxt);
            }
          }
        }
        for (const id of nodeIds) {
          if (!visited.has(id)) {
            err("flow-unreachable", `${vp}.nodes[${id}]`, `Node "${id}" is not reachable from any trigger.`);
          }
        }
      }
      const color = new Map;
      let hasCycle = false;
      const dfs = (u) => {
        color.set(u, 1);
        const nexts = flowAdj.get(u);
        if (nexts) {
          for (const v of nexts) {
            const c = color.get(v) ?? 0;
            if (c === 1) {
              hasCycle = true;
              return;
            }
            if (c === 0)
              dfs(v);
            if (hasCycle)
              return;
          }
        }
        color.set(u, 2);
      };
      for (const id of nodeIds) {
        if ((color.get(id) ?? 0) === 0)
          dfs(id);
        if (hasCycle)
          break;
      }
      if (hasCycle) {
        err("flow-cycle", `${vp}.edges`, 'Flow layout contains a cycle outside kind="loop" edges.');
      }
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}
function assertValidDocument(input, opts) {
  const res = validateDocument(input, opts);
  if (!res.valid) {
    const first = res.errors[0];
    throw new Error(`Invalid workflow document: ${first.path}: ${first.message}`);
  }
  return input;
}
export {
  assertValidDocument,
  centerCameraOnPoint,
  clampScale,
  composeCatalog,
  computeCameraFit,
  computeTraceHighlight,
  diffDocuments,
  estimateGuardSize,
  estimateNodeSize,
  fromPlanDiagramV1,
  getFitScaleCap,
  getZoomBounds,
  layoutView,
  measureTextWidth,
  mountWorkflowViewer,
  pointsToRoundedSvgPath,
  renderStandaloneHtml,
  reportScene,
  routeSceneEdges,
  snap8,
  toPlanDiagramV1,
  validateDocument,
  wrapTextLines,
  zoomAboutPoint
};
