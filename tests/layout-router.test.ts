import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fromPlanDiagramV1, type LegacyPlanDiagramV1 } from '../src/adapters/plan-v1.ts';
import { computeCameraAtScale, computeCameraFit, stepZoomScale, zoomAboutPoint } from '../src/core/camera.ts';
import { layoutView } from '../src/core/layout.ts';
import { estimateNodeSize } from '../src/core/metrics.ts';
import { reportScene } from '../src/core/router.ts';
import type { WorkflowDocumentV1, WorkflowViewV1 } from '../src/schema/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');

const LEGACY_PLAN_FIXTURE: LegacyPlanDiagramV1 = {
  description: 'Three-tier Plan Architecture diagram converted losslessly via fromPlanDiagramV1.',
  lanes: [
    {
      id: 'clients',
      label: 'Clients',
      flow: 'column',
      nodes: [
        { id: 'web-app', title: 'Workspace Web', sub: 'React 18 + SPA Client', border: 'plain' },
        { id: 'ios-app', title: 'Mobile iOS', sub: 'SwiftUI + WKWebView', border: 'plain' },
      ],
    },
    {
      id: 'api',
      label: 'API & Engine',
      flow: 'row',
      nodes: [
        { id: 'plan-api', title: 'Plans Controller', sub: 'Validates <= 256 KiB JSON', border: 'strong' },
        { id: 'plan-validator', title: 'plan-cli put', sub: 'Schema & anchor verifier', border: 'strong' },
      ],
    },
    {
      id: 'storage',
      label: 'Storage',
      flow: 'column',
      nodes: [
        { id: 'plans-store', title: 'plans/<slug>.json', sub: 'Canonical plan contract', border: 'plain' },
        { id: 'notes-store', title: 'Plan Notes', sub: 'data-note-anchor="diagram:<id>"', border: 'dotted' },
      ],
    },
  ],
  edges: [
    { from: 'web-app', to: 'plan-api', style: 'solid' },
    { from: 'ios-app', to: 'plan-api', style: 'solid' },
    { from: 'plan-api', to: 'plan-validator', style: 'solid' },
    { from: 'plan-validator', to: 'plans-store', style: 'solid' },
    { from: 'web-app', to: 'notes-store', style: 'dotted' },
  ],
};

function loadExampleCatalog(): WorkflowDocumentV1[] {
  const dir = join(pkgRoot, 'examples');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as WorkflowDocumentV1);
}

test('only a drill target reserves arrow space on a handoff card', () => {
  const step = { id: 'archive', kind: 'step', label: 'External Archive Server' } as const;
  for (const compact of [false, true]) {
    const opts = { compact, fixedWidth: 192 };
    const plain = estimateNodeSize(step, opts);
    for (const node of [{ ...step, tone: 'external' }, { ...step, kind: 'portal' }] as const) {
      assert.deepEqual(estimateNodeSize(node, opts), plain);
      assert.deepEqual(estimateNodeSize({ ...node, drill_to: { target: '' } }, opts), plain);
      assert.ok(estimateNodeSize({ ...node, drill_to: { target: 'records' } }, opts).h > plain.h);
    }
  }
});

test('Preview content never expands or reflows a card, visible structural rows do', () => {
  const base = { kind: 'step', label: 'Review', id: 'review' } as const;
  const rich = {
    ...base, summary: 'Details '.repeat(30), badges: ['Pending', 'Queued', 'Check'],
    notify: 'alert' as const, inline_fallback: { label: 'Retry', summary: 'Try later' },
  };
  for (const compact of [false, true]) {
    const size = estimateNodeSize(base, { compact });
    assert.equal(size.h, compact ? 56 : 64);
    assert.deepEqual(estimateNodeSize(rich, { compact }), size);
    const ensemble = { ...rich, kind: 'ensemble' as const, members: ['First', 'Second'] };
    assert.equal(estimateNodeSize(ensemble, { compact }).h, size.h);
    const schedule = 'Weekdays 12:00 and 15:30 UTC';
    assert.ok(estimateNodeSize({ ...rich, schedule }, { compact }).w > size.w);
  }
});

test('wiresThroughNodes === 0, overlappingSegments === 0, microJogs === 0, and zoneBorderGrazes === 0 across all example catalog views and Legacy Plan at regular (1440px) and compact (390px)', () => {
  const catalog = loadExampleCatalog();
  const legacyDoc = fromPlanDiagramV1(LEGACY_PLAN_FIXTURE, { id: 'legacy-plan', title: 'Legacy Plan' });
  const allDocs = [...catalog, legacyDoc];

  const configs: Array<{ sizeClass: 'regular' | 'compact'; containerWidth: number }> = [
    { sizeClass: 'regular', containerWidth: 1440 },
    { sizeClass: 'compact', containerWidth: 390 },
  ];

  for (const doc of allDocs) {
    for (const view of Object.values(doc.views)) {
      for (const cfg of configs) {
        const scene = layoutView(view, { ...cfg, showIntersections: true });
        const rep = reportScene(scene);
        assert.equal(
          rep.wiresThroughNodes,
          0,
          `Expected 0 wiresThroughNodes on ${doc.id}/${view.id} (${cfg.sizeClass}), got ${rep.wiresThroughNodes}`
        );
        assert.equal(
          rep.overlappingSegments,
          0,
          `Expected 0 overlappingSegments on ${doc.id}/${view.id} (${cfg.sizeClass}), got ${rep.overlappingSegments}`
        );
        assert.equal(
          rep.microJogs,
          0,
          `Expected 0 microJogs on ${doc.id}/${view.id} (${cfg.sizeClass}), got ${rep.microJogs}`
        );
        assert.equal(
          rep.zoneBorderGrazes,
          0,
          `Expected 0 zoneBorderGrazes on ${doc.id}/${view.id} (${cfg.sizeClass}), got ${rep.zoneBorderGrazes}`
        );
        assert.ok(rep.nodeCount > 0, `Expected placed nodes on ${doc.id}/${view.id}`);
        assert.ok(rep.edgeCount > 0, `Expected routed edges on ${doc.id}/${view.id}`);
      }
    }
  }
});

