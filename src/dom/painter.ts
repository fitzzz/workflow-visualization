import { isHandoff, zoneHeaderWidth } from '../core/text.ts';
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
} from '../schema/types.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

const WIRE_COLORS = {
  normal: 'var(--wv-wire)',
  exception: 'var(--wv-exception-wire)',
  highlighted: 'var(--wv-tone-internal)',
  blocked: 'var(--wv-tone-negative)',
  active: 'var(--wv-wire-active)',
};

function eyebrow(node: WorkflowNodeV1): string {
  if (node.standby) return 'STANDBY';
  if (isHandoff(node)) return 'HANDOFF';
  if (node.kind === 'group') return 'SUBSYSTEM';
  if (node.kind === 'unit') return 'WORKER';
  return node.kind.toUpperCase();
}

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

function icon(d: string): SVGSVGElement {
  const svg = svgEl('svg', {
    viewBox: '0 0 16 16', width: 15, height: 15, 'aria-hidden': 'true',
    fill: 'none', stroke: 'currentColor', 'stroke-width': 1.25,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  });
  svg.appendChild(svgEl('path', { d }));
  return svg;
}

function zoneReflection(id: string): SVGLinearGradientElement {
  const gradient = svgEl('linearGradient', { id, x2: 1, y2: 1 });
  // A narrow falloff after the second highlight gives the glass a soft diagonal glint.
  const stops = [[0, 0.78], [0.21, 0.12], [0.35, 0.68], [0.365, 0.08], [0.68, 0], [1, 0.32]];
  for (const [offset, opacity] of stops) {
    gradient.appendChild(svgEl('stop', {
      offset, 'stop-color': 'var(--wv-zone-reflection)', 'stop-opacity': opacity,
    }));
  }
  return gradient;
}

export interface PaintWorldParams {
  tracing: boolean;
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
  onNodeClick: (node: PlacedNode, el: HTMLElement, inspectOnly?: boolean) => void;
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

  // SVG markers inherit from defs, so give each wire color its own reusable arrow.
  const defs = svgEl('defs');
  const arrows = new Map<string, string>();
  function arrowFor(state: keyof typeof WIRE_COLORS, hue?: string): string {
    const key = hue ?? state;
    const existing = arrows.get(key);
    if (existing) return existing;
    const id = `${markerPrefix}-arr-${arrows.size}`;
    const marker = svgEl('marker', {
      id,
      viewBox: '0 0 10 10',
      refX: 9.5,
      refY: 5,
      markerWidth: 5.5,
      markerHeight: 5.5,
      orient: 'auto-start-reverse',
    });
    if (hue) marker.setAttribute('data-hue', hue);
    const path = svgEl('path', { d: 'M 0 1.2 L 9.5 5 L 0 8.8 z', fill: WIRE_COLORS[state] });
    marker.appendChild(path);
    defs.appendChild(marker);
    const ref = `url(#${id})`;
    arrows.set(key, ref);
    return ref;
  }
  svgLayer.appendChild(defs);

