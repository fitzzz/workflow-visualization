// The project's own sample files, with their links between diagrams working.
import { $, $$, copyOf } from './dom.js';
import { mount, WV } from './viewers.js';

const PICKS = [
  ['Observatory', ['observatory-map', 'observation-window', 'observatory-architecture'], 'Three linked diagrams. Choose Dispatch or Archive to go inside.'],
  ['Robots', ['robotics-fleet-hub', 'robotics-navigation-hub'], 'One hub and its eight parts. Choose Path Planner to go inside.'],
  ['Release', ['cicd-release-pipeline'], 'Checks run side by side. Turn on Trace, then choose a card to follow its path.'],
  ['Streaming', ['streaming-topology-routines'], 'Services, workers and scheduled jobs. Choose any card for details.'],
  ['Payments', ['payments-architecture-tiers'], 'Four layers, left to right. Dotted lines carry the audit trail.'],
];

export function startGallery() {
  const samples = JSON.parse($('#wv-examples').textContent), stage = $('#gallery');
  let gallery = null;

  /** True when the whole diagram stays readable. A phone gets the height the diagram needs. */
  function frame(view) {
    const width = stage.clientWidth, phone = width < 640;
    const { bounds } = WV.layoutView(view, { sizeClass: phone ? 'compact' : width < 1600 ? 'regular' : 'wide', containerWidth: width });
    const across = Math.min(1, (width - 32) / bounds.width), readable = across > 0.5;
    const height = phone ? Math.round(Math.max(420, Math.min(980, bounds.height * (readable ? across : 1) + 130))) : 660;
    stage.style.height = height + 'px';
    return readable && (height - 110) / bounds.height > 0.45;
  }
  const refit = () => { if (gallery && frame(gallery.getState().scene.view)) gallery.fit(); };

  function choose(index) {
    const [, ids, tip] = PICKS[index], docs = ids.map(id => copyOf(samples[id]));
    $$('#pick button').forEach((button, k) => button.setAttribute('aria-pressed', String(k === index)));
    $('#tip').textContent = tip;
    const whole = frame(docs[0].views[docs[0].root_view]);
    if (gallery) gallery.setCatalog(docs, ids[0]);
    else gallery = mount(stage, { catalog: docs, initialDocId: ids[0], interaction: 'guarded', onNavigate: () => queueMicrotask(refit) });
    if (whole) gallery.fit();
  }

  PICKS.forEach(([name], index) => {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'key small', textContent: name });
    button.addEventListener('click', () => choose(index));
    $('#pick').append(button);
  });
  choose(0);
  return { refit };
}