test('cards, guards and monospace wire labels have disjoint bounds in both size classes', () => {
  for (const doc of loadExampleCatalog()) {
    for (const view of Object.values(doc.views)) {
      for (const sizeClass of ['regular', 'compact'] as const) {
        const scene = layoutView(view, { sizeClass, containerWidth: sizeClass === 'regular' ? 1440 : 390 });
        const boxes = [
          ...scene.nodes,
          ...scene.strips,
          ...scene.guards.map((g) => ({ id: g.hostNodeId + ' guards', rect: g.rect })),
        ];
        for (const { label } of scene.edges) {
          if (!label) continue;
          const { text, x, y, w, h } = label;
          boxes.push({ id: text, rect: { x: x - w / 2, y: y - h / 2, w, h } });
        }
        for (const [i, { id, rect: r }] of boxes.entries()) {
          for (const { id: other, rect: o } of boxes.slice(i + 1)) {
            assert.ok(
              r.x + r.w <= o.x || o.x + o.w <= r.x || r.y + r.h <= o.y || o.y + o.h <= r.y,
              `${doc.id} ${sizeClass}: ${id} overlaps ${other}`
            );
          }
        }
      }
    }
  }
});

test('a decision keeps its main path straight and folds into two columns on compact screens', () => {
  const view: WorkflowViewV1 = {
    id: 'simple', title: 'Simple path', layout: 'flow',
    nodes: [
      { id: 'a', kind: 'trigger', label: 'Start' },
      { id: 'b', kind: 'step', label: 'Check' },
      { id: 'c', kind: 'decision', label: 'Ready?' },
      { id: 'd', kind: 'outcome', label: 'Continue' },
      { id: 'e', kind: 'portal', label: 'Next' },
      { id: 'f', kind: 'outcome', label: 'Wait', standby: true },
    ],
    edges: [
      { id: 'ab', from: 'a', to: 'b' },
      { id: 'bc', from: 'b', to: 'c' },
      { id: 'cd', from: 'c', to: 'd', kind: 'branch', label: 'YES' },
      { id: 'cf', from: 'c', to: 'f', tone: 'negative', kind: 'branch', label: 'NO' },
      { id: 'de', from: 'd', to: 'e', kind: 'handoff' },
    ],
  };
  for (const sizeClass of ['regular', 'compact'] as const) {
    const compact = sizeClass === 'compact';
    const scene = layoutView(view, { sizeClass, containerWidth: compact ? 390 : 1440 });
    const { a, b, c, d, e, f } = Object.fromEntries(scene.nodes.map((n) => [n.id, n]));
    const report = reportScene(scene);
    assert.equal(report.wiresThroughNodes, 0);
    assert.equal(report.bends, 0);
    assert.equal(report.crossings, 0);
    assert.equal(scene.edges.find((edge) => edge.id === 'cf')?.style, 'dashed');
    assert.equal(scene.edges.find((edge) => edge.id === 'cd')?.style, 'solid');
    if (compact) {
      assert.equal(a.cx, f.cx);
      assert.equal(e.cx, f.cx);
      assert.equal(b.cx, c.cx);
      assert.equal(c.cx, d.cx);
      assert.equal(f.cy, c.cy);
    } else {
      assert.ok([a, b, d, e].every((n) => n.cy === c.cy));
      assert.ok(f.cy > c.cy && f.cx === c.cx);
    }
  }
});

test('hub layouts place center_node_id at exact (0,0) with centerErrorPx <= 1.0 on Robotics Fleet and Path Planner hubs', () => {
  const catalog = loadExampleCatalog();
  const fleet = catalog.find((d) => d.id === 'robotics-fleet-hub')!;
  const nav = catalog.find((d) => d.id === 'robotics-navigation-hub')!;

  for (const doc of [fleet, nav]) {
    const view = doc.views[doc.root_view];
    const scene = layoutView(view, { sizeClass: 'regular', containerWidth: 1440, showIntersections: true });
    const centerNode = scene.nodes.find((n) => n.id === view.center_node_id)!;
    assert.ok(centerNode, `Center node ${view.center_node_id} must exist`);
    assert.equal(centerNode.cx, 0);
    assert.equal(centerNode.cy, 0);

    const rep = reportScene(scene);
    assert.ok(
      rep.centerErrorPx <= 1.0,
      `Expected centerErrorPx <= 1.0 on ${doc.id}, got ${rep.centerErrorPx}`
    );

    const vp = { width: 1440, height: 900, topInset: 48, bottomInset: 36 };
    const cam = computeCameraFit(scene, vp, 'regular');
    const sx = centerNode.cx * cam.scale + cam.tx;
    const sy = centerNode.cy * cam.scale + cam.ty;
    const err = Math.hypot(sx - vp.width / 2, sy - (vp.topInset + (vp.height - vp.topInset - vp.bottomInset) / 2));
    assert.ok(err <= 1.0, `Symmetric fit error exceeded 1px: ${err}`);
  }
});

test('zoomAboutPoint keeps world point anchored under cursor', () => {
  const start = { tx: 200, ty: 150, scale: 1.0 };
  const cursor = { x: 420, y: 310 };
  const worldBeforeX = (cursor.x - start.tx) / start.scale;
  const worldBeforeY = (cursor.y - start.ty) / start.scale;

  const next = zoomAboutPoint(start, cursor, -180, { minScale: 0.25, maxScale: 3.0 });
  assert.ok(next.scale > start.scale);

  const worldAfterX = (cursor.x - next.tx) / next.scale;
  const worldAfterY = (cursor.y - next.ty) / next.scale;
  assert.ok(Math.abs(worldAfterX - worldBeforeX) < 1e-6);
  assert.ok(Math.abs(worldAfterY - worldBeforeY) < 1e-6);
});

