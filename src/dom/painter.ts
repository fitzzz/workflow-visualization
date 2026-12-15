import type {
  CameraState,
  LayoutScene,
  LiveState,
  MountOptions,
  NavCrumb,
  PlacedNode,
  WorkflowDocumentV1,
  WorkflowNodeV1,
  WorkflowStripItemV1,
  WorkflowStripV1,
  WorkflowTone,
} from '../schema/types.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

const TONE_HEX: Record<WorkflowTone, string> = {
  neutral: '#475569',
  anchor: '#0b1f44',
  internal: '#1d4ed8',
  external: '#7c3aed',
  decision: '#d97706',
  positive: '#047857',
  fast: '#0f766e',
  negative: '#be123c',
  judgment: '#4338ca',
};

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string | number>
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
  }
  return el;
}

export interface PaintWorldParams {
  scene: LayoutScene;
  svgLayer: SVGSVGElement;
  nodesLayer: HTMLElement;
  pillsLayer: HTMLElement;
  markerPrefix: string;
  live?: LiveState;
  selectedNodeId: string | null;
  highlightedNodeIds: Set<string> | null;
  highlightedEdgeIds: Set<string> | null;
  getNodeAttributes?: MountOptions['getNodeAttributes'];
  renderNodeVisual?: NonNullable<MountOptions['slots']>['renderNodeVisual'];
  onNodeClick: (node: PlacedNode, el: HTMLElement) => void;
  onStripClick: (strip: WorkflowStripV1) => void;
  visualCleanups: Array<() => void>;
}