  // Zones, nodes and wire labels live in separate layers and share the same palette.
  const palettes = new Map<string, Record<string, string>>();
  const zonesGroup = svgEl('g', { 'data-wv-layer': 'zones' });
  let sheen: SVGLinearGradientElement | undefined;
  for (const pz of scene.zones) {
    const { x, y, w, h } = pz.rect;
    const isBoundary = pz.zone.kind === 'boundary';
    const isFocal = pz.zone.surface === 'focal';
    const sidecar = !isBoundary && !isFocal && pz.zone.placement === 'beside';
    const hue = pz.zone.hue ?? (isFocal ? 'sapphire' : undefined);
    const attrs: Record<string, string> = {};
    if (isFocal) attrs['data-surface'] = 'focal';
    if (hue) {
      attrs['data-hue'] = hue;
      palettes.set(pz.id, attrs);
    }
    const group = svgEl('g', { 'data-wv-zone': pz.id, ...attrs });
    zonesGroup.appendChild(group);
    const border = pz.zone.border ?? (isBoundary ? 'dashed' : 'solid');
    const surface = isBoundary ? 'boundary' : 'zone';
    const stroke = hue ? 'var(--wv-hue-line)' : `var(--wv-${surface}-border)`;

    if (border !== 'none' || hue) {
      const rect = svgEl('rect', {
        ...attrs,
        x, y, width: w, height: h, rx: 7,
        fill: hue ? 'var(--wv-hue-bed)' : `var(--wv-surface-${surface})`,
        stroke: border === 'none' ? 'none' : stroke,
        'stroke-width': isFocal || isBoundary ? 1.25 : 1,
      });
      if (border === 'dashed') rect.setAttribute('stroke-dasharray', '5 4');
      group.appendChild(rect);

      if (!hue) {
        // One diagonal reflection per viewer, inset to leave the dashed outline intact.
        if (!sheen) {
          sheen = zoneReflection(`${markerPrefix}-sheen`);
          defs.appendChild(sheen);
        }
        group.append(
          svgEl('rect', {
            class: 'wv-zone-sheen', x: x + 1, y: y + 1, width: w - 2, height: h - 2, rx: 6,
            fill: `url(#${sheen.id})`,
          }),
          svgEl('path', {
            class: 'wv-zone-rim', fill: 'none', stroke: 'var(--wv-zone-rim)', 'stroke-width': 1,
            d: `M${x + 1.5} ${y + 7.5}a6 6 0 0 1 6-6h${w - 15}a6 6 0 0 1 6 6`,
          })
        );
      }
    }

    const tag = !isFocal && (isBoundary || sidecar);
    const text = pz.zone.label.toUpperCase();
    if (tag) {
      group.appendChild(svgEl('rect', {
        ...attrs,
        x: x + 14, y: y + 10, width: Math.min(w - 28, zoneHeaderWidth(text) + 18), height: 22, rx: 5,
        fill: 'var(--wv-surface)',
        stroke: hue ? 'var(--wv-card-border)' : 'var(--wv-zone-border)',
      }));
    }
    const header = svgEl('text', {
      ...attrs,
      class: 'wv-zone-header',
      x: isFocal ? x + w / 2 : x + (tag ? 23 : 14),
      y: y + (tag ? 25 : 23),
      'text-anchor': isFocal ? 'middle' : 'start',
      fill: hue ? 'var(--wv-hue-ink)' : sidecar ? 'var(--wv-handoff)' : 'var(--wv-zone-ink)',
      'font-size': 'var(--wv-fs-body)',
      'font-weight': 550,
      'font-family': 'var(--wv-font-mono)',
      'letter-spacing': '0.06em',
    });
    header.textContent = text;
    group.appendChild(header);
    if (pz.zone.note) {
      const note = svgEl('text', {
        ...attrs,
        class: 'wv-zone-note',
        x: x + w - 14, y: y + (tag ? 25 : 23), 'text-anchor': 'end',
        fill: 'var(--wv-ink-muted)',
        'font-size': 'var(--wv-fs-body)', 'font-family': 'var(--wv-font-sans)',
      });
      note.textContent = pz.zone.note;
      group.appendChild(note);
    }
  }
  svgLayer.appendChild(zonesGroup);
  if (palettes.size) {
    for (const { node, cx, cy } of scene.nodes) {
      // Layout can assign an implicit zone, and column order can differ from author order.
      const zoneId = node.zone_id ?? scene.zones.find(({ rect }) =>
        cx >= rect.x && cx <= rect.x + rect.w && cy >= rect.y && cy <= rect.y + rect.h
      )?.id;
      const palette = zoneId && palettes.get(zoneId);
      if (palette) palettes.set(node.id, palette);
    }
  }