test('topology layout arranges left, focal center, and right routine columns cleanly on regular viewports', () => {
  const catalog = loadExampleCatalog();
  const topo = catalog.find((d) => d.id === 'streaming-topology-routines')!;
  const view = topo.views[topo.root_view];

  const scene = layoutView(view, { sizeClass: 'regular', containerWidth: 1440 });
  const leftZone = scene.zones.find((z) => z.id === 'z-edge-pool')!;
  const centerZone = scene.zones.find((z) => z.id === 'z-playback-core')!;
  const rightZone = scene.zones.find((z) => z.id === 'z-routines')!;

  assert.ok(leftZone.rect.x + leftZone.rect.w < centerZone.rect.x, 'Left column must sit left of center focal column');
  assert.ok(centerZone.rect.x + centerZone.rect.w < rightZone.rect.x, 'Center focal column must sit left of right routines column');
  assert.equal(centerZone.zone.surface, 'focal');
  assert.equal(centerZone.zone.hue, 'sapphire');
  for (const { node, rect } of scene.nodes) {
    const zone = scene.zones.find((z) => z.id === node.zone_id)!.rect;
    assert.equal(rect.x - zone.x, zone.x + zone.w - rect.x - rect.w, `Unequal insets around ${node.id}`);
  }
  for (const zone of [centerZone, rightZone]) {
    const cards = scene.nodes.filter((n) => n.node.zone_id === zone.id);
    const bottom = Math.max(...cards.map(({ rect }) => rect.y + rect.h));
    const inset = zone.rect.y + zone.rect.h - bottom;
    assert.ok(inset >= 14 && inset <= 22, 'Stacks keep their 18px bottom padding after grid snapping');
  }
  assert.equal(reportScene(scene).wiresThroughNodes, 0);

  const hookEdge = scene.edges.find((e) => e.id === 'e-sp-1')!;
  assert.ok(hookEdge.label && hookEdge.label.text === 'Web Hooks');
});

test('tracks arrangement with manifold and collector buses lays out 4 vertical labeled tracks reconverging into terminal sink', () => {
  const catalog = loadExampleCatalog();
  const doc = catalog.find((d) => d.id === 'support-inbox-manifold')!;
  const view = doc.views[doc.root_view];

  const scene = layoutView(view, { sizeClass: 'regular', containerWidth: 1440 });
  const router = scene.nodes.find((n) => n.id === 'sup-classify')!;
  const sink = scene.nodes.find((n) => n.id === 'sup-inbox-zero')!;
  const trackRoots = ['sup-damage-refund', 'sup-address-fix', 'sup-faq-reply', 'sup-tracking-api'].map(
    (id) => scene.nodes.find((n) => n.id === id)!
  );

  for (const t of trackRoots) {
    assert.ok(t.rect.x > router.rect.x + router.rect.w + 80, `Track root ${t.id} should sit cleanly right of manifold router`);
    assert.ok(t.rect.x + t.rect.w < sink.rect.x, `Track root ${t.id} should sit cleanly left of terminal sink`);
  }
  for (let i = 0; i < trackRoots.length - 1; i++) {
    assert.ok(trackRoots[i].cy < trackRoots[i + 1].cy, 'Manifold tracks must stack top-to-bottom');
  }
  const manifoldLegs = scene.edges.filter((e) => e.busId === 'bus-sup-manifold');
  assert.equal(manifoldLegs.length, 4);
  assert.ok(manifoldLegs.every((e) => Boolean(e.label?.text)), 'All 4 manifold tracks must have placed labels');
  assert.equal(reportScene(scene).wiresThroughNodes, 0);
});

test('the return label clears the collector junction and other wires at both sizes', () => {
  const doc = loadExampleCatalog().find((d) => d.id === 'support-inbox-manifold')!;
  for (const sizeClass of ['regular', 'compact'] as const) {
    const scene = layoutView(doc.views[doc.root_view], { sizeClass, containerWidth: sizeClass === 'compact' ? 390 : 1440 });
    const { x, y, w, h } = scene.edges.find((edge) => edge.label?.text === 'Unclear')!.label!;
    for (const { id, points } of scene.edges) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        assert.ok(
          Math.max(a.x, b.x) <= x - w / 2 - 4 || Math.min(a.x, b.x) >= x + w / 2 + 4 ||
          Math.max(a.y, b.y) <= y - h / 2 - 4 || Math.min(a.y, b.y) >= y + h / 2 + 4,
          `${sizeClass}: return label hides ${id}`
        );
      }
    }
  }
});