export function paintWorld(params: PaintWorldParams): void {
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
    visualCleanups,
  } = params;

  for (const fn of visualCleanups) {
    try {
      fn();
    } catch {
      // ignore slot cleanup error
    }
  }
  visualCleanups.length = 0;

  svgLayer.textContent = '';
  nodesLayer.textContent = '';
  pillsLayer.textContent = '';

  const hasFilter = highlightedNodeIds !== null && highlightedNodeIds.size > 0;

  // Defs: semantic destination-colored arrowheads
  const defs = svgEl('defs');
  for (const [tone, color] of Object.entries(TONE_HEX)) {
    const marker = svgEl('marker', {
      id: `${markerPrefix}-arr-${tone}`,
      viewBox: '0 0 10 10',
      refX: 8.5,
      refY: 5,
      markerWidth: 6.5,
      markerHeight: 6.5,
      orient: 'auto-start-reverse',
    });
    const path = svgEl('path', { d: 'M 0 1.2 L 9.5 5 L 0 8.8 z', fill: color });
    marker.appendChild(path);
    defs.appendChild(marker);
  }
  svgLayer.appendChild(defs);

  // 1. Zones (translucent panels, focal high-contrast stacks & dashed boundaries)
  const focalZoneIds = new Set<string>();
  const zonesGroup = svgEl('g', { 'data-wv-layer': 'zones' });
  for (const pz of scene.zones) {
    const { x, y, w, h } = pz.rect;
    const isBoundary = pz.zone.kind === 'boundary';
    const isLane = pz.zone.kind === 'lane';
    const isFocal = pz.zone.surface === 'focal';
    const isSidecarPill = !isBoundary && !isFocal && pz.zone.placement === 'beside' && pz.zone.tone === 'positive';
    if (isFocal) focalZoneIds.add(pz.id);
    const borderMode = pz.zone.border ?? (isBoundary ? 'dashed' : isLane ? 'none' : 'solid');
    const strokeColor =
      isFocal
        ? 'var(--wv-tone-anchor-border)'
        : isBoundary
          ? TONE_HEX[pz.zone.tone ?? 'external']
          : pz.zone.tone
            ? TONE_HEX[pz.zone.tone]
            : '#cbd5e1';

    if (borderMode !== 'none') {
      const rectAttrs: Record<string, string | number> = {
        x,
        y,
        width: w,
        height: h,
        rx: isFocal ? 12 : isBoundary ? 10 : 8,
        fill: isFocal
          ? 'var(--wv-surface-focal)'
          : isBoundary
            ? 'var(--wv-surface-boundary)'
            : 'var(--wv-surface-zone)',
        stroke: strokeColor,
        'stroke-width': isBoundary || isSidecarPill ? 2 : isFocal ? 1.5 : 1.25,
      };
      if (borderMode === 'dashed') {
        rectAttrs['stroke-dasharray'] = '7 4';
      }
      zonesGroup.appendChild(svgEl('rect', rectAttrs));
    }

    // Zone header label
    if (isFocal) {
      const hdrTxt = svgEl('text', {
        x: x + w / 2,
        y: y + 25,
        'text-anchor': 'middle',
        fill: '#e2e8f0',
        'font-size': 11,
        'font-weight': 600,
        'font-family': 'var(--wv-font-mono)',
        'letter-spacing': '0.06em',
      });
      hdrTxt.textContent = pz.zone.label.toUpperCase();
      zonesGroup.appendChild(hdrTxt);
    } else if (isBoundary || isSidecarPill) {
      const pillW = isSidecarPill
        ? Math.max(120, w - 28)
        : Math.min(w - 24, Math.max(120, pz.zone.label.length * 7.2 + 24));
      zonesGroup.appendChild(
        svgEl('rect', {
          x: x + 14,
          y: y + 10,
          width: pillW,
          height: 22,
          rx: 11,
          fill: strokeColor,
        })
      );
      const pillTxt = svgEl('text', {
        x: x + 14 + pillW / 2,
        y: y + 25,
        'text-anchor': 'middle',
        fill: '#ffffff',
        'font-size': 10.5,
        'font-weight': 600,
        'font-family': 'var(--wv-font-mono)',
        'letter-spacing': '0.04em',
      });
      pillTxt.textContent = pz.zone.label.toUpperCase();
      zonesGroup.appendChild(pillTxt);

      if (pz.zone.note) {
        const noteTxt = svgEl('text', {
          x: x + w - 14,
          y: y + 25,
          'text-anchor': 'end',
          fill: strokeColor,
          'font-size': 10,
          'font-weight': 600,
          'font-family': 'var(--wv-font-sans)',
        });
        noteTxt.textContent = pz.zone.note;
        zonesGroup.appendChild(noteTxt);
      }
    } else {
      const lblTxt = svgEl('text', {
        x: x + 14,
        y: y + 23,
        fill: pz.zone.tone ? TONE_HEX[pz.zone.tone] : 'var(--wv-ink-faint)',
        'font-size': 10.5,
        'font-weight': 600,
        'font-family': 'var(--wv-font-mono)',
        'letter-spacing': '0.06em',
      });
      lblTxt.textContent = pz.zone.label.toUpperCase();
      zonesGroup.appendChild(lblTxt);

      if (pz.zone.note) {
        const noteTxt = svgEl('text', {
          x: x + w - 14,
          y: y + 23,
          'text-anchor': 'end',
          fill: 'var(--wv-ink-faint)',
          'font-size': 10,
          'font-family': 'var(--wv-font-sans)',
        });
        noteTxt.textContent = pz.zone.note;
        zonesGroup.appendChild(noteTxt);
      }
    }
  }
  svgLayer.appendChild(zonesGroup);

  // 2. Haloed orthogonal wires
  const edgesGroup = svgEl('g', { 'data-wv-layer': 'edges' });
  for (const edge of scene.edges) {
    const isHighlighted =
      highlightedEdgeIds !== null
        ? highlightedEdgeIds.has(edge.id)
        : hasFilter
          ? highlightedNodeIds!.has(edge.from) && highlightedNodeIds!.has(edge.to)
          : false;
    const isDimmed = hasFilter && !isHighlighted;
    const liveEdge = live?.edges?.[edge.id];
    const strokeColor = liveEdge?.blocked ? TONE_HEX.negative : TONE_HEX[edge.tone] ?? TONE_HEX.neutral;

    const g = svgEl('g', {
      'data-wv-edge': edge.id,
      opacity: isDimmed ? 0.16 : 1,
    });

    // 4px surface crossing halo
    const halo = svgEl('path', {
      d: edge.svgPath,
      fill: 'none',
      stroke: 'var(--wv-canvas-bg)',
      'stroke-width': 4.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'vector-effect': 'non-scaling-stroke',
    });
    g.appendChild(halo);

    const wireAttrs: Record<string, string | number> = {
      d: edge.svgPath,
      fill: 'none',
      stroke: strokeColor,
      'stroke-width': isHighlighted || liveEdge?.active ? 2.4 : edge.kind === 'handoff' || edge.kind === 'return' ? 2.1 : 1.75,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'vector-effect': 'non-scaling-stroke',
      'marker-end': `url(#${markerPrefix}-arr-${edge.tone})`,
    };
    if (edge.bidirectional) {
      wireAttrs['marker-start'] = `url(#${markerPrefix}-arr-${edge.tone})`;
    }
    if (edge.style === 'dashed') {
      wireAttrs['stroke-dasharray'] = '5 3.5';
    } else if (edge.style === 'dotted') {
      wireAttrs['stroke-dasharray'] = '2.5 3.5';
    }
    g.appendChild(svgEl('path', wireAttrs));
    edgesGroup.appendChild(g);

    // Overlay edge pill
    if (edge.label) {
      const pill = document.createElement('div');
      pill.className = 'wv-edge-pill';
      pill.setAttribute('data-tone', edge.label.tone);
      if (isDimmed) pill.setAttribute('data-dimmed', 'true');
      pill.style.left = `${edge.label.x.toFixed(1)}px`;
      pill.style.top = `${edge.label.y.toFixed(1)}px`;
      pill.textContent = edge.label.text;
      pillsLayer.appendChild(pill);
    }
  }
  svgLayer.appendChild(edgesGroup);

  // 3. Decision diamond polygon underlay
  const diamondsGroup = svgEl('g', { 'data-wv-layer': 'diamonds' });
  for (const pn of scene.nodes) {
    if (pn.node.kind !== 'decision') continue;
    const { x, y, w, h } = pn.rect;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const isSel = selectedNodeId === pn.id;
    const isDim = hasFilter && !highlightedNodeIds!.has(pn.id);
    const poly = svgEl('polygon', {
      points: `${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}`,
      fill: 'var(--wv-tone-decision-bg)',
      stroke: isSel ? 'var(--wv-ink)' : 'var(--wv-tone-decision-stroke)',
      'stroke-width': isSel ? 2.6 : 1.8,
      'stroke-linejoin': 'round',
      opacity: isDim ? 0.22 : 1,
    });
    diamondsGroup.appendChild(poly);
  }
  svgLayer.appendChild(diamondsGroup);

  // 4. Semantic HTML DOM Nodes (Layer 2)
  for (const pn of scene.nodes) {
    const n = pn.node;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wv-node';
    btn.setAttribute('data-wv-node', n.id);
    btn.setAttribute('data-diagram-node', n.id);
    btn.setAttribute('data-kind', n.kind);
    if (n.tone) btn.setAttribute('data-tone', n.tone);
    if (n.border) btn.setAttribute('data-border', n.border);
    if (n.standby) btn.setAttribute('data-standby', 'true');
    if (n.zone_id && focalZoneIds.has(n.zone_id)) btn.setAttribute('data-surface', 'focal');
    if (n.change_mark) btn.setAttribute('data-change-mark', n.change_mark.kind);
    if (pn.isPortal) btn.setAttribute('data-wv-portal', 'true');

    if (selectedNodeId === n.id) btn.setAttribute('data-selected', 'true');
    if (hasFilter) {
      if (highlightedNodeIds!.has(n.id)) btn.setAttribute('data-highlighted', 'true');
      else btn.setAttribute('data-dimmed', 'true');
    }

    // Apply optional host attributes (e.g. data-note-anchor)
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

    // Head row (optional visual slot + label/summary)
    const head = document.createElement('div');
    head.className = 'wv-node-head';

    if (n.visual_key && renderNodeVisual) {
      const visEl = document.createElement('div');
      visEl.className = 'wv-node-visual';
      const cleanup = renderNodeVisual(n, visEl);
      if (typeof cleanup === 'function') visualCleanups.push(cleanup);
      head.appendChild(visEl);
    }

    const body = document.createElement('div');
    body.className = 'wv-node-body';

    if (n.schedule) {
      const titleRow = document.createElement('div');
      titleRow.className = 'wv-node-title-row';

      const labelEl = document.createElement('div');
      labelEl.className = 'wv-node-label';
      labelEl.textContent = n.label;
      titleRow.appendChild(labelEl);

      const schedEl = document.createElement('span');
      schedEl.className = 'wv-node-schedule';
      if (n.tone) schedEl.setAttribute('data-tone', n.tone);
      schedEl.textContent = n.schedule;
      titleRow.appendChild(schedEl);

      body.appendChild(titleRow);
    } else {
      const labelEl = document.createElement('div');
      labelEl.className = 'wv-node-label';
      labelEl.textContent = n.label;
      body.appendChild(labelEl);
    }

    if (n.summary && n.kind !== 'decision') {
      const sumEl = document.createElement('div');
      sumEl.className = 'wv-node-summary';
      sumEl.textContent = n.summary;
      body.appendChild(sumEl);
    }

    head.appendChild(body);
    btn.appendChild(head);

    // Ensemble member chips
    if (n.kind === 'ensemble' && n.members && n.members.length > 0) {
      const row = document.createElement('div');
      row.className = 'wv-ensemble-row';
      n.members.forEach((m, idx) => {
        if (idx > 0) {
          const plus = document.createElement('span');
          plus.className = 'wv-member-plus';
          plus.textContent = '+';
          row.appendChild(plus);
        }
        const chip = document.createElement('span');
        chip.className = 'wv-member-chip';
        chip.textContent = m;
        row.appendChild(chip);
      });
      btn.appendChild(row);
    }

    // Compact Tier-1 badges (max 2 authored badges + semantic chips)
    const liveNode = live?.nodes?.[n.id];
    const badgesWrap = document.createElement('div');
    badgesWrap.className = 'wv-node-badges';

    if (n.badges) {
      for (const b of n.badges.slice(0, 2)) {
        const bEl = document.createElement('span');
        bEl.className = 'wv-badge';
        bEl.textContent = b;
        badgesWrap.appendChild(bEl);
      }
    }
    if (liveNode?.badge) {
      const lb = document.createElement('span');
      lb.className = 'wv-badge';
      lb.textContent = liveNode.badge;
      badgesWrap.appendChild(lb);
    }
    if (n.inline_fallback) {
      const fb = document.createElement('span');
      fb.className = 'wv-badge wv-badge-fallback';
      fb.textContent = `Fallback: ${n.inline_fallback.label}`;
      badgesWrap.appendChild(fb);
    }
    if (n.standby) {
      const sb = document.createElement('span');
      sb.className = 'wv-badge';
      sb.textContent = 'Standby';
      badgesWrap.appendChild(sb);
    }
    if (n.notify) {
      const nf = document.createElement('span');
      nf.className = 'wv-badge';
      nf.textContent = n.notify;
      badgesWrap.appendChild(nf);
    }
    if (n.drill_to && !pn.isPortal) {
      const dr = document.createElement('span');
      dr.className = 'wv-badge wv-badge-drill';
      dr.textContent = 'Open ->';
      badgesWrap.appendChild(dr);
    }

    if (badgesWrap.childNodes.length > 0) {
      btn.appendChild(badgesWrap);
    }

    // Live status dot
    if (liveNode?.status) {
      const dot = document.createElement('span');
      dot.className = 'wv-live-dot';
      dot.setAttribute('data-live-status', liveNode.status);
      dot.setAttribute('aria-label', `Status: ${liveNode.status}`);
      btn.appendChild(dot);
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onNodeClick(pn, btn);
    });

    nodesLayer.appendChild(btn);
  }

  // 5. Docked guards boxes under triggers
  for (const g of scene.guards) {
    const box = document.createElement('div');
    box.className = 'wv-guard-box';
    box.setAttribute('role', 'button');
    box.setAttribute('tabindex', '0');
    box.style.left = `${g.rect.x}px`;
    box.style.top = `${g.rect.y}px`;
    box.style.width = `${g.rect.w}px`;
    box.style.minHeight = `${g.rect.h}px`;

    const title = document.createElement('div');
    title.className = 'wv-guard-title';
    title.textContent = `${g.label} (${g.items.length})`;
    box.appendChild(title);

    const ul = document.createElement('ul');
    ul.className = 'wv-guard-list';
    for (const item of g.items) {
      const li = document.createElement('li');
      li.textContent = item;
      ul.appendChild(li);
    }
    box.appendChild(ul);

    const hostPlaced = scene.nodes.find((n) => n.id === g.hostNodeId);
    if (hostPlaced) {
      box.addEventListener('click', (e) => {
        e.stopPropagation();
        onNodeClick(hostPlaced, box);
      });
    }
    nodesLayer.appendChild(box);
  }

  // 6. Zone-scoped strips (e.g., continuous human control strip)
  for (const ps of scene.strips) {
    const el = document.createElement('div');
    el.className = 'wv-world-strip';
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('data-kind', ps.strip.kind);
    el.setAttribute('data-wv-strip', ps.id);
    el.style.left = `${ps.rect.x}px`;
    el.style.top = `${ps.rect.y}px`;
    el.style.width = `${ps.rect.w}px`;
    el.style.minHeight = `${ps.rect.h}px`;

    const left = document.createElement('div');
    const lbl = document.createElement('div');
    lbl.className = 'wv-world-strip-label';
    lbl.textContent = ps.strip.label;
    left.appendChild(lbl);
    if (ps.strip.summary) {
      const sub = document.createElement('div');
      sub.className = 'wv-world-strip-sub';
      sub.textContent = ps.strip.summary;
      left.appendChild(sub);
    }
    el.appendChild(left);

    if (ps.strip.cadence) {
      const cad = document.createElement('span');
      cad.className = 'wv-world-strip-cadence';
      cad.textContent = ps.strip.cadence;
      el.appendChild(cad);
    }

    el.addEventListener('click', (e) => {
      e.stopPropagation();
      onStripClick(ps.strip);
    });
    nodesLayer.appendChild(el);
  }
}

