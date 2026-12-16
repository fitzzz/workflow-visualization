import type {
  EdgeKind,
  EdgeStyle,
  LayoutReport,
  LayoutScene,
  PlacedGuard,
  PlacedNode,
  PlacedStrip,
  PlacedZone,
  Point,
  PortHint,
  Rect,
  RoutedEdge,
  RoutedEdgeLabel,
  WorkflowBusV1,
  WorkflowEdgeV1,
  WorkflowIntersectionV1,
  WorkflowTone,
  WorkflowViewV1,
} from '../schema/types.ts';
import { computeCameraFit } from './camera.ts';
import { measureTextWidth } from './metrics.ts';

type Side = 'east' | 'west' | 'north' | 'south';

interface Obstacle {
  id: string;
  rect: Rect;
}

interface EndpointTarget {
  id: string;
  rect: Rect;
  isZone: boolean;
  isDecision: boolean;
  tone?: WorkflowTone;
}

function dedupeSorted(vals: number[], eps = 1.5): number[] {
  const sorted = [...vals].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (out.length === 0 || v - out[out.length - 1] > eps) {
      out.push(v);
    }
  }
  return out;
}

function rectContainsPoint(r: Rect, x: number, y: number, pad = 0): boolean {
  return x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;
}

function segmentIntersectsRect(a: Point, b: Point, r: Rect, pad = 0): boolean {
  const rx1 = r.x - pad;
  const ry1 = r.y - pad;
  const rx2 = r.x + r.w + pad;
  const ry2 = r.y + r.h + pad;

  if (Math.abs(a.y - b.y) < 0.01) {
    // Horizontal segment
    const y = a.y;
    if (y <= ry1 || y >= ry2) return false;
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    return maxX > rx1 && minX < rx2;
  }
  if (Math.abs(a.x - b.x) < 0.01) {
    // Vertical segment
    const x = a.x;
    if (x <= rx1 || x >= rx2) return false;
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    return maxY > ry1 && minY < ry2;
  }
  // General AABB fallback
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return maxX > rx1 && minX < rx2 && maxY > ry1 && minY < ry2;
}

function segmentBlocked(
  a: Point,
  b: Point,
  obstacles: Obstacle[],
  pad: number,
  ignoreIds?: Set<string>
): boolean {
  for (const obs of obstacles) {
    if (ignoreIds && ignoreIds.has(obs.id)) continue;
    if (segmentIntersectsRect(a, b, obs.rect, pad)) return true;
  }
  return false;
}

