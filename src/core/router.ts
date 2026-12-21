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
import { artworkSize } from './metrics.ts';
import { BODY_SIZE, edgeLabelWidth, measureTextWidth, zoneHeaderWidth } from './text.ts';

type Side = 'east' | 'west' | 'north' | 'south';

interface Obstacle {
  id: string;
  rect: Rect;
}

interface EndpointTarget {
  id: string;
  art?: number;
  incoming?: boolean;
  rect: Rect;
  isZone: boolean;
  isDecision: boolean;
  isHub: boolean;
  tone?: WorkflowTone;
}

interface TrackSeg {
  coord: number;
  min: number;
  max: number;
  edgeId: string;
  busId?: string;
}

class UsedTrackIndex {
  private horiz: TrackSeg[] = [];
  private vert: TrackSeg[] = [];

  overlapCount(a: Point, b: Point, edgeId: string, busId?: string, minSep = 6): number {
    let count = 0;
    if (Math.abs(a.y - b.y) < 0.5) {
      const y = (a.y + b.y) / 2;
      const lo = Math.min(a.x, b.x);
      const hi = Math.max(a.x, b.x);
      if (hi - lo < 1) return 0;
      for (const s of this.horiz) {
        if (s.edgeId === edgeId) continue;
        if (busId && s.busId === busId) continue;
        if (Math.abs(s.coord - y) < minSep && Math.min(hi, s.max) - Math.max(lo, s.min) >= -2) {
          count++;
        }
      }
    } else if (Math.abs(a.x - b.x) < 0.5) {
      const x = (a.x + b.x) / 2;
      const lo = Math.min(a.y, b.y);
      const hi = Math.max(a.y, b.y);
      if (hi - lo < 1) return 0;
      for (const s of this.vert) {
        if (s.edgeId === edgeId) continue;
        if (busId && s.busId === busId) continue;
        if (Math.abs(s.coord - x) < minSep && Math.min(hi, s.max) - Math.max(lo, s.min) >= -2) {
          count++;
        }
      }
    }
    return count;
  }

  crossingCount(a: Point, b: Point, edgeId: string, busId?: string): number {
    let count = 0;
    if (Math.abs(a.y - b.y) < 0.5) {
      const y = (a.y + b.y) / 2;
      const lo = Math.min(a.x, b.x);
      const hi = Math.max(a.x, b.x);
      for (const s of this.vert) {
        if (s.edgeId === edgeId) continue;
        if (busId && s.busId === busId) continue;
        if (s.coord > lo + 1 && s.coord < hi - 1 && y > s.min + 1 && y < s.max - 1) {
          count++;
        }
      }
    } else if (Math.abs(a.x - b.x) < 0.5) {
      const x = (a.x + b.x) / 2;
      const lo = Math.min(a.y, b.y);
      const hi = Math.max(a.y, b.y);
      for (const s of this.horiz) {
        if (s.edgeId === edgeId) continue;
        if (busId && s.busId === busId) continue;
        if (x > s.min + 1 && x < s.max - 1 && s.coord > lo + 1 && s.coord < hi - 1) {
          count++;
        }
      }
    }
    return count;
  }

  addPath(pts: Point[], edgeId: string, busId?: string): void {
    for (let i = 0; i < pts.length - 1; i++) {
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

function countMicroJogs(pts: Point[]): number {
  let count = 0;
  for (let i = 1; i < pts.length - 2; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2];
    const prevH = Math.abs(p0.y - p1.y) < 0.5;
    const nextH = Math.abs(p2.y - p3.y) < 0.5;
    const prevV = Math.abs(p0.x - p1.x) < 0.5;
    const nextV = Math.abs(p2.x - p3.x) < 0.5;
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (((prevH && nextH) || (prevV && nextV)) && len > 0.5 && len < 10) {
      count++;
    }
  }
  return count;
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
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 1) return d;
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

function zoneBorderGrazeCount(
  a: Point,
  b: Point,
  visibleZones: PlacedZone[],
  minGap = 15,
  minLen = 14
): number {
  let grazes = 0;
  const horiz = Math.abs(a.y - b.y) < 0.5;
  const vert = Math.abs(a.x - b.x) < 0.5;
  const minOv = Math.min(8, minLen);
  if (horiz) {
    const x1 = Math.min(a.x, b.x);
    const x2 = Math.max(a.x, b.x);
    if (x2 - x1 < minLen) return 0;
    for (const z of visibleZones) {
      const r = z.rect;
      if (Math.min(x2, r.x + r.w) - Math.max(x1, r.x) <= minOv) continue;
      if (Math.abs(a.y - r.y) < minGap || Math.abs(a.y - (r.y + r.h)) < minGap) {
        grazes++;
      }
    }
  } else if (vert) {
    const y1 = Math.min(a.y, b.y);
    const y2 = Math.max(a.y, b.y);
    if (y2 - y1 < minLen) return 0;
    for (const z of visibleZones) {
      const r = z.rect;
      if (Math.min(y2, r.y + r.h) - Math.max(y1, r.y) <= minOv) continue;
      if (Math.abs(a.x - r.x) < minGap || Math.abs(a.x - (r.x + r.w)) < minGap) {
        grazes++;
      }
    }
  }
  return grazes;
}

interface PickSidesContext {
  nodeZoneMap?: Map<string, string | undefined>;
  zoneById?: Map<string, PlacedZone>;
  headerObstacles?: Obstacle[];
}

function pickSides(
  src: EndpointTarget,
  dst: EndpointTarget,
  edge: { kind?: EdgeKind; port_hint?: PortHint; tone?: WorkflowTone; label?: string },
  busOccupiedSides?: Set<string>,
  ctx?: PickSidesContext
): { fromSide: Side; toSide: Side } {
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
  const crossStageDown = !!(
    fromZone &&
    toZone &&
    fromZone.id !== toZone.id &&
    fromZone.rect.y + fromZone.rect.h <= toZone.rect.y + 8
  );
  const crossStageUp = !!(
    fromZone &&
    toZone &&
    fromZone.id !== toZone.id &&
    toZone.rect.y + toZone.rect.h <= fromZone.rect.y + 8
  );

  // Hub-to-row spokes enter/exit vertically when the target row sits clearly above or below the hub,
  // leaving east/west sides free for straight horizontal sibling flows.
  if (
    (!edge.port_hint || edge.port_hint === 'auto') &&
    edge.kind !== 'loop' &&
    !src.isZone &&
    !dst.isZone &&
    (src.isHub || dst.isHub)
  ) {
    const vertGap = Math.abs(dy) - (src.rect.h + dst.rect.h) / 2;
    if (vertGap >= 24) {
      return dy < 0
        ? { fromSide: 'north', toSide: 'south' }
        : { fromSide: 'south', toSide: 'north' };
    }
  }

  let fromSide: Side;
  if (edge.port_hint && edge.port_hint !== 'auto') {
    fromSide = edge.port_hint;
  } else if (src.incoming && dy > 0 && Math.abs(dx) < (src.rect.w + dst.rect.w) / 2) {
    fromSide = 'south';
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
    if (dst.rect.y >= src.rect.y + src.rect.h - 4 && dCx >= src.rect.x && dCx <= src.rect.x + src.rect.w) {
      fromSide = 'south';
    } else if (dst.rect.y + dst.rect.h <= src.rect.y + 4 && dCx >= src.rect.x && dCx <= src.rect.x + src.rect.w) {
      fromSide = 'north';
    } else {
      fromSide = Math.abs(dy) >= Math.abs(dx) ? (dy >= 0 ? 'south' : 'north') : dx >= 0 ? 'east' : 'west';
    }
  } else if (edge.kind === 'loop') {
    fromSide = crossStageUp ? 'south' : dy <= 0 ? 'north' : 'south';
  } else if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
    fromSide = dx >= 0 ? 'east' : 'west';
  } else {
    fromSide = dy >= 0 ? 'south' : 'north';
  }

  let toSide: Side;
  if (edge.kind === 'loop') {
    toSide = 'west';
  } else if (dst.isDecision && src.isZone && dy > 0) {
    // Stage zones feeding a decision diamond from above enter its top/west input, never its east pass exit.
    toSide = Math.abs(dx) > dst.rect.w * 1.5 && dx > 0 ? 'west' : 'north';
  } else if (crossStageDown && (!edge.port_hint || edge.port_hint === 'auto')) {
    // Non-loop flows descending into a lower stacked stage enter cleanly from the top face.
    toSide = 'north';
  } else if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
    toSide = dx >= 0 ? 'west' : 'east';
  } else {
    toSide = dy >= 0 ? 'north' : 'south';
  }