  // A fallback can be marked on the branch or its destination, including bus legs.
  const exceptions = new Set(scene.nodes.filter(({ node }) => node.tone === 'negative').map(({ id }) => id));
  const buses = new Map<string, { count: number; next: number; halos: SVGGElement }>();
  for (const edge of scene.edges) {
    if (edge.kind === 'fallback' || edge.tone === 'negative') exceptions.add(edge.to);
    if (edge.busId) {
      const bus = buses.get(edge.busId) ?? { count: 0, next: 0, halos: svgEl('g') };
      bus.count++;
      buses.set(edge.busId, bus);
    }
  }
  const edgesGroup = svgEl('g', { 'data-wv-layer': 'edges' });
  // All markers travel above the knockouts, including where bus legs share a rail.
  const balls = svgEl('g', { 'data-wv-layer': 'balls' });
  for (const [idx, edge] of scene.edges.entries()) {
    const isHighlighted =
      highlightedEdgeIds !== null
        ? highlightedEdgeIds.has(edge.id)
        : hasFilter
          ? highlightedNodeIds!.has(edge.from) && highlightedNodeIds!.has(edge.to)
          : false;
    const isDimmed = hasFilter && !isHighlighted;
    const liveEdge = live?.edges?.[edge.id];
    const exception = exceptions.has(edge.to);
    const state = liveEdge?.blocked ? 'blocked'
      : liveEdge?.active || (params.tracing && isHighlighted) ? 'active'
      : isHighlighted ? 'highlighted' : exception ? 'exception' : 'normal';
    // Focal endpoints take precedence. Live and interaction states keep their own colors.
    const from = palettes.get(edge.from);
    const to = palettes.get(edge.to);
    const palette = to?.['data-surface'] ? to : from ?? to;
    const hue = state === 'normal' ? palette?.['data-hue'] : undefined;
    const arrow = arrowFor(state, hue);

    const g = svgEl('g', {
      'data-wv-edge': edge.id,
      opacity: isDimmed ? 0.16 : 1,
    });
    if (hue) g.setAttribute('data-hue', hue);

    // The base path owns the only copy of the geometry. Its parent styles the
    // line so the knockout can reuse the path without dashes or arrowheads.
    const pathId = `${markerPrefix}-wire-${idx}`;
    const href = `#${pathId}`;
    const stroke = WIRE_COLORS[state];
    const glow = state === 'active' || state === 'highlighted';
    const wire = svgEl('g', {
      stroke, 'stroke-width': glow ? 2.4 : 1.6, opacity: glow ? 1 : 0.64, 'marker-end': arrow,
    });
    wire.appendChild(svgEl('path', {
      id: pathId, d: edge.svgPath, fill: 'none', 'stroke-linecap': 'round',
      'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke',
    }));
    if (edge.bidirectional) wire.setAttribute('marker-start', arrow);
    if (exception || edge.style === 'dashed' || liveEdge?.blocked) {
      wire.setAttribute('stroke-dasharray', '5 4');
    } else if (edge.style === 'dotted') {
      wire.setAttribute('stroke-dasharray', '2.5 3.5');
    }
    // Knock out other routes without carving holes in the shared bus itself.
    const bus = edge.busId ? buses.get(edge.busId) : undefined;
    const halo = svgEl('use', { class: 'wv-wire-halo', href });
    if (bus) {
      if (!bus.next) edgesGroup.appendChild(bus.halos);
      bus.halos.appendChild(halo);
    } else {
      g.appendChild(halo);
    }
    g.appendChild(wire);
    edgesGroup.appendChild(g);

    // Interleave adjacent legs across opposite halves of the same four-second
    // cycle. Keep blocked legs' slots reserved so live updates never shift peers.
    let phase = (0.17 + idx * 0.382) % 1;
    if (bus) {
      const leg = bus.next++;
      const slot = Math.floor(leg / 2) + (leg % 2) * Math.ceil(bus.count / 2);
      phase = (slot + 0.5) / bus.count;
    }
    if (!liveEdge?.blocked) {
      const ball = svgEl('circle', {
        class: 'wv-wire-ball', 'data-wv-ball': edge.id, r: 3, fill: stroke, opacity: isDimmed ? 0.16 : 1,
      });
      if (hue) ball.setAttribute('data-hue', hue);
      const motion = svgEl('animateMotion', {
        dur: '4s', begin: `-${(phase * 4).toFixed(4)}s`, repeatCount: 'indefinite', calcMode: 'paced',
      });
      motion.appendChild(svgEl('mpath', { href }));
      ball.appendChild(motion);
      balls.appendChild(ball);
    }

    // Overlay edge pill
    if (edge.label) {
      const pill = document.createElement('div');
      pill.className = 'wv-edge-pill';
      if (hue) pill.setAttribute('data-hue', hue);
      pill.setAttribute('data-tone', liveEdge?.blocked ? 'negative' : exception ? 'exception' : edge.label.tone);
      if (isDimmed) pill.setAttribute('data-dimmed', 'true');
      pill.style.left = `${edge.label.x.toFixed(1)}px`;
      pill.style.top = `${edge.label.y.toFixed(1)}px`;
      pill.textContent = edge.label.text;
      pillsLayer.appendChild(pill);
    }
  }
  svgLayer.append(edgesGroup, balls);
  // Newly inserted motion elements initially sit at (0, 0) in some engines.
  // Sample the existing clock now so redraws also work while the SVG is paused.
  if (balls.childElementCount) svgLayer.setCurrentTime(svgLayer.getCurrentTime());

