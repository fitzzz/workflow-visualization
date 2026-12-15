import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateDocument } from '../src/schema/validate.ts';
import type { WorkflowDocumentV1 } from '../src/schema/types.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');

function loadDemoFixtures(): {
  catalog: WorkflowDocumentV1[];
  legacyPlanDiagramV1: unknown;
} {
  const code = readFileSync(join(pkgRoot, 'demo/demo-data.js'), 'utf8');
  const sandbox: { DEMO_WORKFLOWS?: unknown } = {};
  const fn = new Function('globalThis', 'window', 'module', code);
  fn(sandbox, sandbox, {});
  return sandbox.DEMO_WORKFLOWS as { catalog: WorkflowDocumentV1[]; legacyPlanDiagramV1: unknown };
}

test('all demo catalog documents pass strict schema + 10 semantic validation rules', () => {
  const { catalog } = loadDemoFixtures();
  assert.ok(catalog.length >= 6);
  for (const doc of catalog) {
    const res = validateDocument(doc, { profile: 'strict' });
    assert.equal(
      res.valid,
      true,
      `Document "${doc.id}" failed validation: ${JSON.stringify(res.errors, null, 2)}`
    );
    assert.equal(res.errors.length, 0);
  }
});

test('validator rejects Unicode U+2014 em dashes in strict mode and warns in legacy mode', () => {
  const { catalog } = loadDemoFixtures();
  const broken = structuredClone(catalog[0]);
  broken.title = 'Broken \u2014 Title';

  const strictRes = validateDocument(broken, { profile: 'strict' });
  assert.equal(strictRes.valid, false);
  assert.ok(strictRes.errors.some((e) => e.code === 'em-dash'));

  const legacyRes = validateDocument(broken, { profile: 'legacy-plan-v1' });
  assert.equal(legacyRes.valid, true);
  assert.ok(legacyRes.warnings.some((w) => w.code === 'em-dash'));
});

test('validator enforces decision gate, ensemble, hub center, cycle, and secret-hygiene rules', () => {
  const { catalog } = loadDemoFixtures();

  // Hub missing center_node_id
  const badHub = structuredClone(catalog[1]);
  delete badHub.views['growth-hub-view'].center_node_id;
  const hubRes = validateDocument(badHub);
  assert.equal(hubRes.valid, false);
  assert.ok(hubRes.errors.some((e) => e.code === 'hub-center-missing'));

  // Decision with only 1 outgoing edge
  const badDecision = structuredClone(catalog[2]);
  badDecision.views['stage-1-flow'].edges = badDecision.views['stage-1-flow'].edges.filter(
    (e) => e.id !== 'e-ar-inv'
  );
  const decRes = validateDocument(badDecision);
  assert.equal(decRes.valid, false);
  assert.ok(decRes.errors.some((e) => e.code === 'decision-branches'));

  // Ensemble with < 2 members
  const badEnsemble = structuredClone(catalog[2]);
  const ens = badEnsemble.views['stage-1-flow'].nodes.find((n) => n.kind === 'ensemble')!;
  ens.members = ['Only One'];
  const ensRes = validateDocument(badEnsemble);
  assert.equal(ensRes.valid, false);
  assert.ok(ensRes.errors.some((e) => e.code === 'ensemble-members'));

  // Secret prefix hygiene check
  const badSecret = structuredClone(catalog[0]);
  badSecret.subtitle = 'Leaked key sk-1234567890abcdef';
  const secRes = validateDocument(badSecret);
  assert.equal(secRes.valid, false);
  assert.ok(secRes.errors.some((e) => e.code === 'secret-hygiene'));

  // Non-loop cycle in flow graph
  const badCycle = structuredClone(catalog[2]);
  badCycle.views['stage-1-flow'].edges.push({
    id: 'e-bad-cycle',
    from: 'two-ai-review',
    to: 'auto-rule-hit',
    kind: 'flow',
  });
  const cycRes = validateDocument(badCycle);
  assert.equal(cycRes.valid, false);
  assert.ok(cycRes.errors.some((e) => e.code === 'flow-cycle'));

  // Topology without declared zones
  const badTopology = structuredClone(catalog.find((d) => d.id === 'acme-platform-topology')!);
  badTopology.views['platform-topology-view'].zones = [];
  for (const n of badTopology.views['platform-topology-view'].nodes) delete n.zone_id;
  badTopology.views['platform-topology-view'].edges = [];
  badTopology.views['platform-topology-view'].strips = [];
  const topRes = validateDocument(badTopology);
  assert.equal(topRes.valid, false);
  assert.ok(topRes.errors.some((e) => e.code === 'topology-zones-missing'));

  // Manifold bus with fewer than 2 targets
  const badManifold = structuredClone(catalog.find((d) => d.id === 'acme-billing-manifold')!);
  const manifold = badManifold.views['billing-manifold-flow'].buses!.find((b) => b.kind === 'manifold')!;
  manifold.targets = manifold.targets.slice(0, 1);
  const manRes = validateDocument(badManifold);
  assert.equal(manRes.valid, false);
  assert.ok(manRes.errors.some((e) => e.code === 'manifold-targets'));
});