  // Avoid firing north directly into an adjacent zone header pill right above the card.
  if (
    !src.isZone &&
    !src.isDecision &&
    (!edge.port_hint || edge.port_hint === 'auto') &&
    fromSide === 'north' &&
    ctx?.headerObstacles?.some(
      (h) =>
        h.rect.x < src.rect.x + src.rect.w &&
        h.rect.x + h.rect.w > src.rect.x &&
        src.rect.y >= h.rect.y &&
        src.rect.y - (h.rect.y + h.rect.h) < 36
    )
  ) {
    fromSide = dx < -src.rect.w * 1.2 ? 'west' : 'east';
  }

  // Avoid colliding with a structured bus port when an unobstructed perpendicular face faces the peer.
  if (busOccupiedSides && (!edge.port_hint || edge.port_hint === 'auto')) {
    if (!src.isDecision && busOccupiedSides.has(`${src.id}:${fromSide}`)) {
      if ((fromSide === 'east' || fromSide === 'west') && Math.abs(dy) > 16) {
        fromSide = dy >= 0 ? 'south' : 'north';
      } else if ((fromSide === 'north' || fromSide === 'south') && Math.abs(dx) > 16) {
        fromSide = dx >= 0 ? 'east' : 'west';
      }
    }
    if (!dst.isDecision && busOccupiedSides.has(`${dst.id}:${toSide}`)) {
      if ((toSide === 'east' || toSide === 'west') && Math.abs(dy) > 16) {
        toSide = dy >= 0 ? 'north' : 'south';
      } else if ((toSide === 'north' || toSide === 'south') && Math.abs(dx) > 16) {
        toSide = dx >= 0 ? 'west' : 'east';
      }
    }
  }

  return { fromSide, toSide };
}

function getPortPoint(target: EndpointTarget, side: Side, frac: number): Point {
  const { x, y, w, h } = target.rect;
  const f = target.isDecision ? 0.5 : frac;
  if (side === 'east' || side === 'west') {
    return { x: side === 'east' ? x + w : x, y: y + (target.art || h) * f };
  }
  const offset = target.art ? Math.round((f - 0.5) * target.art / 4) * 4 : (f - 0.5) * w;
  return { x: x + w / 2 + offset, y: side === 'north' ? y : y + h };
}

