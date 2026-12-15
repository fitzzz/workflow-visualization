import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fromPlanDiagramV1,
  toPlanDiagramV1,
  type LegacyPlanDiagramV1,
} from '../src/adapters/plan-v1.ts';
import { validateDocument } from '../src/schema/validate.ts';

const SAMPLE_LEGACY_PLAN: LegacyPlanDiagramV1 = {
  description: 'Three-tier Plan architecture flow with verbose subtitle strings for backward compatibility.',
  lanes: [
    {
      id: 'clients',
      label: 'Clients',
      flow: 'column',
      nodes: [
        { id: 'web-portal', title: 'Workspace Web', sub: 'React 18 + SPA + comment overlay anchor parity', border: 'plain' },
        { id: 'ios-client', title: 'Mobile iOS', sub: 'WKWebView local bundle', border: 'plain' },
      ],
    },
    {
      id: 'engine',
      label: 'Engine',
      flow: 'row',
      nodes: [
        { id: 'plan-put', title: 'plan-cli put', sub: 'Validates schema and size cap', border: 'strong' },
        { id: 'plans-api', title: 'Plans API', sub: 'Serves canonical plan JSON', border: 'strong' },
      ],
    },
    {
      id: 'notes',
      label: 'Annotations',
      flow: 'column',
      nodes: [
        { id: 'plan-notes', title: 'Plan Notes', sub: 'Attached via data-note-anchor="diagram:<id>"', border: 'dotted' },
      ],
    },
  ],
  edges: [
    { from: 'web-portal', to: 'plan-put', style: 'solid' },
    { from: 'ios-client', to: 'plans-api', style: 'solid' },
    { from: 'plan-put', to: 'plans-api', style: 'solid' },
    { from: 'web-portal', to: 'plan-notes', style: 'dotted' },
  ],
};

test('fromPlanDiagramV1 preserves every node.id 1:1 and validates cleanly under legacy-plan-v1 profile', () => {
  const doc = fromPlanDiagramV1(SAMPLE_LEGACY_PLAN, {
    id: 'plan-sample',
    title: 'Plan Sample',
  });

  const validation = validateDocument(doc);
  assert.equal(validation.valid, true, `Validation errors: ${JSON.stringify(validation.errors)}`);
  assert.equal(doc.ext?.profile, 'legacy-plan-v1');

  const view = doc.views[doc.root_view];
  assert.equal(view.layout, 'tiers');
  assert.equal(view.direction, 'LR');
  assert.equal(view.summary, SAMPLE_LEGACY_PLAN.description);

  const expectedIds = SAMPLE_LEGACY_PLAN.lanes.flatMap((l) => l.nodes.map((n) => n.id));
  const actualIds = view.nodes.map((n) => n.id);
  assert.deepEqual(actualIds, expectedIds);

  // Lane IDs prefixed internally as lane-* so they never collide with node IDs
  assert.deepEqual(
    view.zones?.map((z) => z.id),
    ['lane-clients', 'lane-engine', 'lane-notes']
  );

  // Dotted edge maps to relation + dotted style
  const dottedEdge = view.edges.find((e) => e.from === 'web-portal' && e.to === 'plan-notes')!;
  assert.equal(dottedEdge.kind, 'relation');
  assert.equal(dottedEdge.style, 'dotted');
});

test('toPlanDiagramV1 round-trips converted legacy plan without losing nodes or edges', () => {
  const doc = fromPlanDiagramV1(SAMPLE_LEGACY_PLAN);
  const back = toPlanDiagramV1(doc);

  assert.equal(back.description, SAMPLE_LEGACY_PLAN.description);
  assert.equal(back.lanes.length, SAMPLE_LEGACY_PLAN.lanes.length);
  assert.deepEqual(
    back.lanes.flatMap((l) => l.nodes.map((n) => n.id)),
    SAMPLE_LEGACY_PLAN.lanes.flatMap((l) => l.nodes.map((n) => n.id))
  );
  assert.equal(back.edges.length, SAMPLE_LEGACY_PLAN.edges.length);
});