export interface ToolbarRenderParams {
  toolbar: HTMLElement;
  doc: WorkflowDocumentV1;
  scene: LayoutScene;
  stack: NavCrumb[];
  camera: CameraState;
  showBreadcrumbs: boolean;
  showIntersections: boolean;
  traceActive: boolean;
  activeExampleId: string | null;
  hasSplitPanel: boolean;
  panelExpanded: boolean;
  onCrumbClick: (index: number) => void;
  onTabClick: (viewId: string) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onToggleIntersections: () => void;
  onToggleTrace: () => void;
  onPlayExample: (exampleId: string | null) => void;
  onTogglePanel: () => void;
  onPrint: () => void;
}

export function renderToolbar(p: ToolbarRenderParams): void {
  const { toolbar, doc, scene, stack } = p;
  toolbar.textContent = '';

  const left = document.createElement('div');
  left.className = 'wv-toolbar-left';

  if (p.showBreadcrumbs) {
    const nav = document.createElement('nav');
    nav.className = 'wv-breadcrumbs';
    nav.setAttribute('aria-label', 'Workflow navigation');

    stack.forEach((crumb, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.className = 'wv-crumb-sep';
        sep.textContent = '/';
        nav.appendChild(sep);
      }
      if (idx < stack.length - 1) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wv-crumb-btn';
        btn.textContent = crumb.label;
        btn.addEventListener('click', () => p.onCrumbClick(idx));
        nav.appendChild(btn);
      } else {
        const cur = document.createElement('span');
        cur.className = 'wv-crumb-current';
        cur.textContent = crumb.label;
        nav.appendChild(cur);
      }
    });
    left.appendChild(nav);
  }

  if (doc.status || doc.cadence) {
    const meta = document.createElement('div');
    meta.className = 'wv-doc-meta';
    if (doc.status) {
      const pill = document.createElement('span');
      pill.className = 'wv-status-pill';
      pill.setAttribute('data-state', doc.status.state);
      const dot = document.createElement('span');
      dot.className = 'wv-status-dot';
      pill.appendChild(dot);
      pill.appendChild(document.createTextNode(doc.status.label));
      meta.appendChild(pill);
    }
    if (doc.cadence) {
      const cad = document.createElement('span');
      cad.className = 'wv-cadence-text';
      cad.textContent = doc.cadence;
      meta.appendChild(cad);
    }
    left.appendChild(meta);
  }

  if (doc.tabs && doc.tabs.length > 1) {
    const tabs = document.createElement('div');
    tabs.className = 'wv-tabs';
    tabs.setAttribute('role', 'tablist');
    for (const tab of doc.tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wv-tab-btn';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', tab.view_id === scene.view.id ? 'true' : 'false');
      btn.textContent = tab.label;
      btn.addEventListener('click', () => p.onTabClick(tab.view_id));
      tabs.appendChild(btn);
    }
    left.appendChild(tabs);
  }

  const right = document.createElement('div');
  right.className = 'wv-toolbar-right';

  // Zoom controls
  const zoomGroup = document.createElement('div');
  zoomGroup.className = 'wv-btn-group';

  const zOut = document.createElement('button');
  zOut.type = 'button';
  zOut.className = 'wv-btn';
  zOut.setAttribute('aria-label', 'Zoom out');
  zOut.textContent = '-';
  zOut.addEventListener('click', p.onZoomOut);

  const zRead = document.createElement('button');
  zRead.type = 'button';
  zRead.className = 'wv-btn wv-zoom-readout';
  zRead.setAttribute('data-wv-zoom-readout', '');
  zRead.setAttribute('aria-label', 'Reset zoom to fit');
  zRead.textContent = `${Math.round(p.camera.scale * 100)}%`;
  zRead.addEventListener('click', p.onFit);

  const zIn = document.createElement('button');
  zIn.type = 'button';
  zIn.className = 'wv-btn';
  zIn.setAttribute('aria-label', 'Zoom in');
  zIn.textContent = '+';
  zIn.addEventListener('click', p.onZoomIn);

  const fitBtn = document.createElement('button');
  fitBtn.type = 'button';
  fitBtn.className = 'wv-btn';
  fitBtn.textContent = 'Fit';
  fitBtn.addEventListener('click', p.onFit);

  zoomGroup.appendChild(zOut);
  zoomGroup.appendChild(zRead);
  zoomGroup.appendChild(zIn);
  zoomGroup.appendChild(fitBtn);
  right.appendChild(zoomGroup);

  if (scene.view.intersections && scene.view.intersections.length > 0) {
    const ixBtn = document.createElement('button');
    ixBtn.type = 'button';
    ixBtn.className = 'wv-btn';
    ixBtn.setAttribute('aria-pressed', p.showIntersections ? 'true' : 'false');
    ixBtn.textContent = 'Intersections';
    ixBtn.addEventListener('click', p.onToggleIntersections);
    right.appendChild(ixBtn);
  }

  if (scene.view.layout === 'flow') {
    const trBtn = document.createElement('button');
    trBtn.type = 'button';
    trBtn.className = 'wv-btn';
    trBtn.setAttribute('aria-pressed', p.traceActive ? 'true' : 'false');
    trBtn.textContent = 'Trace';
    trBtn.addEventListener('click', p.onToggleTrace);
    right.appendChild(trBtn);
  }

  if (scene.view.examples && scene.view.examples.length > 0) {
    const exBtn = document.createElement('button');
    exBtn.type = 'button';
    exBtn.className = 'wv-btn';
    exBtn.setAttribute('data-wv-example-btn', '');
    exBtn.setAttribute('aria-pressed', p.activeExampleId ? 'true' : 'false');
    exBtn.textContent = p.activeExampleId ? 'Stop example' : 'Show example';
    exBtn.addEventListener('click', () => {
      if (p.activeExampleId) p.onPlayExample(null);
      else p.onPlayExample(scene.view.examples![0].id);
    });
    right.appendChild(exBtn);
  }

  if (p.hasSplitPanel) {
    const panBtn = document.createElement('button');
    panBtn.type = 'button';
    panBtn.className = 'wv-btn';
    panBtn.textContent = p.panelExpanded ? 'Expand canvas' : 'Show panel';
    panBtn.addEventListener('click', p.onTogglePanel);
    right.appendChild(panBtn);
  }

  const printBtn = document.createElement('button');
  printBtn.type = 'button';
  printBtn.className = 'wv-btn';
  printBtn.textContent = 'Print';
  printBtn.addEventListener('click', p.onPrint);
  right.appendChild(printBtn);

  toolbar.appendChild(left);
  toolbar.appendChild(right);
}

