// The demo workflow, plus four independent edits. Each edit is a patch on workflow.v1 JSON.
export const BASE = {
  schema_version: 'workflow.v1',
  id: 'online-order',
  title: 'Online Order',
  root_view: 'main',
  views: {
    main: {
      id: 'main',
      title: 'Online Order',
      layout: 'flow',
      nodes: [
        { id: 'shop', kind: 'trigger', presentation: 'link', visual_key: 'shop', label: 'Web Shop', caption: 'New Order', summary: 'A customer checks out.' },
        { id: 'pay', kind: 'step', label: 'Take Payment', summary: 'Charge the card once.' },
        { id: 'stock', kind: 'decision', label: 'In Stock?', summary: 'Look for the item on the shelf.' },
        { id: 'pack', kind: 'step', label: 'Pack the Box', summary: 'Pick the item and box it up.' },
        { id: 'restock', kind: 'outcome', tone: 'negative', label: 'Order More', summary: 'Ask the supplier for more. Tell the customer about the wait.' },
        { id: 'ship', kind: 'terminal', label: 'Ship It', summary: 'The box leaves the building.' },
      ],
      edges: [
        { id: 'shop-pay', from: 'shop', to: 'pay' },
        { id: 'pay-stock', from: 'pay', to: 'stock' },
        { id: 'stock-pack', from: 'stock', to: 'pack', kind: 'branch', label: 'Yes' },
        { id: 'stock-restock', from: 'stock', to: 'restock', kind: 'branch', label: 'No', tone: 'negative' },
        { id: 'pack-ship', from: 'pack', to: 'ship' },
      ],
    },
  },
};

export const PATCHES = [
  {
    id: 'repeat', label: 'Weekly repeats', before: 'pay',
    nodes: [{ id: 'monday', kind: 'trigger', presentation: 'schedule', hue: 'sapphire', label: 'Mondays, 9 AM', caption: 'Repeat Orders', summary: 'Send the same order again each week.' }],
    edges: [{ id: 'monday-pay', from: 'monday', to: 'pay' }],
    cuts: [],
  },
  {
    id: 'address', label: 'Address check', before: 'stock',
    nodes: [{ id: 'address', kind: 'step', label: 'Check the Address', summary: 'Catch typos before they cost a delivery.' }],
    edges: [{ id: 'shop-address', from: 'shop', to: 'address' }, { id: 'address-stock', from: 'address', to: 'stock' }],
    cuts: [],
  },
  {
    id: 'gift', label: 'Gift wrap', before: 'ship',
    nodes: [
      { id: 'gift', kind: 'decision', label: 'Is It a Gift?', summary: 'Read the order note.' },
      { id: 'wrap', kind: 'step', label: 'Wrap It', summary: 'Add paper, ribbon and a card.' },
    ],
    edges: [
      { id: 'pack-gift', from: 'pack', to: 'gift' },
      { id: 'gift-wrap', from: 'gift', to: 'wrap', kind: 'branch', label: 'Yes' },
      { id: 'gift-ship', from: 'gift', to: 'ship', kind: 'branch', label: 'No' },
      { id: 'wrap-ship', from: 'wrap', to: 'ship' },
    ],
    cuts: ['pack-ship'],
  },
  {
    id: 'courier', label: 'Courier',
    nodes: [{ id: 'courier', kind: 'portal', presentation: 'link', visual_key: 'van', tone: 'external', label: 'Courier', caption: 'Takes the Box', summary: 'The courier takes over here.' }],
    edges: [{ id: 'ship-courier', from: 'ship', to: 'courier', kind: 'handoff', style: 'dashed' }],
    cuts: [],
  },
];

// The JSON names its artwork with visual_key. This page draws it.
const INK = '#0e1116', BLUE = '#1f6fe0', SKY = '#cfe3ff';
export const ART = {
  shop: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><path d="M10 26h36v22a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3z" fill="#fff" stroke="${INK}" stroke-width="2"/><path d="M9 8h38l5 14H4z" fill="${BLUE}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><path d="M17.5 8 15 22h9l1-14zM31 8l1 14h9L38.500 8z" fill="#fff"/><path d="M4 22a4.800 4.800 0 0 0 9.600 0 4.800 4.800 0 0 0 9.600 0 4.800 4.800 0 0 0 9.600 0 4.800 4.800 0 0 0 9.600 0 4.800 4.800 0 0 0 9.600 0z" fill="${SKY}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><path d="M31 34h9v17h-9z" fill="${INK}" stroke="${INK}" stroke-width="2"/><path d="M15 34h11v9H15z" fill="${SKY}" stroke="${INK}" stroke-width="2"/></svg>`,
  van: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><path d="M3 15h30v25H3z" fill="${BLUE}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><path d="M33 23h11l8 9v8H33z" fill="#fff" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/><path d="M37 26.500h5.500l5 6H37z" fill="${SKY}" stroke="${INK}" stroke-width="1.500" stroke-linejoin="round"/><path d="M12 22h12v10H12zM18 22v10" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="14" cy="41" r="5.500" fill="${INK}"/><circle cx="14" cy="41" r="2" fill="#fff"/><circle cx="42" cy="41" r="5.500" fill="${INK}"/><circle cx="42" cy="41" r="2" fill="#fff"/></svg>`,
};

/** Apply or remove one patch, keeping any edits made by hand. */
export function applyPatch(doc, patch, on) {
  const next = JSON.parse(JSON.stringify(doc)), view = next.views[next.root_view], copy = list => JSON.parse(JSON.stringify(list));
  const nodeIds = new Set(patch.nodes.map(node => node.id)), edgeIds = new Set(patch.edges.map(edge => edge.id));
  view.nodes = view.nodes.filter(node => !nodeIds.has(node.id));
  view.edges = view.edges.filter(edge => !edgeIds.has(edge.id));
  if (on) {
    const at = view.nodes.findIndex(node => node.id === patch.before);
    view.nodes.splice(at < 0 ? view.nodes.length : at, 0, ...copy(patch.nodes));
    view.edges = view.edges.filter(edge => !patch.cuts.includes(edge.id));
  }
  const known = new Set(view.nodes.map(node => node.id));
  const joins = edge => known.has(edge.from) && known.has(edge.to);
  const added = on ? patch.edges : BASE.views.main.edges.filter(edge => patch.cuts.includes(edge.id));
  view.edges.push(...copy(added).filter(edge => joins(edge) && !view.edges.some(other => other.id === edge.id)));
  view.edges = view.edges.filter(joins);
  return next;
}
