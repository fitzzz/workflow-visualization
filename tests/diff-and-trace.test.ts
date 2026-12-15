import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { composeCatalog, computeTraceHighlight } from '../src/core/layout.ts';
import { diffDocuments } from '../src/schema/diff.ts';
import type { WorkflowDocumentV1 } from '../src/schema/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');

function loadDemoCatalog(): WorkflowDocumentV1[] {
  const code = readFileSync(join(pkgRoot, 'demo/demo-data.js'), 'utf8');
  const sandbox: { DEMO_WORKFLOWS?: { catalog: WorkflowDocumentV1[] } } = {};
  const fn = new Function('globalThis', 'window', 'module', code);
  fn(sandbox, sandbox, {});
  return sandbox.DEMO_WORKFLOWS!.catalog;
}

test('computeTraceHighlight traces backward from out-ask-review through tie-breaker, two-ai-review, and trigger', () => {
  const catalog = loadDemoCatalog();
  const s1 = catalog.find((d) => d.id === 'verification-stage1-review')!;
  const view = s1.views[s1.root_view];

  const back = computeTraceHighlight(view, 'out-ask-review', 'backward');
  assert.ok(back.nodeIds.has('out-ask-review'));
  assert.ok(back.nodeIds.has('tie-breaker'));
  assert.ok(back.nodeIds.has('ais-agree'));
  assert.ok(back.nodeIds.has('two-ai-review'));
  assert.ok(back.nodeIds.has('auto-rule-hit'));
  assert.ok(back.nodeIds.has('case-enters-queue'));
  assert.ok(!back.nodeIds.has('out-invalid'));

  const fwd = computeTraceHighlight(view, 'ais-agree', 'forward');
  assert.ok(fwd.nodeIds.has('tie-breaker'));
  assert.ok(fwd.nodeIds.has('update-assign-owner'));
  assert.ok(fwd.nodeIds.has('out-direct-sub'));
  assert.ok(fwd.nodeIds.has('out-ask-review'));
});

test('diffDocuments detects renames via was[], node additions/updates/removals, and edge changes', () => {
  const catalog = loadDemoCatalog();
  const before = structuredClone(catalog.find((d) => d.id === 'verification-stage1-review')!);
  const after = structuredClone(before);

  const view = after.views[after.root_view];
  // Rename prep-docs -> prep-statements using was[]
  const prep = view.nodes.find((n) => n.id === 'prep-docs')!;
  prep.id = 'prep-statements';
  prep.was = ['prep-docs'];
  // Update edge reference
  view.edges.find((e) => e.to === 'prep-docs')!.to = 'prep-statements';
  // Update a node label
  view.nodes.find((n) => n.id === 'soft-credit')!.label = 'Soft Credit Check v2';
  // Add a new edge
  view.edges.push({ id: 'e-extra', from: 'soft-credit', to: 'records-cache', kind: 'relation' });

  const changes = diffDocuments(before, after);
  assert.ok(
    changes.some((c) => c.kind === 'node-renamed' && c.id === 'prep-statements' && c.previousId === 'prep-docs')
  );
  assert.ok(changes.some((c) => c.kind === 'node-updated' && c.id === 'soft-credit'));
  assert.ok(changes.some((c) => c.kind === 'edge-added' && c.id === 'e-extra'));
});

test('composeCatalog resolves document, view, and hash node targets cleanly', () => {
  const catalog = composeCatalog(loadDemoCatalog());
  const d1 = catalog.resolveTarget('growth-engine');
  assert.deepEqual(d1, { docId: 'growth-engine', viewId: 'growth-hub-view' });

  const d2 = catalog.resolveTarget('acme-cloud-overview#team-billing');
  assert.deepEqual(d2, {
    docId: 'acme-cloud-overview',
    viewId: 'overview',
    focusNodeId: 'team-billing',
  });
});