export function renderBottomRail(params: {
  container: HTMLElement;
  scene: LayoutScene;
  showLegend: boolean;
  activeSafetyItemId: string | null;
  onSafetyItemClick: (strip: WorkflowStripV1, item: WorkflowStripItemV1) => void;
}): void {
  const { container, scene, showLegend, activeSafetyItemId, onSafetyItemClick } = params;
  container.textContent = '';

  const safetyStrips = scene.globalStrips.filter((s) => s.kind === 'safety');
  const noticeStrips = scene.globalStrips.filter((s) => s.kind === 'notice');
  const controlStrips = scene.globalStrips.filter((s) => s.kind === 'control');

  for (const st of controlStrips) {
    const bar = document.createElement('div');
    bar.className = 'wv-notice-footer';
    bar.style.background = 'var(--wv-tone-judgment-bg)';
    bar.style.color = 'var(--wv-tone-judgment)';
    const lbl = document.createElement('strong');
    lbl.textContent = st.label;
    bar.appendChild(lbl);
    if (st.cadence) {
      const cad = document.createElement('span');
      cad.className = 'wv-cadence-text';
      cad.textContent = st.cadence;
      bar.appendChild(cad);
    }
    container.appendChild(bar);
  }

  for (const st of safetyStrips) {
    const rail = document.createElement('div');
    rail.className = 'wv-safety-rail';
    rail.setAttribute('data-wv-safety-rail', st.id);

    const title = document.createElement('span');
    title.className = 'wv-safety-title';
    title.textContent = st.label;
    rail.appendChild(title);

    for (const item of st.items ?? []) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'wv-safety-chip';
      chip.setAttribute('data-wv-safety-item', item.id);
      chip.setAttribute('aria-pressed', activeSafetyItemId === item.id ? 'true' : 'false');
      chip.textContent = item.label;
      chip.addEventListener('click', () => onSafetyItemClick(st, item));
      rail.appendChild(chip);
    }
    container.appendChild(rail);
  }

  // Auto-generated legend + quiet-mode notice footer
  const hasTrigger = scene.nodes.some((n) => n.node.kind === 'trigger');
  const hasBoundary = scene.zones.some((z) => z.zone.kind === 'boundary');
  const hasDecision = scene.nodes.some((n) => n.node.kind === 'decision');
  const hasRoutine = scene.nodes.some((n) => n.node.kind === 'routine' || !!n.node.schedule);
  const hasInternal = scene.nodes.some((n) => n.node.tone === 'internal' || n.node.kind === 'step');

  if (showLegend || noticeStrips.length > 0) {
    const foot = document.createElement('div');
    foot.className = 'wv-notice-footer';

    if (showLegend) {
      const leg = document.createElement('div');
      leg.className = 'wv-legend';
      const addItem = (kind: string, label: string) => {
        const it = document.createElement('span');
        it.className = 'wv-legend-item';
        const sw = document.createElement('span');
        sw.className = 'wv-legend-swatch';
        sw.setAttribute('data-kind', kind);
        it.appendChild(sw);
        it.appendChild(document.createTextNode(label));
        leg.appendChild(it);
      };
      if (hasTrigger) addItem('trigger', 'Trigger');
      if (hasInternal) addItem('internal', 'Primary Step');
      if (hasBoundary) addItem('external', 'External Boundary');
      if (hasDecision) addItem('decision', 'Decision Gate');
      if (hasRoutine) addItem('routine', 'Scheduled Routine');
      if (leg.childNodes.length > 0) foot.appendChild(leg);
    }

    for (const nt of noticeStrips) {
      const span = document.createElement('span');
      span.setAttribute('data-wv-notice', nt.id);
      span.textContent = nt.summary ? `${nt.label}: ${nt.summary}` : nt.label;
      foot.appendChild(span);
    }

    if (foot.childNodes.length > 0) container.appendChild(foot);
  }
}