test('hub center spines stay razor-straight and perimeter portals align to uniform rail edges and hub rows', () => {
  const catalog = loadExampleCatalog();
  const nav = catalog.find((d) => d.id === 'robotics-navigation-hub')!;
  const navScene = layoutView(nav.views[nav.root_view], {
    sizeClass: 'regular',
    containerWidth: 1440,
    showIntersections: true,
  });

  const navHub = navScene.nodes.find((n) => n.id === 'nav-hub')!;
  const navTop = navScene.nodes.find((n) => n.id === 'nav-aisle-locks')!;
  const navBot = navScene.nodes.find((n) => n.id === 'nav-dock-guide')!;
  assert.equal(navHub.cx, 0);
  assert.equal(navTop.cx, 0);
  assert.equal(navBot.cx, 0);

  for (const edgeId of ['e-nh-2', 'e-nh-5']) {
    const edge = navScene.edges.find((e) => e.id === edgeId)!;
    assert.equal(edge.points.length, 2, `Center spine ${edgeId} must be a single straight vertical segment`);
    assert.equal(edge.points[0].x, 0);
    assert.equal(edge.points[1].x, 0);
  }

  const nonPortals = navScene.nodes.filter((n) => !n.isPortal);
  const hubRowYs = new Set(nonPortals.map((n) => n.cy));
  const leftPortals = navScene.nodes.filter((n) => n.isPortal && n.cx < 0);
  const rightPortals = navScene.nodes.filter((n) => n.isPortal && n.cx > 0);
  assert.ok(leftPortals.length >= 2 && rightPortals.length >= 2);

  for (const rail of [leftPortals, rightPortals]) {
    const first = rail[0];
    for (const p of rail) {
      assert.equal(p.rect.x, first.rect.x, `Portals on the same rail must share an exact left X edge`);
      assert.equal(p.rect.w, first.rect.w, `Portals on the same rail must share a uniform width`);
      assert.ok(hubRowYs.has(p.cy), `Portal ${p.id} cy=${p.cy} must snap to a hub row centerline`);
    }
  }

  const fleet = catalog.find((d) => d.id === 'robotics-fleet-hub')!;
  const fleetScene = layoutView(fleet.views[fleet.root_view], {
    sizeClass: 'regular',
    containerWidth: 1440,
    showIntersections: true,
  });
  for (const edgeId of ['e-f-1', 'e-f-2', 'e-f-3', 'e-f-5']) {
    const edge = fleetScene.edges.find((e) => e.id === edgeId)!;
    assert.equal(edge.points.length, 2, `Sibling row flow ${edgeId} must be a single straight horizontal segment`);
    assert.equal(edge.points[0].y, edge.points[1].y);
  }
});

test('styles/tokens.css and src/dom/painter.ts use only the locked --wv-fs-* font-size tokens with zero raw component literals', () => {
  const css = readFileSync(join(pkgRoot, 'styles/tokens.css'), 'utf8');
  const painter = readFileSync(join(pkgRoot, 'src/dom/painter.ts'), 'utf8');

  const tokens = Array.from(css.matchAll(/--wv-fs-([\w-]+)\s*:\s*([^;}]+)/g), (m) => [m[1], m[2]]);
  for (const [name, size] of tokens) {
    assert.match(size, /^\d*[02468]px$/, `--wv-fs-${name} must be an even integer in px`);
  }
  assert.deepEqual(tokens, [
    ['eyebrow', '10px'],
    ['body', '12px'],
    ['chrome', '12px'],
    ['title', '14px'],
    ['hub', '16px'],
    ['kpi', '20px'],
    ['kpi', '18px'],
  ]);

  const rules = Array.from(css.matchAll(/\bfont(?:-size)?:\s*([^;]+);/g), (m) => m[1]);
  assert.ok(rules.length >= 10, 'Expected tokenized font declarations in styles/tokens.css');
  for (const rule of rules) {
    assert.match(rule, /var\(--wv-fs-\w+\)|inherit/, `Component font rule must reference --wv-fs-* token: ${rule}`);
    assert.doesNotMatch(rule, /\b\d+(?:\.\d+)?px\b/, `Raw px font-size literal forbidden outside token defs: ${rule}`);
  }

  assert.doesNotMatch(
    painter,
    /['"]font-size['"]\s*:\s*['"]?\d|\.fontSize\s*=\s*['"]?\d/,
    'src/dom/painter.ts must not hardcode raw numeric font-size literals'
  );
});

test('spatial routing conventions keep cross-stage arrivals vertical, direct neighbors straight, and header-blocked sidecars clear of collector rails', () => {
  const catalog = loadExampleCatalog();

  // 1. Cross-stage downward arrival & zone-border-clear loop label in CI/CD pipeline
  const cicd = catalog.find((d) => d.id === 'cicd-release-pipeline')!;
  const cicdScene = layoutView(cicd.views[cicd.root_view], { sizeClass: 'regular', containerWidth: 1440 });
  const rolledBack = cicdScene.nodes.find((n) => n.id === 'out-rolled-back')!;
  const rbkEdge = cicdScene.edges.find((e) => e.id === 'e-rbk-out')!;
  assert.equal(
    rbkEdge.points[rbkEdge.points.length - 1].y,
    rolledBack.rect.y,
    'Instant Traffic Drain -> Rolled Back Safely must arrive cleanly on north face'
  );
  const loopEdge = cicdScene.edges.find((e) => e.id === 'e-req-loop')!;
  const outcomesZone = cicdScene.zones.find((z) => z.id === 'z-outcomes')!;
  assert.ok(
    loopEdge.label && loopEdge.label.y - loopEdge.label.h / 2 > outcomesZone.rect.y + outcomesZone.rect.h + 4,
    'NEW TAG loop label must sit completely clear of Stage 3 bottom border'
  );

  // 2. Direct neighbor straight spine & zero crossings in Payments Tiers
  const pay = catalog.find((d) => d.id === 'payments-architecture-tiers')!;
  const payScene = layoutView(pay.views[pay.root_view], { sizeClass: 'regular', containerWidth: 1440 });
  const directLedger = payScene.edges.find((e) => e.id === 'ep-8')!;
  assert.equal(directLedger.points.length, 2, 'Double-Entry Ledger -> Immutable Audit Log must be a straight 0-bend wire');
  assert.equal(directLedger.points[0].y, directLedger.points[1].y);
  assert.equal(reportScene(payScene).crossings, 0, 'Payments tiers should route with zero crossings');

  // 3. Header-blocked sidecar exits east cleanly & Unclear never crosses Inbox Zero collector legs
  const sup = catalog.find((d) => d.id === 'support-inbox-manifold')!;
  const supScene = layoutView(sup.views[sup.root_view], { sizeClass: 'regular', containerWidth: 1440 });
  const verifyNode = supScene.nodes.find((n) => n.id === 'sup-return-verify')!;
  for (const eid of ['es-14', 'es-15']) {
    const edge = supScene.edges.find((e) => e.id === eid)!;
    assert.equal(
      edge.points[0].x,
      verifyNode.rect.x + verifyNode.rect.w,
      `${eid} must exit east around the header pill instead of firing north into BACK TO SUPPORT SERVER`
    );
  }
  const unclear = supScene.edges.find((e) => e.id === 'es-15')!;
  const collectorLegs = supScene.edges.filter((e) => e.busId === 'bus-sup-collector');
  const maxCollectorX = Math.max(...collectorLegs.flatMap((e) => e.points.map((p) => p.x)));
  const unclearVerticalXs = unclear.points
    .slice(1)
    .filter((p, i) => Math.abs(p.x - unclear.points[i].x) < 0.5 && Math.abs(p.y - unclear.points[i].y) > 40)
    .map((p) => p.x);
  assert.ok(
    unclearVerticalXs.length > 0 && unclearVerticalXs.every((x) => x > maxCollectorX + 20),
    'Unclear return wire must route cleanly outside the Inbox Zero collector rail'
  );
});

