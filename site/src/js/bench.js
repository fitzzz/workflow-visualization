// The live demo: switches patch the JSON, the JSON redraws the diagram, and orders run through it.
import { $, $$, copyOf, onSeen, still, wait } from './dom.js';
import { flash } from './clipboard.js';
import { hasArt, keepCardDrags, lightsOn, mount, WV } from './viewers.js';
import { applyPatch, ART, BASE, PATCHES } from './workflow.js';

const LINE = 20; // line height of the JSON editor

/** One step or connection per line, so an edit is easy to spot. */
function print(doc) {
  const view = doc.views[doc.root_view], q = JSON.stringify;
  const plain = Object.keys(doc).length === 5 && Object.keys(doc.views).length === 1 && Object.keys(view).length === 5;
  if (!plain) return JSON.stringify(doc, null, 2);
  const row = item => q(item).replace(/(?<!\\)":/g, '": ').replace(/,"/g, ', "').replace(/^\{/, '{ ').replace(/\}$/, ' }');
  const rows = list => list.map(item => '        ' + row(item)).join(',\n');
  return `{
  "schema_version": ${q(doc.schema_version)},
  "id": ${q(doc.id)},
  "title": ${q(doc.title)},
  "root_view": ${q(doc.root_view)},
  "views": {
    ${q(doc.root_view)}: {
      "id": ${q(view.id)},
      "title": ${q(view.title)},
      "layout": ${q(view.layout)},
      "nodes": [
${rows(view.nodes)}
      ],
      "edges": [
${rows(view.edges)}
      ]
    }
  }
}`;
}

export function startBench() {
  const wall = $('#wall'), json = $('#json'), marks = $('#marks'), state = $('#state'), say = $('#say'), sendButton = $('#send');
  let doc = copyOf(BASE), empty = false, run = 0, orders = 0, untouched = true;
  const view = () => doc.views[doc.root_view];

  /** A narrow wall runs top to bottom, so give it the height it asks for. */
  function sizeWall() {
    const width = wall.clientWidth;
    let height = 392;
    if (width && width < 640) {
      const { bounds } = WV.layoutView(view(), { sizeClass: 'compact', containerWidth: width });
      height = Math.round(Math.max(400, Math.min(1040, bounds.height * Math.min(1, (width - 32) / bounds.width) + 96)));
    }
    wall.style.height = height + 'px';
  }

  sizeWall();
  const bench = mount(wall, { document: doc, interaction: 'guarded', showToolbar: false, showLegend: false });
  const refit = () => { sizeWall(); bench.fit(); };
  refit();

  /** Slide each card from where it was to where the new layout puts it. */
  function morph(change) {
    const was = new Map($$('.wv-node', wall).map(card => [card.dataset.wvNode, card.getBoundingClientRect()]));
    const top = wall.getBoundingClientRect().top;
    change();
    if (still) return;
    const scale = bench.getState().camera.scale || 1, shift = wall.getBoundingClientRect().top - top;
    for (const card of $$('.wv-node', wall)) {
      const now = card.getBoundingClientRect(), old = was.get(card.dataset.wvNode);
      if (old && now.width) {
        const dx = (old.left + old.width / 2 - now.left - now.width / 2) / scale;
        const dy = (old.top + old.height / 2 - now.top - now.height / 2 + shift) / scale;
        card.animate([{ transform: `translate(${dx}px,${dy}px) scale(${old.width / now.width})` }, { transform: 'none' }], { duration: 640, easing: 'cubic-bezier(.3,.9,.25,1)' });
      } else {
        card.animate([{ opacity: 0, transform: 'scale(.3)' }, { opacity: 1, transform: 'none' }], { duration: 460, delay: 240, fill: 'backwards', easing: 'cubic-bezier(.3,1.5,.5,1)' });
      }
    }
    for (const layer of $$('[data-wv-layer="edges"],[data-wv-layer="balls"],.wv-edge-pill', wall)) {
      layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 430, fill: 'backwards' });
    }
  }

  function live({ nodes = {}, edges = {} } = {}) {
    const shelf = empty
      ? { nodes: { stock: { status: 'warn', badge: 'Shelf Empty' } }, edges: { 'stock-pack': { blocked: true } } }
      : { nodes: {}, edges: {} };
    bench.setLive({ at: new Date().toISOString(), nodes: { ...nodes, ...shelf.nodes }, edges: { ...edges, ...shelf.edges } });
  }
  function stopOrder() { run++; live(); sendButton.disabled = false; }

  function show(next) {
    stopOrder();
    say.textContent = '';
    morph(() => { doc = next; sizeWall(); bench.setDocument(copyOf(doc)); bench.fit(); });
  }

  /* The JSON panel */
  function report(problem) {
    state.toggleAttribute('data-bad', !!problem);
    state.textContent = problem || 'Valid';
  }
  function mark(ids) {
    let first = -1;
    marks.replaceChildren();
    json.value.split('\n').forEach((text, index) => {
      const hit = ids.some(id => text.includes(`{ "id": "${id}"`)), line = document.createElement(hit ? 'b' : 'span');
      line.textContent = text || ' ';
      marks.append(line, '\n');
      if (hit && first < 0) first = index;
    });
    if (first >= 0) json.scrollTo({ top: Math.max(0, first * LINE - 3 * LINE), behavior: still ? 'auto' : 'smooth' });
  }
  json.addEventListener('scroll', () => { marks.scrollTop = json.scrollTop; marks.scrollLeft = json.scrollLeft; });
  json.value = print(doc);

  let typing = 0;
  json.addEventListener('input', () => {
    untouched = false;
    marks.replaceChildren();
    clearTimeout(typing);
    typing = setTimeout(() => {
      let next;
      try { next = JSON.parse(json.value); } catch { return report('Not finished. Check commas, quotes and brackets.'); }
      const { valid, errors: [error] } = WV.validateDocument(next);
      if (!valid) return report(error.path && error.path !== '$' ? `${error.path}: ${error.message}` : error.message);
      try { show(next); report(); syncSwitches(); } catch { report('The diagram could not be drawn from this.'); }
    }, 280);
  });

  /* Switches */
  const has = patch => patch.nodes.every(node => view().nodes.some(other => other.id === node.id));
  function flip(patch, on) {
    show(applyPatch(doc, patch, on));
    json.value = print(doc);
    report();
    syncSwitches();
    mark(on ? [...patch.nodes, ...patch.edges].map(item => item.id) : patch.cuts);
  }
  const switches = PATCHES.map(patch => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'sw' });
    button.setAttribute('role', 'switch');
    button.append(document.createElement('i'), Object.assign(document.createElement('span'), { textContent: patch.label }));
    button.addEventListener('click', () => { untouched = false; flip(patch, !has(patch)); });
    $('#switches').append(button);
    return { patch, button };
  });
  function syncSwitches() { switches.forEach(({ patch, button }) => button.setAttribute('aria-checked', String(has(patch)))); }
  syncSwitches();

  /* Live status: walk one order through the diagram */
  async function send() {
    untouched = false;
    const id = ++run, { nodes, edges } = view();
    const byId = new Map(nodes.map(node => [node.id, node]));
    const starts = nodes.filter(node => node.kind === 'trigger'), first = starts[orders % (starts.length || 1)] || nodes[0];
    const lit = {}, seen = new Set();
    let front = [first.id], last = first.id;
    sendButton.disabled = true;
    while (front.length) {
      for (const node of front) { lit[node] = { status: 'ok' }; seen.add(node); last = node; }
      const { label, kind } = byId.get(last);
      say.textContent = kind === 'decision' ? label : label + '.';
      live({ nodes: lit });
      await wait(420);
      if (id !== run) return;
      const active = {}, next = new Set();
      for (const node of front) {
        let paths = edges.filter(edge => edge.from === node);
        if (byId.get(node).kind === 'decision' && paths.length > 1) {
          const yes = paths.find(edge => edge.label === 'Yes'), no = paths.find(edge => edge.label === 'No');
          paths = node === 'stock' && yes && no ? [empty ? no : yes] : [paths[orders % paths.length]];
        }
        for (const edge of paths) { active[edge.id] = { active: true }; if (!seen.has(edge.to)) next.add(edge.to); }
      }
      if (next.size) {
        live({ nodes: lit, edges: active });
        await wait(760);
        if (id !== run) return;
      }
      front = [...next];
    }
    orders++;
    say.textContent = seen.has('restock') ? 'Out of stock. More is on the way.' : last === 'courier' ? 'With the courier.' : last === 'ship' ? 'Shipped.' : 'Done.';
    sendButton.disabled = false;
    await wait(2600);
    if (id === run) { live(); say.textContent = ''; }
  }
  sendButton.addEventListener('click', send);
  $('#shelf').addEventListener('click', ({ currentTarget: button }) => {
    untouched = false;
    empty = !empty;
    stopOrder();
    button.setAttribute('aria-pressed', String(empty));
    button.textContent = empty ? 'Refill the shelf' : 'Empty the shelf';
    say.textContent = empty ? 'Shelf empty. The Yes path is blocked.' : 'Shelf full.';
  });
  for (const button of $$('[data-zoom]')) button.addEventListener('click', () => {
    if (button.dataset.zoom === 'fit') bench.fit(); else bench.zoomBy(Number(button.dataset.zoom));
  });

  /* Save the current diagram as one offline page, with the package's own exporter */
  $('#save').addEventListener('click', ({ currentTarget: button }) => {
    const saved = copyOf(doc);
    for (const { nodes } of Object.values(saved.views)) for (const node of nodes) if (hasArt(node)) {
      node.artwork = 'data:image/svg+xml;base64,' + btoa(ART[node.visual_key]);
      delete node.visual_key;
    }
    const page = WV.renderStandaloneHtml(saved, {
      embedScript: `${$('#wv-bundle').textContent}\n(${keepCardDrags})();`,
      cssText: $('#wv-css').textContent,
      theme: lightsOn() ? 'light' : 'dark',
    });
    const url = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
    Object.assign(document.createElement('a'), { href: url, download: saved.id + '.html' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    flash(button, 'Saved');
  });

  // Flip two switches and send one order, so the first glance shows what they do.
  onSeen(wall, 0.45, async () => {
    for (const patch of [PATCHES[0], PATCHES[2]]) {
      await wait(1100);
      if (!untouched) return;
      flip(patch, true);
    }
    await wait(1500);
    if (untouched) send();
  });

  return { refit };
}