export interface InspectorPayload {
  kind: 'node' | 'safety' | 'strip';
  title: string;
  subtitle?: string;
  badges?: string[];
  node?: WorkflowNodeV1;
  placedNode?: PlacedNode;
  safetyItem?: WorkflowStripItemV1;
  strip?: WorkflowStripV1;
  anchorRect?: { left: number; top: number; right: number; bottom: number };
}

export function renderInspector(params: {
  container: HTMLElement;
  viewport: HTMLElement;
  payload: InspectorPayload | null;
  doc: WorkflowDocumentV1;
  resolveRef?: MountOptions['resolveRef'];
  renderDetailExtras?: NonNullable<MountOptions['slots']>['renderDetailExtras'];
  onClose: () => void;
  onDrill: (target: string, viewId?: string, focusNodeId?: string) => void;
  onTrace: (nodeId: string) => void;
  onOpenRef: (ref: string, nodeId?: string) => void;
}): void {
  const { container, viewport, payload, doc } = params;
  container.textContent = '';
  if (!payload) {
    container.style.display = 'none';
    return;
  }

  container.style.display = 'flex';
  const head = document.createElement('div');
  head.className = 'wv-inspector-head';

  const headLeft = document.createElement('div');
  const title = document.createElement('div');
  title.className = 'wv-inspector-title';
  title.textContent = payload.title;
  headLeft.appendChild(title);

  const meta = document.createElement('div');
  meta.className = 'wv-inspector-meta';
  for (const b of payload.badges ?? []) {
    const chip = document.createElement('span');
    chip.className = 'wv-badge';
    chip.textContent = b;
    meta.appendChild(chip);
  }
  if (payload.node?.schedule) {
    const sc = document.createElement('span');
    sc.className = 'wv-badge';
    sc.textContent = payload.node.schedule;
    meta.appendChild(sc);
  }
  if (payload.node?.actor && doc.actors?.[payload.node.actor]) {
    const ac = document.createElement('span');
    ac.className = 'wv-badge';
    ac.textContent = doc.actors[payload.node.actor].label;
    meta.appendChild(ac);
  }
  if (meta.childNodes.length > 0) headLeft.appendChild(meta);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'wv-inspector-close';
  closeBtn.setAttribute('aria-label', 'Close details');
  closeBtn.textContent = 'x';
  closeBtn.addEventListener('click', params.onClose);

  head.appendChild(headLeft);
  head.appendChild(closeBtn);
  container.appendChild(head);

  const detail = payload.node?.detail ?? payload.safetyItem?.detail ?? payload.strip?.detail;

  if (payload.subtitle || detail?.summary) {
    const p = document.createElement('div');
    p.style.color = 'var(--wv-ink-muted)';
    p.style.lineHeight = '1.45';
    p.textContent = detail?.summary ?? payload.subtitle ?? '';
    container.appendChild(p);
  }

  if (payload.safetyItem) {
    const sec = document.createElement('div');
    sec.className = 'wv-inspector-section';
    const grid = document.createElement('div');
    grid.className = 'wv-facts-grid';
    if (payload.safetyItem.trigger) {
      const l = document.createElement('span');
      l.className = 'wv-fact-label';
      l.textContent = 'Trigger';
      const v = document.createElement('span');
      v.className = 'wv-fact-value';
      v.textContent = payload.safetyItem.trigger;
      grid.appendChild(l);
      grid.appendChild(v);
    }
    if (payload.safetyItem.recovery) {
      const l = document.createElement('span');
      l.className = 'wv-fact-label';
      l.textContent = 'Recovery';
      const v = document.createElement('span');
      v.className = 'wv-fact-value';
      v.textContent = payload.safetyItem.recovery;
      grid.appendChild(l);
      grid.appendChild(v);
    }
    sec.appendChild(grid);
    container.appendChild(sec);
  }

  if (payload.node?.change_mark) {
    const sec = document.createElement('div');
    sec.className = 'wv-inspector-section';
    const h = document.createElement('div');
    h.className = 'wv-inspector-heading';
    h.textContent = `Plan Change (${payload.node.change_mark.kind})`;
    const txt = document.createElement('div');
    txt.textContent = payload.node.change_mark.explanation;
    sec.appendChild(h);
    sec.appendChild(txt);
    container.appendChild(sec);
  }

  if (payload.node?.inline_fallback || detail?.fallback) {
    const sec = document.createElement('div');
    sec.className = 'wv-inspector-section';
    const h = document.createElement('div');
    h.className = 'wv-inspector-heading';
    h.textContent = 'Backup Plan';
    const txt = document.createElement('div');
    txt.textContent =
      detail?.fallback ??
      `${payload.node?.inline_fallback?.label}: ${payload.node?.inline_fallback?.summary}`;
    sec.appendChild(h);
    sec.appendChild(txt);
    container.appendChild(sec);
  }

  if (detail?.bullets && detail.bullets.length > 0) {
    const sec = document.createElement('div');
    sec.className = 'wv-inspector-section';
    const h = document.createElement('div');
    h.className = 'wv-inspector-heading';
    h.textContent = 'How It Runs';
    const ul = document.createElement('ul');
    ul.className = 'wv-inspector-list';
    for (const b of detail.bullets) {
      const li = document.createElement('li');
      li.textContent = b;
      ul.appendChild(li);
    }
    sec.appendChild(h);
    sec.appendChild(ul);
    container.appendChild(sec);
  }

  if (detail?.rules && detail.rules.length > 0) {
    const sec = document.createElement('div');
    sec.className = 'wv-inspector-section';
    const h = document.createElement('div');
    h.className = 'wv-inspector-heading';
    h.textContent = 'Rules Evaluated';
    const ul = document.createElement('ul');
    ul.className = 'wv-inspector-list';
    for (const r of detail.rules) {
      const li = document.createElement('li');
      li.textContent = r.binds ? `${r.label} (${r.binds})` : r.label;
      ul.appendChild(li);
    }
    sec.appendChild(h);
    sec.appendChild(ul);
    container.appendChild(sec);
  }

  if (detail?.effects && detail.effects.length > 0) {
    const sec = document.createElement('div');
    sec.className = 'wv-inspector-section';
    const h = document.createElement('div');
    h.className = 'wv-inspector-heading';
    h.textContent = 'Effects & Writes';
    const ul = document.createElement('ul');
    ul.className = 'wv-inspector-list';
    for (const ef of detail.effects) {
      const li = document.createElement('li');
      li.textContent = ef;
      ul.appendChild(li);
    }
    sec.appendChild(h);
    sec.appendChild(ul);
    container.appendChild(sec);
  }

  if (detail?.facts && detail.facts.length > 0) {
    const sec = document.createElement('div');
    sec.className = 'wv-inspector-section';
    const h = document.createElement('div');
    h.className = 'wv-inspector-heading';
    h.textContent = 'Facts';
    const grid = document.createElement('div');
    grid.className = 'wv-facts-grid';
    for (const f of detail.facts) {
      const fl = document.createElement('span');
      fl.className = 'wv-fact-label';
      fl.textContent = f.label;
      const fv = document.createElement('span');
      fv.className = 'wv-fact-value';
      fv.textContent = f.value;
      grid.appendChild(fl);
      grid.appendChild(fv);
    }
    sec.appendChild(h);
    sec.appendChild(grid);
    container.appendChild(sec);
  }

  if (detail?.source && detail.source.length > 0) {
    const sec = document.createElement('div');
    sec.className = 'wv-inspector-section';
    const h = document.createElement('div');
    h.className = 'wv-inspector-heading';
    h.textContent = 'Code Anchors';
    const ul = document.createElement('ul');
    ul.className = 'wv-inspector-list';
    for (const s of detail.source) {
      const li = document.createElement('li');
      li.style.fontFamily = 'var(--wv-font-mono)';
      li.style.fontSize = '10.5px';
      li.textContent = s.symbol ? `${s.path} :: ${s.symbol}` : s.path;
      ul.appendChild(li);
    }
    sec.appendChild(h);
    sec.appendChild(ul);
    container.appendChild(sec);
  }

  if (detail?.links && detail.links.length > 0) {
    const sec = document.createElement('div');
    sec.className = 'wv-inspector-section';
    const h = document.createElement('div');
    h.className = 'wv-inspector-heading';
    h.textContent = 'References';
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.flexWrap = 'wrap';
    row.style.gap = '6px';
    for (const lnk of detail.links) {
      const resolved = params.resolveRef?.(lnk.ref);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wv-btn';
      btn.textContent = resolved?.label ?? lnk.label;
      btn.addEventListener('click', () => params.onOpenRef(lnk.ref, payload.node?.id));
      row.appendChild(btn);
    }
    sec.appendChild(h);
    sec.appendChild(row);
    container.appendChild(sec);
  }

  if (payload.node && params.renderDetailExtras) {
    const extras = document.createElement('div');
    extras.className = 'wv-inspector-section';
    params.renderDetailExtras(payload.node, extras);
    if (extras.childNodes.length > 0) container.appendChild(extras);
  }

  // Action buttons
  const actions = document.createElement('div');
  actions.className = 'wv-inspector-actions';

  if (payload.node?.drill_to) {
    const drillBtn = document.createElement('button');
    drillBtn.type = 'button';
    drillBtn.className = 'wv-btn wv-btn-primary';
    drillBtn.textContent = 'Open Workflow';
    drillBtn.addEventListener('click', () => {
      const d = payload.node!.drill_to!;
      params.onDrill(d.target, d.view_id, d.focus_node_id);
    });
    actions.appendChild(drillBtn);
  }

  if (payload.node && !payload.placedNode?.isPortal) {
    const traceBtn = document.createElement('button');
    traceBtn.type = 'button';
    traceBtn.className = 'wv-btn';
    traceBtn.textContent = 'Trace Paths';
    traceBtn.addEventListener('click', () => params.onTrace(payload.node!.id));
    actions.appendChild(traceBtn);
  }

  if (actions.childNodes.length > 0) {
    container.appendChild(actions);
  }

  // Viewport collision-aware placement on regular/wide viewports
  const vpBox = viewport.getBoundingClientRect();
  const cardW = Math.min(340, Math.max(240, vpBox.width - 24));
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
    top = Math.max(12, Math.min(vpBox.height - 220, relTop));
  }
  container.style.left = `${Math.round(left)}px`;
  container.style.top = `${Math.round(top)}px`;
}
