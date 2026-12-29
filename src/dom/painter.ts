import type { WorkflowDetailV1 } from '../schema/types.ts';
import { artworkSize } from '../core/metrics.ts';
import { ARTWORK_RE } from '../schema/validate.ts';
import { hasDrillTarget, isHandoff, zoneHeaderWidth } from '../core/text.ts';
import type {
  CameraState,
  LayoutScene,
  LiveState,
  MountOptions,
  NavCrumb,
  PlacedNode,
  Rect,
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

export function element(className: string, text = '') {
  const el = document.createElement('div');
  el.className = className;
  el.textContent = text;
  return el;
}

export function span(className: string, text = '') {
  const el = document.createElement('span');
  el.className = className;
  el.textContent = text;
  return el;
}

export function button(className: string, text = '') {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = className;
  el.textContent = text;
  return el;
}

function textList(className: string, items: string[]) {
  const list = document.createElement('ul');
  list.className = className;
  for (const text of items) {
    const li = document.createElement('li');
    li.textContent = text;
    list.append(li);
  }
  return list;
}

function place(el: HTMLElement, rect: Rect, height: 'height' | 'minHeight') {
  el.style.left = `${rect.x}px`;
  el.style.top = `${rect.y}px`;
  el.style.width = `${rect.w}px`;
  el.style[height] = `${rect.h}px`;
}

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
  onNodeClick: (node: PlacedNode, previewOnly?: boolean) => void;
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

  for (const { node } of scene.nodes) {
    const hue = node.hue ?? (node.presentation === 'schedule' ? 'amber' : undefined);
    if (hue) palettes.set(node.id, { 'data-hue': hue });
  }

  // A fallback can be marked on the branch or its destination, including bus legs.
  const exceptions = new Set(scene.nodes.filter(({ node }) => node.tone === 'negative').map(({ id }) => id));
  const buses = new Map<string, { count: number; next: number; halos: SVGGElement; rail?: SVGGElement }>();
  for (const edge of scene.edges) {
    // Only permanent routes can turn a destination and its other spokes into exceptions.
    if (!edge.liveSignal && edge.visibility !== 'active' && (edge.kind === 'fallback' || edge.tone === 'negative')) {
      exceptions.add(edge.to);
    }
    if (edge.busId) {
      const bus = buses.get(edge.busId) ?? { count: 0, next: 0, halos: svgEl('g') };
      bus.count++;
      buses.set(edge.busId, bus);
    }
  }
  const edgesGroup = svgEl('g', { 'data-wv-layer': 'edges' });
  // All markers travel above the knockouts, including where bus legs share a rail.
  const balls = svgEl('g', { 'data-wv-layer': 'balls' });
  // Preserve routing priority in the scene, but paint signals last in all three layers.
  const hasSignals = scene.edges.some(edge => edge.liveSignal);
  const edges = hasSignals
    ? [...scene.edges].sort((a, b) => Number(!!a.liveSignal) - Number(!!b.liveSignal))
    : scene.edges;
  for (const [idx, edge] of edges.entries()) {
    const isHighlighted =
      highlightedEdgeIds !== null
        ? highlightedEdgeIds.has(edge.id)
        : hasFilter
          ? highlightedNodeIds!.has(edge.from) && highlightedNodeIds!.has(edge.to)
          : false;
    const isDimmed = hasFilter && !isHighlighted;
    const liveEdge = live?.edges?.[edge.id];
    const exception = !edge.liveSignal && exceptions.has(edge.to);
    const active = edge.liveSignal || liveEdge?.active;
    const state = liveEdge?.blocked ? 'blocked'
      : active || (params.tracing && isHighlighted) ? 'active'
      : isHighlighted ? 'highlighted' : exception ? 'exception' : 'normal';
    const latent = edge.visibility === 'active' && !active && !isHighlighted;
    // Focal endpoints take precedence. Live and interaction states keep their own colors.
    const from = palettes.get(edge.from);
    const to = palettes.get(edge.to);
    const palette = to?.['data-surface'] ? to : from ?? to;
    const hue = state === 'normal' ? palette?.['data-hue'] : undefined;
    const arrow = arrowFor(state, hue);
    const mark = (el: SVGElement | HTMLElement) => {
      if (edge.liveSignal) el.dataset.signal = 'true';
      if (latent) el.dataset.latent = 'true';
      if (hue) el.dataset.hue = hue;
    };

    const g = svgEl('g', {
      'data-wv-edge': edge.id,
      opacity: isDimmed ? 0.16 : 1,
    });
    mark(g);

    // The base path owns the only copy of the geometry. Its parent styles the
    // line so the knockout can reuse the path without dashes or arrowheads.
    const pathId = `${markerPrefix}-wire-${idx}`;
    const href = `#${pathId}`;
    const stroke = WIRE_COLORS[state];
    const glow = state === 'active' || state === 'highlighted';
    const bus = edge.busId ? buses.get(edge.busId) : undefined;
    const width = glow ? 2.4 : 1.6;
    const wire = svgEl('g', { stroke, 'stroke-width': width });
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
    const halo = svgEl('use', { class: 'wv-wire-halo', href });
    if (bus) {
      if (!bus.next) {
        edgesGroup.append(bus.halos);
        if (edge.busId!.startsWith('__sched_collector_')) {
          bus.rail = svgEl('g', { class: 'wv-collector', opacity: 0.64 });
          edgesGroup.append(bus.rail);
        }
      }
      bus.halos.appendChild(halo);
    } else {
      g.appendChild(halo);
    }
    g.appendChild(wire);
    if (bus?.rail) {
      // Composite the rail once. An unstroked copy carries a single tip even
      // when the first clock dims and another leg is being previewed.
      if (!bus.next || glow) {
        bus.rail.lastElementChild?.remove();
        bus.rail.append(svgEl('use', { href, 'stroke-width': width, 'marker-end': arrow }));
      }
      bus.rail.prepend(g);
    } else {
      wire.setAttribute('marker-end', arrow);
      if (!glow && !latent) wire.setAttribute('opacity', hasSignals && state === 'normal' ? '0.4' : '0.64');
      edgesGroup.append(g);
    }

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
        class: 'wv-wire-ball', 'data-wv-ball': edge.id,
        r: 3, fill: stroke, opacity: isDimmed ? 0.16 : 1,
      });
      mark(ball);
      const motion = svgEl('animateMotion', {
        dur: '4s', begin: `-${(phase * 4).toFixed(4)}s`, repeatCount: 'indefinite', calcMode: 'paced',
      });
      motion.appendChild(svgEl('mpath', { href }));
      ball.appendChild(motion);
      balls.appendChild(ball);
    }

    // Overlay edge pill
    if (edge.label) {
      const pill = element('wv-edge-pill');
      mark(pill);
      pill.dataset.wvPill = edge.id;
      if (edge.kind === 'branch') pill.dataset.branch = '';
      pill.dataset.tone = liveEdge?.blocked ? 'negative' : exception ? 'exception' : edge.label.tone;
      if (glow && edge.visibility === 'active') pill.dataset.active = 'true';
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
    const btn = button('wv-node');
    btn.setAttribute('data-wv-node', n.id);
    btn.setAttribute('data-diagram-node', n.id);
    btn.setAttribute('data-kind', n.kind);
    if (n.tone) btn.setAttribute('data-tone', n.tone);
    if (n.border) btn.setAttribute('data-border', n.border);
    if (n.standby) btn.setAttribute('data-standby', 'true');
    if (n.notify === 'alert') btn.setAttribute('data-alert', 'true');
    const exception = exceptions.has(n.id);
    const linked = hasDrillTarget(n);
    if (exception) btn.setAttribute('data-fallback', 'true');
    if (isHandoff(n)) btn.setAttribute('data-handoff', 'true');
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

    place(btn, pn.rect, 'height');

    const liveNode = live?.nodes?.[n.id];
    const art = artworkSize(n);
    if (n.presentation) btn.dataset.presentation = n.presentation;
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
    } else if (!art) {
      const cap = element('wv-node-eyebrow', exception ? 'EXCEPTION' : n.schedule || eyebrow(n));
      if (n.schedule && !exception) cap.classList.add('wv-node-schedule');
      // Linked titles navigate directly. Their eyebrow still pins the preview.
      if (linked) {
        cap.setAttribute('aria-label', 'Preview details');
        cap.addEventListener('click', (e) => {
          e.stopPropagation();
          onNodeClick(pn, true);
        });
      }
      btn.appendChild(cap);
    }

    const head = element('wv-node-head');
    if (art || (n.visual_key && renderNodeVisual) || n.artwork) {
      const vis = element(art ? 'wv-art' : 'wv-node-visual');
      vis.setAttribute('aria-hidden', 'true');
      if (art) {
        btn.setAttribute('data-art', '');
        vis.style.width = vis.style.height = `${art}px`;
        btn.append(vis);
      } else head.append(vis);
      if (n.presentation === 'schedule') {
        vis.append(icon('M8 1a7 7 0 1 0 0 14A7 7 0 1 0 8 1M8 4v4l3 2'));
        btn.setAttribute('aria-pressed', 'false');
      } else if (typeof n.artwork === 'string' && ARTWORK_RE.test(n.artwork)) {
        const img = new Image();
        img.alt = '';
        img.src = n.artwork;
        vis.append(img);
      } else {
        const cleanup = renderNodeVisual?.(n, vis);
        if (typeof cleanup === 'function') visualCleanups.push(cleanup);
        if (art && !vis.hasChildNodes()) vis.textContent = n.label[0];
      }
    }

    head.append(element('wv-node-label', n.label));
    if (art && n.presentation !== 'schedule' && n.caption) head.append(element('wv-caption', n.caption));
    if (!art && linked) {
      const arrow = element('wv-node-arrow', '↗');
      arrow.setAttribute('aria-hidden', 'true');
      head.append(arrow);
    }
    btn.append(head);

    // Live status dot
    if (liveNode?.status) {
      const dot = span('wv-live-dot');
      dot.setAttribute('data-live-status', liveNode.status);
      dot.setAttribute('aria-label', `Status: ${liveNode.status}`);
      btn.appendChild(dot);
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onNodeClick(pn);
    });

    nodesLayer.appendChild(btn);
  }

  // 5. Docked guards boxes under triggers
  for (const g of scene.guards) {
    const box = element('wv-guard-box');
    box.setAttribute('role', 'button');
    box.setAttribute('tabindex', '0');
    place(box, g.rect, 'minHeight');

    box.append(
      element('wv-guard-title', `${g.label} (${g.items.length})`),
      textList('wv-guard-list', g.items)
    );

    const hostPlaced = scene.nodes.find((n) => n.id === g.hostNodeId);
    if (hostPlaced) {
      box.addEventListener('click', (e) => {
        e.stopPropagation();
        onNodeClick(hostPlaced, true);
      });
    }
    nodesLayer.appendChild(box);
  }

  // 6. Zone-scoped strips (e.g., continuous human control strip)
  for (const ps of scene.strips) {
    const el = button('wv-world-strip');
    el.setAttribute('data-kind', ps.strip.kind);
    el.setAttribute('data-wv-strip', ps.id);
    place(el, ps.rect, 'minHeight');

    el.append(
      element('wv-node-eyebrow', ps.strip.cadence || ps.strip.kind),
      element('wv-world-strip-label', ps.strip.label)
    );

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
  onResetZoom: () => void;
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

  const left = element('wv-toolbar-left');

  if (p.showBreadcrumbs) {
    const nav = document.createElement('nav');
    nav.className = 'wv-breadcrumbs';
    nav.setAttribute('aria-label', 'Workflow navigation');

    nav.appendChild(icon('M5 3.5h6a2.25 2.25 0 0 1 0 4.5H4.5a2.25 2.25 0 0 0 0 4.5H13m-2-2 2 2-2 2M5 3.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0'));
    stack.forEach((crumb, idx) => {
      if (idx > 0) nav.append(span('wv-crumb-sep', '/'));
      if (idx < stack.length - 1) {
        const btn = button('wv-crumb-btn', crumb.label);
        btn.addEventListener('click', () => p.onCrumbClick(idx));
        nav.appendChild(btn);
      } else {
        nav.append(span('wv-crumb-current', crumb.label));
      }
    });
    left.appendChild(nav);
  }

  if (doc.status || doc.cadence) {
    const meta = element('wv-doc-meta');
    if (doc.status) {
      const pill = span('wv-status-pill');
      pill.setAttribute('data-state', doc.status.state);
      pill.append(span('wv-status-dot'), doc.status.label);
      meta.appendChild(pill);
    }
    if (doc.cadence) meta.append(span('wv-cadence-text', doc.cadence));
    left.appendChild(meta);
  }

  if (doc.tabs && doc.tabs.length > 1) {
    const tabs = element('wv-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const tab of doc.tabs) {
      const btn = button('wv-tab-btn', tab.label);
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', tab.view_id === scene.view.id ? 'true' : 'false');
      btn.addEventListener('click', () => p.onTabClick(tab.view_id));
      tabs.appendChild(btn);
    }
    left.appendChild(tabs);
  }

  const right = element('wv-toolbar-right');

  const tool = (label: string, action: () => void, path?: string, alwaysIcon = false) => {
    const btn = button('wv-btn');
    btn.addEventListener('click', action);
    if (path && (alwaysIcon || scene.sizeClass === 'compact')) {
      btn.setAttribute('aria-label', label);
      btn.title = label;
      btn.append(icon(path));
    } else btn.textContent = label;
    return btn;
  };

  const zoomGroup = element('wv-btn-group');
  const zRead = tool(`${Math.round(p.camera.scale * 100)}%`, p.onResetZoom);
  zRead.classList.add('wv-zoom-readout');
  zRead.setAttribute('data-wv-zoom-readout', '');
  zRead.title = 'Reset zoom to 100%';
  zRead.setAttribute('aria-label', zRead.title);
  zoomGroup.append(
    tool('Zoom out', p.onZoomOut, 'M2.5 8h11', true),
    zRead,
    tool('Zoom in', p.onZoomIn, 'M2.5 8h11M8 2.5v11', true)
  );
  const fit = tool('Fit to canvas', p.onFit, 'M2.5 6V2.5H6m4 0h3.5V6m0 4v3.5H10m-4 0H2.5V10', true);
  right.append(zoomGroup, fit);

  const toggle = (button: HTMLButtonElement, pressed: boolean) => {
    button.setAttribute('aria-pressed', String(pressed));
    right.append(button);
  };
  if (scene.view.intersections?.length) toggle(tool('Intersections', p.onToggleIntersections), p.showIntersections);
  if (scene.view.layout === 'flow') toggle(tool('Trace', p.onToggleTrace), p.traceActive);
  if (scene.view.examples?.length) {
    const exBtn = tool(
      p.activeExampleId ? 'Stop example' : 'Show example',
      () => p.onPlayExample(p.activeExampleId ? null : scene.view.examples![0].id),
      p.activeExampleId ? 'M3 3h10v10H3Z' : 'M4 2.5 13 8l-9 5.5Z'
    );
    exBtn.setAttribute('data-wv-example-btn', '');
    toggle(exBtn, !!p.activeExampleId);
  }
  if (p.hasSplitPanel) {
    right.append(tool(p.panelExpanded ? 'Expand canvas' : 'Show panel', p.onTogglePanel,
      p.panelExpanded ? 'M2 7V2h5m2 12h5V9M2 2l4 4m8 8-4-4' : 'M2 2h12v12H2ZM2 9h12'));
  }
  right.append(tool('Print', p.onPrint, 'M4 5V2h8v3M4 11H1.5V5h13v6H12M4 9h8v5H4ZM12 7h.25'));
  toolbar.append(left, right);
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
    const bar = element('wv-notice-footer');
    const lbl = document.createElement('strong');
    lbl.textContent = st.label;
    bar.appendChild(lbl);
    if (st.cadence) bar.append(span('wv-cadence-text', st.cadence));
    container.appendChild(bar);
  }

  for (const st of safetyStrips) {
    const rail = element('wv-safety-rail');
    rail.setAttribute('data-wv-safety-rail', st.id);

    const title = span('wv-safety-title');
    title.append(icon('M8 1.5 13.5 4v4c0 3-2.5 5-5.5 6.5C5 13 2.5 11 2.5 8V4L8 1.5ZM5.5 8l1.75 1.75L10.5 6.5'), st.label);
    rail.appendChild(title);

    for (const item of st.items ?? []) {
      const chip = button('wv-safety-chip', item.label);
      chip.setAttribute('data-wv-safety-item', item.id);
      chip.setAttribute('aria-pressed', activeSafetyItemId === item.id ? 'true' : 'false');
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
    const foot = element('wv-notice-footer');

    if (showLegend) {
      const leg = element('wv-legend');
      const addItem = (kind: string, label: string) => {
        const it = span('wv-legend-item');
        const sw = span('wv-legend-swatch');
        sw.setAttribute('data-kind', kind);
        it.append(sw, label);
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
  title: string;
  subtitle?: string;
  badges?: string[];
  safetyItem?: WorkflowStripItemV1;
  strip: WorkflowStripV1;
}

// Only non-node controls use the side panel.
export function renderInspector(
  container: HTMLElement, payload: InspectorPayload | null, options: MountOptions, onClose: () => void
) {
  container.replaceChildren();
  container.style.display = payload ? 'flex' : 'none';
  if (!payload) return;
  const head = element('wv-inspector-head');
  const headLeft = element('wv-inspector-title', payload.title);
  const meta = element('wv-inspector-meta');
  for (const badge of payload.badges ?? []) meta.append(element('wv-badge', badge));
  if (meta.childElementCount) headLeft.append(meta);
  const closeBtn = button('wv-inspector-close');
  closeBtn.setAttribute('aria-label', 'Close details');
  closeBtn.appendChild(icon('M4 4l8 8M12 4l-8 8'));
  closeBtn.addEventListener('click', onClose);

  head.appendChild(headLeft);
  head.appendChild(closeBtn);
  container.appendChild(head);

  renderDetails(container, payload.subtitle, payload.safetyItem?.detail ?? payload.strip.detail, options, undefined, payload.safetyItem);
}

export function renderDetails(
  container: HTMLElement, summary: string | undefined, detail: WorkflowDetailV1 | undefined,
  options: MountOptions, node?: WorkflowNodeV1, safetyItem?: WorkflowStripItemV1
) {
  for (const text of new Set([summary, detail?.summary])) {
    if (text) container.append(element('wv-preview-body', text));
  }

  const section = (heading?: string) => {
    const sec = element('wv-inspector-section');
    if (heading) sec.append(element('wv-inspector-heading', heading));
    container.append(sec);
    return sec;
  };

  const facts = (rows: { label: string; value?: string }[], heading?: string) => {
    const grid = element('wv-facts-grid');
    for (const { label, value } of rows) {
      if (value) grid.append(element('wv-fact-label', label), element('wv-fact-value', value));
    }
    section(heading).append(grid);
  };
  if (safetyItem) {
    facts([
      { label: 'Trigger', value: safetyItem.trigger },
      { label: 'Recovery', value: safetyItem.recovery },
    ]);
  }
  if (node?.kind === 'ensemble' && node.members?.length) {
    section('Members').append(element('wv-ensemble-row', node.members.join(' + ')));
  }
  if (node?.change_mark) {
    section(`Plan Change (${node.change_mark.kind})`).append(element('', node.change_mark.explanation));
  }
  const inline = node?.inline_fallback;
  if (inline || detail?.fallback) {
    const sec = section('Backup Plan');
    for (const fallback of new Set([inline && `${inline.label}: ${inline.summary}`, detail?.fallback])) {
      if (fallback) sec.append(element('', fallback));
    }
  }

  const list = (heading: string, items?: string[]) => {
    if (items?.length) section(heading).append(textList('wv-inspector-list', items));
  };
  list('How It Runs', detail?.bullets);
  list('Rules Evaluated', detail?.rules?.map(r => r.binds ? `${r.label} (${r.binds})` : r.label));
  list('Effects & Writes', detail?.effects);
  if (detail?.facts?.length) facts(detail.facts, 'Facts');
  const refs = (heading: string, entries?: { label: string; ref: string }[]) => {
    if (!entries?.length) return;
    const group = section(heading);
    for (const { label, ref } of entries) {
      const text = options.resolveRef?.(ref)?.label ?? label;
      if (!options.onOpenRef) {
        group.append(element('wv-preview-source', text));
        continue;
      }
      const btn = button('wv-preview-ref', text);
      btn.onclick = () => options.onOpenRef!({ ref, nodeId: node?.id });
      group.append(btn);
    }
  };
  refs('Code Anchors', detail?.source?.map(s => ({
    label: s.symbol ? `${s.path} :: ${s.symbol}` : s.path, ref: s.path,
  })));
  refs('References', detail?.links);
  if (node && options.slots?.renderDetailExtras) {
    const extras = element('wv-inspector-section');
    options.slots.renderDetailExtras(node, extras);
    if (extras.hasChildNodes()) container.append(extras);
  }
}