function simplifyOrthogonal(pts: Point[]): Point[] {
  if (pts.length <= 2) return pts;
  const deduped: Point[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = deduped[deduped.length - 1];
    if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) > 0.5) {
      deduped.push(pts[i]);
    }
  }
  if (deduped.length <= 2) return deduped;
  const out: Point[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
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

export function pointsToRoundedSvgPath(pts: Point[], radius = 10): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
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
    const pInX = cur.x - ((cur.x - prev.x) / d1) * r;
    const pInY = cur.y - ((cur.y - prev.y) / d1) * r;
    const pOutX = cur.x + ((next.x - cur.x) / d2) * r;
    const pOutY = cur.y + ((next.y - cur.y) / d2) * r;
    d += ` L ${pInX.toFixed(1)} ${pInY.toFixed(1)} Q ${cur.x.toFixed(1)} ${cur.y.toFixed(1)} ${pOutX.toFixed(1)} ${pOutY.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function pickSides(
  src: EndpointTarget,
  dst: EndpointTarget,
  edge: { kind?: EdgeKind; port_hint?: PortHint; tone?: WorkflowTone; label?: string }
): { fromSide: Side; toSide: Side } {
  const sCx = src.rect.x + src.rect.w / 2;
  const sCy = src.rect.y + src.rect.h / 2;
  const dCx = dst.rect.x + dst.rect.w / 2;
  const dCy = dst.rect.y + dst.rect.h / 2;
  const dx = dCx - sCx;
  const dy = dCy - sCy;

  let fromSide: Side;
  if (edge.port_hint && edge.port_hint !== 'auto') {
    fromSide = edge.port_hint;
  } else if (src.isDecision) {
    // Decision compass ports: east = forward/pass, south = reject/down, north = bypass/tie-break, west = retry/loop
    if (edge.kind === 'loop') {
      fromSide = 'west';
    } else if (dy > src.rect.h * 0.65 && Math.abs(dy) >= Math.abs(dx) * 0.55) {
      fromSide = 'south';
    } else if (dy < -src.rect.h * 0.55 && Math.abs(dy) >= Math.abs(dx) * 0.45) {
      fromSide = 'north';
    } else if (edge.tone === 'negative' && dy > 0) {
      fromSide = 'south';
    } else if (edge.tone === 'decision' && dx > 0 && dy <= 0) {
      fromSide = 'north';
    } else if (dx < -40) {
      fromSide = 'west';
    } else {
      fromSide = 'east';
    }
  } else if (src.isZone) {
    fromSide = Math.abs(dy) >= Math.abs(dx) ? (dy >= 0 ? 'south' : 'north') : dx >= 0 ? 'east' : 'west';
  } else if (edge.kind === 'loop') {
    fromSide = dy <= 0 ? 'north' : 'south';
  } else if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
    fromSide = dx >= 0 ? 'east' : 'west';
  } else {
    fromSide = dy >= 0 ? 'south' : 'north';
  }

  let toSide: Side;
  if (edge.kind === 'loop') {
    toSide = 'west';
  } else if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
    toSide = dx >= 0 ? 'west' : 'east';
  } else {
    toSide = dy >= 0 ? 'north' : 'south';
  }

  return { fromSide, toSide };
}

function getPortPoint(target: EndpointTarget, side: Side, slotIndex: number, slotCount: number): Point {
  const { x, y, w, h } = target.rect;
  const frac = target.isDecision || slotCount <= 1
    ? 0.5
    : 0.2 + (0.6 * slotIndex) / Math.max(1, slotCount - 1);

  if (side === 'east') return { x: x + w, y: y + h * frac };
  if (side === 'west') return { x, y: y + h * frac };
  if (side === 'north') return { x: x + w * frac, y };
  return { x: x + w * frac, y: y + h };
}

function stepOut(pt: Point, side: Side, dist: number): Point {
  if (side === 'east') return { x: pt.x + dist, y: pt.y };
  if (side === 'west') return { x: pt.x - dist, y: pt.y };
  if (side === 'north') return { x: pt.x, y: pt.y - dist };
  return { x: pt.x, y: pt.y + dist };
}

function safeStub(
  port: Point,
  side: Side,
  obstacles: Obstacle[],
  selfId: string
): Point {
  const ignore = new Set([selfId]);
  for (const d of [14, 10, 6]) {
    const cand = stepOut(port, side, d);
    const hits = obstacles.some(
      (o) => !ignore.has(o.id) && (rectContainsPoint(o.rect, cand.x, cand.y, 2) || segmentIntersectsRect(port, cand, o.rect, 1))
    );
    if (!hits) return cand;
  }
  return stepOut(port, side, 6);
}

class MinHeap<T> {
  private items: Array<{ key: number; val: T }> = [];
  get size(): number {
    return this.items.length;
  }
  push(key: number, val: T) {
    this.items.push({ key, val });
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p].key <= this.items[i].key) break;
      const tmp = this.items[p];
      this.items[p] = this.items[i];
      this.items[i] = tmp;
      i = p;
    }
  }
  pop(): { key: number; val: T } | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      while (true) {
        let smallest = i;
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        if (l < n && this.items[l].key < this.items[smallest].key) smallest = l;
        if (r < n && this.items[r].key < this.items[smallest].key) smallest = r;
        if (smallest === i) break;
        const tmp = this.items[i];
        this.items[i] = this.items[smallest];
        this.items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }
}

function buildBaseGridCoords(obstacles: Obstacle[], zones: PlacedZone[]): { xs: number[]; ys: number[] } {
  const rawX: number[] = [];
  const rawY: number[] = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const obs of obstacles) {
    const r = obs.rect;
    rawX.push(r.x - 14, r.x + r.w + 14);
    rawY.push(r.y - 14, r.y + r.h + 14);
    if (r.x < minX) minX = r.x;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y < minY) minY = r.y;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  }
  for (const z of zones) {
    const r = z.rect;
    rawX.push(r.x - 16, r.x + r.w + 16);
    rawY.push(r.y - 16, r.y + r.h + 16);
    if (r.x < minX) minX = r.x;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y < minY) minY = r.y;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 400;
    minY = 0;
    maxY = 300;
  }

  // Outer perimeter rails guarantee universal connectivity around every obstacle
  rawX.push(minX - 36, minX - 56, maxX + 36, maxX + 56);
  rawY.push(minY - 36, minY - 56, maxY + 36, maxY + 56);

  // Add midpoints between consecutive rails so corridors run cleanly down center of gutters
  const xs1 = dedupeSorted(rawX, 4);
  const ys1 = dedupeSorted(rawY, 4);
  const midX: number[] = [];
  const midY: number[] = [];
  for (let i = 0; i < xs1.length - 1; i++) {
    if (xs1[i + 1] - xs1[i] > 18) midX.push((xs1[i] + xs1[i + 1]) / 2);
  }
  for (let i = 0; i < ys1.length - 1; i++) {
    if (ys1[i + 1] - ys1[i] > 18) midY.push((ys1[i] + ys1[i + 1]) / 2);
  }

  return {
    xs: dedupeSorted([...xs1, ...midX], 3),
    ys: dedupeSorted([...ys1, ...midY], 3),
  };
}

function routeOrthogonalAStar(
  startPort: Point,
  startStub: Point,
  endStub: Point,
  endPort: Point,
  baseXs: number[],
  baseYs: number[],
  obstacles: Obstacle[],
  usedSegments: Map<string, number>,
  srcId: string,
  dstId: string
): Point[] {
  // Fast check: direct L or Z path only if EVERY segment is completely unobstructed
  const tryDirect = (pts: Point[]): Point[] | null => {
    const clean = simplifyOrthogonal(pts);
    for (let i = 0; i < clean.length - 1; i++) {
      const ignore = new Set<string>();
      if (i === 0) ignore.add(srcId);
      if (i === clean.length - 2) ignore.add(dstId);
      if (segmentBlocked(clean[i], clean[i + 1], obstacles, 4, ignore)) return null;
      // Also make sure endpoint segments do not slice back through own box interior
      if (i === 0 && segmentBlocked(clean[i], clean[i + 1], obstacles.filter((o) => o.id === srcId), -1)) return null;
      if (i === clean.length - 2 && segmentBlocked(clean[i], clean[i + 1], obstacles.filter((o) => o.id === dstId), -1)) return null;
    }
    return clean;
  };

  if (Math.abs(startStub.x - endStub.x) < 1 || Math.abs(startStub.y - endStub.y) < 1) {
    const straight = tryDirect([startPort, startStub, endStub, endPort]);
    if (straight) return straight;
  } else {
    const midX = (startStub.x + endStub.x) / 2;
    const midY = (startStub.y + endStub.y) / 2;
    const zH = tryDirect([
      startPort,
      startStub,
      { x: midX, y: startStub.y },
      { x: midX, y: endStub.y },
      endStub,
      endPort,
    ]);
    if (zH) return zH;
    const zV = tryDirect([
      startPort,
      startStub,
      { x: startStub.x, y: midY },
      { x: endStub.x, y: midY },
      endStub,
      endPort,
    ]);
    if (zV) return zV;
  }

  const xs = dedupeSorted([...baseXs, startStub.x, endStub.x], 1);
  const ys = dedupeSorted([...baseYs, startStub.y, endStub.y], 1);
  const nx = xs.length;
  const ny = ys.length;

  const findNearest = (arr: number[], target: number) => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < arr.length; i++) {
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

  const runSearch = (pad: number): Point[] | null => {
    const total = nx * ny * 2;
    const dist = new Float64Array(total);
    dist.fill(Infinity);
    const parent = new Int32Array(total);
    parent.fill(-1);

    const stateId = (xi: number, yi: number, dir: number) => (yi * nx + xi) * 2 + dir;
    const heap = new MinHeap<number>();

    const h0 = Math.abs(xs[exi] - xs[sxi]) + Math.abs(ys[eyi] - ys[syi]);
    for (const d of [0, 1]) {
      const sid = stateId(sxi, syi, d);
      dist[sid] = 0;
      heap.push(h0, sid);
    }

    const dirs: Array<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 1],
      [0, -1, 1],
    ];

    let goalState = -1;
    while (heap.size > 0) {
      const cur = heap.pop()!;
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
      if (cur.key > gU + Math.abs(xs[exi] - xs[uxi]) + Math.abs(ys[eyi] - ys[uyi]) + 1e-6) {
        continue;
      }

      const pA = { x: xs[uxi], y: ys[uyi] };

      for (const [dx, dy, nDir] of dirs) {
        const vxi = uxi + dx;
        const vyi = uyi + dy;
        if (vxi < 0 || vxi >= nx || vyi < 0 || vyi >= ny) continue;
        const pB = { x: xs[vxi], y: ys[vyi] };

        if (segmentBlocked(pA, pB, obstacles, pad)) continue;

        const segLen = Math.abs(pB.x - pA.x) + Math.abs(pB.y - pA.y);
        const bend = nDir !== uDir ? 42 : 0;
        const segKey = `${Math.min(pA.x, pB.x).toFixed(0)},${Math.min(pA.y, pB.y).toFixed(0)}-${Math.max(pA.x, pB.x).toFixed(0)},${Math.max(pA.y, pB.y).toFixed(0)}`;
        const reuse = (usedSegments.get(segKey) ?? 0) * 22;

        const v = stateId(vxi, vyi, nDir);
        const nd = gU + segLen + bend + reuse;
        if (nd < dist[v]) {
          dist[v] = nd;
          parent[v] = u;
          const h = Math.abs(xs[exi] - xs[vxi]) + Math.abs(ys[eyi] - ys[vyi]);
          heap.push(nd + h, v);
        }
      }
    }

    if (goalState === -1) return null;

    const path: Point[] = [];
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

  // Try comfortable 6px obstacle clearance first, fall back to 2px if tight corridor
  return (
    runSearch(6) ??
    runSearch(2) ??
    simplifyOrthogonal([
      startPort,
      startStub,
      { x: xs[0], y: startStub.y },
      { x: xs[0], y: ys[0] },
      { x: endStub.x, y: ys[0] },
      endStub,
      endPort,
    ])
  );
}

function recordUsedSegments(pts: Point[], used: Map<string, number>) {
  for (let i = 1; i < pts.length - 2; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const k = `${Math.min(a.x, b.x).toFixed(0)},${Math.min(a.y, b.y).toFixed(0)}-${Math.max(a.x, b.x).toFixed(0)},${Math.max(a.y, b.y).toFixed(0)}`;
    used.set(k, (used.get(k) ?? 0) + 1);
  }
}

function placeEdgeLabel(
  text: string,
  tone: WorkflowTone,
  pts: Point[],
  placedLabels: Rect[],
  obstacles: Obstacle[]
): RoutedEdgeLabel {
  // 10.5px monospace, 0.03em tracking and 5px inline padding.
  const w = measureTextWidth(text, 11, true) + 10;
  const h = 16;

  // Candidate segments sorted by length descending (prefer straight interior segments)
  const segs: Array<{ a: Point; b: Point; len: number }> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= 20) segs.push({ a, b, len });
  }
  // Treat the two halves of a short dogleg as one span for label centering.
  for (let i = 3; i < pts.length; i++) {
    const a = pts[i - 3];
    const b = pts[i];
    if (a.y === pts[i - 2].y && Math.abs(a.y - b.y) < h) {
      segs.push({ a, b: { x: b.x, y: a.y }, len: Math.abs(a.x - b.x) });
    }
  }
  segs.sort((x, y) => y.len - x.len);

  const overlaps = (cx: number, cy: number): boolean => {
    const r: Rect = { x: cx - w / 2, y: cy - h / 2, w, h };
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

  const place = (x: number, y: number) => {
    placedLabels.push({ x: x - w / 2, y: y - h / 2, w, h });
    return { text, x, y, w, h, tone };
  };

  // Prefer above horizontal wires and beside vertical wires. An inline
  // label on a tight span masks only its own short stretch of wire.
  for (const seg of segs) {
    const horizontal = seg.a.y === seg.b.y;
    for (const f of [0.5, 0.35, 0.65, 0.25, 0.75]) {
      const mx = seg.a.x + (seg.b.x - seg.a.x) * f;
      const my = seg.a.y + (seg.b.y - seg.a.y) * f;
      const offset = horizontal ? -13 : w / 2 + 3;
      for (const d of [offset, -offset, 0]) {
        const x = horizontal ? mx : mx + d;
        const y = horizontal ? my + d : my;
        if (!overlaps(x, y)) return place(x, y);
      }
    }
  }

  const { a, b } = segs[0] ?? { a: pts[0], b: pts[pts.length - 1] };
  const x = (a.x + b.x) / 2;
  const y = (a.y + b.y) / 2;
  // A short connection can have no room between its endpoints. Choose
  // the nearest free row just outside a blocking rectangle.
  const rows = [...placedLabels, ...obstacles.map((o) => o.rect)]
    .flatMap((r) => [r.y - h / 2 - 4, r.y + r.h + h / 2 + 4])
    .sort((a, b) => Math.abs(a - y) - Math.abs(b - y));
  return place(x, rows.find((cy) => !overlaps(x, cy)) ?? y);
}

function inferEdgeTone(
  edge: { tone?: WorkflowTone; kind?: EdgeKind },
  target?: EndpointTarget
): WorkflowTone {
  if (edge.tone) return edge.tone;
  if (edge.kind === 'handoff') return 'external';
  if (edge.kind === 'return') return 'anchor';
  if (edge.kind === 'loop') return 'internal';
  // Destination-color rule: reflect destination meaning rather than YES/NO
  if (target?.tone && target.tone !== 'neutral') return target.tone;
  return 'neutral';
}

function inferEdgeStyle(edge: WorkflowEdgeV1, tone: WorkflowTone): EdgeStyle {
  if (edge.style) return edge.style;
  if (tone === 'negative' || edge.kind === 'fallback' || edge.kind === 'loop' || edge.kind === 'relation') return 'dashed';
  return 'solid';
}

export function routeSceneEdges(params: {
  view: WorkflowViewV1;
  zones: PlacedZone[];
  nodes: PlacedNode[];
  guards: PlacedGuard[];
  strips: PlacedStrip[];
  intersectionBindings: Array<{
    portalNodeId: string;
    localNodeId: string;
    intersection: WorkflowIntersectionV1;
    bundledCount?: number;
  }>;
}): RoutedEdge[] {
  const { view, zones, nodes, guards, strips, intersectionBindings } = params;

  const endpoints = new Map<string, EndpointTarget>();
  for (const n of nodes) {
    endpoints.set(n.id, {
      id: n.id,
      rect: n.rect,
      isZone: false,
      isDecision: n.node.kind === 'decision',
      tone: n.node.tone,
    });
  }
  for (const z of zones) {
    endpoints.set(z.id, {
      id: z.id,
      rect: z.rect,
      isZone: true,
      isDecision: false,
      tone: z.zone.tone,
    });
  }

  const obstacles: Obstacle[] = [
    ...nodes.map((n) => ({ id: n.id, rect: n.rect })),
    ...guards.map((g, i) => ({ id: `__guard_${i}`, rect: g.rect })),
    ...strips.map((s) => ({ id: `__strip_${s.id}`, rect: s.rect })),
  ];

  // Keep wires and their labels clear of the actual header text and sidecar tags.
  for (const { id, zone, rect } of zones) {
    const w = Math.min(rect.w - 20, measureTextWidth(zone.label, 11.5, true) + 24);
    const x = rect.x + (zone.surface === 'focal' ? (rect.w - w) / 2 : 10);
    obstacles.push({ id: `__header_${id}`, rect: { x, y: rect.y + 8, w, h: 24 } });
    if (zone.note) {
      const noteW = measureTextWidth(zone.note, 10.5) + 8;
      obstacles.push({
        id: `__note_${id}`,
        rect: { x: rect.x + rect.w - noteW - 10, y: rect.y + 10, w: noteW, h: 20 },
      });
    }
  }

  const { xs: baseXs, ys: baseYs } = buildBaseGridCoords(obstacles, zones);
  const usedSegments = new Map<string, number>();
  const placedLabels: Rect[] = [];
  const routed: RoutedEdge[] = [];

  // Boundary zones lookup to mark boundary crossings
  const boundaryZones = zones.filter((z) => z.zone.kind === 'boundary');
  const nodeZoneMap = new Map(nodes.map((n) => [n.id, n.node.zone_id]));

  // Pre-count ports per node/side for even distribution
  interface PendingWire {
    id: string;
    from: string;
    to: string;
    kind: EdgeKind;
    tone: WorkflowTone;
    style: EdgeStyle;
    label?: string;
    bidirectional?: boolean;
    fromSide: Side;
    toSide: Side;
    sourceEdge?: WorkflowEdgeV1;
    busId?: string;
    intersectionId?: string;
  }

  const pending: PendingWire[] = [];

  // Regular edges
  for (const e of view.edges) {
    const src = endpoints.get(e.from);
    const dst = endpoints.get(e.to);
    if (!src || !dst) continue;
    const tone = inferEdgeTone(e, dst);
    const style = inferEdgeStyle(e, tone);
    const { fromSide, toSide } = pickSides(src, dst, {
      kind: e.kind,
      port_hint: e.port_hint,
      tone,
      label: e.label,
    });
    pending.push({
      id: e.id,
      from: e.from,
      to: e.to,
      kind: e.kind ?? 'flow',
      tone,
      style,
      label: e.label,
      bidirectional: e.bidirectional,
      fromSide,
      toSide,
      sourceEdge: e,
    });
  }

  // Intersection portal wires
  for (const binding of intersectionBindings) {
    const ix = binding.intersection;
    const fromId = ix.direction === 'inbound' ? binding.portalNodeId : binding.localNodeId;
    const toId = ix.direction === 'inbound' ? binding.localNodeId : binding.portalNodeId;
    const src = endpoints.get(fromId);
    const dst = endpoints.get(toId);
    if (!src || !dst) continue;
    const { fromSide, toSide } = pickSides(src, dst, { kind: 'relation' });
    pending.push({
      id: `ix-wire-${ix.id}`,
      from: fromId,
      to: toId,
      kind: 'relation',
      tone: ix.tone ?? 'neutral',
      style: 'dashed',
      label: binding.bundledCount ? `x${binding.bundledCount}` : undefined,
      bidirectional: ix.direction === 'bidirectional',
      fromSide,
      toSide,
      intersectionId: ix.id,
    });
  }

  // Count side usage for port slot spreading
  const outCounts = new Map<string, number>();
  const inCounts = new Map<string, number>();
  const outIndex = new Map<string, number>();
  const inIndex = new Map<string, number>();

  for (const w of pending) {
    const ok = `${w.from}:${w.fromSide}`;
    const ik = `${w.to}:${w.toSide}`;
    outCounts.set(ok, (outCounts.get(ok) ?? 0) + 1);
    inCounts.set(ik, (inCounts.get(ik) ?? 0) + 1);
  }

  // Route every pending wire via obstacle-aware A*
  for (const w of pending) {
    const src = endpoints.get(w.from)!;
    const dst = endpoints.get(w.to)!;
    const ok = `${w.from}:${w.fromSide}`;
    const ik = `${w.to}:${w.toSide}`;
    const oi = outIndex.get(ok) ?? 0;
    const ii = inIndex.get(ik) ?? 0;
    outIndex.set(ok, oi + 1);
    inIndex.set(ik, ii + 1);

    let pts: Point[] | null = null;

    // Direct aligned horizontal bridge for side-by-side zone-to-zone topology edges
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
          if (!segmentBlocked(pStart, pEnd, obstacles, 4)) {
            pts = [pStart, pEnd];
          }
        }
      }
    }

    if (!pts) {
      const startPort = getPortPoint(src, w.fromSide, oi, outCounts.get(ok) ?? 1);
      const endPort = getPortPoint(dst, w.toSide, ii, inCounts.get(ik) ?? 1);
      const startStub = safeStub(startPort, w.fromSide, obstacles, src.isZone ? '__none__' : src.id);
      const endStub = safeStub(endPort, w.toSide, obstacles, dst.isZone ? '__none__' : dst.id);

      pts = routeOrthogonalAStar(
        startPort,
        startStub,
        endStub,
        endPort,
        baseXs,
        baseYs,
        obstacles,
        usedSegments,
        src.isZone ? '__none__' : src.id,
        dst.isZone ? '__none__' : dst.id
      );
    }
    recordUsedSegments(pts, usedSegments);

    const fromZ = nodeZoneMap.get(w.from);
    const toZ = nodeZoneMap.get(w.to);
    const crossesBoundary =
      w.kind === 'handoff' ||
      w.kind === 'return' ||
      boundaryZones.some((bz) => (fromZ === bz.id) !== (toZ === bz.id));

    let labelObj: RoutedEdgeLabel | undefined;
    if (w.label) {
      labelObj = placeEdgeLabel(w.label, w.tone, pts, placedLabels, obstacles);
    }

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
      label: labelObj,
      sourceEdge: w.sourceEdge,
      intersectionId: w.intersectionId,
      crossesBoundary,
    });
  }

  // Route buses (splitter, collector, outcome-bar) with strict zero-obstacle guarantee
  for (const bus of view.buses ?? []) {
    routeBus(bus, endpoints, obstacles, baseXs, baseYs, usedSegments, placedLabels, routed);
  }

  return routed;
}

function routeBus(
  bus: WorkflowBusV1,
  endpoints: Map<string, EndpointTarget>,
  obstacles: Obstacle[],
  baseXs: number[],
  baseYs: number[],
  usedSegments: Map<string, number>,
  placedLabels: Rect[],
  out: RoutedEdge[]
) {
  const srcs = bus.sources.map((id) => endpoints.get(id)).filter((x): x is EndpointTarget => !!x);
  const tgts = bus.targets
    .map((t) => ({ spec: t, ep: endpoints.get(t.id) }))
    .filter((x): x is { spec: WorkflowBusV1['targets'][number]; ep: EndpointTarget } => !!x.ep);
  if (srcs.length === 0 || tgts.length === 0) return;

  const busTone: WorkflowTone = bus.tone ?? (bus.kind === 'outcome-bar' || bus.kind === 'collector' ? 'anchor' : 'neutral');

  // Special crisp horizontal manifold bar for outcome-bar (1 source above -> N targets below)
  if (bus.kind === 'outcome-bar' && srcs.length === 1) {
    const src = srcs[0];
    const srcBottom = src.rect.y + src.rect.h;
    const minTgtTop = Math.min(...tgts.map((t) => t.ep.rect.y));
    const railY = srcBottom + (minTgtTop - srcBottom) * 0.55;
    const allBelow = minTgtTop > srcBottom + 24;

    if (allBelow) {
      const trunkStart = { x: src.rect.x + src.rect.w / 2, y: srcBottom };
      const trunkEnd = { x: trunkStart.x, y: railY };
      const trunkClean = !segmentBlocked(trunkStart, trunkEnd, obstacles, 4, new Set([src.id]));

      let allDropsClean = trunkClean;
      const dropPaths: Array<{ pts: Point[]; target: typeof tgts[number] }> = [];
      for (const t of tgts) {
        const tx = t.ep.rect.x + t.ep.rect.w / 2;
        const ty = t.ep.rect.y;
        const pts = simplifyOrthogonal([trunkStart, trunkEnd, { x: tx, y: railY }, { x: tx, y: ty }]);
        const ignore = new Set([src.id, t.ep.id]);
        let clean = true;
        for (let i = 0; i < pts.length - 1; i++) {
          if (segmentBlocked(pts[i], pts[i + 1], obstacles, 4, ignore)) {
            clean = false;
            break;
          }
        }
        if (!clean) allDropsClean = false;
        dropPaths.push({ pts, target: t });
      }

      if (allDropsClean) {
        dropPaths.forEach(({ pts, target }, idx) => {
          const legTone = target.spec.tone ?? target.ep.tone ?? busTone;
          const label =
            idx === 0 && bus.trunk_label
              ? placeEdgeLabel(bus.trunk_label, busTone, pts, placedLabels, obstacles)
              : target.spec.label
                ? placeEdgeLabel(target.spec.label, legTone, pts, placedLabels, obstacles)
                : undefined;
          out.push({
            id: `${bus.id}-leg-${idx}`,
            from: src.id,
            to: target.ep.id,
            kind: 'flow',
            tone: legTone,
            style: legTone === 'negative' ? 'dashed' : 'solid',
            points: pts,
            svgPath: pointsToRoundedSvgPath(pts, 8),
            label,
            busId: bus.id,
          });
        });
        return;
      }
    }
  }

  // Special crisp vertical splitter / labeled fan-out manifold (1 source left -> N targets stacked right)
  if ((bus.kind === 'splitter' || bus.kind === 'manifold') && srcs.length === 1) {
    const src = srcs[0];
    const srcRight = src.rect.x + src.rect.w;
    const minTgtLeft = Math.min(...tgts.map((t) => t.ep.rect.x));
    if (minTgtLeft > srcRight + 24) {
      const gap = minTgtLeft - srcRight;
      const hasTrackLabels = bus.kind === 'manifold' || tgts.some((t) => !!t.spec.label);
      const railX = hasTrackLabels
        ? srcRight + Math.min(28, Math.max(16, gap * 0.22))
        : srcRight + gap / 2;
      const startPt = { x: srcRight, y: src.rect.y + src.rect.h / 2 };
      const dropPaths: Array<{ pts: Point[]; target: typeof tgts[number]; horizSeg: [Point, Point] }> = [];
      let allClean = true;
      for (const t of tgts) {
        const ty = t.ep.rect.y + t.ep.rect.h / 2;
        const railPt = { x: railX, y: ty };
        const endPt = { x: t.ep.rect.x, y: ty };
        const pts = simplifyOrthogonal([startPt, { x: railX, y: startPt.y }, railPt, endPt]);
        const ignore = new Set([src.id, t.ep.id]);
        for (let i = 0; i < pts.length - 1; i++) {
          if (segmentBlocked(pts[i], pts[i + 1], obstacles, 4, ignore)) {
            allClean = false;
            break;
          }
        }
        dropPaths.push({ pts, target: t, horizSeg: [railPt, endPt] });
      }
      if (allClean) {
        dropPaths.forEach(({ pts, target, horizSeg }, idx) => {
          const legTone = target.spec.tone ?? target.ep.tone ?? busTone;
          const label =
            idx === 0 && bus.trunk_label
              ? placeEdgeLabel(bus.trunk_label, busTone, pts, placedLabels, obstacles)
              : target.spec.label
                ? placeEdgeLabel(target.spec.label, legTone, horizSeg, placedLabels, obstacles)
                : undefined;
          out.push({
            id: `${bus.id}-leg-${idx}`,
            from: src.id,
            to: target.ep.id,
            kind: bus.kind === 'manifold' ? 'branch' : 'flow',
            tone: legTone,
            style: legTone === 'negative' ? 'dashed' : 'solid',
            points: pts,
            svgPath: pointsToRoundedSvgPath(pts, 8),
            label,
            busId: bus.id,
          });
        });
        return;
      }
    }
  }

  // Special crisp vertical collector rail (N tracks left -> 1 terminal sink right)
  if (bus.kind === 'collector' && tgts.length === 1 && srcs.length >= 2) {
    const tgt = tgts[0];
    const maxSrcRight = Math.max(...srcs.map((s) => s.rect.x + s.rect.w));
    if (tgt.ep.rect.x > maxSrcRight + 20) {
      const railX = maxSrcRight + (tgt.ep.rect.x - maxSrcRight) * 0.52;
      const endPt = { x: tgt.ep.rect.x, y: tgt.ep.rect.y + tgt.ep.rect.h / 2 };
      const legs: Array<{ pts: Point[]; src: EndpointTarget }> = [];
      let allClean = true;
      for (const s of srcs) {
        const sy = s.rect.y + s.rect.h / 2;
        const startPt = { x: s.rect.x + s.rect.w, y: sy };
        const pts = simplifyOrthogonal([startPt, { x: railX, y: sy }, { x: railX, y: endPt.y }, endPt]);
        const ignore = new Set([s.id, tgt.ep.id]);
        for (let i = 0; i < pts.length - 1; i++) {
          if (segmentBlocked(pts[i], pts[i + 1], obstacles, 4, ignore)) {
            allClean = false;
            break;
          }
        }
        legs.push({ pts, src: s });
      }
      if (allClean) {
        legs.forEach(({ pts, src }, idx) => {
          const legTone = tgt.spec.tone ?? busTone;
          const label =
            idx === 0 && bus.trunk_label
              ? placeEdgeLabel(bus.trunk_label, busTone, pts, placedLabels, obstacles)
              : undefined;
          out.push({
            id: `${bus.id}-leg-${idx}`,
            from: src.id,
            to: tgt.ep.id,
            kind: 'flow',
            tone: legTone,
            style: legTone === 'negative' ? 'dashed' : 'solid',
            points: pts,
            svgPath: pointsToRoundedSvgPath(pts, 8),
            label,
            busId: bus.id,
          });
        });
        return;
      }
    }
  }

  // General obstacle-free A* fallback for collectors & compact-wrapped buses
  let trunkLabelPlaced = false;
  let legIdx = 0;
  for (const src of srcs) {
    for (const t of tgts) {
      const legTone = t.spec.tone ?? (bus.kind === 'collector' ? busTone : t.ep.tone ?? busTone);
      const { fromSide, toSide } = pickSides(src, t.ep, { kind: 'flow', tone: legTone });
      const startPort = getPortPoint(src, fromSide, 0, 1);
      const endPort = getPortPoint(t.ep, toSide, 0, 1);
      const startStub = safeStub(startPort, fromSide, obstacles, src.isZone ? '__none__' : src.id);
      const endStub = safeStub(endPort, toSide, obstacles, t.ep.isZone ? '__none__' : t.ep.id);

      const pts = routeOrthogonalAStar(
        startPort,
        startStub,
        endStub,
        endPort,
        baseXs,
        baseYs,
        obstacles,
        usedSegments,
        src.isZone ? '__none__' : src.id,
        t.ep.isZone ? '__none__' : t.ep.id
      );
      recordUsedSegments(pts, usedSegments);

      let label: RoutedEdgeLabel | undefined;
      if (!trunkLabelPlaced && bus.trunk_label) {
        label = placeEdgeLabel(bus.trunk_label, busTone, pts, placedLabels, obstacles);
        trunkLabelPlaced = true;
      } else if (t.spec.label) {
        label = placeEdgeLabel(t.spec.label, legTone, pts, placedLabels, obstacles);
      }

      out.push({
        id: `${bus.id}-leg-${legIdx++}`,
        from: src.id,
        to: t.ep.id,
        kind: bus.kind === 'collector' ? 'return' : 'flow',
        tone: legTone,
        style: legTone === 'negative' ? 'dashed' : 'solid',
        points: pts,
        svgPath: pointsToRoundedSvgPath(pts, 10),
        label,
        busId: bus.id,
      });
    }
  }
}

export function reportScene(scene: LayoutScene): LayoutReport {
  let wiresThroughNodes = 0;
  let bends = 0;
  let crossings = 0;

  // Check every edge segment against every non-endpoint node interior (inset by 1px)
  const segments: Array<{ edgeId: string; from: string; to: string; a: Point; b: Point }> = [];

  for (const edge of scene.edges) {
    const pts = edge.points;
    if (pts.length > 2) bends += pts.length - 2;

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      segments.push({ edgeId: edge.id, from: edge.from, to: edge.to, a, b });

      for (const n of scene.nodes) {
        // Endpoint nodes are allowed to touch at exact port boundary, never slice through interior
        const inset = n.id === edge.from || n.id === edge.to ? -1.5 : -0.5;
        if (segmentIntersectsRect(a, b, n.rect, inset)) {
          wiresThroughNodes++;
        }
      }
    }
  }

  // Count proper perpendicular H/V crossings between distinct edges
  for (let i = 0; i < segments.length; i++) {
    const s1 = segments[i];
    const s1H = Math.abs(s1.a.y - s1.b.y) < 0.5;
    const s1V = Math.abs(s1.a.x - s1.b.x) < 0.5;
    for (let j = i + 1; j < segments.length; j++) {
      const s2 = segments[j];
      if (s1.edgeId === s2.edgeId) continue;
      if (s1.from === s2.from && s1.to === s2.to) continue;
      const s2H = Math.abs(s2.a.y - s2.b.y) < 0.5;
      const s2V = Math.abs(s2.a.x - s2.b.x) < 0.5;
      if (s1H && s2V) {
        const y = s1.a.y;
        const x = s2.a.x;
        const minX = Math.min(s1.a.x, s1.b.x);
        const maxX = Math.max(s1.a.x, s1.b.x);
        const minY = Math.min(s2.a.y, s2.b.y);
        const maxY = Math.max(s2.a.y, s2.b.y);
        if (x > minX + 1 && x < maxX - 1 && y > minY + 1 && y < maxY - 1) crossings++;
      } else if (s1V && s2H) {
        const x = s1.a.x;
        const y = s2.a.y;
        const minY = Math.min(s1.a.y, s1.b.y);
        const maxY = Math.max(s1.a.y, s1.b.y);
        const minX = Math.min(s2.a.x, s2.b.x);
        const maxX = Math.max(s2.a.x, s2.b.x);
        if (x > minX + 1 && x < maxX - 1 && y > minY + 1 && y < maxY - 1) crossings++;
      }
    }
  }

  // Verify hub symmetric center fit error (<= 1.0px invariant)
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
    bends,
    centerErrorPx: Number(centerErrorPx.toFixed(4)),
  };
}