test('decision diamond splits colliding branches onto free tips and keeps branch labels off crossing wires', () => {
  const view: WorkflowViewV1 = {
    id: 'branch-crossing',
    title: 'Replenishment',
    layout: 'flow',
    direction: 'LR',
    nodes: [
      { id: 't1', kind: 'trigger', presentation: 'schedule', label: 'Thu 6 PM ET' },
      { id: 't2', kind: 'trigger', presentation: 'schedule', label: '5:30 AM ET' },
      { id: 's1', kind: 'step', label: 'Plan Supply' },
      { id: 's2', kind: 'step', label: 'Daily Supply' },
      { id: 'dec', kind: 'decision', label: 'Below Target?' },
      { id: 'out', kind: 'outcome', label: 'Supply Ready', tone: 'positive' },
      { id: 'load', kind: 'step', label: 'Load Lists' },
      { id: 'join', kind: 'step', label: 'Verify Batch' },
    ],
    edges: [
      { id: 'e1', from: 't1', to: 's1' },
      { id: 'e2', from: 's1', to: 'dec' },
      { id: 'e-full', from: 'dec', to: 'out', kind: 'branch', label: 'Full' },
      { id: 'e-low', from: 'dec', to: 'load', kind: 'branch', label: 'Low' },
      { id: 'e-load', from: 'load', to: 'join' },
      { id: 'e3', from: 't2', to: 's2' },
      { id: 'e-cross', from: 's2', to: 'join' },
    ],
  };

  const scene = layoutView(view, { sizeClass: 'regular', containerWidth: 1440 });
  const rep = reportScene(scene);
  assert.equal(rep.wiresThroughNodes, 0);
  assert.equal(rep.overlappingSegments, 0);
  assert.equal(rep.microJogs, 0);

  const fullEdge = scene.edges.find((e) => e.id === 'e-full')!;
  const lowEdge = scene.edges.find((e) => e.id === 'e-low')!;
  const crossEdge = scene.edges.find((e) => e.id === 'e-cross')!;
  assert.notDeepEqual(fullEdge.points[0], lowEdge.points[0], 'Two decision branches must not share the same diamond tip');
  assert.ok(lowEdge.label && fullEdge.label);

  // Neither branch label may touch or sit closer to the crossing wire than to its own wire.
  const segDist = (px: number, py: number, pts: Array<{ x: number; y: number }>) =>
    Math.min(
      ...pts.slice(1).map((b, i) => {
        const a = pts[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l2 = dx * dx + dy * dy;
        const t = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
        return Math.hypot(px - a.x - t * dx, py - a.y - t * dy);
      })
    );

  for (const branchEdge of [fullEdge, lowEdge]) {
    const lbl = branchEdge.label!;
    const box = { x: lbl.x - lbl.w / 2, y: lbl.y - lbl.h / 2, w: lbl.w, h: lbl.h };
    for (let i = 1; i < crossEdge.points.length; i++) {
      const a = crossEdge.points[i - 1];
      const b = crossEdge.points[i];
      const hit =
        Math.max(a.x, b.x) > box.x - 4 &&
        Math.min(a.x, b.x) < box.x + box.w + 4 &&
        Math.max(a.y, b.y) > box.y - 4 &&
        Math.min(a.y, b.y) < box.y + box.h + 4;
      assert.equal(hit, false, `Label ${lbl.text} must not sit on top of crossing wire e-cross`);
    }
    const ownD = segDist(lbl.x, lbl.y, branchEdge.points);
    const crossD = segDist(lbl.x, lbl.y, crossEdge.points);
    assert.ok(ownD + 4 < crossD, `Label ${lbl.text} must stay visually attached to its own wire (${ownD} vs ${crossD})`);
  }
});

test('connected tiers columns reserve >=44px vertical gap for legible arrows and include wide lane headers in bounds', () => {
  const catalog = loadExampleCatalog();
  const pay = catalog.find((d) => d.id === 'payments-architecture-tiers')!;
  const payScene = layoutView(pay.views[pay.root_view], { sizeClass: 'regular', containerWidth: 1440 });
  const gw = payScene.nodes.find((n) => n.id === 'api-gateway')!;
  const fraud = payScene.nodes.find((n) => n.id === 'fraud-engine')!;
  assert.ok(
    fraud.rect.y - (gw.rect.y + gw.rect.h) >= 44,
    `Expected >=44px vertical arrow gap in connected tiers column, got ${fraud.rect.y - (gw.rect.y + gw.rect.h)}`
  );

  // Unconnected descriptive architecture columns remain compact (<= 20px gap)
  const obs = catalog.find((d) => d.id === 'observatory-architecture')!;
  const obsScene = layoutView(obs.views[obs.root_view], { sizeClass: 'regular', containerWidth: 1440 });
  const obsCol = obsScene.nodes
    .filter((n) => n.node.zone_id === 'layer-2')
    .sort((a, b) => a.rect.y - b.rect.y);
  assert.ok(obsCol.length >= 2 && obsCol[1].rect.y - (obsCol[0].rect.y + obsCol[0].rect.h) <= 20);

  // Wide lane header on rightmost lane stays inside scene.bounds.maxX
  const wideHeaderDoc = fromPlanDiagramV1({
    description: 'Header width bounds test.',
    lanes: [
      { id: 'l1', label: 'Entry', flow: 'column', nodes: [{ id: 'a', title: 'Step A', sub: '', border: 'plain' }, { id: 'b', title: 'Step B', sub: '', border: 'plain' }] },
      { id: 'l2', label: 'Permanent Evidence & 30-Day File Quarantine', flow: 'column', nodes: [{ id: 'c', title: 'Archive', sub: '', border: 'plain' }] },
    ],
    edges: [{ from: 'a', to: 'b', style: 'solid' }, { from: 'b', to: 'c', style: 'solid' }],
  });
  const wideScene = layoutView(wideHeaderDoc.views.tiers, { sizeClass: 'regular', containerWidth: 1440 });
  const lastZone = wideScene.zones[wideScene.zones.length - 1]!;
  assert.ok(
    wideScene.bounds.maxX > lastZone.rect.x + lastZone.rect.w + 80,
    'Wide rightmost lane header must expand scene.bounds.maxX so it never clips'
  );
});

test('illustrated flows align inlets with their triggers and keep captions near the decision', () => {
  const doc = loadExampleCatalog().find(d => d.id === 'observation-window')!;
  const view = doc.views.window;
  for (const sizeClass of ['regular', 'compact'] as const) {
    const scene = layoutView(view, { sizeClass, containerWidth: sizeClass === 'regular' ? 1440 : 390 });
    for (const edge of scene.edges) {
      if (['weekend', 'dawn', 'caller'].includes(edge.from)) {
        assert.equal(edge.points.length, 2, edge.id);
        const axis = sizeClass === 'regular' ? 'y' : 'x';
        assert.equal(edge.points[0][axis], edge.points[1][axis]);
      }
      if (edge.from === 'clear') {
        const d = (p: { x: number; y: number }) => Math.hypot(p.x - edge.label!.x, p.y - edge.label!.y);
        assert.ok(d(edge.points[0]) < d(edge.points.at(-1)!), edge.id);
      }
    }
    assert.deepEqual(layoutView(view, { sizeClass, containerWidth: 1024 }).edges, scene.edges);
  }
});

test('architecture tiers center all four layers and ignore preview prose in sizing', () => {
  const doc = loadExampleCatalog().find(d => d.id === 'observatory-architecture')!;
  const scene = layoutView(doc.views.layers, { sizeClass: 'regular', containerWidth: 1440 });
  assert.equal(new Set(scene.zones.map(z => z.rect.y + z.rect.h / 2)).size, 1);
  assert.deepEqual(scene.zones.map(z => scene.nodes.filter(n => n.node.zone_id === z.id).length), [3, 4, 9, 2]);
  const node = scene.nodes[0].node;
  for (const compact of [false, true]) {
    const size = estimateNodeSize(node, { compact });
    assert.deepEqual(size, estimateNodeSize({ ...node, summary: 'Details '.repeat(40) }, { compact }));
    assert.equal(size.h, compact ? 56 : 64);
  }
});

test('gallery boxes have concise titles and retain their explanations in the preview', () => {
  for (const doc of loadExampleCatalog()) {
    for (const view of Object.values(doc.views)) {
      for (const node of view.nodes) {
        if (['illustration', 'link', 'schedule'].includes(node.presentation ?? '')) continue;
        const words = node.label.split(/\s+/);
        assert.ok(words.length >= 2 && words.length <= 4, node.label);
        assert.ok(node.summary || node.detail?.summary, node.id);
      }
    }
  }
});

test('camera opens at exact 100% with scrollable overflow and discrete zoom stops always hit 100%', () => {
  const bounds = { minScale: 0.25, maxScale: 3 };
  // Stepping up from any sub-100% zoom eventually lands on exact 1.0 without skipping over it
  for (const start of [0.5, 0.61, 0.74, 0.85, 0.91, 0.99]) {
    let s = start;
    const visited = [s];
    for (let i = 0; i < 12 && s < 1.25; i++) {
      s = stepZoomScale(s, 1, bounds);
      visited.push(s);
    }
    assert.ok(visited.includes(1), `Stepping up from ${start} must land on exact 1.0 (visited ${visited.join(', ')})`);
  }
  // Stepping down from above 100% lands on exact 1.0
  for (const start of [1.01, 1.11, 1.15, 1.25, 1.5]) {
    let s = start;
    const visited = [s];
    for (let i = 0; i < 8 && s > 0.75; i++) {
      s = stepZoomScale(s, -1, bounds);
      visited.push(s);
    }
    assert.ok(visited.includes(1), `Stepping down from ${start} must land on exact 1.0 (visited ${visited.join(', ')})`);
  }

  const catalog = loadExampleCatalog();
  const cicd = catalog.find((d) => d.id === 'cicd-release-pipeline')!;
  const cicdScene = layoutView(cicd.views[cicd.root_view], { sizeClass: 'regular', containerWidth: 650 });
  const flowCam = computeCameraAtScale(cicdScene, { width: 650, height: 480 }, 'regular', 1);
  assert.equal(flowCam.scale, 1);
  // Overflowing flow aligns leftmost visual edge to compact 16px margin (no double padding wasting left space)
  const cicdVisualMinX = Math.min(
    ...cicdScene.zones.map((z) => z.rect.x),
    ...cicdScene.nodes.map((n) => n.rect.x),
    ...cicdScene.edges.flatMap((e) => e.points.map((p) => p.x))
  );
  assert.equal(Math.round(flowCam.tx + cicdVisualMinX), 16);

  // A flow whose visual width fits inside the viewport centers cleanly with zero right-edge clipping
  const obs = catalog.find((d) => d.id === 'observation-window')!;
  const obsScene = layoutView(obs.views[obs.root_view], { sizeClass: 'regular', containerWidth: 1440 });
  const obsMinX = Math.min(...obsScene.nodes.map((n) => n.rect.x));
  const obsMaxX = Math.max(...obsScene.nodes.map((n) => n.rect.x + n.rect.w));
  const tightWidth = Math.ceil(obsMaxX - obsMinX + 24);
  const tightCam = computeCameraAtScale(obsScene, { width: tightWidth, height: 520 }, 'regular', 1);
  assert.equal(tightCam.scale, 1);
  assert.ok(tightCam.tx + obsMinX >= 0, 'Left edge must not clip when diagram fits');
  assert.ok(tightCam.tx + obsMaxX <= tightWidth, 'Right edge must not clip when diagram fits');

  const navHub = catalog.find((d) => d.id === 'robotics-navigation-hub')!;
  const hubScene = layoutView(navHub.views[navHub.root_view], { sizeClass: 'regular', containerWidth: 960 });
  const hubCam = computeCameraAtScale(hubScene, { width: 960, height: 540 }, 'regular', 1);
  assert.equal(hubCam.scale, 1);
  const centerScreenX = hubScene.centerOrigin!.x * hubCam.scale + hubCam.tx;
  const centerScreenY = hubScene.centerOrigin!.y * hubCam.scale + hubCam.ty;
  assert.ok(Math.abs(centerScreenX - 480) <= 1.0);
  assert.ok(Math.abs(centerScreenY - 270) <= 1.0);
});

test('many-to-one schedule fan-in merges onto one shared collector rail with zero crossings', () => {
  const view: WorkflowViewV1 = {
    id: 'schedule-fan-in',
    title: 'Scheduled Pipelines',
    layout: 'flow',
    direction: 'LR',
    nodes: [
      { id: 't-alert', kind: 'trigger', presentation: 'schedule', label: '9:00 AM ET' },
      { id: 't-a', kind: 'trigger', presentation: 'schedule', label: 'Weekdays 10:00 AM ET' },
      { id: 't-b', kind: 'trigger', presentation: 'schedule', label: 'Weekdays 10:15 AM ET' },
      { id: 't-c', kind: 'trigger', presentation: 'schedule', label: 'Weekdays 10:30 AM ET' },
      { id: 't-d', kind: 'trigger', presentation: 'schedule', label: 'Weekdays 11:00 AM ET' },
      { id: 't-e', kind: 'trigger', presentation: 'schedule', label: 'Weekdays 11:15 AM ET' },
      { id: 't-f', kind: 'trigger', presentation: 'schedule', label: 'Tue 10:45 AM ET' },
      { id: 't-g', kind: 'trigger', presentation: 'schedule', label: 'Day 3 10:45 AM ET' },
      { id: 's-alert', kind: 'step', label: 'Match Region Alerts' },
      { id: 'o-alert', kind: 'outcome', label: 'Send Alert Digest', tone: 'positive' },
      { id: 's-scan', kind: 'step', label: 'Scan Batch Filings' },
      { id: 's-filter', kind: 'step', label: 'Filter Active Records' },
      { id: 'o-stage', kind: 'outcome', label: 'Stage Clean Batch', tone: 'positive' },
    ],
    edges: [
      { id: 'e-a1', from: 't-alert', to: 's-alert' },
      { id: 'e-a2', from: 's-alert', to: 'o-alert' },
      { id: 'e-s1', from: 't-a', to: 's-scan' },
      { id: 'e-s2', from: 't-b', to: 's-scan' },
      { id: 'e-s3', from: 't-c', to: 's-scan' },
      { id: 'e-s4', from: 't-d', to: 's-scan' },
      { id: 'e-s5', from: 't-e', to: 's-scan' },
      { id: 'e-s6', from: 't-f', to: 's-scan' },
      { id: 'e-s7', from: 't-g', to: 's-scan' },
      { id: 'e-f1', from: 's-scan', to: 's-filter' },
      { id: 'e-f2', from: 's-filter', to: 'o-stage' },
    ],
  };

  for (const sizeClass of ['regular', 'compact'] as const) {
    const scene = layoutView(view, { sizeClass, containerWidth: sizeClass === 'regular' ? 1440 : 390 });
    const rep = reportScene(scene);
    assert.equal(rep.wiresThroughNodes, 0, sizeClass);
    assert.equal(rep.overlappingSegments, 0, sizeClass);
    assert.equal(rep.microJogs, 0, sizeClass);
    if (sizeClass === 'regular') {
      assert.equal(rep.crossings, 0, 'Desktop schedule fan-in must route with zero crossings');
      const alertEdge = scene.edges.find((e) => e.id === 'e-a1')!;
      assert.equal(alertEdge.points.length, 2, 'Single 9:00 AM ET lane must stay a straight 2-point horizontal wire');
    }
    const scanLegs = scene.edges.filter((e) => e.to === 's-scan');
    assert.equal(scanLegs.length, 7);
    const busIds = new Set(scanLegs.map((e) => e.busId));
    assert.equal(busIds.size, 1, 'All 7 schedule edges into s-scan must share one collector busId');
    assert.ok(scanLegs[0].busId, 'Collector busId must be defined');
    // Every leg must converge onto the exact same single entry point on s-scan
    const endPoints = new Set(scanLegs.map((e) => `${Math.round(e.points.at(-1)!.x)},${Math.round(e.points.at(-1)!.y)}`));
    assert.equal(endPoints.size, 1, 'All 7 schedule legs must enter s-scan at one single centered port');
  }
});

test('dynamic live signals route cross-group and peer-to-peer hub arrows without moving nodes or overlapping', () => {
  const doc = loadExampleCatalog().find((d) => d.id === 'observatory-map')!;
  const view = structuredClone(doc.views[doc.root_view]);
  view.edges.push({
    id: 'latent-link',
    from: 'atmosphere',
    to: 'night-desk',
    kind: 'relation',
    visibility: 'active',
    label: 'Watch',
  });
  const signals = [
    { id: 'sig-1', from: 'atmosphere', to: 'dispatch', label: 'Forecast' },
    { id: 'sig-2', from: 'radio-array', to: 'dispatch', label: 'Pulse' },
    { id: 'sig-3', from: 'archive', to: 'dispatch', label: 'Backlog' },
    { id: 'sig-4', from: 'dispatch', to: 'field-stations', label: 'Schedule' },
    { id: 'sig-5', from: 'dispatch', to: 'night-desk', label: 'Alert' },
    { id: 'sig-6', from: 'star-catalog', to: 'optics', label: 'Target' },
  ];

  for (const sizeClass of ['regular', 'compact'] as const) {
    const width = sizeClass === 'regular' ? 1440 : 390;
    const base = layoutView(view, { sizeClass, containerWidth: width });
    const withSignals = layoutView(view, { sizeClass, containerWidth: width, signals });

    assert.deepEqual(
      withSignals.nodes.map((n) => n.rect),
      base.nodes.map((n) => n.rect),
      `${sizeClass}: toggling live signals must never shift node geometry`
    );
    const rep = reportScene(withSignals);
    assert.equal(rep.wiresThroughNodes, 0, sizeClass);
    assert.equal(rep.overlappingSegments, 0, sizeClass);
    assert.equal(rep.microJogs, 0, sizeClass);
    assert.equal(rep.zoneBorderGrazes, 0, sizeClass);

    const routedSignals = withSignals.edges.filter((e) => e.liveSignal);
    assert.equal(routedSignals.length, signals.length);
    const latent = withSignals.edges.find((e) => e.id === 'latent-link')!;
    assert.equal(latent.visibility, 'active');
  }
});

test('12-satellite illustrated hub with 32-char active handoff edges keeps exact compact resting colGap and bounds <= 1350px', () => {
  const doc = loadExampleCatalog().find((d) => d.id === 'observatory-map')!;
  const baseView = structuredClone(doc.views[doc.root_view]);
  const sampleSat = baseView.nodes.find((n) => n.id !== baseView.center_node_id)!;
  baseView.nodes.push({
    id: 'deep-sky',
    kind: 'unit',
    label: 'Deep Sky',
    presentation: 'illustration',
    illustration: sampleSat.illustration,
  });
  baseView.edges.push({ id: 'e-deep-sky', from: baseView.center_node_id!, to: 'deep-sky' });
  assert.equal(baseView.nodes.length, 13, 'Expected 1 center node + 12 satellites');

  const withHandoffs = structuredClone(baseView);
  withHandoffs.edges.push(
    { id: 'h-1', from: 'atmosphere', to: 'dispatch', kind: 'handoff', visibility: 'active', label: 'Atmospheric Telemetry Forecast..' },
    { id: 'h-2', from: 'radio-array', to: 'dispatch', kind: 'handoff', visibility: 'active', label: 'Radio Interferometer Array Feed.' },
    { id: 'h-3', from: 'archive', to: 'dispatch', kind: 'handoff', visibility: 'active', label: 'Deep Archive Calibration Export.' },
    { id: 'h-4', from: 'dispatch', to: 'field-stations', kind: 'handoff', visibility: 'active', label: 'Field Station Observation Sync..' },
    { id: 'h-5', from: 'dispatch', to: 'night-desk', kind: 'handoff', visibility: 'active', label: 'Night Desk Alert Routing Signal.' },
    { id: 'h-6', from: 'base-camp', to: 'deep-sky', kind: 'handoff', visibility: 'active', label: 'Base Camp Logistics Relay Link..' }
  );

  for (const sizeClass of ['regular', 'compact'] as const) {
    const width = sizeClass === 'regular' ? 1440 : 390;
    const baseScene = layoutView(baseView, { sizeClass, containerWidth: width });
    const handoffScene = layoutView(withHandoffs, { sizeClass, containerWidth: width });

    assert.deepEqual(
      handoffScene.nodes.map((n) => n.rect),
      baseScene.nodes.map((n) => n.rect),
      `${sizeClass}: active handoff edges must never alter hub node placement or colGap`
    );
    assert.deepEqual(
      handoffScene.bounds,
      baseScene.bounds,
      `${sizeClass}: active handoff edges must never inflate resting scene bounds`
    );

    if (sizeClass === 'regular') {
      assert.ok(
        handoffScene.bounds.width <= 1350,
        `12-satellite hub width must stay <= 1350px to fit 1440px at 100% zoom, got ${handoffScene.bounds.width}px`
      );
      const cam = computeCameraAtScale(handoffScene, { width: 1440, height: 760 }, 'regular', 1);
      assert.equal(cam.scale, 1);
      const leftScreen = Math.min(...handoffScene.nodes.map((n) => n.rect.x)) * cam.scale + cam.tx;
      const rightScreen = Math.max(...handoffScene.nodes.map((n) => n.rect.x + n.rect.w)) * cam.scale + cam.tx;
      assert.ok(leftScreen >= 16, `Leftmost satellite clipped at 100% zoom (left=${leftScreen})`);
      assert.ok(rightScreen <= 1424, `Rightmost satellite clipped at 100% zoom (right=${rightScreen})`);
    }

    const rep = reportScene(handoffScene);
    assert.equal(rep.wiresThroughNodes, 0, sizeClass);
    assert.equal(rep.overlappingSegments, 0, sizeClass);
    assert.equal(rep.microJogs, 0, sizeClass);
    assert.equal(rep.zoneBorderGrazes, 0, sizeClass);
  }
});