  // Decision paths belong to their buttons so hover, focus and selection share one shape.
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
    if (n.notify === 'alert') btn.setAttribute('data-alert', 'true');
    const exception = exceptions.has(n.id);
    const handoff = isHandoff(n);
    if (exception) btn.setAttribute('data-fallback', 'true');
    if (handoff) btn.setAttribute('data-handoff', 'true');
    const palette = palettes.get(n.id);
    if (palette) {
      for (const [key, value] of Object.entries(palette)) btn.setAttribute(key, value);
    }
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

    const liveNode = live?.nodes?.[n.id];
    if (n.kind === 'decision') {
      const diamond = svgEl('svg', {
        class: 'wv-diamond', viewBox: '0 0 180 114', preserveAspectRatio: 'none', 'aria-hidden': 'true',
      });
      diamond.appendChild(svgEl('path', {
        d: 'M86 3 Q90 0 94 3 L176 53 Q182 57 176 61 L94 111 Q90 114 86 111 L4 61 Q-2 57 4 53Z',
        fill: 'var(--wv-tone-decision-bg)', stroke: 'var(--wv-tone-decision-stroke)',
        'stroke-width': 1.35, 'vector-effect': 'non-scaling-stroke',
      }));
      btn.appendChild(diamond);
    } else {
      const cap = document.createElement('div');
      cap.className = 'wv-node-eyebrow';
      cap.textContent = exception ? 'EXCEPTION' : eyebrow(n);
      // Keep one-click navigation on hubs while making the original details reachable.
      if (scene.view.layout === 'hub' && n.drill_to && n.id !== scene.view.center_node_id) {
        cap.title = 'Inspect details';
        cap.addEventListener('click', (e) => {
          e.stopPropagation();
          onNodeClick(pn, btn, true);
        });
      }
      btn.appendChild(cap);
    }

    const head = document.createElement('div');
    head.className = 'wv-node-head';

    if (n.visual_key && renderNodeVisual) {
      const visEl = document.createElement('div');
      visEl.className = 'wv-node-visual';
      const cleanup = renderNodeVisual(n, visEl);
      if (typeof cleanup === 'function') visualCleanups.push(cleanup);
      head.appendChild(visEl);
    }

    const labelEl = document.createElement('div');
    labelEl.className = 'wv-node-label';
    labelEl.textContent = n.label;
    head.appendChild(labelEl);
    if (handoff) {
      const arrow = document.createElement('span');
      arrow.className = 'wv-node-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '↗';
      head.appendChild(arrow);
    }
    if (n.schedule) {
      head.classList.add('wv-node-title-row');
      const schedEl = document.createElement('span');
      schedEl.className = 'wv-node-schedule';
      schedEl.textContent = n.schedule;
      head.appendChild(schedEl);
    }
    btn.appendChild(head);

    if (n.kind === 'ensemble' && n.members?.length) {
      const row = document.createElement('div');
      row.className = 'wv-ensemble-row';
      row.textContent = n.members.join(' + ');
      btn.appendChild(row);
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

    nav.appendChild(icon('M5 3.5h6a2.25 2.25 0 0 1 0 4.5H4.5a2.25 2.25 0 0 0 0 4.5H13m-2-2 2 2-2 2M5 3.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0'));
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
  zOut.appendChild(icon('M2.5 8h11'));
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
  zIn.appendChild(icon('M2.5 8h11M8 2.5v11'));
  zIn.addEventListener('click', p.onZoomIn);

  const fitBtn = document.createElement('button');
  fitBtn.type = 'button';
  fitBtn.className = 'wv-btn';
  fitBtn.setAttribute('aria-label', 'Fit');
  fitBtn.title = 'Fit to canvas';
  fitBtn.appendChild(icon('M2.5 6V2.5H6m4 0h3.5V6m0 4v3.5H10m-4 0H2.5V10'));
  fitBtn.addEventListener('click', p.onFit);

  zoomGroup.appendChild(zOut);
  zoomGroup.appendChild(zRead);
  zoomGroup.appendChild(zIn);
  right.append(zoomGroup, fitBtn);

  // Compact tools use line icons to keep the entire zoom group visible.
  const setToolLabel = (button: HTMLButtonElement, label: string, path: string) => {
    if (scene.sizeClass === 'compact') {
      button.setAttribute('aria-label', label);
      button.title = label;
      button.appendChild(icon(path));
    } else {
      button.textContent = label;
    }
  };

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
    setToolLabel(exBtn, p.activeExampleId ? 'Stop example' : 'Show example',
      p.activeExampleId ? 'M3 3h10v10H3Z' : 'M4 2.5 13 8l-9 5.5Z');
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
    setToolLabel(panBtn, p.panelExpanded ? 'Expand canvas' : 'Show panel',
      p.panelExpanded ? 'M2 7V2h5m2 12h5V9M2 2l4 4m8 8-4-4' : 'M2 2h12v12H2ZM2 9h12');
    panBtn.addEventListener('click', p.onTogglePanel);
    right.appendChild(panBtn);
  }

