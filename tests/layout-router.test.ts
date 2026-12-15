import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fromPlanDiagramV1, type LegacyPlanDiagramV1 } from '../src/adapters/plan-v1.ts';
import { computeCameraFit, zoomAboutPoint } from '../src/core/camera.ts';
import { layoutView } from '../src/core/layout.ts';
import { reportScene } from '../src/core/router.ts';
import type { WorkflowDocumentV1 } from '../src/schema/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');

function loadDemoFixtures(): {
  catalog: WorkflowDocumentV1[];
  legacyPlanDiagramV1: LegacyPlanDiagramV1;
} {
  const code = readFileSync(join(pkgRoot, 'demo/demo-data.js'), 'utf8');
  const sandbox: { DEMO_WORKFLOWS?: unknown } = {};
  const fn = new Function('globalThis', 'window', 'module', code);
  fn(sandbox, sandbox, {});
  return sandbox.DEMO_WORKFLOWS as {
    catalog: WorkflowDocumentV1[];
    legacyPlanDiagramV1: LegacyPlanDiagramV1;
  };
}

test('wiresThroughNodes === 0 across Stage 1, Stage 2, Growth Team, Overview, and Legacy Plan at regular (1440px) and compact (390px)', () => {
  const { catalog, legacyPlanDiagramV1 } = loadDemoFixtures();
  const legacyDoc = fromPlanDiagramV1(legacyPlanDiagramV1, { id: 'legacy-plan', title: 'Legacy Plan' });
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
        assert.ok(rep.nodeCount > 0, `Expected placed nodes on ${doc.id}/${view.id}`);
        assert.ok(rep.edgeCount > 0, `Expected routed edges on ${doc.id}/${view.id}`);
      }
    }
  }
});

test('hub layouts place center_node_id at exact (0,0) with centerErrorPx <= 1.0 on Growth Team and Overview', () => {
  const { catalog } = loadDemoFixtures();
  const overview = catalog.find((d) => d.id === 'acme-cloud-overview')!;
  const growth = catalog.find((d) => d.id === 'growth-engine')!;

  for (const doc of [overview, growth]) {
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

    // Also check asymmetric viewport with top & bottom insets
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
