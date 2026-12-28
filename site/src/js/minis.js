// "You write. It arranges." Each picture is drawn from the JSON printed above it.
import { $$, copyOf } from './dom.js';
import { mount } from './viewers.js';
import { BASE, PATCHES } from './workflow.js';

const nodes = [...BASE.views.main.nodes, ...PATCHES.flatMap(patch => patch.nodes)];
const node = id => copyOf(nodes.find(item => item.id === id));
const small = (list, edges = []) => ({
  schema_version: 'workflow.v1', id: 'mini', title: 'Mini', root_view: 'v',
  views: { v: { id: 'v', title: 'Example', layout: 'flow', nodes: list, edges } },
});
const DOCS = {
  step: small([node('pack')]),
  next: small([node('pack'), node('ship')], [{ id: 'pack-ship', from: 'pack', to: 'ship' }]),
  choice: small([node('stock')]),
  schedule: small([node('monday')]),
};

export function startMinis() {
  const minis = $$('[data-mini]').map(el => {
    el.inert = true;
    return mount(el, { document: DOCS[el.dataset.mini], interaction: 'static', showToolbar: false, showLegend: false });
  });
  const fit = () => minis.forEach(mini => mini.fit());
  fit();
  return { fit };
}