  const printBtn = document.createElement('button');
  printBtn.type = 'button';
  printBtn.className = 'wv-btn';
  setToolLabel(printBtn, 'Print', 'M4 5V2h8v3M4 11H1.5V5h13v6H12M4 9h8v5H4ZM12 7h.25');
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
  const offsets = new Map(Array.from(container.querySelectorAll('[data-wv-safety-rail]'),
    (el) => [el.getAttribute('data-wv-safety-rail'), el.scrollLeft] as const));
  container.textContent = '';

  const safetyStrips = scene.globalStrips.filter((s) => s.kind === 'safety');
  const noticeStrips = scene.globalStrips.filter((s) => s.kind === 'notice');
  const controlStrips = scene.globalStrips.filter((s) => s.kind === 'control');

  for (const st of controlStrips) {
    const bar = document.createElement('div');
    bar.className = 'wv-notice-footer';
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
    title.append(icon('M8 1.5 13.5 4v4c0 3-2.5 5-5.5 6.5C5 13 2.5 11 2.5 8V4L8 1.5ZM5.5 8l1.75 1.75L10.5 6.5'), st.label);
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
    if (offsets.has(st.id)) rail.scrollLeft = offsets.get(st.id)!;
  }

  // Auto-generated legend + quiet-mode notice footer
  const hasTrigger = scene.nodes.some((n) => n.node.kind === 'trigger');
  const hasBoundary = scene.zones.some((z) => z.zone.kind === 'boundary');
  const hasDecision = scene.nodes.some((n) => n.node.kind === 'decision');
  const hasHandoff = scene.nodes.some((n) => isHandoff(n.node));
  const hasRoutine = scene.nodes.some((n) => n.node.kind === 'routine' || !!n.node.schedule);
  const hasInternal = scene.nodes.some((n) => n.node.kind === 'step');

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
      if (hasHandoff) addItem('portal', 'Handoff');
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
  live?: LiveState;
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
  const badges = [...(payload.badges ?? [])];
  const node = payload.node;
  if (node) {
    badges.push(node.kind, ...(node.badges ?? []));
    const liveBadge = params.live?.nodes?.[node.id]?.badge;
    if (liveBadge) badges.push(liveBadge);
    if (node.notify) badges.push(`notify: ${node.notify}`);
    if (node.standby) badges.push('standby');
    if (node.schedule) badges.push(node.schedule);
    if (node.actor && doc.actors?.[node.actor]) badges.push(doc.actors[node.actor].label);
  }
  for (const b of new Set(badges)) {
    const chip = document.createElement('span');
    chip.className = 'wv-badge';
    chip.textContent = b;
    meta.appendChild(chip);
  }
  if (meta.childNodes.length > 0) headLeft.appendChild(meta);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'wv-inspector-close';
  closeBtn.setAttribute('aria-label', 'Close details');
  closeBtn.appendChild(icon('M4 4l8 8M12 4l-8 8'));
  closeBtn.addEventListener('click', params.onClose);

  head.appendChild(headLeft);
  head.appendChild(closeBtn);
  container.appendChild(head);

  const detail = payload.node?.detail ?? payload.safetyItem?.detail ?? payload.strip?.detail;

  for (const summary of new Set([payload.subtitle, detail?.summary])) {
    if (!summary) continue;
    const p = document.createElement('div');
    p.style.color = 'var(--wv-ink-muted)';
    p.textContent = summary;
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
    sec.appendChild(h);
    const inline = node?.inline_fallback;
    for (const fallback of new Set([inline && `${inline.label}: ${inline.summary}`, detail?.fallback])) {
      if (!fallback) continue;
      const txt = document.createElement('div');
      txt.textContent = fallback;
      sec.appendChild(txt);
    }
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
      li.style.fontSize = 'var(--wv-fs-body)';
      li.style.fontWeight = '500';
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
