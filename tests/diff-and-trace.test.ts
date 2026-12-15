import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { composeCatalog, computeTraceHighlight } from '../src/core/layout.ts';
import { diffDocuments } from '../src/schema/diff.ts';
import type { WorkflowDocumentV1 } from '../src/schema/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');

function loadExampleCatalog(): WorkflowDocumentV1[] {
  const dir = join(pkgRoot, 'examples');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as WorkflowDocumentV1);
}

test('computeTraceHighlight traces backward from out-rolled-back through auto-rollback, dual-approval, and trigger', () => {
  const catalog = loadExampleCatalog();
  const cicd = catalog.find((d) => d.id === 'cicd-release-pipeline')!;
  const view = cicd.views[cicd.root_view];

  const back = computeTraceHighlight(view, 'out-rolled-back', 'backward');
  assert.ok(back.nodeIds.has('out-rolled-back'));
  assert.ok(back.nodeIds.has('auto-rollback'));
  assert.ok(back.nodeIds.has('canary-healthy'));
  assert.ok(back.nodeIds.has('dual-approval'));
  assert.ok(back.nodeIds.has('policy-gate'));
  assert.ok(back.nodeIds.has('git-tag-push'));
  assert.ok(!back.nodeIds.has('out-blocked'));

  const fwd = computeTraceHighlight(view, 'canary-healthy', 'forward');
  assert.ok(fwd.nodeIds.has('auto-rollback'));
  assert.ok(fwd.nodeIds.has('promote-100'));
  assert.ok(fwd.nodeIds.has('out-live'));
  assert.ok(fwd.nodeIds.has('out-rolled-back'));
});

test('diffDocuments detects renames via was[], node additions/updates/removals, and edge changes', () => {
  const catalog = loadExampleCatalog();
  const before = structuredClone(catalog.find((d) => d.id === 'cicd-release-pipeline')!);
  const after = structuredClone(before);

  const view = after.views[after.root_view];
  const buildNode = view.nodes.find((n) => n.id === 'build-sign')!;
  buildNode.id = 'build-attest';
  buildNode.was = ['build-sign'];
  view.edges.find((e) => e.to === 'build-sign')!.to = 'build-attest';
  view.nodes.find((n) => n.id === 'unit-contracts')!.label = 'Unit & Contract Suite v2';
  view.edges.push({ id: 'e-extra', from: 'unit-contracts', to: 'cve-scan', kind: 'relation' });

  const changes = diffDocuments(before, after);
  assert.ok(
    changes.some((c) => c.kind === 'node-renamed' && c.id === 'build-attest' && c.previousId === 'build-sign')
  );
  assert.ok(changes.some((c) => c.kind === 'node-updated' && c.id === 'unit-contracts'));
  assert.ok(changes.some((c) => c.kind === 'edge-added' && c.id === 'e-extra'));
});

test('composeCatalog resolves document, view, and hash node targets cleanly', () => {
  const catalog = composeCatalog(loadExampleCatalog());
  const d1 = catalog.resolveTarget('robotics-navigation-hub');
  assert.deepEqual(d1, { docId: 'robotics-navigation-hub', viewId: 'nav-hub-view' });

  const d2 = catalog.resolveTarget('robotics-fleet-hub#sub-charging');
  assert.deepEqual(d2, {
    docId: 'robotics-fleet-hub',
    viewId: 'fleet-overview',
    focusNodeId: 'sub-charging',
  });
});
