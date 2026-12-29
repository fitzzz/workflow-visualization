import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateDocument } from '../src/schema/validate.ts';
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

test('all example catalog documents pass strict schema + 10 semantic validation rules', () => {
  const catalog = loadExampleCatalog();
  assert.ok(catalog.length >= 7);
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
  const catalog = loadExampleCatalog();
  const broken = structuredClone(catalog[0]);
  broken.title = 'Broken \u2014 Title';

  const strictRes = validateDocument(broken, { profile: 'strict' });
  assert.equal(strictRes.valid, false);
  assert.ok(strictRes.errors.some((e) => e.code === 'em-dash'));

  const legacyRes = validateDocument(broken, { profile: 'legacy-plan-v1' });
  assert.equal(legacyRes.valid, true);
  assert.ok(legacyRes.warnings.some((w) => w.code === 'em-dash'));
});

test('validator enforces decision gate, ensemble, hub center, cycle, topology, manifold, and secret-hygiene rules', () => {
  const catalog = loadExampleCatalog();
  const navHub = catalog.find((d) => d.id === 'robotics-navigation-hub')!;
  const cicd = catalog.find((d) => d.id === 'cicd-release-pipeline')!;
  const topo = catalog.find((d) => d.id === 'streaming-topology-routines')!;
  const manifoldDoc = catalog.find((d) => d.id === 'support-inbox-manifold')!;

  // Hub missing center_node_id
  const badHub = structuredClone(navHub);
  delete badHub.views['nav-hub-view'].center_node_id;
  const hubRes = validateDocument(badHub);
  assert.equal(hubRes.valid, false);
  assert.ok(hubRes.errors.some((e) => e.code === 'hub-center-missing'));

  // Decision with only 1 outgoing edge
  const badDecision = structuredClone(cicd);
  badDecision.views['release-flow'].edges = badDecision.views['release-flow'].edges.filter(
    (e) => e.id !== 'e-pol-blk'
  );
  const decRes = validateDocument(badDecision);
  assert.equal(decRes.valid, false);
  assert.ok(decRes.errors.some((e) => e.code === 'decision-branches'));

  // Ensemble with < 2 members
  const badEnsemble = structuredClone(cicd);
  const ens = badEnsemble.views['release-flow'].nodes.find((n) => n.kind === 'ensemble')!;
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
  const badCycle = structuredClone(cicd);
  badCycle.views['release-flow'].edges.push({
    id: 'e-bad-cycle',
    from: 'dual-approval',
    to: 'policy-gate',
    kind: 'flow',
  });
  const cycRes = validateDocument(badCycle);
  assert.equal(cycRes.valid, false);
  assert.ok(cycRes.errors.some((e) => e.code === 'flow-cycle'));

  // Topology without declared zones
  const badTopology = structuredClone(topo);
  badTopology.views['streaming-topology'].zones = [];
  for (const n of badTopology.views['streaming-topology'].nodes) delete n.zone_id;
  badTopology.views['streaming-topology'].edges = [];
  badTopology.views['streaming-topology'].strips = [];
  const topRes = validateDocument(badTopology);
  assert.equal(topRes.valid, false);
  assert.ok(topRes.errors.some((e) => e.code === 'topology-zones-missing'));

  // Manifold bus with fewer than 2 targets
  const badManifold = structuredClone(manifoldDoc);
  const manifold = badManifold.views['support-manifold-flow'].buses!.find((b) => b.kind === 'manifold')!;
  manifold.targets = manifold.targets.slice(0, 1);
  const manRes = validateDocument(badManifold);
  assert.equal(manRes.valid, false);
  assert.ok(manRes.errors.some((e) => e.code === 'manifold-targets'));

  // Valid and invalid zone.hue values
  for (const hue of ['sapphire', 'indigo', 'emerald', 'burgundy', 'amber', 'slate', 'obsidian'] as const) {
    const validHueDoc = structuredClone(topo);
    validHueDoc.views['streaming-topology'].zones!.find((z) => z.id === 'z-playback-core')!.hue = hue;
    assert.equal(validateDocument(validHueDoc).valid, true, `Expected hue "${hue}" to validate`);
  }
  const badHueDoc = structuredClone(topo);
  (badHueDoc.views['streaming-topology'].zones!.find((z) => z.id === 'z-playback-core') as unknown as Record<string, unknown>).hue = 'neon';
  const hueRes = validateDocument(badHueDoc);
  assert.equal(hueRes.valid, false);
  assert.ok(hueRes.errors.some((e) => e.path.endsWith('.hue')));
});