function computePortFractions(
  target: EndpointTarget,
  side: Side,
  otherCenters: number[]
): number[] {
  const n = otherCenters.length;
  if (n <= 1 || target.isDecision) return otherCenters.map(() => 0.5);

  const selfCenter =
    side === 'north' || side === 'south'
      ? target.rect.x + target.rect.w / 2
      : target.rect.y + target.rect.h / 2;

  // When 2 wires share a side and one or both are collinear with the node's center axis,
  // pin the direct straight spine (sorted first on tie) at exact 0.5 and offset the outer wire cleanly.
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

  return otherCenters.map((_, idx) => 0.18 + (0.64 * idx) / (n - 1));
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
  selfId: string,
  isZone = false
): Point {
  const ignore = new Set([selfId]);
  const tries: ReadonlyArray<readonly [number, number]> = isZone
    ? [[22, 8], [18, 6], [14, 4], [8, 2]]
    : [[16, 8], [14, 2], [10, 4], [6, 2]];
  for (const [d, pad] of tries) {
    const cand = stepOut(port, side, d);
    const hits = obstacles.some(
      (o) => !ignore.has(o.id) && (rectContainsPoint(o.rect, cand.x, cand.y, pad) || segmentIntersectsRect(port, cand, o.rect, 1))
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

function buildBaseGridCoords(
  obstacles: Obstacle[],
  zones: PlacedZone[],
  visibleZones: PlacedZone[]
): { xs: number[]; ys: number[] } {
  const rawX: number[] = [];
  const rawY: number[] = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const obs of obstacles) {
    const r = obs.rect;
    rawX.push(r.x - 16, r.x + r.w + 16);
    rawY.push(r.y - 16, r.y + r.h + 16);
    if (r.x < minX) minX = r.x;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y < minY) minY = r.y;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  }
  for (const z of zones) {
    const r = z.rect;
    rawX.push(r.x - 24, r.x + r.w + 24);
    rawY.push(r.y - 24, r.y + r.h + 24);
    if (r.x < minX) minX = r.x;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y < minY) minY = r.y;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  }

  // Exact inter-zone gutter midpoints (+ parallel offset rails) so wires sit centered between stage boxes
  for (let i = 0; i < visibleZones.length; i++) {
    const a = visibleZones[i].rect;
    for (let j = i + 1; j < visibleZones.length; j++) {
      const b = visibleZones[j].rect;
      const vGap1 = b.y - (a.y + a.h);
      const vGap2 = a.y - (b.y + b.h);
      if (vGap1 >= 24 && vGap1 <= 120) {
        const mid = (a.y + a.h + b.y) / 2;
        rawY.push(mid);
        if (vGap1 >= 42) rawY.push(mid - 7, mid + 7);
      } else if (vGap2 >= 24 && vGap2 <= 120) {
        const mid = (b.y + b.h + a.y) / 2;
        rawY.push(mid);
        if (vGap2 >= 42) rawY.push(mid - 7, mid + 7);
      }
      const hGap1 = b.x - (a.x + a.w);
      const hGap2 = a.x - (b.x + b.w);
      if (hGap1 >= 24 && hGap1 <= 120) {
        const mid = (a.x + a.w + b.x) / 2;
        rawX.push(mid);
        if (hGap1 >= 42) rawX.push(mid - 7, mid + 7);
      } else if (hGap2 >= 24 && hGap2 <= 120) {
        const mid = (b.x + b.w + a.x) / 2;
        rawX.push(mid);
        if (hGap2 >= 42) rawX.push(mid - 7, mid + 7);
      }
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 400;
    minY = 0;
    maxY = 300;
  }

  // Outer perimeter rails guarantee universal connectivity with parallel non-overlapping tracks
  rawX.push(minX - 24, minX - 40, minX - 56, minX - 72, maxX + 24, maxX + 40, maxX + 56, maxX + 72);
  rawY.push(minY - 24, minY - 40, minY - 56, minY - 72, maxY + 24, maxY + 40, maxY + 56, maxY + 72);

  const nearZoneBorderX = (x: number) =>
    visibleZones.some((z) => Math.abs(x - z.rect.x) < 16 || Math.abs(x - (z.rect.x + z.rect.w)) < 16);
  const nearZoneBorderY = (y: number) =>
    visibleZones.some((z) => Math.abs(y - z.rect.y) < 16 || Math.abs(y - (z.rect.y + z.rect.h)) < 16);

  // Add centered + parallel multi-lane tracks inside gutters so concurrent wires stay separated
  const xs1 = dedupeSorted(rawX, 5);
  const ys1 = dedupeSorted(rawY, 5);
  const extraX: number[] = [];
  const extraY: number[] = [];
  const addGutterLanes = (vals: number[], out: number[], isNearBorder: (v: number) => boolean) => {
    for (let i = 0; i < vals.length - 1; i++) {
      const a = vals[i];
      const b = vals[i + 1];
      const gap = b - a;
      if (gap > 16) {
        const mid = (a + b) / 2;
        if (!isNearBorder(mid)) out.push(mid);
        for (const step of [12, 24, 36]) {
          if (mid - step >= a + 8 && mid + step <= b - 8) {
            if (!isNearBorder(mid - step)) out.push(mid - step);
            if (!isNearBorder(mid + step)) out.push(mid + step);
          }
        }
      }
    }
  };
  addGutterLanes(xs1, extraX, nearZoneBorderX);
  addGutterLanes(ys1, extraY, nearZoneBorderY);

  return {
    xs: dedupeSorted([...xs1, ...extraX], 4),
    ys: dedupeSorted([...ys1, ...extraY], 4),
  };
}

function routeOrthogonalAStar(
  startPort: Point,
  startStub: Point,
  endStub: Point,
  endPort: Point,
  fromSide: Side,
  toSide: Side,
  baseXs: number[],
  baseYs: number[],
  obstacles: Obstacle[],
  visibleZones: PlacedZone[],
  trackIndex: UsedTrackIndex,
  edgeId: string,
  srcId: string,
  dstId: string,
  busId?: string
): Point[] {
  const evalDirect = (pts: Point[]): { path: Point[]; crossings: number; bends: number } | null => {
    const clean = simplifyOrthogonal(pts);
    if (countMicroJogs(clean) > 0) return null;
    let crossings = 0;
    for (let i = 0; i < clean.length - 1; i++) {
      const ignore = new Set<string>();
      if (i === 0) ignore.add(srcId);
      if (i === clean.length - 2) ignore.add(dstId);
      if (segmentBlocked(clean[i], clean[i + 1], obstacles, 6, ignore)) return null;
      // Also make sure endpoint segments do not slice back through own box interior
      if (i === 0 && segmentBlocked(clean[i], clean[i + 1], obstacles.filter((o) => o.id === srcId), -1)) return null;
      if (i === clean.length - 2 && segmentBlocked(clean[i], clean[i + 1], obstacles.filter((o) => o.id === dstId), -1)) return null;
      if (trackIndex.overlapCount(clean[i], clean[i + 1], edgeId, busId, 6) > 0) return null;
      if (zoneBorderGrazeCount(clean[i], clean[i + 1], visibleZones, 15) > 0) return null;
      crossings += trackIndex.crossingCount(clean[i], clean[i + 1], edgeId, busId);
    }
    return { path: clean, crossings, bends: Math.max(0, clean.length - 2) };
  };

  // 1. Exact collinear straight wire (0 bends)
  if (Math.abs(startPort.x - endPort.x) < 1 || Math.abs(startPort.y - endPort.y) < 1) {
    const straight = evalDirect([startPort, endPort]);
    if (straight) return straight.path;
  }

  // 2. Score clean 1-bend L and multi-lane 2-bend Z direct paths (zero overlap, minimal crossings)
  const candidates: Array<{ path: Point[]; score: number }> = [];
  const fromHoriz = fromSide === 'east' || fromSide === 'west';
  const toHoriz = toSide === 'east' || toSide === 'west';
  const fromVert = !fromHoriz;
  const toVert = !toHoriz;

  if (fromHoriz !== toHoriz) {
    // 1-bend L-paths when sides are perpendicular
    const l1 = evalDirect([startPort, startStub, { x: endStub.x, y: startStub.y }, endStub, endPort]);
    if (l1) candidates.push({ path: l1.path, score: l1.crossings * 500 + l1.bends * 40 });
    const l2 = evalDirect([startPort, startStub, { x: startStub.x, y: endStub.y }, endStub, endPort]);
    if (l2) candidates.push({ path: l2.path, score: l2.crossings * 500 + l2.bends * 40 });
  }

  const laneOffsets = [0, -14, 14, -28, 28, -42, 42, -56, 56];

  if (fromHoriz && toHoriz) {
    const midX = (startStub.x + endStub.x) / 2;
    const minSpanX = Math.min(startStub.x, endStub.x);
    const maxSpanX = Math.max(startStub.x, endStub.x);
    for (const off of laneOffsets) {
      const mx = midX + off;
      if (off !== 0 && (mx < minSpanX - 4 || mx > maxSpanX + 4)) continue;
      const cand = evalDirect([
        startPort,
        startStub,
        { x: mx, y: startStub.y },
        { x: mx, y: endStub.y },
        endStub,
        endPort,
      ]);
      if (cand) {
        candidates.push({
          path: cand.path,
          score: cand.crossings * 500 + cand.bends * 40 + Math.abs(off),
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
      if (off !== 0 && (my < minSpanY - 4 || my > maxSpanY + 4)) continue;
      const cand = evalDirect([
        startPort,
        startStub,
        { x: startStub.x, y: my },
        { x: endStub.x, y: my },
        endStub,
        endPort,
      ]);
      if (cand) {
        candidates.push({
          path: cand.path,
          score: cand.crossings * 500 + cand.bends * 40 + Math.abs(off),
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

  const runSearch = (pad: number, allowOverlap: boolean, minSep: number): Point[] | null => {
    const total = nx * ny * 2;
    const dist = new Float64Array(total);
    dist.fill(Infinity);
    const parent = new Int32Array(total);
    parent.fill(-1);

    const stateId = (xi: number, yi: number, dir: number) => (yi * nx + xi) * 2 + dir;
    const heap = new MinHeap<number>();

    const h0 = Math.abs(xs[exi] - xs[sxi]) + Math.abs(ys[eyi] - ys[syi]);
    const initDir = fromHoriz ? 0 : 1;
    for (const d of [0, 1]) {
      const sid = stateId(sxi, syi, d);
      const initCost = d === initDir ? 0 : 48;
      dist[sid] = initCost;
      heap.push(h0 + initCost, sid);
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

        const ov = trackIndex.overlapCount(pA, pB, edgeId, busId, minSep);
        if (!allowOverlap && ov > 0) continue;

        const segLen = Math.abs(pB.x - pA.x) + Math.abs(pB.y - pA.y);
        const bend = nDir !== uDir ? 48 : 0;
        const cr = trackIndex.crossingCount(pA, pB, edgeId, busId);
        const gz = zoneBorderGrazeCount(pA, pB, visibleZones, 15, 1);

        const v = stateId(vxi, vyi, nDir);
        const nd = gU + segLen + bend + ov * 2500 + cr * 180 + gz * 1200;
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

  // Strict zero-overlap passes with generous obstacle clearance first; relax only if physically constrained
  return (
    runSearch(12, false, 6) ??
    runSearch(6, false, 6) ??
    runSearch(4, false, 5) ??
    runSearch(2, false, 4) ??
    runSearch(2, true, 4) ??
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

interface LabelRequest {
  text: string;
  branch?: boolean;
  tone: WorkflowTone;
  pts: Point[];
}

type Route = Omit<RoutedEdge, 'label'> & { label?: LabelRequest };

function minDistToPoints(px: number, py: number, pts: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
    const d = Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
    if (d < best) best = d;
  }
  return best;
}

function placeEdgeLabel(
  { text, tone, pts, branch }: LabelRequest,
  placedLabels: Rect[],
  obstacles: Obstacle[],
  visibleZones: PlacedZone[],
  routes: Route[],
  selfId: string,
  selfBusId?: string
): RoutedEdgeLabel {
  const w = edgeLabelWidth(text);
  const h = 16;

  // Candidate segments sorted by length descending (or source-first for branch captions)
  const segs: Array<{ a: Point; b: Point; len: number; short?: boolean }> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= 14) segs.push({ a, b, len, short: len < 20 });
  }
  for (let i = 3; i < pts.length; i++) {
    const a = pts[i - 3], b = pts[i];
    if (a.y === pts[i - 2].y && Math.abs(a.y - b.y) < h) {
      segs.push({ a, b: { x: b.x, y: a.y }, len: Math.abs(a.x - b.x) });
    }
  }
  segs.sort((x, y) => Number(!!x.short) - Number(!!y.short) || (branch ? 0 : y.len - x.len));

  const otherRoutes = routes.filter((r) => r.id !== selfId && !(selfBusId && r.busId === selfBusId));
  const overlaps = (cx: number, cy: number): boolean => {
    const r: Rect = { x: cx - w / 2, y: cy - h / 2, w, h };
    return (
      placedLabels.some((pl) => r.x < pl.x + pl.w + 4 && r.x + r.w + 4 > pl.x && r.y < pl.y + pl.h + 4 && r.y + r.h + 4 > pl.y) ||
      obstacles.some(({ rect: o }) => r.x < o.x + o.w + 2 && r.x + r.w + 2 > o.x && r.y < o.y + o.h + 2 && r.y + r.h + 2 > o.y)
    );
  };
  const place = (x: number, y: number) => {
    placedLabels.push({ x: x - w / 2, y: y - h / 2, w, h });
    return { text, x, y, w, h, tone };
  };
  const touchesZoneBorder = (box: Rect): boolean =>
    visibleZones.some(({ rect: r }) => {
      const hOv = box.x < r.x + r.w + 4 && box.x + box.w + 4 > r.x;
      const vOv = box.y < r.y + r.h + 4 && box.y + box.h + 4 > r.y;
      return (
        (hOv && ((box.y < r.y + 4 && box.y + box.h + 4 > r.y) || (box.y < r.y + r.h + 4 && box.y + box.h + 4 > r.y + r.h))) ||
        (vOv && ((box.x < r.x + 4 && box.x + box.w + 4 > r.x) || (box.x < r.x + r.w + 4 && box.x + box.w + 4 > r.x + r.w)))
      );
    });

  // Score every non-overlapping candidate so labels never sit on or visually attach to a different crossing wire.
  let best: { x: number; y: number; score: number } | undefined;
  for (let si = 0; si < segs.length; si++) {
    const seg = segs[si];
    const horizontal = seg.a.y === seg.b.y;
    const near = Math.min(0.5, ((horizontal ? w : h) / 2 + 10) / seg.len);
    const fracs = [branch ? near : 0.5, 0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85, 1, 0];
    const off = horizontal ? -13 : w / 2 + 5;
    const offsets = [off, -off, off + 6, -(off + 6), 0];
    for (let fi = 0; fi < fracs.length; fi++) {
      const f = fracs[fi];
      const mx = seg.a.x + (seg.b.x - seg.a.x) * f;
      const my = seg.a.y + (seg.b.y - seg.a.y) * f;
      for (let di = 0; di < offsets.length; di++) {
        const d = offsets[di];
        const x = horizontal ? mx : mx + d;
        const y = horizontal ? my + d : my;
        if (overlaps(x, y)) continue;
        const box = { x: x - w / 2, y: y - h / 2, w, h };
        const hitsOther = otherRoutes.some(({ points }) => points.some((p, i) => i > 0 && segmentIntersectsRect(points[i - 1], p, box, 4)));
        const hitsOwn = pts.some((p, i) => i > 0 && segmentIntersectsRect(pts[i - 1], p, box, 4));
        const ownDist = minDistToPoints(x, y, pts);
        const otherDist = otherRoutes.reduce((m, r) => Math.min(m, minDistToPoints(x, y, r.points)), Infinity);
        const score =
          (hitsOther ? 1e5 : 0) +
          (otherDist < ownDist + 6 ? 2e4 : 0) +
          (touchesZoneBorder(box) ? 5e3 : 0) +
          (hitsOwn ? 1500 : 0) +
          (seg.short ? 400 : 0) +
          si * 35 + fi * 10 + di * 4 +
          (Number.isFinite(otherDist) ? Math.max(0, 32 - otherDist) * 0.5 : 0);
        if (!best || score < best.score) best = { x, y, score };
      }
    }
  }

  if (best) return place(best.x, best.y);
  const { a, b } = segs[0] ?? { a: pts[0], b: pts[pts.length - 1] };
  const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
  const rows = [...placedLabels, ...obstacles.map((o) => o.rect)]
    .flatMap((r) => [r.y - h / 2 - 4, r.y + r.h + h / 2 + 4])
    .sort((u, v) => Math.abs(u - y) - Math.abs(v - y));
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
      art: artworkSize(n.node),
      incoming: n.node.presentation === 'incoming',
      rect: n.rect,
      isZone: false,
      isDecision: n.node.kind === 'decision',
      isHub: n.node.kind === 'hub',
      tone: n.node.tone,
    });
  }
  for (const z of zones) {
    endpoints.set(z.id, {
      id: z.id,
      rect: z.rect,
      isZone: true,
      isDecision: false,
      isHub: false,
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
    const w = Math.min(rect.w - 20, zoneHeaderWidth(zone.label) + 24);
    const x = rect.x + (zone.surface === 'focal' ? (rect.w - w) / 2 : 10);
    obstacles.push({ id: `__header_${id}`, rect: { x, y: rect.y + 8, w, h: 24 } });
    if (zone.note) {
      const noteW = measureTextWidth(zone.note, BODY_SIZE) + 8;
      obstacles.push({
        id: `__note_${id}`,
        rect: { x: rect.x + rect.w - noteW - 10, y: rect.y + 10, w: noteW, h: 20 },
      });
    }
  }

  const visibleZones = zones.filter((z) => z.zone.border !== 'none');
  const zoneById = new Map(zones.map((z) => [z.id, z]));
  const nodeZoneMap = new Map(nodes.map((n) => [n.id, n.node.zone_id]));
  const headerObstacles = obstacles.filter((o) => o.id.startsWith('__header_'));
  const pickCtx: PickSidesContext = { nodeZoneMap, zoneById, headerObstacles };

  const { xs: baseXs, ys: baseYs } = buildBaseGridCoords(obstacles, zones, visibleZones);
  const trackIndex = new UsedTrackIndex();
  const busOccupiedSides = new Set<string>();
  const routed: Route[] = [];

  // Route structured buses first so their geometric rails claim clean spines before wrap-around edges.
  for (const bus of view.buses ?? []) {
    routeBus(bus, endpoints, obstacles, visibleZones, baseXs, baseYs, trackIndex, busOccupiedSides, routed, pickCtx);
  }

  // Boundary zones lookup to mark boundary crossings
  const boundaryZones = zones.filter((z) => z.zone.kind === 'boundary');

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
    const { fromSide, toSide } = pickSides(
      src,
      dst,
      {
        kind: e.kind,
        port_hint: e.port_hint,
        tone,
        label: e.label,
      },
      busOccupiedSides,
      pickCtx
    );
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

  // Split auto-routed diamond branches sharing one compass tip onto free perpendicular tips.
  for (const ep of endpoints.values()) {
    if (!ep.isDecision) continue;
    const used = new Set<Side>(
      pending.filter((w) => w.to === ep.id).map((w) => w.toSide).concat(
        pending.filter((w) => w.from === ep.id && w.sourceEdge?.port_hint && w.sourceEdge.port_hint !== 'auto').map((w) => w.fromSide)
      )
    );
    const mid = (r: Rect, horiz: boolean) => horiz ? r.y + r.h / 2 : r.x + r.w / 2;
    for (const side of ['east', 'west', 'south', 'north'] as Side[]) {
      const horiz = side === 'east' || side === 'west';
      const col = pending
        .filter((w) => w.from === ep.id && w.fromSide === side && (!w.sourceEdge?.port_hint || w.sourceEdge.port_hint === 'auto'))
        .sort((a, b) => mid(endpoints.get(a.to)!.rect, horiz) - mid(endpoints.get(b.to)!.rect, horiz));
      if (col.length < 2) continue;
      const [lo, hi]: [Side, Side] = horiz ? ['north', 'south'] : ['west', 'east'];
      const sMid = mid(ep.rect, horiz);
      if (mid(endpoints.get(col[0].to)!.rect, horiz) - sMid < -16 && !used.has(lo)) {
        col[0].fromSide = lo;
        used.add(lo);
      }
      const last = col[col.length - 1];
      if (mid(endpoints.get(last.to)!.rect, horiz) - sMid > (horiz ? 16 : -16) && !used.has(hi) && (horiz || last !== col[0])) {
        last.fromSide = hi;
        used.add(hi);
      }
    }
  }

  // Intersection portal wires
  for (const binding of intersectionBindings) {
    const ix = binding.intersection;
    const fromId = ix.direction === 'inbound' ? binding.portalNodeId : binding.localNodeId;
    const toId = ix.direction === 'inbound' ? binding.localNodeId : binding.portalNodeId;
    const src = endpoints.get(fromId);
    const dst = endpoints.get(toId);
    if (!src || !dst) continue;
    const { fromSide, toSide } = pickSides(src, dst, { kind: 'relation' }, busOccupiedSides, pickCtx);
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

  // Sort ALL ports (incoming + outgoing + bus reservations) jointly per (node, side)
  // so no two distinct wires ever share the same card port or stub.
  interface PortSlotEntry {
    wireId: string;
    role: 'out' | 'in' | 'bus';
    nodeId: string;
    side: Side;
    peerPrimary: number;
    peerSecondary: number;
  }

  const sideGroups = new Map<string, PortSlotEntry[]>();
  const addSlot = (entry: PortSlotEntry) => {
    const key = `${entry.nodeId}:${entry.side}`;
    const list = sideGroups.get(key) ?? [];
    list.push(entry);
    sideGroups.set(key, list);
  };

  for (const w of pending) {
    const src = endpoints.get(w.from)!;
    const dst = endpoints.get(w.to)!;
    const sHoriz = w.fromSide === 'north' || w.fromSide === 'south';
    const dHoriz = w.toSide === 'north' || w.toSide === 'south';
    addSlot({
      wireId: w.id,
      role: 'out',
      nodeId: w.from,
      side: w.fromSide,
      peerPrimary: sHoriz ? dst.rect.x + dst.rect.w / 2 : dst.rect.y + dst.rect.h / 2,
      peerSecondary: sHoriz ? dst.rect.y + dst.rect.h / 2 : dst.rect.x + dst.rect.w / 2,
    });
    addSlot({
      wireId: w.id,
      role: 'in',
      nodeId: w.to,
      side: w.toSide,
      peerPrimary: dHoriz ? src.rect.x + src.rect.w / 2 : src.rect.y + src.rect.h / 2,
      peerSecondary: dHoriz ? src.rect.y + src.rect.h / 2 : src.rect.x + src.rect.w / 2,
    });
  }

  // Reserve midpoint slot on any side already occupied by a routed bus so regular edges offset cleanly.
  for (const occupied of busOccupiedSides) {
    const list = sideGroups.get(occupied);
    if (!list || list.length === 0) continue;
    const splitIdx = occupied.lastIndexOf(':');
    const nodeId = occupied.slice(0, splitIdx);
    const side = occupied.slice(splitIdx + 1) as Side;
    const ep = endpoints.get(nodeId);
    if (!ep) continue;
    const horiz = side === 'north' || side === 'south';
    list.push({
      wireId: `__bus_${occupied}`,
      role: 'bus',
      nodeId,
      side,
      peerPrimary: horiz ? ep.rect.x + ep.rect.w / 2 : ep.rect.y + ep.rect.h / 2,
      peerSecondary: horiz ? ep.rect.y + ep.rect.h / 2 : ep.rect.x + ep.rect.w / 2,
    });
  }

  const outPortMap = new Map<string, Point>();
  const inPortMap = new Map<string, Point>();

  for (const [, list] of sideGroups) {
    const side = list[0].side;
    const ep = endpoints.get(list[0].nodeId)!;
    const selfSecondary =
      side === 'north' || side === 'south'
        ? ep.rect.y + ep.rect.h / 2
        : ep.rect.x + ep.rect.w / 2;
    const sorted = [...list].sort((a, b) => {
      if (Math.abs(a.peerPrimary - b.peerPrimary) > 0.5) return a.peerPrimary - b.peerPrimary;
      const dA = Math.abs(a.peerSecondary - selfSecondary);
      const dB = Math.abs(b.peerSecondary - selfSecondary);
      if (Math.abs(dA - dB) > 0.5) return dA - dB;
      return a.wireId.localeCompare(b.wireId);
    });
    const fracs = computePortFractions(
      ep,
      side,
      sorted.map((s) => s.peerPrimary)
    );
    sorted.forEach((slot, idx) => {
      if (slot.role === 'bus') return;
      const pt = getPortPoint(ep, side, fracs[idx]);
      if (slot.role === 'out') outPortMap.set(slot.wireId, pt);
      else inPortMap.set(slot.wireId, pt);
    });
  }

  // Route straight/short primary wires first so inner spines stay clean and outer wires nest around them.
  const orderedPending = [...pending].sort((a, b) => {
    const rankOf = (w: PendingWire) => {
      const sp = outPortMap.get(w.id)!;
      const ep = inPortMap.get(w.id)!;
      const aligned = Math.abs(sp.x - ep.x) < 1 || Math.abs(sp.y - ep.y) < 1;
      const dist = Math.abs(sp.x - ep.x) + Math.abs(sp.y - ep.y);
      const tier = w.kind === 'loop' ? 3 : w.intersectionId ? 2 : aligned ? 0 : 1;
      return tier * 100000 + dist;
    };
    return rankOf(a) - rankOf(b);
  });

  // Route every pending wire via zero-overlap direct/A* routing
  for (const w of orderedPending) {
    const src = endpoints.get(w.from)!;
    const dst = endpoints.get(w.to)!;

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
          if (!segmentBlocked(pStart, pEnd, obstacles, 4) && trackIndex.overlapCount(pStart, pEnd, w.id, w.busId, 6) === 0) {
            pts = [pStart, pEnd];
          }
        }
      }
    }

    if (!pts) {
      const startPort = outPortMap.get(w.id)!;
      const endPort = inPortMap.get(w.id)!;
      const startStub = safeStub(startPort, w.fromSide, obstacles, src.isZone ? '__none__' : src.id, src.isZone);
      const endStub = safeStub(endPort, w.toSide, obstacles, dst.isZone ? '__none__' : dst.id, dst.isZone);

      pts = routeOrthogonalAStar(
        startPort,
        startStub,
        endStub,
        endPort,
        w.fromSide,
        w.toSide,
        baseXs,
        baseYs,
        obstacles,
        visibleZones,
        trackIndex,
        w.id,
        src.isZone ? '__none__' : src.id,
        dst.isZone ? '__none__' : dst.id,
        w.busId
      );
    }
    trackIndex.addPath(pts, w.id, w.busId);

    const fromZ = nodeZoneMap.get(w.from);
    const toZ = nodeZoneMap.get(w.to);
    const crossesBoundary =
      w.kind === 'handoff' ||
      w.kind === 'return' ||
      boundaryZones.some((bz) => (fromZ === bz.id) !== (toZ === bz.id));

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
      label: w.label ? { text: w.label, tone: w.tone, pts, branch: src.isDecision || w.kind === 'branch' } : undefined,
      sourceEdge: w.sourceEdge,
      intersectionId: w.intersectionId,
      crossesBoundary,
    });
  }

  // Later routes can cross earlier ones, so place labels only once every path is known.
  const placedLabels: Rect[] = [];
  return routed.map(({ label, ...edge }) => {
    // Keep the full caption footprint reserved for routing. Only the rendered
    // top and side leads extend inside that footprint to the circular image.
    const pts = edge.points.slice();
    for (const [id, i] of [[edge.from, 0], [edge.to, pts.length - 1]] as const) {
      const ep = endpoints.get(id)!;
      if (!ep.art) continue;
      const { x, w, y } = ep.rect;
      const p = pts[i];
      const r = ep.art / 2;
      const arc = (d: number) => Math.sqrt(Math.max(0, r * r - d * d));
      if (p.y === y) {
        pts[i] = { x: p.x, y: y + r - arc(p.x - x - w / 2) };
      } else if (p.x === x || p.x === x + w) {
        pts[i] = { x: x + w / 2 + (p.x === x ? -1 : 1) * arc(p.y - y - r), y: p.y };
      }
    }
    if (pts[0] !== edge.points[0] || pts.at(-1) !== edge.points.at(-1)) {
      edge.svgPath = pointsToRoundedSvgPath(pts, edge.busId ? 8 : 10);
    }
    return {
      ...edge,
      label: label && placeEdgeLabel(label, placedLabels, obstacles, visibleZones, routed, edge.id, edge.busId),
    };
  });
}

function routeBus(
  bus: WorkflowBusV1,
  endpoints: Map<string, EndpointTarget>,
  obstacles: Obstacle[],
  visibleZones: PlacedZone[],
  baseXs: number[],
  baseYs: number[],
  trackIndex: UsedTrackIndex,
  busOccupiedSides: Set<string>,
  out: Route[],
  pickCtx?: PickSidesContext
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
    let railY = srcBottom + (minTgtTop - srcBottom) * 0.55;
    // Center the horizontal bus rail inside the inter-zone gutter when descending into a lower visible zone.
    const tgtZoneTop = visibleZones
      .map((z) => z.rect.y)
      .find((zy) => zy > srcBottom + 12 && zy < minTgtTop - 8);
    if (tgtZoneTop !== undefined) {
      const upperZoneBottom = visibleZones
        .map((z) => z.rect.y + z.rect.h)
        .filter((zb) => zb >= srcBottom && zb < tgtZoneTop - 20)
        .sort((a, b) => b - a)[0];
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
        busOccupiedSides.add(`${src.id}:south`);
        dropPaths.forEach(({ pts, target }, idx) => {
          busOccupiedSides.add(`${target.ep.id}:north`);
          const legId = `${bus.id}-leg-${idx}`;
          trackIndex.addPath(pts, legId, bus.id);
          const legTone = target.spec.tone ?? target.ep.tone ?? busTone;
          const label =
            idx === 0 && bus.trunk_label
              ? { text: bus.trunk_label, tone: busTone, pts }
              : target.spec.label
                ? { text: target.spec.label, tone: legTone, pts }
                : undefined;
          out.push({
            id: legId,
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
      const srcMidY = getPortPoint(src, 'east', 0.5).y;
      // Align trunk exit Y to a nearly-centered target (<= 8px) so middle splitter legs stay razor-straight.
      const alignedTarget = tgts.find((t) => {
        const ty = getPortPoint(t.ep, 'west', 0.5).y;
        return Math.abs(ty - srcMidY) <= 8 && ty >= src.rect.y + 10 && ty <= src.rect.y + src.rect.h - 10;
      });
      const startPt = { x: srcRight, y: alignedTarget ? getPortPoint(alignedTarget.ep, 'west', 0.5).y : srcMidY };
      const dropPaths: Array<{ pts: Point[]; target: typeof tgts[number]; horizSeg: [Point, Point] }> = [];
      let allClean = true;
      for (const t of tgts) {
        const ty = getPortPoint(t.ep, 'west', 0.5).y;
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
        busOccupiedSides.add(`${src.id}:east`);
        dropPaths.forEach(({ pts, target, horizSeg }, idx) => {
          busOccupiedSides.add(`${target.ep.id}:west`);
          const legId = `${bus.id}-leg-${idx}`;
          trackIndex.addPath(pts, legId, bus.id);
          const legTone = target.spec.tone ?? target.ep.tone ?? busTone;
          const label =
            idx === 0 && bus.trunk_label
              ? { text: bus.trunk_label, tone: busTone, pts }
              : target.spec.label
                ? { text: target.spec.label, tone: legTone, pts: horizSeg }
                : undefined;
          out.push({
            id: legId,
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
      const endPt = { x: tgt.ep.rect.x, y: getPortPoint(tgt.ep, 'west', 0.5).y };
      const legs: Array<{ pts: Point[]; src: EndpointTarget }> = [];
      let allClean = true;
      for (const s of srcs) {
        const sy = getPortPoint(s, 'east', 0.5).y;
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
        busOccupiedSides.add(`${tgt.ep.id}:west`);
        legs.forEach(({ pts, src }, idx) => {
          busOccupiedSides.add(`${src.id}:east`);
          const legId = `${bus.id}-leg-${idx}`;
          trackIndex.addPath(pts, legId, bus.id);
          const legTone = tgt.spec.tone ?? busTone;
          const label =
            idx === 0 && bus.trunk_label
              ? { text: bus.trunk_label, tone: busTone, pts }
              : undefined;
          out.push({
            id: legId,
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
      const legId = `${bus.id}-leg-${legIdx++}`;
      const legTone = t.spec.tone ?? (bus.kind === 'collector' ? busTone : t.ep.tone ?? busTone);
      const { fromSide, toSide } =
        bus.kind === 'outcome-bar'
          ? { fromSide: 'south' as Side, toSide: 'north' as Side }
          : pickSides(src, t.ep, { kind: 'flow', tone: legTone }, busOccupiedSides, pickCtx);
      busOccupiedSides.add(`${src.id}:${fromSide}`);
      busOccupiedSides.add(`${t.ep.id}:${toSide}`);
      const startPort = getPortPoint(src, fromSide, 0.5);
      const endPort = getPortPoint(t.ep, toSide, 0.5);
      const startStub = safeStub(startPort, fromSide, obstacles, src.isZone ? '__none__' : src.id, src.isZone);
      const endStub = safeStub(endPort, toSide, obstacles, t.ep.isZone ? '__none__' : t.ep.id, t.ep.isZone);

      const pts = routeOrthogonalAStar(
        startPort,
        startStub,
        endStub,
        endPort,
        fromSide,
        toSide,
        baseXs,
        baseYs,
        obstacles,
        visibleZones,
        trackIndex,
        legId,
        src.isZone ? '__none__' : src.id,
        t.ep.isZone ? '__none__' : t.ep.id,
        bus.id
      );
      trackIndex.addPath(pts, legId, bus.id);

      let label: LabelRequest | undefined;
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
  let overlappingSegments = 0;
  let microJogs = 0;
  let zoneBorderGrazes = 0;
  let bends = 0;
  let crossings = 0;
  const visibleZones = scene.zones.filter((z) => z.zone.border !== 'none');

  // Check every edge segment against every non-endpoint node interior (inset by 1px)
  const segments: Array<{ edgeId: string; busId?: string; from: string; to: string; a: Point; b: Point }> = [];

  for (const edge of scene.edges) {
    const pts = edge.points;
    if (pts.length > 2) bends += pts.length - 2;
    microJogs += countMicroJogs(pts);

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      segments.push({ edgeId: edge.id, busId: edge.busId, from: edge.from, to: edge.to, a, b });
      zoneBorderGrazes += zoneBorderGrazeCount(a, b, visibleZones, 15);

      for (const n of scene.nodes) {
        // Endpoint nodes are allowed to touch at exact port boundary, never slice through interior
        const inset = n.id === edge.from || n.id === edge.to ? -1.5 : -0.5;
        if (segmentIntersectsRect(a, b, n.rect, inset)) {
          wiresThroughNodes++;
        }
      }
    }
  }

  // Count proper perpendicular H/V crossings and collinear overlaps between distinct non-bus-sibling edges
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
      const sharedBus = !!(s1.busId && s1.busId === s2.busId);

      if (s1H && s2H && !sharedBus) {
        if (Math.abs(s1.a.y - s2.a.y) < 4) {
          const overlap = Math.min(Math.max(s1.a.x, s1.b.x), Math.max(s2.a.x, s2.b.x)) -
            Math.max(Math.min(s1.a.x, s1.b.x), Math.min(s2.a.x, s2.b.x));
          if (overlap > 4) overlappingSegments++;
        }
      } else if (s1V && s2V && !sharedBus) {
        if (Math.abs(s1.a.x - s2.a.x) < 4) {
          const overlap = Math.min(Math.max(s1.a.y, s1.b.y), Math.max(s2.a.y, s2.b.y)) -
            Math.max(Math.min(s1.a.y, s1.b.y), Math.min(s2.a.y, s2.b.y));
          if (overlap > 4) overlappingSegments++;
        }
      } else if (s1H && s2V) {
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
    overlappingSegments,
    microJogs,
    zoneBorderGrazes,
    bends,
    centerErrorPx: Number(centerErrorPx.toFixed(4)),
  };
}