test('optional presentations accept only local artwork and supported node palettes', () => {
  const doc = loadExampleCatalog().find(d => d.id === 'observation-window')!;
  const node = doc.views.window.nodes[0];
  const schema = JSON.parse(readFileSync(join(pkgRoot, 'schemas/workflow-graph.v1.schema.json'), 'utf8'));
  const properties = schema.$defs.node.properties;
  for (const presentation of ['illustration', 'schedule', 'incoming', 'link', 'description']) {
    assert.ok(properties.presentation.enum.includes(presentation));
    assert.ok(validateDocument({ ...doc, views: { window: { ...doc.views.window,
      nodes: [{ ...node, presentation }, ...doc.views.window.nodes.slice(1)] } } }).valid);
  }
  for (const artwork of ['remote.png', 'data:text/html;base64,AAAA', 'data:image/svg+xml,<svg/>', 'data:image/png;base64,']) {
    assert.equal(new RegExp(properties.artwork.pattern).test(artwork), false);
    const result = validateDocument({ ...doc, views: { window: { ...doc.views.window,
      nodes: [{ ...node, artwork }, ...doc.views.window.nodes.slice(1)] } } });
    assert.ok(result.errors.some(e => e.path.endsWith('.artwork') && e.code === 'pattern'));
  }
  for (const [key, bad] of Object.entries({ presentation: 'raw', hue: 'pink', caption: 'x'.repeat(49) })) {
    const copy = structuredClone(doc);
    Object.assign(copy.views.window.nodes[0], { [key]: bad });
    assert.ok(validateDocument(copy).errors.some(e => e.path.endsWith('.' + key)));
  }
  node.artwork = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  assert.ok(validateDocument(doc).valid);
});

test('nested detail and panel limits keep strict caps, item paths and target checks', () => {
  const doc = loadExampleCatalog().find(d => d.id === 'cicd-release-pipeline')!;
  const view = doc.views[doc.root_view];
  view.nodes[0].detail = { facts: [{ label: 'Count', value: 'x'.repeat(65) }], effects: Array(6).fill('Write') };
  view.panel!.controls![0].targets = ['missing-reference'];
  const strict = validateDocument(doc);
  for (const suffix of ['.facts[0].value', '.effects', '.controls[0].targets[0]']) {
    assert.ok(strict.errors.some(e => e.path.endsWith(suffix)), suffix);
  }
  const legacy = validateDocument(doc, { profile: 'legacy-plan-v1' });
  assert.ok(legacy.warnings.some(e => e.path.endsWith('.facts[0].value')));
  assert.ok(legacy.errors.some(e => e.code === 'missing-ref'));
});

test('validator warns on semicolons in workflow descriptions and all gallery examples use periods', () => {
  const catalog = loadExampleCatalog();
  for (const doc of catalog) {
    const res = validateDocument(doc, { profile: 'strict' });
    assert.equal(
      res.warnings.some((w) => w.code === 'semicolon-prose'),
      false,
      `Example "${doc.id}" should not contain semicolons in descriptions`
    );
  }
  const withSemicolon = structuredClone(catalog[0]);
  const firstView = withSemicolon.views[withSemicolon.root_view];
  firstView.nodes[0].summary = 'Checks state under lock; updates rows safely.';
  const warned = validateDocument(withSemicolon, { profile: 'strict' });
  assert.equal(warned.valid, true);
  assert.ok(warned.warnings.some((w) => w.code === 'semicolon-prose'));
});

test('edge.visibility accepts always or active and rejects unknown values', () => {
  const doc = loadExampleCatalog().find((d) => d.id === 'observatory-map')!;
  for (const visibility of ['always', 'active'] as const) {
    const validDoc = structuredClone(doc);
    validDoc.views[validDoc.root_view].edges[0].visibility = visibility;
    assert.equal(validateDocument(validDoc, { profile: 'strict' }).valid, true);
  }
  const badDoc = structuredClone(doc);
  (badDoc.views[badDoc.root_view].edges[0] as unknown as Record<string, unknown>).visibility = 'hidden';
  const res = validateDocument(badDoc, { profile: 'strict' });
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.path.endsWith('.visibility')));
});
